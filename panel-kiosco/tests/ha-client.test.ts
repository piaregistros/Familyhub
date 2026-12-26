import { describe, expect, it, vi } from "vitest";
import { createHaClient, formatAlarmState } from "../extension/lib/ha-client.js";

function mockJsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: {
      get: (name: string) => (name.toLowerCase() === "content-type" ? "application/json" : null),
    },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe("cliente Home Assistant / Alarmo", () => {
  it("traduce estados de Alarmo al español con su tono visual", () => {
    expect(formatAlarmState("disarmed")).toMatchObject({ label: "Desarmada", tone: "ok", armed: false });
    expect(formatAlarmState("armed_home")).toMatchObject({ label: "Armada en casa", tone: "warn", armed: true });
    expect(formatAlarmState("armed_night")).toMatchObject({ label: "Armada noche", tone: "warn", armed: true });
    expect(formatAlarmState("triggered")).toMatchObject({ tone: "danger", armed: true });
    expect(formatAlarmState("desconocido")).toMatchObject({ tone: "muted" });
  });

  it("pulsa switch.puerta_calle_trigger con secuencia on -> espera -> off", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fetchMock = vi.fn(async (url: string, init?: { body?: string }) => {
      calls.push({ url, body: String(init?.body || "") });
      return mockJsonResponse([]);
    });
    const delays: number[] = [];
    const client = createHaClient({
      haUrl: "http://homeassistant.local:8123",
      haToken: "tok-test",
      fetchImpl: fetchMock,
      delayImpl: async (ms: number) => {
        delays.push(ms);
      },
    });

    await client.pulseSwitch("switch.puerta_calle_trigger", 750);

    expect(delays).toEqual([750]);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("http://homeassistant.local:8123/api/services/switch/turn_on");
    expect(JSON.parse(calls[0].body)).toEqual({ entity_id: "switch.puerta_calle_trigger" });
    expect(calls[1].url).toBe("http://homeassistant.local:8123/api/services/switch/turn_off");
    expect(JSON.parse(calls[1].body)).toEqual({ entity_id: "switch.puerta_calle_trigger" });
  });

  it("arma y desarma Alarmo enviando el código solo cuando se proporciona", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fetchMock = vi.fn(async (url: string, init?: { body?: string }) => {
      calls.push({ url, body: String(init?.body || "") });
      return mockJsonResponse([]);
    });
    const client = createHaClient({
      haUrl: "http://homeassistant.local:8123",
      haToken: "tok-test",
      fetchImpl: fetchMock,
    });

    await client.setAlarmMode("alarm_control_panel.alarmo", "night");
    await client.setAlarmMode("alarm_control_panel.alarmo", "disarm", "1234");

    expect(calls[0].url).toContain("/api/services/alarm_control_panel/alarm_arm_night");
    expect(JSON.parse(calls[0].body)).toEqual({ entity_id: "alarm_control_panel.alarmo" });
    expect(calls[1].url).toContain("/api/services/alarm_control_panel/alarm_disarm");
    expect(JSON.parse(calls[1].body)).toEqual({ entity_id: "alarm_control_panel.alarmo", code: "1234" });
  });
});
