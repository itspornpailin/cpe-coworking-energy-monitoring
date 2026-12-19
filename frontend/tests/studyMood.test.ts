import assert from "node:assert/strict";
import { test } from "node:test";

import { studyMood } from "../src/lib/studyMood.ts";

test("no recent reading gives the unknown mood", () => {
  assert.equal(studyMood(null, 500), "unknown");
  assert.equal(studyMood(300, 0), "unknown");
});

test("the bands are shares of the zone minimum", () => {
  assert.equal(studyMood(99, 500), "sleeping");
  assert.equal(studyMood(100, 500), "drowsy");
  assert.equal(studyMood(249, 500), "drowsy");
  assert.equal(studyMood(250, 500), "ready");
});

test("a bright room is still ready, never a separate mood", () => {
  assert.equal(studyMood(900, 500), "ready");
});

test("changing the zone minimum moves the bands", () => {
  assert.equal(studyMood(150, 300), "ready");
  assert.equal(studyMood(250, 1000), "drowsy");
  assert.equal(studyMood(150, 1000), "sleeping");
});
