import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, normalizeConfig, sanitizeHttpUrl, validateConfig } from "../extension/lib/config.js";

describe("panel-kiosco config", () => {
  it("no incluye credenciales hardcodeadas por defecto", () => {
    expect(DEFAULT_CONFIG.haToken).toBe("");
    expect(DEFAULT_CONFIG.sleepDaemonToken).toBe("");
    expect(DEFAULT_CONFIG.kioskPin).toBe("");
    expect(DEFAULT_CONFIG.homeUrl).toBe("https://familia.cainca.ovh/pantalla");
  });

  it("sanitiza URLs y rechaza esquemas inseguros", () => {
    expect(sanitizeHttpUrl("https://familia.cainca.ovh/pantalla/")).toBe("https://familia.cainca.ovh/pantalla");
    expect(sanitizeHttpUrl("http://192.168.1.50:8123///")).toBe("http://192.168.1.50:8123");
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeHttpUrl("file:///etc/passwd")).toBe("");
  });

  it("normaliza tiempos para que Fase 2 siempre sea mayor que Fase 1", () => {
    const cfg = normalizeConfig({ dimAfterSec: 900, standbyAfterSec: 300, longPressMs: 100 });
    expect(cfg.dimAfterSec).toBe(900);
    expect(cfg.standbyAfterSec).toBe(915);
    expect(cfg.longPressMs).toBe(600);
  });

  it("valida configuración incompleta cuando hay URL de HA sin token", () => {
    const res = validateConfig({ ...DEFAULT_CONFIG, haUrl: "http://homeassistant.local:8123", haToken: "" });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e: string) => e.includes("token"))).toBe(true);
  });

  it("acepta una configuración válida completa", () => {
    const cfg = normalizeConfig({
      haUrl: "http://homeassistant.local:8123",
      haToken: "token-de-prueba-local",
      kioskPin: "2468",
      dimAfterSec: 300,
      standbyAfterSec: 900,
    });
    expect(validateConfig(cfg)).toEqual({ valid: true, errors: [] });
  });
});
