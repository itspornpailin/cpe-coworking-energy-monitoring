import assert from "node:assert/strict";
import { test } from "node:test";

import { PLAN_HEIGHT, PLAN_WIDTH } from "../src/lib/roomGeometry.ts";
import { bubbleSpot, squareSpot, type Rect } from "../src/lib/squareSpot.ts";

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

test("the speech bubble hangs beside the box, level with the capybara", () => {
  const box = [400, 200, 500, 320] as const;
  const [side, rect] = bubbleSpot(box, []);

  assert.equal(side, "right");
  assert.ok((rect[1] + rect[3]) / 2 < (box[1] + box[3]) / 2);
  // Something on the right moves it left; both sides taken moves it above.
  assert.equal(bubbleSpot(box, [[520, 220, 540, 240]])[0], "left");
  assert.equal(bubbleSpot(box, [[520, 150, 540, 340], [360, 150, 380, 340]])[0], "above");
});

test("a box at the top of the map puts its bubble elsewhere", () => {
  assert.notEqual(bubbleSpot([400, 0, 500, 120], [])[0], "above");
});

test("a zone box moves so that its speech bubble hides nothing", () => {
  const size = { w: 100, h: 160 };
  // A sensor above the label and one below it: the box fits between, its bubble must go elsewhere.
  const sensors = [
    [330, 20, 540, 110],
    [330, 390, 540, 480],
    [280, 150, 370, 350],
  ] as const;
  const bubble = (box: Parameters<typeof bubbleSpot>[0]) => bubbleSpot(box, sensors);
  const [, , rect] = squareSpot([435, 250], size, sensors, [], undefined, (box) => bubble(box)[2]);

  assert.equal(bubble(rect)[2], 0);
});
