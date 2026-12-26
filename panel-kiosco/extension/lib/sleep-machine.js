// Máquina de estados pura para el reposo de pantalla en 2 fases.
// Fase 0: ACTIVE  -> pantalla normal.
// Fase 1: DIMMED  -> atenuación suave tras dimAfterMs sin actividad (despertar inmediato).
// Fase 2: STANDBY -> apagado de pantalla / overlay negro tras standbyAfterMs o señal de HA.

export const SLEEP_STATES = Object.freeze({
  ACTIVE: "ACTIVE",
  DIMMED: "DIMMED",
  STANDBY: "STANDBY",
});

export function createSleepMachine(options = {}) {
  let dimAfterMs = Math.max(5000, Number(options.dimAfterMs) || 600_000);
  let standbyAfterMs = Math.max(dimAfterMs + 5000, Number(options.standbyAfterMs) || 1_500_000);
  let state = SLEEP_STATES.ACTIVE;
  let lastActivityMs = Number.isFinite(options.initialNow) ? options.initialNow : Date.now();
  let lastTransitionReason = "init";
  let forcedState = null;

  function transition(nextState, reason, now) {
    if (state === nextState) {
      return { changed: false, from: state, to: state, reason, at: now };
    }
    const from = state;
    state = nextState;
    lastTransitionReason = reason;
    return { changed: true, from, to: nextState, reason, at: now };
  }

  function updateConfig({ dimAfterMs: nextDim, standbyAfterMs: nextStandby } = {}) {
    if (nextDim !== undefined) {
      dimAfterMs = Math.max(5000, Number(nextDim) || dimAfterMs);
    }
    if (nextStandby !== undefined) {
      standbyAfterMs = Math.max(dimAfterMs + 5000, Number(nextStandby) || standbyAfterMs);
    } else if (standbyAfterMs <= dimAfterMs) {
      standbyAfterMs = dimAfterMs + 5000;
    }
  }

  function recordActivity(now = Date.now(), reason = "touch") {
    lastActivityMs = now;
    forcedState = null;
    return transition(SLEEP_STATES.ACTIVE, reason, now);
  }

  function wake(now = Date.now(), reason = "wake") {
    return recordActivity(now, reason);
  }

  function forceDim(now = Date.now(), reason = "ha_dim") {
    forcedState = SLEEP_STATES.DIMMED;
    return transition(SLEEP_STATES.DIMMED, reason, now);
  }

  function forceStandby(now = Date.now(), reason = "ha_standby") {
    forcedState = SLEEP_STATES.STANDBY;
    return transition(SLEEP_STATES.STANDBY, reason, now);
  }

  function tick(now = Date.now()) {
    if (forcedState === SLEEP_STATES.STANDBY) {
      return { changed: false, from: state, to: state, reason: "forced_standby", at: now };
    }
    const idleMs = Math.max(0, now - lastActivityMs);
    if (idleMs >= standbyAfterMs) {
      forcedState = null;
      return transition(SLEEP_STATES.STANDBY, "inactivity_phase2", now);
    }
    if (forcedState === SLEEP_STATES.DIMMED) {
      return { changed: false, from: state, to: state, reason: "forced_dim", at: now };
    }
    if (idleMs >= dimAfterMs) {
      return transition(SLEEP_STATES.DIMMED, "inactivity_phase1", now);
    }
    return { changed: false, from: state, to: state, reason: "active", at: now };
  }

  function getSnapshot(now = Date.now()) {
    const idleMs = Math.max(0, now - lastActivityMs);
    return {
      state,
      idleMs,
      lastActivityMs,
      lastTransitionReason,
      dimAfterMs,
      standbyAfterMs,
      msUntilDim: state === SLEEP_STATES.ACTIVE ? Math.max(0, dimAfterMs - idleMs) : 0,
      msUntilStandby: state !== SLEEP_STATES.STANDBY ? Math.max(0, standbyAfterMs - idleMs) : 0,
    };
  }

  return {
    tick,
    recordActivity,
    wake,
    forceDim,
    forceStandby,
    updateConfig,
    getSnapshot,
  };
}
