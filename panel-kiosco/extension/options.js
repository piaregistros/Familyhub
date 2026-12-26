import { DEFAULT_CONFIG, normalizeConfig, validateConfig } from "./lib/config.js";

const STORAGE_KEY = "panelKioscoConfig";

const fields = [
  "haUrl",
  "haToken",
  "alarmEntityId",
  "homeUrl",
  "sidebarPosition",
  "longPressMs",
  "kioskPin",
  "autoReturnSec",
  "dimAfterSec",
  "standbyAfterSec",
  "dimOpacity",
  "sleepDaemonUrl",
  "sleepDaemonToken",
];

const statusEl = document.getElementById("status");

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.className = isError ? "err" : "ok";
}

function populateForm(cfg) {
  for (const key of fields) {
    const el = document.getElementById(key);
    if (el) el.value = cfg[key] ?? "";
  }
  document.getElementById("alarmPinRequiredForDisarm").checked = Boolean(cfg.alarmPinRequiredForDisarm);
  document.getElementById("quickActions").value = JSON.stringify(cfg.quickActions, null, 2);
  document.getElementById("apps").value = JSON.stringify(cfg.apps, null, 2);
}

function readForm() {
  const raw = {};
  for (const key of fields) {
    const el = document.getElementById(key);
    if (el) raw[key] = el.value;
  }
  raw.alarmPinRequiredForDisarm = document.getElementById("alarmPinRequiredForDisarm").checked;
  raw.quickActions = JSON.parse(document.getElementById("quickActions").value);
  raw.apps = JSON.parse(document.getElementById("apps").value);
  return normalizeConfig(raw);
}

async function init() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const cfg = normalizeConfig(stored[STORAGE_KEY] || DEFAULT_CONFIG);
  populateForm(cfg);
}

document.getElementById("saveBtn").addEventListener("click", async () => {
  try {
    const cfg = readForm();
    const check = validateConfig(cfg);
    if (!check.valid) {
      setStatus(check.errors.join(" "), true);
      return;
    }
    await chrome.storage.local.set({ [STORAGE_KEY]: cfg });
    populateForm(cfg);
    setStatus("Configuración guardada en chrome.storage.local.");
  } catch (err) {
    setStatus(`Error al leer el formulario (revisa el JSON): ${err.message}`, true);
  }
});

document.getElementById("testBtn").addEventListener("click", async () => {
  try {
    const cfg = readForm();
    setStatus("Probando conexión con Home Assistant…");
    chrome.runtime.sendMessage({ type: "TEST_HA_CONNECTION", config: cfg }, (resp) => {
      if (resp?.ok) {
        setStatus(`Conexión correcta: ${resp.result?.message || "OK"}`);
      } else {
        setStatus(`No se pudo conectar: ${resp?.error || "error desconocido"}`, true);
      }
    });
  } catch (err) {
    setStatus(`Error en los datos: ${err.message}`, true);
  }
});

document.getElementById("resetBtn").addEventListener("click", async () => {
  const cfg = normalizeConfig(DEFAULT_CONFIG);
  await chrome.storage.local.set({ [STORAGE_KEY]: cfg });
  populateForm(cfg);
  setStatus("Valores por defecto restaurados (sin token de HA).");
});

init();
