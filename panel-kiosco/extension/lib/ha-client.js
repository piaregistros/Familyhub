// Cliente puro para la API REST de Home Assistant y formateo de estados de Alarmo.

export const ALARM_STATE_META = Object.freeze({
  disarmed: { label: "Desarmada", shortLabel: "Desarmada", tone: "ok", armed: false },
  armed_home: { label: "Armada en casa", shortLabel: "En casa", tone: "warn", armed: true },
  armed_night: { label: "Armada noche", shortLabel: "Noche", tone: "warn", armed: true },
  armed_away: { label: "Armada fuera", shortLabel: "Fuera", tone: "warn", armed: true },
  armed_vacation: { label: "Armada vacaciones", shortLabel: "Vacaciones", tone: "warn", armed: true },
  arming: { label: "Armando…", shortLabel: "Armando", tone: "warn", armed: false },
  pending: { label: "Retardo de entrada", shortLabel: "Retardo", tone: "danger", armed: true },
  triggered: { label: "¡ALARMA DISPARADA!", shortLabel: "DISPARADA", tone: "danger", armed: true },
  unavailable: { label: "Alarma no disponible", shortLabel: "Sin señal", tone: "muted", armed: false },
  unknown: { label: "Estado desconocido", shortLabel: "Sin datos", tone: "muted", armed: false },
});

export const ALARM_MODE_TO_SERVICE = Object.freeze({
  disarm: "alarm_disarm",
  home: "alarm_arm_home",
  night: "alarm_arm_night",
  away: "alarm_arm_away",
});

export function formatAlarmState(state) {
  const key = typeof state === "string" ? state.trim().toLowerCase() : "unknown";
  return ALARM_STATE_META[key] || ALARM_STATE_META.unknown;
}

export function buildHaHeaders(token) {
  const headers = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function createHaClient({ haUrl, haToken, fetchImpl = globalThis.fetch, delayImpl }) {
  const baseUrl = (haUrl || "").trim().replace(/\/+$/, "");
  const token = (haToken || "").trim();
  const sleep = delayImpl || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  async function request(path, options = {}) {
    if (!baseUrl || !token) {
      throw new Error("Home Assistant no está configurado (falta URL o token).");
    }
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...options,
      headers: {
        ...buildHaHeaders(token),
        ...(options.headers || {}),
      },
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`Error HA ${response.status}: ${text.slice(0, 160) || response.statusText}`);
    }
    const contentType = response.headers?.get?.("content-type") || "";
    if (contentType.includes("application/json")) {
      return response.json();
    }
    return response.text();
  }

  async function testConnection() {
    const data = await request("/api/", { method: "GET" });
    return {
      ok: true,
      message: typeof data === "object" && data?.message ? data.message : "Conexión correcta",
    };
  }

  async function getState(entityId) {
    const safeId = encodeURIComponent(entityId);
    return request(`/api/states/${safeId}`, { method: "GET" });
  }

  async function getStates(entityIds) {
    const unique = [...new Set(entityIds.filter(Boolean))];
    const entries = await Promise.all(
      unique.map(async (id) => {
        try {
          const data = await getState(id);
          return [id, { ok: true, state: data.state, attributes: data.attributes || {}, lastChanged: data.last_changed }];
        } catch (error) {
          return [id, { ok: false, state: "unavailable", error: String(error?.message || error) }];
        }
      })
    );
    return Object.fromEntries(entries);
  }

  async function callService(domain, service, payload = {}) {
    return request(`/api/services/${encodeURIComponent(domain)}/${encodeURIComponent(service)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  // Pulso seguro para contactos secos (ej. puerta de calle / garaje: on -> espera -> off).
  async function pulseSwitch(entityId, pulseMs = 800) {
    const ms = Math.min(3000, Math.max(200, Number(pulseMs) || 800));
    await callService("switch", "turn_on", { entity_id: entityId });
    try {
      await sleep(ms);
    } finally {
      await callService("switch", "turn_off", { entity_id: entityId });
    }
    return { ok: true, entityId, pulseMs: ms };
  }

  async function setAlarmMode(entityId, mode, code = "") {
    const service = ALARM_MODE_TO_SERVICE[mode];
    if (!service) {
      throw new Error(`Modo de alarma no soportado: ${mode}`);
    }
    const payload = { entity_id: entityId };
    if (code) {
      payload.code = String(code);
    }
    await callService("alarm_control_panel", service, payload);
    return { ok: true, entityId, mode, service };
  }

  return {
    testConnection,
    getState,
    getStates,
    callService,
    pulseSwitch,
    setAlarmMode,
  };
}
