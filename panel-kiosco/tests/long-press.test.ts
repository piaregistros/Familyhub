import { describe, expect, it } from "vitest";
import { createLongPressController } from "../extension/lib/long-press.js";

describe("pulsación larga (long-press ~1.5s)", () => {
  it("dispara solo tras alcanzar el tiempo completo de pulsación", () => {
    const lp = createLongPressController({ holdMs: 1500, cooldownMs: 1000 });
    expect(lp.start("puerta_calle", { x: 100, y: 100, now: 0 }).state).toBe("holding");

    const mid = lp.tick(750);
    expect(mid.state).toBe("holding");
    expect(mid.progress).toBeCloseTo(0.5, 2);
    expect(mid.remainingMs).toBe(750);

    const end = lp.tick(1500);
    expect(end.state).toBe("triggered");
    expect(end.actionId).toBe("puerta_calle");
    expect(end.progress).toBe(1);
    expect(lp.getActiveActionId()).toBeNull();
  });

  it("cancela si se suelta antes de tiempo (evita toques accidentales)", () => {
    const lp = createLongPressController({ holdMs: 1500 });
    lp.start("apagar_todo", { x: 50, y: 50, now: 100 });
    lp.tick(900);
    const cancelled = lp.cancel("released");
    expect(cancelled.state).toBe("cancelled");
    expect(lp.tick(2000).state).toBe("idle");
  });

  it("cancela si el dedo se arrastra fuera del umbral de tolerancia", () => {
    const lp = createLongPressController({ holdMs: 1500, moveTolerancePx: 20 });
    lp.start("alarm:away", { x: 10, y: 10, now: 0 });
    expect(lp.move({ x: 15, y: 18 }).state).toBe("holding");
    const mv = lp.move({ x: 45, y: 10 });
    expect(mv.state).toBe("cancelled");
    expect(mv.reason).toBe("moved");
  });

  it("bloquea el doble disparo inmediato durante el cooldown", () => {
    const lp = createLongPressController({ holdMs: 1500, cooldownMs: 1200 });
    lp.start("puerta_garaje", { x: 0, y: 0, now: 0 });
    expect(lp.tick(1500).state).toBe("triggered");

    const retrySoon = lp.start("puerta_garaje", { x: 0, y: 0, now: 2000 });
    expect(retrySoon.state).toBe("cooldown");

    const retryLater = lp.start("puerta_garaje", { x: 0, y: 0, now: 2800 });
    expect(retryLater.state).toBe("holding");
  });
});
