import { PLAN_HEIGHT, PLAN_WIDTH } from "./roomGeometry.ts";

// Everything here is in drawing units (the 870 x 496 plan). A rectangle is
// [left, top, right, bottom].
export type Rect = readonly [number, number, number, number];

type Spot = readonly [number, number];

const STEP = 15;
const REACH = 30;

// Leaving the zone entirely costs as much as moving this far (drawing units).
const OUTSIDE_COST = 400;

const SAMPLES = [-0.4, 0, 0.4] as const;

function overlaps(a: Rect, b: Rect): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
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

  for (let i = -REACH; i <= REACH; i += 1) {
    for (let j = -REACH; j <= REACH; j += 1) {
      const x = clamp(label[0] + i * STEP, halfW, PLAN_WIDTH - halfW);
      const y = clamp(label[1] + j * STEP, halfH, PLAN_HEIGHT - halfH);

      const box = rectAt(x, y);

      const blocked =
        obstacles.filter((other) => overlaps(box, other)).length +
        placed.filter((other) => overlaps(box, other)).length;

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

      const score =
        blocked * 1e6 +
        (outside / (SAMPLES.length * SAMPLES.length)) * OUTSIDE_COST +
        Math.hypot(x - label[0], y - label[1]);

      if (score < bestScore) {
        bestScore = score;
        best = [x, y];
      }
    }
  }

  return [best[0], best[1], rectAt(best[0], best[1])];
}
