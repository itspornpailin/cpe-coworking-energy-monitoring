import assert from "node:assert/strict";
import { test } from "node:test";

import { updatedLabel } from "../src/lib/updatedLabel.ts";

const now = new Date(2026, 11, 23, 16, 0);

test("today shows the time only, an older day adds the date", () => {
  assert.equal(updatedLabel(new Date(2026, 11, 23, 15, 15).toISOString(), "en", now), "Updated 15:15");
  assert.equal(updatedLabel(new Date(2026, 11, 23, 15, 15).toISOString(), "th", now), "อัปเดต 15:15 น.");
  assert.match(updatedLabel(new Date(2026, 11, 22, 15, 15).toISOString(), "en", now)!, /^Updated 22 Dec,? 15:15$/);
});

test("a sensor never heard from has no label", () => {
  assert.equal(updatedLabel(undefined, "en", now), null);
});
