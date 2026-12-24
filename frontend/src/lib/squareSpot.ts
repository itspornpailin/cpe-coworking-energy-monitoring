import { PLAN_HEIGHT, PLAN_WIDTH } from "./roomGeometry.ts";

// Everything here is in drawing units (the 870 x 496 plan). A rectangle is
// [left, top, right, bottom].
export type Rect = readonly [number, number, number, number];

type Spot = readonly [number, number];

const STEP = 8;
const REACH = 56;

// Every step from the label, nearest first: a good spot is then found early, and most of the
// rest are ruled out by their distance alone.
const OFFSETS = Array.from({ length: (2 * REACH + 1) ** 2 }, (_, n) => [
  (Math.floor(n / (2 * REACH + 1)) - REACH) * STEP,
  ((n % (2 * REACH + 1)) - REACH) * STEP,
]).sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));

// Leaving the zone entirely costs as much as moving this far (drawing units).
const OUTSIDE_COST = 400;

const SAMPLES = [-0.4, 0, 0.4] as const;

function overlaps(a: Rect, b: Rect): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

// How much of `rect` lies on the taken rectangles. Off the drawing counts four times over.
export function coveredArea(rect: Rect, taken: readonly Rect[]): number {
  const [left, top, right, bottom] = rect;
  const inside =
    Math.max(0, Math.min(right, PLAN_WIDTH) - Math.max(left, 0)) *
    Math.max(0, Math.min(bottom, PLAN_HEIGHT) - Math.max(top, 0));
  const outside = (right - left) * (bottom - top) - inside;
  // A box flush with the edge can stick out by a rounding error, which covers nothing.
  let sum = outside > 0.001 ? outside * 4 : 0;

  // A plain loop: placing the zone boxes calls this a great many times.
  for (const other of taken) {
    const w = Math.min(right, other[2]) - Math.max(left, other[0]);

    if (w > 0) {
      const h = Math.min(bottom, other[3]) - Math.max(top, other[1]);

      if (h > 0) {
        sum += w * h;
      }
    }
  }

  return sum;
}

export type LabelSide = "below" | "above" | "right" | "left";

// Where a marker's text goes. Sizes are tried biggest first, each on every side in turn: the
// first spot that covers nothing wins, otherwise the one that covers least. `reach` is how far
// the marker itself extends sideways and up or down.
export function labelSpot(
  [x, y]: Spot,
  reach: Spot,
  sizes: readonly { w: number; h: number }[],
  sides: readonly LabelSide[],
  taken: readonly Rect[],
): { size: number; rect: Rect } {
  let best: { size: number; rect: Rect } = { size: 0, rect: [x, y, x, y] };
  let least = Infinity;

  for (const [size, { w, h }] of sizes.entries()) {
    for (const side of sides) {
      const left = side === "right" ? x + reach[0] : side === "left" ? x - reach[0] - w : x - w / 2;
      const top = side === "below" ? y + reach[1] : side === "above" ? y - reach[1] - h : y - h / 2;
      const rect: Rect = [left, top, left + w, top + h];
      const covered = coveredArea(rect, taken);

      if (covered < least) {
        best = { size, rect };
        least = covered;
      }

      if (covered === 0) {
        return best;
      }
    }
  }

  return best;
}

// Where to put a zone box of `size` so that it stays inside the drawing and covers nothing:
// the spot closest to the zone's label whose box touches no obstacle (sensor dots and their
// numbers, air conditioners) and no box already placed. If every spot is blocked (a very
// small map), the least blocked one wins.
export function squareSpot(
  label: Spot,
  size: { w: number; h: number },
  obstacles: readonly Rect[],
  placed: readonly Rect[] = [],
  // True for points that belong to the box's own zone; the box prefers to stay inside it.
  belongs?: (x: number, y: number) => boolean,
  // How many things something hanging off the box (its speech bubble) would hide.
  alsoHides?: (box: Rect) => number,
): readonly [number, number, Rect] {
  const halfW = size.w / 2;
  const halfH = size.h / 2;

  const clamp = (value: number, low: number, high: number) =>
    Math.min(Math.max(value, low), Math.max(low, high));

  const rectAt = (x: number, y: number): Rect => [
    x - halfW,
    y - halfH,
    x + halfW,
    y + halfH,
  ];

  let best: Spot = [
    clamp(label[0], halfW, PLAN_WIDTH - halfW),
    clamp(label[1], halfH, PLAN_HEIGHT - halfH),
  ];
  let bestScore = Infinity;

  for (const [dx, dy] of OFFSETS) {
    const x = clamp(label[0] + dx, halfW, PLAN_WIDTH - halfW);
    const y = clamp(label[1] + dy, halfH, PLAN_HEIGHT - halfH);

    const distance = Math.hypot(x - label[0], y - label[1]);

    // Every other part of the score only adds to this.
    if (distance >= bestScore) {
      continue;
    }

    const box = rectAt(x, y);

    const blocked = coveredArea(box, obstacles) + coveredArea(box, placed);

    const hidden = (blocked > 0 ? 1e6 + blocked * 10 : 0) + distance;

    // Skip the dearer questions when this spot has already lost.
    if (hidden >= bestScore) {
      continue;
    }

    let outside = 0;

    if (belongs) {
      for (const fx of SAMPLES) {
        for (const fy of SAMPLES) {
          if (!belongs(x + fx * size.w, y + fy * size.h)) {
            outside += 1;
          }
        }
      }
    }

    let score =
      hidden + (outside / (SAMPLES.length * SAMPLES.length)) * OUTSIDE_COST;

    // Worth working out only for a spot that could still win.
    if (alsoHides && score < bestScore) {
      // Less than covering something with the box itself: a bubble can be left out.
      score += alsoHides(box) * 1e5;
    }

    if (score < bestScore) {
      bestScore = score;
      best = [x, y];
    }
  }

  return [best[0], best[1], rectAt(best[0], best[1])];
}

// The part after the side is a second CSS class: where the tail sits on the bubble, or
// which way a bubble above the box is slid.
export type BubbleSide =
  | "above" | "right" | "left"
  | "right is-low" | "right is-high" | "left is-low" | "left is-high"
  | "above is-start" | "above is-end";

// How far down a zone box the capybara's face is. Tails point there.
const FACE = 0.31;

// Which side of a zone box its speech bubble should hang on: the first side that stays on
// the drawing and hides the fewest things. The bubble's size, with its gap, follows the box's width.
export function bubbleSpot(
  box: Rect,
  taken: readonly Rect[],
): readonly [BubbleSide, Rect, number] {
  const [left, top, right, bottom] = box;
  const width = (right - left) * 1.4;
  const gap = (right - left) * 0.12;
  // Tall enough for three lines of text.
  const height = (right - left) * 0.56;
  // Beside the box, with the tail this far down the bubble and level with the face.
  const beside = (tail: number) => top + (bottom - top) * FACE - height * tail;
  const rightOf = (y: number): Rect => [right, y, right + gap + width, y + height];
  const leftOf = (y: number): Rect => [left - gap - width, y, left, y + height];

  // Above, with the bubble's middle this far across the box.
  const over = (share: number): Rect => {
    const start = left + (right - left) * share - width / 2;

    return [start, top - gap - height, start + width, top];
  };

  // No side below the box: a tail there would point away from the capybara.
  const sides: [BubbleSide, Rect][] = [
    ["right", rightOf(beside(0.5))],
    ["left", leftOf(beside(0.5))],
    ["right is-low", rightOf(beside(0.3))],
    ["left is-low", leftOf(beside(0.3))],
    ["right is-high", rightOf(beside(0.7))],
    ["left is-high", leftOf(beside(0.7))],
    ["above", over(0.5)],
    ["above is-start", over(0.15)],
    ["above is-end", over(0.85)],
  ];

  const cost = ([, rect]: [BubbleSide, Rect]) =>
    taken.filter((other) => overlaps(rect, other)).length +
    (rect[0] < 0 || rect[1] < 0 || rect[2] > PLAN_WIDTH || rect[3] > PLAN_HEIGHT ? 100 : 0);

  const [side, rect] = sides.reduce((best, next) => (cost(next) < cost(best) ? next : best));

  return [side, rect, cost([side, rect])];
}
