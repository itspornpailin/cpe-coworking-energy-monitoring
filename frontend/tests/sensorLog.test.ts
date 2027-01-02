import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SENSOR_KINDS,
  acOnShare,
  countDay,
  describeMessage,
  latestPerSensor,
  mergeNewer,
  overlapStart,
  roomDay,
  withInstalled,
  type SensorMessage,
} from "../src/lib/sensorLog.ts";

const row = (time: string, sensor = "vibration/ac1", payload = '{"vibration":1}'): SensorMessage =>
  [`2026-12-28 ${time}`, sensor, payload];

test("the day follows the room's clock, not the viewer's", () => {
  assert.equal(roomDay(new Date("2026-12-27T16:59:59Z")), "2026-12-27");
  assert.equal(roomDay(new Date("2026-12-27T17:00:00Z")), "2026-12-28");
});

test("messages read like the standalone page", () => {
  assert.equal(describeMessage('{"vibration":0,"pulse_count":9}'), "9 pulses, vibration 0");
  assert.equal(describeMessage('{"pulse_count":1}'), "1 pulse");
  assert.equal(describeMessage('{"vibration":1}'), "vibration 1");
  assert.equal(
    describeMessage('{"temperature_c":25.48,"humidity_percent":64.50,"light_lux":555.00}'),
    "25.48 °C, 64.5 % humidity, 555 lux",
  );
  assert.equal(describeMessage('{"event":"HEARTBEAT"}'), '{"event":"HEARTBEAT"}');
  assert.equal(describeMessage("not json"), "not json");
});

test("each tab covers its own topics", () => {
  const sensors = ["env/desk_01", "vibration/ac1", "vl53l5cx/node_16"];
  const shown = (kind: keyof typeof SENSOR_KINDS) => sensors.filter((name) => name.startsWith(SENSOR_KINDS[kind]));

  assert.deepEqual(shown("all"), sensors);
  assert.deepEqual([shown("env"), shown("ac"), shown("door")], sensors.map((name) => [name]));
});

test("a poll asks again for the last ten minutes, but never before midnight", () => {
  assert.equal(overlapStart([row("12:05:30")]), "11:55:30");
  assert.equal(overlapStart([row("00:04:00")]), "00:00:00");
  assert.equal(overlapStart([]), "00:00:00");
});

test("merging a poll adds new rows and repeats none", () => {
  const old = [row("12:05:00"), row("12:00:00"), row("11:40:00")];
  const fetched = [row("12:06:00"), row("12:05:00"), row("12:00:00")];

  assert.deepEqual(mergeNewer(old, fetched, "11:55:00").map(([time]) => time.slice(11)),
    ["12:06:00", "12:05:00", "12:00:00", "11:40:00"]);
});

test("the latest value comes from today's rows, else from the summary", () => {
  const latest = latestPerSensor(
    [row("09:00:00"), row("08:00:00", "env/desk_10"), row("08:00:00", "env/desk_02")],
    [row("12:00:00"), row("11:00:00")],
  );

  assert.deepEqual(latest.map(([time, sensor]) => `${sensor} ${time.slice(11)}`),
    ["env/desk_02 08:00:00", "env/desk_10 08:00:00", "vibration/ac1 12:00:00"]);
});

test("every installed sensor is listed, even one that never sent", () => {
  const listed = withInstalled([row("12:00:00", "vibration/ac1"), row("12:00:00", "vibration/ac9")]);

  assert.equal(listed.length, 17); // 7 room sensors, 7 ACs, 2 door counters, and the unlisted ac9
  assert.deepEqual(listed.find(([, sensor]) => sensor === "env/desk_07"), ["", "env/desk_07", ""]);
  assert.equal(listed.filter(([, sensor]) => sensor === "vibration/ac1").length, 1);
  assert.equal(listed.find(([, sensor]) => sensor === "vibration/ac1")?.[0], "2026-12-28 12:00:00");
});

test("the AC column counts ON messages in the last ten minutes only", () => {
  const rows = [
    row("12:09:00"),
    row("12:08:00", "vibration/ac2"),
    row("12:05:00", "vibration/ac1", '{"vibration":0}'),
    row("11:50:00"),
  ];
  const now = new Date("2026-12-28T12:10:00+07:00");

  assert.deepEqual(acOnShare(rows, "vibration/ac1", now), { on: 1, total: 2 });
  assert.equal(acOnShare(rows, "env/desk_01", now), null);
});

test("the AC column goes by pulse_count, and by vibration only without it", () => {
  const rows = [
    row("12:09:00", "vibration/ac4", '{"vibration":0,"pulse_count":9}'),
    row("12:08:00", "vibration/ac4", '{"vibration":1,"pulse_count":0}'),
    row("12:07:00", "vibration/ac4", '{"pulse_count":5}'),
    row("12:06:30", "vibration/ac4", '{"vibration":1,"pulse_count":4}'),
    row("12:06:00", "vibration/ac4"),
    row("12:05:00", "vibration/ac4", "not json"),
  ];

  assert.deepEqual(acOnShare(rows, "vibration/ac4", new Date("2026-12-28T12:10:00+07:00")), { on: 3, total: 6 });
});

test("a day's count covers only the sensors shown", () => {
  const counts = [
    { day: "2026-12-28", sensor: "env/desk_01", count: 3 },
    { day: "2026-12-28", sensor: "vibration/ac1", count: 5 },
    { day: "2026-12-27", sensor: "vibration/ac1", count: 7 },
  ];

  assert.equal(countDay(counts, "2026-12-28", (name) => name.startsWith("vibration/")), 5);
  assert.equal(countDay(counts, "2026-12-28", () => true), 8);
});
