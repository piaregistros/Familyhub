// Máquina de estados pura para confirmación por pulsación larga (anti-toques de niños).

export function createLongPressController(options = {}) {
  const holdMs = Math.max(300, Number(options.holdMs) || 1500);
  const moveTolerancePx = Math.max(4, Number(options.moveTolerancePx) || 24);
  const cooldownMs = Math.max(0, Number(options.cooldownMs ?? 1200));

  let active = null; // { actionId, startX, startY, startMs }
  let lastTriggerByAction = new Map();

  function isInCooldown(actionId, now) {
    const last = lastTriggerByAction.get(actionId);
    if (last === undefined) return false;
    return now - last < cooldownMs;
  }

  function start(actionId, { x = 0, y = 0, now = Date.now() } = {}) {
    if (!actionId) {
      return { state: "idle", actionId: null, progress: 0, remainingMs: holdMs };
    }
    if (isInCooldown(actionId, now)) {
      return {
        state: "cooldown",
        actionId,
        progress: 0,
        remainingMs: Math.max(0, cooldownMs - (now - lastTriggerByAction.get(actionId))),
      };
    }
    active = { actionId, startX: x, startY: y, startMs: now };
    return {
      state: "holding",
      actionId,
      progress: 0,
      remainingMs: holdMs,
    };
  }

  function move({ x = 0, y = 0 } = {}) {
    if (!active) {
      return { state: "idle", actionId: null, progress: 0, remainingMs: holdMs };
    }
    const dx = x - active.startX;
    const dy = y - active.startY;
    if (Math.hypot(dx, dy) > moveTolerancePx) {
      const actionId = active.actionId;
      active = null;
      return {
        state: "cancelled",
        reason: "moved",
        actionId,
        progress: 0,
        remainingMs: holdMs,
      };
    }
    return {
      state: "holding",
      actionId: active.actionId,
      progress: null,
      remainingMs: null,
    };
  }

  function tick(now = Date.now()) {
    if (!active) {
      return { state: "idle", actionId: null, progress: 0, remainingMs: holdMs };
    }
    const elapsed = Math.max(0, now - active.startMs);
    const progress = Math.min(1, elapsed / holdMs);
    const remainingMs = Math.max(0, holdMs - elapsed);

    if (elapsed >= holdMs) {
      const actionId = active.actionId;
      active = null;
      lastTriggerByAction.set(actionId, now);
      return {
        state: "triggered",
        actionId,
        progress: 1,
        remainingMs: 0,
      };
    }

    return {
      state: "holding",
      actionId: active.actionId,
      progress,
      remainingMs,
    };
  }

  function cancel(reason = "released") {
    if (!active) {
      return { state: "idle", actionId: null, progress: 0, remainingMs: holdMs };
    }
    const actionId = active.actionId;
    active = null;
    return {
      state: "cancelled",
      reason,
      actionId,
      progress: 0,
      remainingMs: holdMs,
    };
  }

  function getActiveActionId() {
    return active ? active.actionId : null;
  }

  return {
    holdMs,
    moveTolerancePx,
    cooldownMs,
    start,
    move,
    tick,
    cancel,
    getActiveActionId,
  };
}
