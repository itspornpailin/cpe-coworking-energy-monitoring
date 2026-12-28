import assert from "node:assert/strict";
import { test } from "node:test";

import { receivedLabel, timeLines, updatedLabel } from "../src/lib/updatedLabel.ts";

const now = new Date(2026, 11, 23, 16, 0);

test("today shows the time only, an older day adds the date", () => {
  assert.equal(updatedLabel(new Date(2026, 11, 23, 15, 15).toISOString(), "en", now), "Updated 15:15");
  assert.equal(updatedLabel(new Date(2026, 11, 23, 15, 15).toISOString(), "th", now), "อัปเดตเมื่อ 15:15 น.");
  assert.match(updatedLabel(new Date(2026, 11, 22, 15, 15).toISOString(), "en", now)!, /^Updated 22 Dec,? 15:15$/);
});

test("a sensor never heard from has no label", () => {
  assert.equal(updatedLabel(undefined, "en", now), null);
});

test("the received label uses its own word in both languages", () => {
  const at = new Date(2026, 11, 23, 10, 27).toISOString();

  assert.equal(receivedLabel(at, "en", now), "Received 10:27");
  assert.equal(receivedLabel(at, "th", now), "ได้รับข้อมูลเมื่อ 10:27 น.");
  assert.equal(receivedLabel(undefined, "en", now), null);
});

test("a sensor's time lines are the updated then the received one, or none", () => {
  const times = {
    updated: new Date(2026, 11, 23, 10, 25).toISOString(),
    received: new Date(2026, 11, 23, 10, 27).toISOString(),
  };

  assert.deepEqual(timeLines(times, "en", now), ["Updated 10:25", "Received 10:27"]);
  assert.deepEqual(timeLines({ ...times, updated: null }, "en", now), ["Received 10:27"]); // AC not decided yet
  assert.deepEqual(timeLines(undefined, "en", now), []);
});
