import assert from "node:assert/strict";
import { test } from "node:test";

import { BUBBLES } from "../src/lib/bubbles.ts";

test("every mood has at least three different lines in both languages", () => {
  for (const moods of Object.values(BUBBLES)) {
    assert.deepEqual(Object.keys(moods).sort(), ["drowsy", "ready", "sleeping", "unknown"]);
    for (const lines of Object.values(moods)) {
      assert.ok(new Set(lines).size >= 3);
    }
  }
  assert.deepEqual(Object.keys(BUBBLES), ["en", "th"]);
});
