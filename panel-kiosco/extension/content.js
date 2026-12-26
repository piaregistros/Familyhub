// Content script MV3 del Panel de Pasillo.
// Carga los módulos puros vía import() dinámico para no necesitar bundler adicional en la Raspberry Pi.

(async () => {
  if (window.top !== window.self) return;
  if (document.getElementById("fh-kiosk-root")) return;

  const [
    { DEFAULT_CONFIG, normalizeConfig },
    { createLongPressController },
    { createSleepMachine, SLEEP_STATES },
    { isHomeUrl, shouldAutoReturn, createPinSession },
  ] = await Promise.all([
    import(chrome.runtime.getURL("lib/config.js")),
    import(chrome.runtime.getURL("lib/long-press.js")),
    import(chrome.runtime.getURL("lib/sleep-machine.js")),
    import(chrome.runtime.getURL("lib/launcher.js")),
  ]);

  function sendMsg(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(resp || { ok: false });
      });
    });
  }

  let config = normalizeConfig(DEFAULT_CONFIG);
  let haStatus = {
    configured: false,
    alarm: { label: "Sin configurar", shortLabel: "Alarma", tone: "muted", armed: false },
    alarmRaw: "unknown",
    entities: {},
  };
  let lastActivityMs = Date.now();
  let activeModal = null; // null | "alarm" | "apps" | "pin"
  let pinCallback = null;
  let pinPromptTitle = "Introduce el PIN";
  let pinBuffer = "";
  let pinError = "";
  let toastTimer = null;

  const cfgResp = await sendMsg({ type: "GET_CONFIG" });
  if (cfgResp?.ok && cfgResp.config) {
    config = normalizeConfig(cfgResp.config);
  }

  let longPress = createLongPressController({ holdMs: config.longPressMs });
  const sleepMachine = createSleepMachine({
    dimAfterMs: config.dimAfterSec * 1000,
    standbyAfterMs: config.standbyAfterSec * 1000,
    initialNow: Date.now(),
  });
  const pinSession = createPinSession({
    pin: config.kioskPin,
    ttlMs: config.pinSessionSec * 1000,
  });

  // Raíz UI
  const root = document.createElement("div");
  root.id = "fh-kiosk-root";
  const dock = document.createElement("div");
  const modalLayer = document.createElement("div");
  const sleepOverlay = document.createElement("div");
  sleepOverlay.className = "fhk-sleep-overlay";
  const toastEl = document.createElement("div");
  toastEl.className = "fhk-toast";
  toastEl.hidden = true;

  root.append(dock, modalLayer, sleepOverlay, toastEl);
  document.body.appendChild(root);

  function showToast(text, durationMs = 2600) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, durationMs);
  }

  function applySleepVisual(state) {
    sleepOverlay.classList.remove("fhk-sleep-overlay--dimmed", "fhk-sleep-overlay--standby");
    if (state === SLEEP_STATES.DIMMED) {
      sleepOverlay.style.opacity = String(config.dimOpacity);
      sleepOverlay.classList.add("fhk-sleep-overlay--dimmed");
    } else if (state === SLEEP_STATES.STANDBY) {
      sleepOverlay.style.opacity = "1";
      sleepOverlay.classList.add("fhk-sleep-overlay--standby");
    } else {
      sleepOverlay.style.opacity = "0";
    }
  }

  function wakeFromActivity(reason = "touch") {
    const now = Date.now();
    lastActivityMs = now;
    const res = sleepMachine.recordActivity(now, reason);
    if (res.changed) {
      applySleepVisual(res.to);
      sendMsg({ type: "SLEEP_EVENT", phase: res.to, reason });
    }
  }

  // Si está dormido o atenuado, el primer toque despierta sin pulsar nada debajo.
  sleepOverlay.addEventListener(
    "pointerdown",
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      wakeFromActivity("overlay_touch");
    },
    { capture: true }
  );

  for (const evt of ["pointerdown", "keydown"]) {
    window.addEventListener(
      evt,
      () => {
        const snap = sleepMachine.getSnapshot(Date.now());
        if (snap.state === SLEEP_STATES.ACTIVE) {
          lastActivityMs = Date.now();
          sleepMachine.recordActivity(lastActivityMs, evt);
        }
      },
      { passive: true }
    );
  }

  // Vinculación de pulsación larga con barra de progreso en botones críticos
  let holdRaf = null;
  let holdButtonEl = null;
  let holdOnTrigger = null;

  function clearHoldVisual() {
    if (holdRaf) cancelAnimationFrame(holdRaf);
    holdRaf = null;
    if (holdButtonEl) {
      holdButtonEl.classList.remove("fhk-btn--holding");
      const bar = holdButtonEl.querySelector(".fhk-progress");
      if (bar) bar.style.width = "0%";
    }
    holdButtonEl = null;
    holdOnTrigger = null;
  }

  function bindLongPress(button, actionId, onTrigger) {
    const bar = document.createElement("span");
    bar.className = "fhk-progress";
    button.appendChild(bar);

    const stop = () => {
      longPress.cancel("released");
      clearHoldVisual();
    };

    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      wakeFromActivity("dock_press");
      const res = longPress.start(actionId, { x: e.clientX, y: e.clientY, now: Date.now() });
      if (res.state !== "holding") return;
      holdButtonEl = button;
      holdOnTrigger = onTrigger;
      button.classList.add("fhk-btn--holding");

      const step = () => {
        const t = longPress.tick(Date.now());
        if (t.state === "holding") {
          bar.style.width = `${Math.round(t.progress * 100)}%`;
          holdRaf = requestAnimationFrame(step);
        } else if (t.state === "triggered") {
          bar.style.width = "100%";
          const cb = holdOnTrigger;
          clearHoldVisual();
          if (cb) cb();
        } else {
          clearHoldVisual();
        }
      };
      holdRaf = requestAnimationFrame(step);
    });

    button.addEventListener("pointermove", (e) => {
      if (longPress.getActiveActionId() !== actionId) return;
      const mv = longPress.move({ x: e.clientX, y: e.clientY });
      if (mv.state === "cancelled") {
        clearHoldVisual();
      }
    });

    button.addEventListener("pointerup", stop);
    button.addEventListener("pointercancel", stop);
    button.addEventListener("pointerleave", stop);
  }

  async function refreshStatus() {
    const resp = await sendMsg({ type: "GET_STATUS" });
    if (resp?.ok && resp.status) {
      haStatus = resp.status;
      renderDock();
      if (activeModal === "alarm") renderModal();
    }
  }

  async function executeQuickAction(action) {
    showToast(`Ejecutando: ${action.label}…`, 1800);
    const resp = await sendMsg({ type: "RUN_QUICK_ACTION", actionId: action.id });
    if (resp?.ok) {
      if (resp.status) haStatus = resp.status;
      renderDock();
      showToast(`✓ ${action.label}`);
    } else {
      showToast(`Error: ${resp?.error || "no se pudo ejecutar"}`, 3500);
    }
  }

  async function executeAlarmMode(mode, code = "") {
    showToast("Enviando orden a Alarmo…", 1800);
    const resp = await sendMsg({ type: "SET_ALARM_MODE", mode, code });
    if (resp?.ok) {
      if (resp.status) haStatus = resp.status;
      activeModal = null;
      renderModal();
      renderDock();
      showToast(`Alarma: ${haStatus.alarm.label}`);
    } else {
      showToast(`Error alarma: ${resp?.error || "revisa conexión HA"}`, 3500);
    }
  }

  function openPinPrompt(title, onSuccess, validateFn = null) {
    pinPromptTitle = title;
    pinBuffer = "";
    pinError = "";
    pinCallback = { onSuccess, validateFn };
    activeModal = "pin";
    renderModal();
  }

  function renderDock() {
    dock.className = `fhk-dock fhk-dock--${config.sidebarPosition}`;
    dock.innerHTML = "";

    // Botón lanzador / volver a Family Hub
    const homeBtn = document.createElement("button");
    homeBtn.type = "button";
    homeBtn.className = "fhk-btn fhk-btn--home";
    homeBtn.title = "Apps de casa";
    homeBtn.textContent = isHomeUrl(window.location.href, config.homeUrl) ? "⌂" : "⌂ Panel";
    homeBtn.addEventListener("click", () => {
      wakeFromActivity("launcher_click");
      if (!isHomeUrl(window.location.href, config.homeUrl)) {
        window.location.href = config.homeUrl;
        return;
      }
      activeModal = activeModal === "apps" ? null : "apps";
      renderModal();
    });
    dock.appendChild(homeBtn);

    // Botón estado de Alarmo
    const alarmBtn = document.createElement("button");
    alarmBtn.type = "button";
    const tone = haStatus.alarm?.tone || "muted";
    alarmBtn.className = `fhk-btn fhk-btn--alarm-${tone}`;
    alarmBtn.innerHTML = `<span class="fhk-dot fhk-dot--${tone}"></span><span>${haStatus.alarm?.shortLabel || "Alarma"}</span>`;
    alarmBtn.addEventListener("click", () => {
      wakeFromActivity("alarm_drawer");
      activeModal = activeModal === "alarm" ? null : "alarm";
      renderModal();
    });
    dock.appendChild(alarmBtn);

    // Acciones rápidas configurables (con pulsación larga de 1.5s)
    for (const action of config.quickActions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fhk-btn";
      const statusState = action.statusEntityId ? haStatus.entities?.[action.statusEntityId]?.state : null;
      const isOpen = statusState === "on" || statusState === "open";
      if (isOpen) btn.classList.add("fhk-btn--open");
      const badge = isOpen ? " · Abierto" : "";
      btn.innerHTML = `<span>${action.label}${badge}</span><span class="fhk-hint">${action.requireLongPress ? "mantén" : ""}</span>`;

      if (action.requireLongPress) {
        bindLongPress(btn, `qa:${action.id}`, () => executeQuickAction(action));
      } else {
        btn.addEventListener("click", () => executeQuickAction(action));
      }
      dock.appendChild(btn);
    }
  }

  function renderModal() {
    modalLayer.innerHTML = "";
    if (!activeModal) return;

    const backdrop = document.createElement("div");
    backdrop.className = "fhk-backdrop";
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        activeModal = null;
        renderModal();
      }
    });

    const sheet = document.createElement("div");
    sheet.className = "fhk-sheet";

    const header = document.createElement("div");
    header.className = "fhk-sheet-header";
    const title = document.createElement("h2");
    title.className = "fhk-sheet-title";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "fhk-close";
    closeBtn.textContent = "✕";
    closeBtn.addEventListener("click", () => {
      activeModal = null;
      renderModal();
    });
    header.append(title, closeBtn);
    sheet.appendChild(header);

    if (activeModal === "alarm") {
      title.textContent = `Alarma — ${haStatus.alarm?.label || "Sin configurar"}`;
      const grid = document.createElement("div");
      grid.className = "fhk-grid";

      const modes = [
        { id: "home", label: "Armar en casa", sub: "Mantén 1,5 s (perímetro)" },
        { id: "night", label: "Armar noche", sub: "Mantén 1,5 s (descanso)" },
        { id: "away", label: "Armar fuera", sub: "Mantén 1,5 s (casa vacía)" },
        { id: "disarm", label: "Desarmar", sub: config.alarmPinRequiredForDisarm ? "Mantén 1,5 s + código" : "Mantén 1,5 s" },
      ];

      for (const m of modes) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "fhk-card-btn";
        card.innerHTML = `<span>${m.label}</span><span class="fhk-card-sub">${m.sub}</span>`;
        bindLongPress(card, `alarm:${m.id}`, () => {
          if (m.id === "disarm" && config.alarmPinRequiredForDisarm) {
            openPinPrompt(
              "Código de Alarmo para desarmar",
              (code) => executeAlarmMode("disarm", code),
              (code) => code.length >= 4
            );
          } else {
            executeAlarmMode(m.id);
          }
        });
        grid.appendChild(card);
      }

      sheet.appendChild(grid);
    } else if (activeModal === "apps") {
      title.textContent = "Aplicaciones de casa";
      const grid = document.createElement("div");
      grid.className = "fhk-grid";

      for (const app of config.apps) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "fhk-card-btn";
        const needsPin = app.requiresPin && pinSession.isPinConfigured() && !pinSession.isUnlocked(Date.now());
        card.innerHTML = `<span>${app.label}</span><span class="fhk-card-sub">${needsPin ? "Protegida con PIN" : "Acceso directo"}</span>`;
        card.addEventListener("click", () => {
          if (needsPin) {
            openPinPrompt(`PIN para abrir ${app.label}`, () => {
              window.location.href = app.url;
            });
          } else {
            window.location.href = app.url;
          }
        });
        grid.appendChild(card);
      }

      const cfgCard = document.createElement("button");
      cfgCard.type = "button";
      cfgCard.className = "fhk-card-btn";
      cfgCard.innerHTML = `<span>Ajustes del panel</span><span class="fhk-card-sub">HA, entidades y reposo</span>`;
      cfgCard.addEventListener("click", () => {
        if (pinSession.isPinConfigured() && !pinSession.isUnlocked(Date.now())) {
          openPinPrompt("PIN para ajustes", () => sendMsg({ type: "OPEN_OPTIONS" }));
        } else {
          sendMsg({ type: "OPEN_OPTIONS" });
        }
      });
      grid.appendChild(cfgCard);

      sheet.appendChild(grid);
    } else if (activeModal === "pin") {
      title.textContent = pinPromptTitle;
      const display = document.createElement("div");
      display.className = "fhk-pin-display";
      display.textContent = "•".repeat(pinBuffer.length) || " ";

      const errEl = document.createElement("div");
      errEl.className = "fhk-pin-error";
      errEl.textContent = pinError;

      const pad = document.createElement("div");
      pad.className = "fhk-pin-pad";

      const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "✓"];
      for (const k of keys) {
        const keyBtn = document.createElement("button");
        keyBtn.type = "button";
        keyBtn.className = `fhk-pin-key ${k === "✓" ? "fhk-pin-key--ok" : ""}`;
        keyBtn.textContent = k;
        keyBtn.addEventListener("click", () => {
          pinError = "";
          if (k === "⌫") {
            pinBuffer = pinBuffer.slice(0, -1);
          } else if (k === "✓") {
            if (pinCallback?.validateFn) {
              if (pinCallback.validateFn(pinBuffer)) {
                const cb = pinCallback.onSuccess;
                const val = pinBuffer;
                activeModal = null;
                renderModal();
                cb(val);
                return;
              }
              pinError = "Introduce al menos 4 dígitos";
              pinBuffer = "";
            } else {
              const check = pinSession.verify(pinBuffer, Date.now());
              if (check.ok) {
                const cb = pinCallback?.onSuccess;
                activeModal = null;
                renderModal();
                if (cb) cb(pinBuffer);
                return;
              }
              pinError = "PIN incorrecto";
              pinBuffer = "";
            }
          } else if (pinBuffer.length < 8) {
            pinBuffer += k;
          }
          renderModal();
        });
        pad.appendChild(keyBtn);
      }

      sheet.append(display, errEl, pad);
    }

    backdrop.appendChild(sheet);
    modalLayer.appendChild(backdrop);
  }

  renderDock();
  refreshStatus();

  // Temporizador de estado HA
  setInterval(refreshStatus, config.pollIntervalSec * 1000);

  // Temporizador de reposo en 2 fases + vuelta automática a /pantalla
  setInterval(() => {
    const now = Date.now();
    const res = sleepMachine.tick(now);
    if (res.changed) {
      applySleepVisual(res.to);
      sendMsg({ type: "SLEEP_EVENT", phase: res.to, reason: res.reason });
    }
    if (
      shouldAutoReturn({
        currentUrl: window.location.href,
        homeUrl: config.homeUrl,
        lastActivityMs,
        now,
        autoReturnMs: config.autoReturnSec * 1000,
      })
    ) {
      window.location.href = config.homeUrl;
    }
  }, 5000);

  // Recarga en caliente si se guardan opciones
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.panelKioscoConfig?.newValue) {
      config = normalizeConfig(changes.panelKioscoConfig.newValue);
      longPress = createLongPressController({ holdMs: config.longPressMs });
      sleepMachine.updateConfig({
        dimAfterMs: config.dimAfterSec * 1000,
        standbyAfterMs: config.standbyAfterSec * 1000,
      });
      pinSession.configure({
        pin: config.kioskPin,
        ttlMs: config.pinSessionSec * 1000,
      });
      renderDock();
      refreshStatus();
    }
  });
})();
