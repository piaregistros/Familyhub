// Lógica pura del lanzador de apps, sesión de PIN anti-toques y vuelta automática a /pantalla.

export function isHomeUrl(currentUrl, homeUrl) {
  try {
    const cur = new URL(currentUrl);
    const home = new URL(homeUrl);
    const curPath = cur.pathname.replace(/\/+$/, "") || "/";
    const homePath = home.pathname.replace(/\/+$/, "") || "/";
    return cur.origin === home.origin && curPath === homePath;
  } catch {
    return false;
  }
}

export function shouldAutoReturn({ currentUrl, homeUrl, lastActivityMs, now = Date.now(), autoReturnMs = 180_000 }) {
  if (!currentUrl || !homeUrl) return false;
  if (isHomeUrl(currentUrl, homeUrl)) return false;
  const idleMs = Math.max(0, now - lastActivityMs);
  return idleMs >= Math.max(10_000, Number(autoReturnMs) || 180_000);
}

export function createPinSession({ pin = "", ttlMs = 180_000 } = {}) {
  let expectedPin = typeof pin === "string" ? pin.trim() : "";
  let sessionTtlMs = Math.max(10_000, Number(ttlMs) || 180_000);
  let unlockedUntil = 0;

  function isPinConfigured() {
    return expectedPin.length > 0;
  }

  function isUnlocked(now = Date.now()) {
    if (!isPinConfigured()) return true;
    return now < unlockedUntil;
  }

  function verify(attempt, now = Date.now()) {
    if (!isPinConfigured()) {
      return { ok: true, unlockedUntil: Infinity };
    }
    const candidate = typeof attempt === "string" ? attempt.trim() : "";
    if (candidate.length === expectedPin.length && candidate === expectedPin) {
      unlockedUntil = now + sessionTtlMs;
      return { ok: true, unlockedUntil };
    }
    return { ok: false, unlockedUntil: 0 };
  }

  function lock() {
    unlockedUntil = 0;
  }

  function configure({ pin: nextPin, ttlMs: nextTtl } = {}) {
    if (nextPin !== undefined) {
      expectedPin = typeof nextPin === "string" ? nextPin.trim() : "";
      unlockedUntil = 0;
    }
    if (nextTtl !== undefined) {
      sessionTtlMs = Math.max(10_000, Number(nextTtl) || sessionTtlMs);
    }
  }

  return {
    isPinConfigured,
    isUnlocked,
    verify,
    lock,
    configure,
  };
}
