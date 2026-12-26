#!/usr/bin/env python3
"""Daemon ligero de reposo de pantalla en 2 fases para el panel del pasillo (Raspberry Pi).

Fase 0 (ACTIVE):  pantalla encendida a brillo normal.
Fase 1 (DIMMED):  atenuación suave (ddcutil si existe, o solo overlay en Chromium).
Fase 2 (STANDBY): apagado real de salida HDMI (wlr-randr / wlopm / xset / vcgencmd) o modo noop.

Expone una API HTTP local para que tanto la extensión Chromium como Home Assistant
(p. ej. sensor PIR del pasillo o nadie en casa) puedan despertar o dormir la pantalla.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from enum import Enum
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import os
import shutil
import subprocess
import threading
import time
from typing import Callable, Sequence

LOG = logging.getLogger("familyhub-sleep")


class SleepState(str, Enum):
    ACTIVE = "ACTIVE"
    DIMMED = "DIMMED"
    STANDBY = "STANDBY"


@dataclass
class Transition:
    changed: bool
    previous: SleepState
    current: SleepState
    reason: str
    at: float


class SleepStateMachine:
    """Máquina de estados pura del reposo en 2 fases."""

    def __init__(
        self,
        dim_after_sec: float = 600.0,
        standby_after_sec: float = 1500.0,
        now_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self.dim_after_sec = max(5.0, float(dim_after_sec))
        self.standby_after_sec = max(self.dim_after_sec + 5.0, float(standby_after_sec))
        self._now = now_fn
        self.state = SleepState.ACTIVE
        self.last_activity = self._now()
        self.last_reason = "init"
        self._forced: SleepState | None = None

    def _transition(self, target: SleepState, reason: str, now: float) -> Transition:
        if self.state == target:
            return Transition(False, self.state, target, reason, now)
        prev = self.state
        self.state = target
        self.last_reason = reason
        return Transition(True, prev, target, reason, now)

    def record_activity(self, reason: str = "activity", now: float | None = None) -> Transition:
        t = self._now() if now is None else now
        self.last_activity = t
        self._forced = None
        return self._transition(SleepState.ACTIVE, reason, t)

    def wake(self, reason: str = "wake", now: float | None = None) -> Transition:
        return self.record_activity(reason=reason, now=now)

    def force_dim(self, reason: str = "force_dim", now: float | None = None) -> Transition:
        t = self._now() if now is None else now
        self._forced = SleepState.DIMMED
        return self._transition(SleepState.DIMMED, reason, t)

    def force_standby(self, reason: str = "force_standby", now: float | None = None) -> Transition:
        t = self._now() if now is None else now
        self._forced = SleepState.STANDBY
        return self._transition(SleepState.STANDBY, reason, t)

    def tick(self, now: float | None = None) -> Transition:
        t = self._now() if now is None else now
        if self._forced == SleepState.STANDBY:
            return Transition(False, self.state, self.state, "forced_standby", t)
        idle = max(0.0, t - self.last_activity)
        if idle >= self.standby_after_sec:
            self._forced = None
            return self._transition(SleepState.STANDBY, "inactivity_phase2", t)
        if self._forced == SleepState.DIMMED:
            return Transition(False, self.state, self.state, "forced_dim", t)
        if idle >= self.dim_after_sec:
            return self._transition(SleepState.DIMMED, "inactivity_phase1", t)
        return Transition(False, self.state, self.state, "active", t)

    def status(self, now: float | None = None) -> dict[str, object]:
        t = self._now() if now is None else now
        idle = max(0.0, t - self.last_activity)
        return {
            "state": self.state.value,
            "idle_sec": round(idle, 1),
            "dim_after_sec": self.dim_after_sec,
            "standby_after_sec": self.standby_after_sec,
            "last_reason": self.last_reason,
        }


def detect_display_backend(which_fn: Callable[[str], str | None] = shutil.which) -> str:
    """Detecta el mejor backend disponible para apagar/encender la pantalla."""
    for candidate in ("wlr-randr", "wlopm", "xset", "vcgencmd"):
        if which_fn(candidate):
            return candidate
    return "noop"


class DisplayController:
    """Traduce estados ACTIVE / DIMMED / STANDBY a comandos reales de pantalla."""

    def __init__(
        self,
        backend: str = "auto",
        output: str = "HDMI-A-1",
        normal_brightness: int = 100,
        dim_brightness: int = 25,
        runner: Callable[[Sequence[str]], int] | None = None,
        which_fn: Callable[[str], str | None] = shutil.which,
    ) -> None:
        self.which_fn = which_fn
        self.backend = detect_display_backend(which_fn) if backend == "auto" else backend
        self.output = output
        self.normal_brightness = max(10, min(100, int(normal_brightness)))
        self.dim_brightness = max(5, min(90, int(dim_brightness)))
        self.has_ddcutil = bool(which_fn("ddcutil"))
        self._runner = runner or self._default_runner

    @staticmethod
    def _default_runner(cmd: Sequence[str]) -> int:
        try:
            res = subprocess.run(cmd, check=False, capture_output=True, text=True, timeout=8)
            if res.returncode != 0:
                LOG.warning("Comando %s devolvió %s: %s", cmd, res.returncode, res.stderr.strip())
            return res.returncode
        except Exception as exc:  # pragma: no cover - protección en runtime
            LOG.warning("Error ejecutando %s: %s", cmd, exc)
            return 1

    def build_commands(self, state: SleepState) -> list[list[str]]:
        cmds: list[list[str]] = []
        if state == SleepState.ACTIVE:
            if self.backend == "wlr-randr":
                cmds.append(["wlr-randr", "--output", self.output, "--on"])
            elif self.backend == "wlopm":
                cmds.append(["wlopm", "--on", self.output])
            elif self.backend == "xset":
                cmds.append(["xset", "dpms", "force", "on"])
            elif self.backend == "vcgencmd":
                cmds.append(["vcgencmd", "display_power", "1"])
            if self.has_ddcutil:
                cmds.append(["ddcutil", "setvcp", "10", str(self.normal_brightness)])
        elif state == SleepState.DIMMED:
            if self.has_ddcutil:
                cmds.append(["ddcutil", "setvcp", "10", str(self.dim_brightness)])
        elif state == SleepState.STANDBY:
            if self.backend == "wlr-randr":
                cmds.append(["wlr-randr", "--output", self.output, "--off"])
            elif self.backend == "wlopm":
                cmds.append(["wlopm", "--off", self.output])
            elif self.backend == "xset":
                cmds.append(["xset", "dpms", "force", "off"])
            elif self.backend == "vcgencmd":
                cmds.append(["vcgencmd", "display_power", "0"])
        return cmds

    def apply(self, state: SleepState) -> list[list[str]]:
        cmds = self.build_commands(state)
        for cmd in cmds:
            self._runner(cmd)
        return cmds


class SleepService:
    """Coordina la máquina de estados (thread-safe) y el controlador de pantalla."""

    def __init__(self, machine: SleepStateMachine, controller: DisplayController) -> None:
        self.machine = machine
        self.controller = controller
        self._lock = threading.Lock()

    def handle_action(self, action: str, reason: str = "api") -> dict[str, object]:
        with self._lock:
            if action == "wake":
                tr = self.machine.wake(reason=reason)
            elif action == "activity":
                tr = self.machine.record_activity(reason=reason)
            elif action == "dim":
                tr = self.machine.force_dim(reason=reason)
            elif action == "sleep":
                tr = self.machine.force_standby(reason=reason)
            elif action == "tick":
                tr = self.machine.tick()
            else:
                raise ValueError(f"Acción no soportada: {action}")

            applied_cmds: list[list[str]] = []
            if tr.changed:
                applied_cmds = self.controller.apply(tr.current)

            data = self.machine.status()
            data["backend"] = self.controller.backend
            data["changed"] = tr.changed
            data["commands"] = applied_cmds
            return data

    def get_status(self) -> dict[str, object]:
        with self._lock:
            data = self.machine.status()
            data["backend"] = self.controller.backend
            return data


def _is_authorized(auth_header: str | None, expected_token: str) -> bool:
    if not expected_token:
        return True
    if not auth_header or not auth_header.startswith("Bearer "):
        return False
    provided = auth_header[len("Bearer ") :].strip()
    return hmac.compare_digest(provided, expected_token)


def make_http_server(
    host: str,
    port: int,
    service: SleepService,
    token: str = "",
) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: object) -> None:  # noqa: D401
            LOG.debug("HTTP %s - " + fmt, self.address_string(), *args)

        def _send_json(self, status_code: int, payload: dict[str, object]) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status_code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/health":
                self._send_json(200, {"ok": True})
                return
            if self.path == "/status":
                if not _is_authorized(self.headers.get("Authorization"), token):
                    self._send_json(401, {"ok": False, "error": "unauthorized"})
                    return
                self._send_json(200, {"ok": True, **service.get_status()})
                return
            self._send_json(404, {"ok": False, "error": "not_found"})

        def do_POST(self) -> None:  # noqa: N802
            if not _is_authorized(self.headers.get("Authorization"), token):
                self._send_json(401, {"ok": False, "error": "unauthorized"})
                return

            route_map = {
                "/wake": "wake",
                "/activity": "activity",
                "/dim": "dim",
                "/sleep": "sleep",
            }
            action = route_map.get(self.path)
            if not action:
                self._send_json(404, {"ok": False, "error": "not_found"})
                return

            length = int(self.headers.get("Content-Length") or 0)
            reason = f"http:{action}"
            if 0 < length <= 4096:
                try:
                    body = json.loads(self.rfile.read(length).decode("utf-8"))
                    if isinstance(body, dict) and isinstance(body.get("reason"), str):
                        reason = body["reason"][:64]
                except Exception:
                    pass

            result = service.handle_action(action, reason=reason)
            self._send_json(200, {"ok": True, **result})

    return ThreadingHTTPServer((host, port), Handler)


def _touch_watcher(device_path: str, service: SleepService, stop_event: threading.Event) -> None:
    """Escucha eventos crudos de /dev/input/eventX para despertar al tocar incluso con HDMI apagado."""
    try:
        with open(device_path, "rb", buffering=0) as dev:
            while not stop_event.is_set():
                chunk = dev.read(24)
                if chunk:
                    service.handle_action("wake", reason="touch_evdev")
    except Exception as exc:  # pragma: no cover - depende de hardware real
        LOG.warning("No se pudo abrir el dispositivo táctil %s: %s", device_path, exc)


def main() -> None:
    parser = argparse.ArgumentParser(description="Daemon de reposo en 2 fases para Family Hub")
    parser.add_argument("--host", default=os.getenv("SLEEP_DAEMON_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.getenv("SLEEP_DAEMON_PORT", "8765")))
    parser.add_argument("--dim-after", type=float, default=float(os.getenv("SLEEP_DIM_AFTER_SEC", "600")))
    parser.add_argument("--standby-after", type=float, default=float(os.getenv("SLEEP_STANDBY_AFTER_SEC", "1500")))
    parser.add_argument("--backend", default=os.getenv("SLEEP_DISPLAY_BACKEND", "auto"))
    parser.add_argument("--output", default=os.getenv("SLEEP_DISPLAY_OUTPUT", "HDMI-A-1"))
    parser.add_argument("--touch-device", default=os.getenv("SLEEP_DAEMON_TOUCH_DEVICE", ""))
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    token = os.getenv("SLEEP_DAEMON_TOKEN", "").strip()
    machine = SleepStateMachine(dim_after_sec=args.dim_after, standby_after_sec=args.standby_after)
    controller = DisplayController(backend=args.backend, output=args.output)
    service = SleepService(machine, controller)
    server = make_http_server(args.host, args.port, service, token=token)

    stop_event = threading.Event()

    def ticker() -> None:
        while not stop_event.wait(5.0):
            service.handle_action("tick")

    threading.Thread(target=ticker, daemon=True).start()

    if args.touch_device:
        threading.Thread(
            target=_touch_watcher,
            args=(args.touch_device, service, stop_event),
            daemon=True,
        ).start()

    LOG.info(
        "Escuchando en http://%s:%d (backend=%s, dim=%ss, standby=%ss)",
        args.host,
        args.port,
        controller.backend,
        args.dim_after,
        args.standby_after,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop_event.set()
        server.server_close()


if __name__ == "__main__":
    main()
