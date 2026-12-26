import { describe, expect, it } from "vitest";
import { createSleepMachine, SLEEP_STATES } from "../extension/lib/sleep-machine.js";

describe("máquina de estados de reposo en 2 fases", () => {
  it("pasa de ACTIVE -> DIMMED (Fase 1) -> STANDBY (Fase 2) y despierta al toque", () => {
    const sm = createSleepMachine({
      dimAfterMs: 10 * 60_000,
      standbyAfterMs: 25 * 60_000,
      initialNow: 0,
    });

    expect(sm.getSnapshot(0).state).toBe(SLEEP_STATES.ACTIVE);

    // A los 9 min sigue activa
    expect(sm.tick(9 * 60_000).changed).toBe(false);
    expect(sm.getSnapshot(9 * 60_000).state).toBe(SLEEP_STATES.ACTIVE);

    // A los 10 min entra en Fase 1 (atenuación)
    const phase1 = sm.tick(10 * 60_000);
    expect(phase1).toMatchObject({
      changed: true,
      from: SLEEP_STATES.ACTIVE,
      to: SLEEP_STATES.DIMMED,
      reason: "inactivity_phase1",
    });

    // A los 25 min entra en Fase 2 (standby / apagado)
    const phase2 = sm.tick(25 * 60_000);
    expect(phase2).toMatchObject({
      changed: true,
      from: SLEEP_STATES.DIMMED,
      to: SLEEP_STATES.STANDBY,
      reason: "inactivity_phase2",
    });

    // Toque inmediato despierta a ACTIVE y reinicia temporizadores
    const wake = sm.recordActivity(26 * 60_000, "overlay_touch");
    expect(wake).toMatchObject({
      changed: true,
      from: SLEEP_STATES.STANDBY,
      to: SLEEP_STATES.ACTIVE,
      reason: "overlay_touch",
    });
    expect(sm.getSnapshot(26 * 60_000).msUntilDim).toBe(10 * 60_000);
  });

  it("respeta standby forzado desde Home Assistant hasta que llega un despertar", () => {
    const sm = createSleepMachine({ dimAfterMs: 60_000, standbyAfterMs: 120_000, initialNow: 0 });
    const forced = sm.forceStandby(5_000, "ha_nobody_home");
    expect(forced).toMatchObject({ changed: true, to: SLEEP_STATES.STANDBY });

    expect(sm.tick(10_000).changed).toBe(false);
    expect(sm.getSnapshot(10_000).state).toBe(SLEEP_STATES.STANDBY);

    const woken = sm.wake(15_000, "ha_pir");
    expect(woken).toMatchObject({ changed: true, from: SLEEP_STATES.STANDBY, to: SLEEP_STATES.ACTIVE });
  });
});
