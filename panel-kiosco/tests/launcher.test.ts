import { describe, expect, it } from "vitest";
import { createPinSession, isHomeUrl, shouldAutoReturn } from "../extension/lib/launcher.js";

describe("lanzador de apps, PIN y vuelta automática a /pantalla", () => {
  it("reconoce si el navegador está en la vista principal /pantalla", () => {
    expect(isHomeUrl("https://familia.cainca.ovh/pantalla", "https://familia.cainca.ovh/pantalla")).toBe(true);
    expect(isHomeUrl("https://familia.cainca.ovh/pantalla/", "https://familia.cainca.ovh/pantalla")).toBe(true);
    expect(isHomeUrl("https://finanzas.cainca.ovh/", "https://familia.cainca.ovh/pantalla")).toBe(false);
  });

  it("activa el retorno automático solo fuera de /pantalla y tras superar el tiempo de inactividad", () => {
    expect(
      shouldAutoReturn({
        currentUrl: "https://familia.cainca.ovh/pantalla",
        homeUrl: "https://familia.cainca.ovh/pantalla",
        lastActivityMs: 0,
        now: 300_000,
        autoReturnMs: 180_000,
      })
    ).toBe(false);

    expect(
      shouldAutoReturn({
        currentUrl: "https://finanzas.cainca.ovh/",
        homeUrl: "https://familia.cainca.ovh/pantalla",
        lastActivityMs: 0,
        now: 120_000,
        autoReturnMs: 180_000,
      })
    ).toBe(false);

    expect(
      shouldAutoReturn({
        currentUrl: "https://finanzas.cainca.ovh/",
        homeUrl: "https://familia.cainca.ovh/pantalla",
        lastActivityMs: 0,
        now: 180_000,
        autoReturnMs: 180_000,
      })
    ).toBe(true);
  });

  it("gestiona sesión corta de PIN anti-toques con expiración", () => {
    const session = createPinSession({ pin: "1357", ttlMs: 60_000 });
    expect(session.isPinConfigured()).toBe(true);
    expect(session.isUnlocked(0)).toBe(false);
    expect(session.verify("0000", 1_000).ok).toBe(false);
    expect(session.verify("1357", 1_000).ok).toBe(true);
    expect(session.isUnlocked(30_000)).toBe(true);
    expect(session.isUnlocked(61_000)).toBe(false);
  });
});
