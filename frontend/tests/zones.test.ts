import assert from "node:assert/strict";
import { test } from "node:test";

import { PALETTE, zoneColors, zoneInk } from "../src/lib/zones.ts";

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("every palette colour has readable text on it", () => {
  assert.equal(Object.keys(PALETTE).length, 14);

  for (const [name, { fill }] of Object.entries(PALETTE)) {
    const [high, low] = [luminance(fill), luminance(zoneInk(fill))].sort((a, b) => b - a);
    assert.ok((high + 0.05) / (low + 0.05) >= 4.5, name);
  }
});

test("zones start on the rainbow by id, and a picked colour wins", () => {
  const colors = zoneColors([
    { areaId: 9, color: null },
    { areaId: 2 },
    { areaId: 5, color: "pastel-blue" },
  ]);

  assert.equal(colors.get(2), PALETTE.red.fill);
  assert.equal(colors.get(5), PALETTE["pastel-blue"].fill);
  assert.equal(colors.get(9), PALETTE.yellow.fill);
});
