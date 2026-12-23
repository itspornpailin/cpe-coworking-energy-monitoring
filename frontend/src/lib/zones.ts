// How a zone looks everywhere (map, legend, sidebar, sensor picker), so people can
// match them by colour.

const DARK_INK = "#17251c";
const LIGHT_INK = "#ffffff";

// The colours an admin can pick. The names are checked by
// backend/internal/http/handler/zone_color.go.
export const PALETTE = {
  red: { fill: "#dc2626", en: "Red", th: "แดง" },
  orange: { fill: "#f97316", en: "Orange", th: "ส้ม" },
  yellow: { fill: "#facc15", en: "Yellow", th: "เหลือง" },
  green: { fill: "#15803d", en: "Green", th: "เขียว" },
  blue: { fill: "#1d4ed8", en: "Blue", th: "น้ำเงิน" },
  indigo: { fill: "#4338ca", en: "Indigo", th: "คราม" },
  violet: { fill: "#7c3aed", en: "Violet", th: "ม่วง" },
  "pastel-red": { fill: "#fca5a5", en: "Pastel red", th: "แดงพาสเทล" },
  "pastel-orange": { fill: "#fdba74", en: "Pastel orange", th: "ส้มพาสเทล" },
  "pastel-yellow": { fill: "#fde68a", en: "Pastel yellow", th: "เหลืองพาสเทล" },
  "pastel-green": { fill: "#bbf7d0", en: "Pastel green", th: "เขียวพาสเทล" },
  "pastel-blue": { fill: "#bfdbfe", en: "Pastel blue", th: "ฟ้าพาสเทล" },
  "pastel-indigo": { fill: "#c7d2fe", en: "Pastel indigo", th: "ครามพาสเทล" },
  "pastel-violet": { fill: "#ddd6fe", en: "Pastel violet", th: "ม่วงพาสเทล" },
} as const;

export type ZoneColorName = keyof typeof PALETTE;

const RAINBOW: ZoneColorName[] = [
  "red", "orange", "yellow", "green", "blue", "indigo", "violet",
];

export const NO_ZONE_COLOR = "#5f6f6a";

const DARK_TEXT_ON = new Set<string>(
  Object.entries(PALETTE)
    .filter(([name]) => name.startsWith("pastel-") || name === "orange" || name === "yellow")
    .map(([, color]) => color.fill),
);

// The text colour that reads on a zone colour.
export function zoneInk(fill: string): string {
  return DARK_TEXT_ON.has(fill) ? DARK_INK : LIGHT_INK;
}

// The CSS variables of one zone colour.
export function zoneStyle(fill: string) {
  return { "--zone": fill, "--zone-ink": zoneInk(fill) };
}

// The colour an admin picked, else a rainbow colour that follows the zone's id rather
// than its place in the list, so adding a zone never changes the colour of the others.
export function zoneColors(
  zones: readonly { areaId: number; color?: string | null }[],
): Map<number, string> {
  return new Map(
    [...zones]
      .sort((a, b) => a.areaId - b.areaId)
      .map((zone, index) => {
        const picked = PALETTE[zone.color as ZoneColorName];

        return [
          zone.areaId,
          (picked ?? PALETTE[RAINBOW[index % RAINBOW.length]]).fill,
        ];
      }),
  );
}
