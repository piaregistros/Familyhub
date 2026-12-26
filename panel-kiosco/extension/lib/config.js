// Configuración y validación del panel de pasillo (sin credenciales en código).

export const DEFAULT_CONFIG = Object.freeze({
  homeUrl: "https://familia.cainca.ovh/pantalla",
  haUrl: "",
  haToken: "",
  sleepDaemonUrl: "http://127.0.0.1:8765",
  sleepDaemonToken: "",
  alarmEntityId: "alarm_control_panel.alarmo",
  alarmPinRequiredForDisarm: true,
  pollIntervalSec: 15,
  longPressMs: 1500,
  dimAfterSec: 600,
  standbyAfterSec: 1500,
  dimOpacity: 0.65,
  autoReturnSec: 180,
  kioskPin: "",
  pinSessionSec: 180,
  sidebarPosition: "bottom",
  quickActions: [
    {
      id: "puerta_calle",
      label: "Puerta calle",
      icon: "door",
      kind: "pulse_switch",
      entityId: "switch.puerta_calle_trigger",
      pulseMs: 800,
      requireLongPress: true,
    },
    {
      id: "puerta_garaje",
      label: "Garaje",
      icon: "garage",
      kind: "pulse_switch",
      entityId: "switch.puerta_garaje_trigger",
      statusEntityId: "binary_sensor.puerta_garaje_garage_door_contact",
      pulseMs: 800,
      requireLongPress: true,
    },
    {
      id: "apagar_todo",
      label: "Apagar todo",
      icon: "power",
      kind: "service",
      domain: "light",
      service: "turn_off",
      entityId: "all",
      requireLongPress: true,
    },
  ],
  apps: [
    {
      id: "familyhub",
      label: "Family Hub",
      url: "https://familia.cainca.ovh/pantalla",
      requiresPin: false,
    },
    {
      id: "ha",
      label: "Home Assistant",
      url: "http://homeassistant.local:8123",
      requiresPin: true,
    },
    {
      id: "finanzas",
      label: "Finanzas",
      url: "https://finanzas.cainca.ovh",
      requiresPin: true,
    },
    {
      id: "brain",
      label: "Brain",
      url: "https://brain.cainca.ovh",
      requiresPin: true,
    },
  ],
});

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function sanitizeHttpUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return trimmed;
  } catch {
    return "";
  }
}

function sanitizeEntityId(raw, fallback = "") {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (trimmed === "all") return "all";
  if (/^[a-z0-9_]+\.[a-z0-9_]+$/.test(trimmed)) return trimmed;
  return fallback;
}

function sanitizeQuickAction(item, index) {
  if (!item || typeof item !== "object") return null;
  const kind = item.kind === "pulse_switch" || item.kind === "service" ? item.kind : "service";
  const label = typeof item.label === "string" && item.label.trim() ? item.label.trim().slice(0, 32) : `Acción ${index + 1}`;
  const id = typeof item.id === "string" && /^[a-z0-9_-]+$/i.test(item.id.trim()) ? item.id.trim() : `accion_${index + 1}`;
  const entityId = sanitizeEntityId(item.entityId, "");
  if (!entityId) return null;

  const base = {
    id,
    label,
    icon: typeof item.icon === "string" ? item.icon.trim().slice(0, 20) : "bolt",
    kind,
    entityId,
    requireLongPress: item.requireLongPress !== false,
  };

  if (kind === "pulse_switch") {
    base.pulseMs = clampNumber(item.pulseMs, 200, 3000, 800);
    const statusId = sanitizeEntityId(item.statusEntityId, "");
    if (statusId) base.statusEntityId = statusId;
  } else {
    base.domain = typeof item.domain === "string" && /^[a-z0-9_]+$/.test(item.domain.trim()) ? item.domain.trim() : "homeassistant";
    base.service = typeof item.service === "string" && /^[a-z0-9_]+$/.test(item.service.trim()) ? item.service.trim() : "toggle";
  }

  return base;
}

function sanitizeApp(item, index) {
  if (!item || typeof item !== "object") return null;
  const url = sanitizeHttpUrl(item.url);
  if (!url) return null;
  const label = typeof item.label === "string" && item.label.trim() ? item.label.trim().slice(0, 32) : `App ${index + 1}`;
  const id = typeof item.id === "string" && /^[a-z0-9_-]+$/i.test(item.id.trim()) ? item.id.trim() : `app_${index + 1}`;
  return {
    id,
    label,
    url,
    requiresPin: Boolean(item.requiresPin),
  };
}

export function normalizeConfig(raw = {}) {
  const input = raw && typeof raw === "object" ? raw : {};
  const dimAfterSec = clampNumber(input.dimAfterSec, 15, 7200, DEFAULT_CONFIG.dimAfterSec);
  const standbyAfterSec = Math.max(
    dimAfterSec + 15,
    clampNumber(input.standbyAfterSec, 30, 14400, DEFAULT_CONFIG.standbyAfterSec)
  );

  const quickActions = Array.isArray(input.quickActions)
    ? input.quickActions.map(sanitizeQuickAction).filter(Boolean)
    : DEFAULT_CONFIG.quickActions.map((a) => ({ ...a }));

  const apps = Array.isArray(input.apps)
    ? input.apps.map(sanitizeApp).filter(Boolean)
    : DEFAULT_CONFIG.apps.map((a) => ({ ...a }));

  const kioskPinRaw = typeof input.kioskPin === "string" ? input.kioskPin.trim() : "";
  const kioskPin = /^[0-9]{4,8}$/.test(kioskPinRaw) ? kioskPinRaw : "";

  return {
    homeUrl: sanitizeHttpUrl(input.homeUrl) || DEFAULT_CONFIG.homeUrl,
    haUrl: sanitizeHttpUrl(input.haUrl),
    haToken: typeof input.haToken === "string" ? input.haToken.trim() : "",
    sleepDaemonUrl: sanitizeHttpUrl(input.sleepDaemonUrl) || DEFAULT_CONFIG.sleepDaemonUrl,
    sleepDaemonToken: typeof input.sleepDaemonToken === "string" ? input.sleepDaemonToken.trim() : "",
    alarmEntityId: sanitizeEntityId(input.alarmEntityId, DEFAULT_CONFIG.alarmEntityId),
    alarmPinRequiredForDisarm: input.alarmPinRequiredForDisarm !== false,
    pollIntervalSec: clampNumber(input.pollIntervalSec, 5, 120, DEFAULT_CONFIG.pollIntervalSec),
    longPressMs: clampNumber(input.longPressMs, 600, 4000, DEFAULT_CONFIG.longPressMs),
    dimAfterSec,
    standbyAfterSec,
    dimOpacity: clampNumber(input.dimOpacity, 0.2, 0.9, DEFAULT_CONFIG.dimOpacity),
    autoReturnSec: clampNumber(input.autoReturnSec, 30, 1800, DEFAULT_CONFIG.autoReturnSec),
    kioskPin,
    pinSessionSec: clampNumber(input.pinSessionSec, 30, 1800, DEFAULT_CONFIG.pinSessionSec),
    sidebarPosition: input.sidebarPosition === "right" ? "right" : "bottom",
    quickActions,
    apps,
  };
}

export function validateConfig(cfg) {
  const errors = [];
  if (!sanitizeHttpUrl(cfg.homeUrl)) {
    errors.push("La URL principal de Family Hub debe empezar por http:// o https://.");
  }
  if (cfg.haUrl && !sanitizeHttpUrl(cfg.haUrl)) {
    errors.push("La URL de Home Assistant no es válida.");
  }
  if (cfg.haUrl && !cfg.haToken) {
    errors.push("Falta el token de acceso de larga duración de Home Assistant.");
  }
  if (cfg.kioskPin && !/^[0-9]{4,8}$/.test(cfg.kioskPin)) {
    errors.push("El PIN del panel debe tener entre 4 y 8 dígitos.");
  }
  if (Number(cfg.standbyAfterSec) <= Number(cfg.dimAfterSec)) {
    errors.push("El tiempo de apagado (Fase 2) debe ser mayor que el de atenuación (Fase 1).");
  }
  return {
    valid: errors.length === 0,
    errors,
  };
}
