// Service worker MV3: gestión segura de config en chrome.storage.local, llamadas a HA y aviso al daemon local de reposo.
import { DEFAULT_CONFIG, normalizeConfig } from "./lib/config.js";
import { createHaClient, formatAlarmState } from "./lib/ha-client.js";

const STORAGE_KEY = "panelKioscoConfig";

async function loadConfig() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeConfig(stored[STORAGE_KEY] || DEFAULT_CONFIG);
}

async function notifySleepDaemon(cfg, endpoint, body = {}) {
  if (!cfg.sleepDaemonUrl) return { ok: false, skipped: true };
  try {
    const headers = { "Content-Type": "application/json" };
    if (cfg.sleepDaemonToken) {
      headers.Authorization = `Bearer ${cfg.sleepDaemonToken}`;
    }
    const res = await fetch(`${cfg.sleepDaemonUrl}${endpoint}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

async function fetchPanelStatus(cfg) {
  if (!cfg.haUrl || !cfg.haToken) {
    return {
      configured: false,
      alarm: formatAlarmState("unknown"),
      alarmRaw: "unknown",
      entities: {},
    };
  }
  const client = createHaClient({ haUrl: cfg.haUrl, haToken: cfg.haToken });
  const entityIds = [
    cfg.alarmEntityId,
    ...cfg.quickActions.map((a) => a.statusEntityId).filter(Boolean),
    ...cfg.quickActions.map((a) => a.entityId).filter((id) => id && id !== "all"),
  ];
  const entities = await client.getStates(entityIds);
  const alarmRaw = entities[cfg.alarmEntityId]?.state || "unavailable";
  return {
    configured: true,
    alarm: formatAlarmState(alarmRaw),
    alarmRaw,
    entities,
    updatedAt: Date.now(),
  };
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(STORAGE_KEY);
  if (!existing[STORAGE_KEY]) {
    await chrome.storage.local.set({ [STORAGE_KEY]: normalizeConfig(DEFAULT_CONFIG) });
  }
});

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    const cfg = await loadConfig();

    switch (message?.type) {
      case "GET_CONFIG": {
        sendResponse({ ok: true, config: cfg });
        return;
      }

      case "GET_STATUS": {
        const status = await fetchPanelStatus(cfg);
        sendResponse({ ok: true, status });
        return;
      }

      case "TEST_HA_CONNECTION": {
        const testCfg = normalizeConfig(message.config || cfg);
        const client = createHaClient({ haUrl: testCfg.haUrl, haToken: testCfg.haToken });
        const result = await client.testConnection();
        sendResponse({ ok: true, result });
        return;
      }

      case "SET_ALARM_MODE": {
        const client = createHaClient({ haUrl: cfg.haUrl, haToken: cfg.haToken });
        const res = await client.setAlarmMode(cfg.alarmEntityId, message.mode, message.code || "");
        const status = await fetchPanelStatus(cfg);
        sendResponse({ ok: true, result: res, status });
        return;
      }

      case "RUN_QUICK_ACTION": {
        const action = cfg.quickActions.find((a) => a.id === message.actionId);
        if (!action) {
          sendResponse({ ok: false, error: "Acción no encontrada en configuración." });
          return;
        }
        const client = createHaClient({ haUrl: cfg.haUrl, haToken: cfg.haToken });
        let result;
        if (action.kind === "pulse_switch") {
          result = await client.pulseSwitch(action.entityId, action.pulseMs);
        } else {
          result = await client.callService(action.domain, action.service, {
            entity_id: action.entityId,
          });
        }
        const status = await fetchPanelStatus(cfg);
        sendResponse({ ok: true, result, status });
        return;
      }

      case "SLEEP_EVENT": {
        const phase = message.phase; // "ACTIVE" | "DIMMED" | "STANDBY"
        const endpoint =
          phase === "STANDBY" ? "/sleep" : phase === "DIMMED" ? "/dim" : "/wake";
        const res = await notifySleepDaemon(cfg, endpoint, { reason: message.reason || "extension" });
        sendResponse({ ok: true, daemon: res });
        return;
      }

      case "OPEN_OPTIONS": {
        chrome.runtime.openOptionsPage();
        sendResponse({ ok: true });
        return;
      }

      default:
        sendResponse({ ok: false, error: "Mensaje no reconocido." });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: String(err?.message || err) });
  });

  return true; // Respuesta asíncrona
});
