import assert from "node:assert/strict";
import { test } from "node:test";

import { PLAN_HEIGHT, PLAN_WIDTH } from "../src/lib/roomGeometry.ts";
import { squareSpot, type Rect } from "../src/lib/squareSpot.ts";

const SIZE = { w: 100, h: 120 };

function touches(a: Rect, b: Rect) {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

test("with nothing in the way the box stays at the label", () => {
  const [x, y] = squareSpot([400, 250], SIZE, []);

  assert.deepEqual([x, y], [400, 250]);
});

test("a label near the edge is pulled so the whole box is inside the drawing", () => {
  const [, , top] = squareSpot([5, 5], SIZE, []);

  assert.deepEqual([top[0], top[1]], [0, 0]);

  const [, , bottom] = squareSpot([PLAN_WIDTH, PLAN_HEIGHT], SIZE, []);

  assert.deepEqual([bottom[2], bottom[3]], [PLAN_WIDTH, PLAN_HEIGHT]);
});

test("the box moves off an obstacle it would cover", () => {
  const sensor: Rect = [380, 230, 420, 290];
  const [, , box] = squareSpot([400, 250], SIZE, [sensor]);

  assert.equal(touches(box, sensor), false);
});

test("the box prefers to stay inside its own zone", () => {
  const [x] = squareSpot([320, 250], SIZE, [], [], (px) => px < 300);

  assert.ok(x < 300);
});

test("the box keeps clear of a box already placed", () => {
  const first: Rect = [350, 190, 450, 310];
  const [, , box] = squareSpot([400, 250], SIZE, [], [first]);

  assert.equal(touches(box, first), false);
});
