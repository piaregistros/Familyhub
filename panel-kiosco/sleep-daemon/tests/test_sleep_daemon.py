import json
import threading
import urllib.error
import urllib.request
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sleep_daemon import (  # noqa: E402
    DisplayController,
    SleepService,
    SleepState,
    SleepStateMachine,
    detect_display_backend,
    make_http_server,
)


def test_two_phase_sleep_transitions():
    clock = [1000.0]
    m = SleepStateMachine(dim_after_sec=600, standby_after_sec=1500, now_fn=lambda: clock[0])

    assert m.state == SleepState.ACTIVE

    clock[0] = 1599.0
    assert m.tick().changed is False
    assert m.state == SleepState.ACTIVE

    clock[0] = 1600.0
    t1 = m.tick()
    assert t1.changed is True
    assert t1.previous == SleepState.ACTIVE
    assert t1.current == SleepState.DIMMED
    assert t1.reason == "inactivity_phase1"

    clock[0] = 2499.0
    assert m.tick().changed is False
    assert m.state == SleepState.DIMMED

    clock[0] = 2500.0
    t2 = m.tick()
    assert t2.changed is True
    assert t2.previous == SleepState.DIMMED
    assert t2.current == SleepState.STANDBY
    assert t2.reason == "inactivity_phase2"

    # Despertar inmediato al tocar
    clock[0] = 2600.0
    tw = m.wake(reason="touch")
    assert tw.changed is True
    assert tw.previous == SleepState.STANDBY
    assert tw.current == SleepState.ACTIVE


def test_force_standby_stays_asleep_until_wake():
    clock = [100.0]
    m = SleepStateMachine(dim_after_sec=60, standby_after_sec=120, now_fn=lambda: clock[0])
    tr = m.force_standby(reason="ha_nobody_home")
    assert tr.changed is True
    assert m.state == SleepState.STANDBY

    clock[0] = 110.0
    assert m.tick().changed is False
    assert m.state == SleepState.STANDBY

    tw = m.wake(reason="ha_pir_hallway")
    assert tw.changed is True
    assert m.state == SleepState.ACTIVE


def test_backend_detection_and_command_generation():
    assert detect_display_backend(lambda cmd: "/usr/bin/wlr-randr" if cmd == "wlr-randr" else None) == "wlr-randr"
    assert detect_display_backend(lambda cmd: "/usr/bin/xset" if cmd == "xset" else None) == "xset"
    assert detect_display_backend(lambda _cmd: None) == "noop"

    executed = []
    ctrl = DisplayController(
        backend="wlr-randr",
        output="HDMI-A-1",
        normal_brightness=90,
        dim_brightness=20,
        runner=lambda cmd: executed.append(list(cmd)) or 0,
        which_fn=lambda cmd: "/usr/bin/ddcutil" if cmd == "ddcutil" else None,
    )

    ctrl.apply(SleepState.DIMMED)
    ctrl.apply(SleepState.STANDBY)
    ctrl.apply(SleepState.ACTIVE)

    assert executed == [
        ["ddcutil", "setvcp", "10", "20"],
        ["wlr-randr", "--output", "HDMI-A-1", "--off"],
        ["wlr-randr", "--output", "HDMI-A-1", "--on"],
        ["ddcutil", "setvcp", "10", "90"],
    ]


def test_http_webhook_auth_and_state_endpoints():
    machine = SleepStateMachine(dim_after_sec=60, standby_after_sec=120)
    controller = DisplayController(backend="noop", which_fn=lambda _c: None)
    service = SleepService(machine, controller)
    server = make_http_server("127.0.0.1", 0, service, token="secreto-local")
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        # /health abierto
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health") as resp:
            assert resp.status == 200
            assert json.loads(resp.read())["ok"] is True

        # /sleep sin token -> 401
        req_unauth = urllib.request.Request(f"http://127.0.0.1:{port}/sleep", method="POST", data=b"{}")
        try:
            urllib.request.urlopen(req_unauth)
            assert False, "Debió devolver 401"
        except urllib.error.HTTPError as err:
            assert err.code == 401

        # /sleep con token -> STANDBY
        req_sleep = urllib.request.Request(
            f"http://127.0.0.1:{port}/sleep",
            method="POST",
            data=json.dumps({"reason": "ha_noche"}).encode("utf-8"),
            headers={"Authorization": "Bearer secreto-local", "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req_sleep) as resp:
            data = json.loads(resp.read())
            assert data["ok"] is True
            assert data["state"] == "STANDBY"
            assert data["changed"] is True

        # /wake con token -> ACTIVE
        req_wake = urllib.request.Request(
            f"http://127.0.0.1:{port}/wake",
            method="POST",
            data=json.dumps({"reason": "pir_pasillo"}).encode("utf-8"),
            headers={"Authorization": "Bearer secreto-local", "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req_wake) as resp:
            data = json.loads(resp.read())
            assert data["ok"] is True
            assert data["state"] == "ACTIVE"
            assert data["changed"] is True
    finally:
        server.shutdown()
        server.server_close()
