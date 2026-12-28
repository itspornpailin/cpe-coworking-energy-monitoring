import assert from "node:assert/strict";
import { test } from "node:test";

import { ADMIN_TABS, parseTab } from "../src/lib/tabs.ts";

test("a known section in the address opens that section", () => {
  assert.equal(parseTab("#/people"), "people");
  assert.equal(parseTab("#/sensors"), "sensors");
  assert.equal(parseTab("#learn"), "learn");
});

test("an empty or unknown address opens the overview", () => {
  assert.equal(parseTab(""), "overview");
  assert.equal(parseTab("#"), "overview");
  assert.equal(parseTab("#/nonsense"), "overview");
  assert.equal(parseTab("#/people/extra"), "overview");
});

test("the live sensor log is a section only admins see", () => {
  assert.equal(parseTab("#/live"), "live");
  assert.ok(ADMIN_TABS.includes("live"));
});
