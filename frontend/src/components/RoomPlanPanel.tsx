import {
  useEffect,
  useRef,
  useState,
} from "react";

import type {
  CSSProperties,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
} from "react";

import type {
  Language,
} from "../i18n/translations";

import {
  PLAN_HEIGHT,
  PLAN_WIDTH,
  ROOM_OUTLINE,
  toPointsAttribute,
} from "../lib/roomGeometry";

import type {
  Point,
} from "../lib/roomGeometry";

import {
  labelLayout,
  zoneBorders,
  zonePaths,
} from "../lib/roomDistance";

import {
  NO_ZONE_COLOR,
  zoneColors,
  zoneInk,
  zoneStyle,
} from "../lib/zones";

import type {
  AcUnitStatus,
  EnvironmentNode,
  EnvironmentZone,
} from "../types/environment";

import type { Occupancy } from "../types/occupancy";
import { translations } from "../i18n/translations";
import { bubbleSpot, squareSpot, type BubbleSide, type Rect } from "../lib/squareSpot";
import { useSize } from "../lib/useSize";
import { FULLSCREEN_COPY } from "../lib/fullscreenCopy";
import { ZoneSquare } from "./ZoneSquare";
import { updatedLabel } from "../lib/updatedLabel";

import {
  LUX_SCALE,
  TEMPERATURE_SCALE,
  gradientCss,
  renderHeatmapCached,
} from "../lib/heatmap";

import { DEFAULT_MIN_LUX } from "../lib/luxMeter";

import { EditableName } from "./EditableName";

// What the map shows: a smooth brightness or temperature field. Zone borders are
// drawn on both.
type Layer =
  | "lux"
  | "temperature";

const UNITS: Record<Layer, string> = {
  lux: "lx",
  temperature: "°C",
};

// Admin editing of sensor positions. Leave it out for a read-only map.
export interface PlanEditing {
  selectedId: string | null;

  onSelect: (
    nodeId: string | null,
  ) => void;

  // A marker was dropped, nudged with the keyboard, or an unplaced sensor was placed.
  onMove: (
    nodeId: string,
    x: number,
    y: number,
  ) => void;
}

interface RoomPlanPanelProps {
  language: Language;
  zones: EnvironmentZone[];
  nodes: EnvironmentNode[];

  // Drawn on the temperature map only. Admins move them with "Move sensors".
  acUnits?: AcUnitStatus[];

  // People in the room and where the two door counters are. Shown on both maps.
  occupancy?: Occupancy | null;
  // Admins only: when the server last heard from each sensor.
  nodeTimes?: Record<string, string>;

  // Admins also see how many sensors are not on the plan yet.
  isAdmin?: boolean;

  editing?: PlanEditing;

  // Admin only: shows the "Move sensors" button above the map. `editing` is set while it is on.
  onEditModeChange?: (on: boolean) => void;

  // Admin only: a pencil beside each zone name on the map renames the zone.
  onRenameZone?: (
    areaId: number,
    name: string,
  ) => Promise<void>;

  // Admin only: click a sensor to pick its zone in a popup beside it.
  zonePicker?: {
    onAssign: (
      nodeId: string,
      zoneId: number | null,
    ) => Promise<void>;
  };
}

type PlacedNode =
  EnvironmentNode & {
    x: number;
    y: number;
  };

// What dragging and keyboard nudging need from any marker.
type Spot = {
  nodeId: string;
  x: number;
  y: number;
};

// Centres of the 7 AC shapes drawn in CPECo-workingSpaceAC.svg.
// shortcut: an AC without a saved position takes the next shape no other AC sits on,
// in node-id order (with no free shape it is not drawn); an admin drags it onto the
// right one with "Move sensors".
const AC_SPOTS: [number, number][] = [
  [22.5, 92],
  [22.5, 227],
  [566.5, 89],
  [566.5, 375.5],
  [855.5, 89],
  [854.5, 227],
  [855.5, 373],
];

// Brightness shows where the lights are, Temperature where the air conditioners are.
const ROOM_PLAN_URLS = {
  lux: `${import.meta.env.BASE_URL}roomplan/CPECo-workingSpaceLights.drawio.svg`,
  temperature: `${import.meta.env.BASE_URL}roomplan/CPECo-workingSpaceAC.svg`,
};

const COPY = {
  en: {
    alt:
      "CPE Co-Working Space room layout",

    notToScale:
      "Not to scale",

    acOn: "ON",
    acOff: "OFF",
    acOnKey: "Air conditioner ON",
    acOffKey: "Air conditioner OFF",
    doorKey: (name: string) => `${name} (people counter)`,

    fallbackTitle:
      "2D room view unavailable",

    fallbackDescription:
      "The room map could not be displayed.",

    noZone:
      "No zone",

    renameZone: (name: string) =>
      `Rename zone ${name}`,

    renameFailed:
      "The name was not saved.",

    zone:
      "Zone",

    stale:
      "No recent data",

    updated:
      "Updated",

    waiting:
      "Waiting for sensor data",

    notPlaced: (count: number) =>
      `${count} sensor${count === 1 ? "" : "s"} not placed on the plan yet`,

    layers:
      "Map layer",

    layerNames: {
      lux: "Brightness",
      temperature: "Temperature",
    },

    heatNeedsSensors:
      "Needs at least 2 sensors with recent data.",

    zoneKey:
      "Zones",

    zoneFor: (name: string) =>
      `Zone for ${name}`,

    pickHint:
      "Click a sensor to change its zone, or press “Move sensors” to drag sensors to a new place.",

    moveOn: "Move sensors",
    moveOff: "Done moving",

    moveHint:
      "Drag a sensor to move it, or select it and use the arrow keys. Press “Done moving” when finished.",

    chooseZone:
      "Move to zone",

    close:
      "Close",

    assignFailed:
      "The zone was not saved. Please try again.",
  },

  th: {
    alt:
      "แผนผัง CPE Co-Working Space",

    notToScale:
      "ไม่ใช่มาตราส่วนจริง",

    acOn: "เปิด",
    acOff: "ปิด",
    acOnKey: "แอร์เปิดอยู่",
    acOffKey: "แอร์ปิดอยู่",
    doorKey: (name: string) => `${name} (เซนเซอร์นับคน)`,

    fallbackTitle:
      "ไม่สามารถแสดงแผนผังห้อง 2D ได้",

    fallbackDescription:
      "ไม่สามารถแสดงแผนผังห้องได้",

    noZone:
      "ไม่มีโซน",

    renameZone: (name: string) =>
      `เปลี่ยนชื่อโซน ${name}`,

    renameFailed:
      "บันทึกชื่อไม่สำเร็จ",

    zone:
      "โซน",

    stale:
      "ไม่มีข้อมูลล่าสุด",

    updated:
      "อัปเดตล่าสุด",

    waiting:
      "รอข้อมูลจากเซนเซอร์",

    notPlaced: (count: number) =>
      `ยังไม่ได้วางเซนเซอร์ ${count} ตัวบนแผนผัง`,

    layers:
      "ชั้นข้อมูลบนแผนผัง",

    layerNames: {
      lux: "ความสว่าง",
      temperature: "อุณหภูมิ",
    },

    heatNeedsSensors:
      "ต้องมีเซนเซอร์ที่ส่งข้อมูลล่าสุดอย่างน้อย 2 ตัว",

    zoneKey:
      "โซน",

    zoneFor: (name: string) =>
      `โซนของ ${name}`,

    pickHint:
      "คลิกเซนเซอร์เพื่อเปลี่ยนโซน หรือกด “ย้ายเซนเซอร์” เพื่อลากเซนเซอร์ไปวางที่ใหม่",

    moveOn: "ย้ายเซนเซอร์",
    moveOff: "เสร็จสิ้น",

    moveHint:
      "ลากเซนเซอร์เพื่อย้าย หรือเลือกแล้วใช้ปุ่มลูกศร กด “เสร็จสิ้น” เมื่อย้ายเสร็จ",

    chooseZone:
      "ย้ายไปโซน",

    close:
      "ปิด",

    assignFailed:
      "บันทึกโซนไม่สำเร็จ กรุณาลองอีกครั้ง",
  },
} as const;

function isPlaced(
  node: EnvironmentNode,
): node is PlacedNode {
  return (
    node.x !== null &&
    node.y !== null
  );
}

function clamp(
  value: number,
  max: number,
): number {
  return Math.min(
    Math.max(value, 0),
    max,
  );
}

export function RoomPlanPanel({
  language,
  zones,
  nodes,
  acUnits = [],
  occupancy = null,
  nodeTimes,
  isAdmin = false,
  editing,
  onEditModeChange,
  onRenameZone,
  zonePicker,
}: RoomPlanPanelProps) {
  const copy =
    COPY[language];

  const timeLabel = (nodeId: string) =>
    updatedLabel(nodeTimes?.[nodeId], language);

  const locale =
    language === "th"
      ? "th-TH"
      : "en-GB";

  const [
    mapFailed,
    setMapFailed,
  ] =
    useState(false);

  const svgRef =
    useRef<SVGSVGElement>(null);

  const [
    layer,
    setLayer,
  ] =
    useState<Layer>("lux");

  // Full screen shows only the map, read-only, with a zone box and capybara per zone.
  // It asks the browser for real full screen; where that is refused, a page-wide overlay
  // does the job.
  const sectionRef =
    useRef<HTMLElement>(null);

  const [
    fullscreen,
    setFullscreen,
  ] =
    useState(false);

  // Rendered sizes in pixels, so the zone boxes are placed against what is really on screen.
  const [mapRef, mapSize] =
    useSize<HTMLDivElement>();

  const [boxRef, boxSize] =
    useSize<HTMLDivElement>();

  function toggleFullscreen() {
    if (fullscreen) {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }

      setFullscreen(false);

      return;
    }

    onEditModeChange?.(false);
    setFullscreen(true);

    void sectionRef.current
      ?.requestFullscreen?.()
      ?.catch(() => {});
  }

  useEffect(() => {
    if (!fullscreen) {
      return;
    }

    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setFullscreen(false);
      }
    }

    // The browser's own Esc leaves full screen without a key event reaching the page.
    function onFullscreenChange() {
      if (!document.fullscreenElement) {
        setFullscreen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreenChange);

    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.body.style.overflow = scroll;
    };
  }, [fullscreen]);

  // The sensor whose zone popup is open, and the marker to give focus back to.
  const [
    pickedId,
    setPickedId,
  ] =
    useState<string | null>(null);

  const openerRef =
    useRef<SVGGElement | null>(null);

  const [
    assignFailed,
    setAssignFailed,
  ] =
    useState(false);

  // While a marker is being dragged it follows the pointer;
  // the new position is only saved when it is dropped.
  const [
    drag,
    setDrag,
  ] =
    useState<{
      id: string;
      x: number;
      y: number;
      moved: boolean;
    } | null>(null);

  const placed =
    nodes
      .filter(isPlaced)
      .map((node) =>
        drag?.id === node.nodeId
          ? {
              ...node,
              x: drag.x,
              y: drag.y,
            }
          : node,
      );

  // AC shapes no placed AC sits on; unplaced ACs fill these in node-id order.
  const freeAcSpots = AC_SPOTS.filter(
    ([sx, sy]) =>
      !acUnits.some(
        (unit) =>
          unit.x !== null &&
          unit.y !== null &&
          Math.hypot(unit.x - sx, unit.y - sy) < 20,
      ),
  );

  let nextFreeSpot = 0;

  const placedAcs =
    acUnits
      .map((unit) => {
        const spot =
          unit.x !== null && unit.y !== null
            ? [unit.x, unit.y]
            : freeAcSpots[nextFreeSpot++];

        if (!spot) {
          return null;
        }

        return drag?.id === unit.nodeId
          ? { ...unit, x: drag.x, y: drag.y }
          : { ...unit, x: spot[0], y: spot[1] };
      })
      .filter((unit) => unit !== null);

  const placedDoors = (occupancy?.doors ?? []).flatMap((door) =>
    door.x === null || door.y === null
      ? []
      : drag?.id === door.nodeId
        ? [{ ...door, x: drag.x, y: drag.y }]
        : [{ ...door, x: door.x, y: door.y }],
  );

  const zoneColor =
    zoneColors(zones);

  const zoneInfo =
    new Map(
      zones.map((zone) => [
        zone.areaId,
        {
          zone,

          color:
            zoneColor.get(
              zone.areaId,
            ) ?? NO_ZONE_COLOR,
        },
      ]),
    );

  // Every spot on the floor belongs to the sensor nearest on foot, so a sensor's
  // zone decides which zone the floor around it is in. Sensors with no zone share
  // group 0 (zone ids start at 1).
  const sites =
    placed.map(
      (node): Point => [
        node.x,
        node.y,
      ],
    );

  const groups =
    placed.map((node) =>
      node.zoneId !== null &&
      zoneInfo.has(node.zoneId)
        ? node.zoneId
        : 0,
    );

  const cells =
    zonePaths(sites);

  const dividers =
    [
      ...zoneBorders(
        sites,
        groups,
      ).values(),
    ].join("");

  const { spots: nameSpots, zoneAt } =
    labelLayout(sites, groups);

  // Zone boxes sit near their zone's label but clear of sensors, air conditioners and each
  // other. Sizes come from the screen, so this holds at any map, window or font size.
  const boxSpots = new Map<number, readonly [number, number]>();
  const bubbleSides = new Map<number, BubbleSide>();

  if (editing === undefined && mapSize) {
    const scale = mapSize.width / PLAN_WIDTH;
    const gap = 8;
    const box = boxSize ?? { width: 130, height: 90 };

    const size = {
      w: (box.width + gap) / scale,
      h: (box.height + gap) / scale,
    };

    // A sensor is its dot plus the lux number under it; an air conditioner is an icon.
    const around = (
      x: number,
      y: number,
      left: number,
      up: number,
      right: number,
      down: number,
    ): Rect => {
      // Markers and their labels grow with the map, but never get smaller than this on screen.
      const per = Math.min(scale, 1);

      return [x - left / per, y - up / per, x + right / per, y + down / per];
    };

    const acObstacles: Rect[] = acUnits.flatMap((unit) =>
      unit.x !== null && unit.y !== null
        ? [
            // The time sits beside the bar, on the side facing into the room.
            around(
              unit.x,
              unit.y,
              nodeTimes && unit.x > PLAN_WIDTH - 60 ? 88 : 20,
              20,
              nodeTimes && unit.x <= PLAN_WIDTH - 60 ? 88 : 20,
              22,
            ),
          ]
        : [],
    );

    const obstacles: Rect[] = [
      ...placed.map((node) =>
        // Admins also see the time line under the number.
        around(node.x, node.y, 38, 14, 38, nodeTimes ? 40 : 36),
      ),
      // Door counters: the dot, and for admins the time under it.
      ...(occupancy?.doors ?? []).flatMap((door) =>
        door.x !== null && door.y !== null
          ? [nodeTimes ? around(door.x, door.y, 52, 8, 52, 22) : around(door.x, door.y, 8, 8, 8, 8)]
          : [],
      ),
      ...acObstacles,
    ];

    // Each box is placed together with its bubble, so later ones keep clear of both.
    // Air conditioners are drawn only on the temperature layer, so only there do they
    // take up room.
    const visible = obstacles.filter(
      (rect) => layer === "temperature" || !acObstacles.includes(rect),
    );

    const taken: Rect[] = [];

    for (const [group, [x, y]] of nameSpots) {
      const bubbleAt = (rect: Rect) => bubbleSpot(rect, [...visible, ...taken]);

      const [sx, sy, rect] = squareSpot(
        [x, y],
        size,
        visible,
        taken,
        (px, py) => zoneAt(px, py) === group,
        fullscreen ? (box) => bubbleAt(box)[2] : undefined,
      );

      if (fullscreen) {
        const [side, bubble] = bubbleAt(rect);

        bubbleSides.set(group, side);
        taken.push(bubble);
      }

      taken.push(rect);
      boxSpots.set(group, [sx, sy]);
    }
  }

  const updatedTimes =
    nodes
      .filter(
        (node) =>
          node.updatedAt !== null,
      )
      .map((node) =>
        Date.parse(
          node.updatedAt as string,
        ),
      );

  const lastUpdated =
    updatedTimes.length > 0
      ? new Date(
          Math.max(
            ...updatedTimes,
          ),
        ).toLocaleTimeString(
          locale,
        )
      : null;

  const unplacedCount =
    nodes.length -
    placed.length;

  // Heat map: only sensors with a recent value for this layer take part.
  const heatPoints =
    placed.flatMap(
      (node) => {
        const value =
          layer === "lux"
            ? node.lightLux
            : node.temperatureC;

        return node.stale ||
          value === null
          ? []
          : [
              {
                x: Math.round(
                  node.x,
                ),
                y: Math.round(
                  node.y,
                ),
                // Rounded so the picture is only redrawn when a value visibly changes.
                value:
                  Math.round(
                    value * 10,
                  ) / 10,
              },
            ];
      },
    );

  // Both layers use a fixed scale, so a colour always means the same value.
  const heatScale =
    layer === "temperature"
      ? TEMPERATURE_SCALE
      : LUX_SCALE;

  const heatUrl =
    renderHeatmapCached(
      heatPoints,
      heatScale,
    );

  // The number printed under a marker follows the chosen layer.
  function markerLabel(
    node: PlacedNode,
  ): string {
    const value =
      layer === "temperature"
        ? node.temperatureC
        : node.lightLux;

    if (
      node.stale ||
      value === null
    ) {
      return "–";
    }

    return layer ===
      "temperature"
      ? `${value.toFixed(1)} °C`
      : `${Math.round(value)} lx`;
  }

  // Opens the zone popup of a sensor.
  function pickNode(
    nodeId: string,
    marker: SVGGElement,
  ) {
    openerRef.current = marker;

    setAssignFailed(false);

    setPickedId(nodeId);
  }

  function closePicker() {
    setPickedId(null);

    openerRef.current?.focus();
  }

  async function assign(
    nodeId: string,
    zoneId: number | null,
  ) {
    setAssignFailed(false);

    try {
      await zonePicker?.onAssign(
        nodeId,
        zoneId,
      );

      closePicker();
    } catch {
      setAssignFailed(true);
    }
  }

  // Not while sensors are being dragged: the popup would be in the way.
  const picking =
    zonePicker !== undefined &&
    editing === undefined &&
    !fullscreen;

  const picked =
    picking
      ? placed.find(
          (node) =>
            node.nodeId === pickedId,
        )
      : undefined;

  // Converts a pointer position on screen into drawing coordinates.
  function toPlanPoint(
    event: {
      clientX: number;
      clientY: number;
    },
  ): Point | null {
    const svg =
      svgRef.current;

    const matrix =
      svg?.getScreenCTM();

    if (!svg || !matrix) {
      return null;
    }

    const point =
      new DOMPoint(
        event.clientX,
        event.clientY,
      ).matrixTransform(
        matrix.inverse(),
      );

    return [
      clamp(point.x, PLAN_WIDTH),
      clamp(point.y, PLAN_HEIGHT),
    ];
  }

  // Clicking empty map: place the selected sensor if it has no position yet,
  // otherwise just clear the selection.
  function handleMapClick(
    event: MouseEvent<SVGSVGElement>,
  ) {
    if (!editing) {
      setPickedId(null);

      return;
    }

    const selected =
      nodes.find(
        (node) =>
          node.nodeId ===
          editing.selectedId,
      );

    const point =
      toPlanPoint(event);

    if (
      selected &&
      !isPlaced(selected) &&
      point
    ) {
      editing.onMove(
        selected.nodeId,
        point[0],
        point[1],
      );

      return;
    }

    editing.onSelect(null);
  }

  function handleNodePointerDown(
    event: PointerEvent<SVGGElement>,
    node: Spot,
  ) {
    if (!editing) {
      return;
    }

    event.stopPropagation();

    event.currentTarget.setPointerCapture(
      event.pointerId,
    );

    editing.onSelect(
      node.nodeId,
    );

    setDrag({
      id: node.nodeId,
      x: node.x,
      y: node.y,
      moved: false,
    });
  }

  function handleNodePointerMove(
    event: PointerEvent<SVGGElement>,
    node: Spot,
  ) {
    if (drag?.id !== node.nodeId) {
      return;
    }

    const point =
      toPlanPoint(event);

    if (point) {
      setDrag({
        id: node.nodeId,
        x: point[0],
        y: point[1],
        moved: true,
      });
    }
  }

  function handleNodePointerUp(
    node: Spot,
  ) {
    if (
      editing &&
      drag?.id === node.nodeId &&
      drag.moved
    ) {
      editing.onMove(
        node.nodeId,
        drag.x,
        drag.y,
      );
    }

    setDrag(null);
  }

  // Arrow keys nudge the focused sensor (hold Shift for bigger steps).
  function handleNodeKeyDown(
    event: KeyboardEvent<SVGGElement>,
    node: Spot,
  ) {
    if (
      picking &&
      (event.key === "Enter" ||
        event.key === " ")
    ) {
      event.preventDefault();

      pickNode(
        node.nodeId,
        event.currentTarget,
      );

      return;
    }

    if (!editing) {
      return;
    }

    const step =
      event.shiftKey
        ? 20
        : 5;

    const moves: Record<
      string,
      [number, number]
    > = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };

    if (event.key in moves) {
      event.preventDefault();

      const [dx, dy] =
        moves[event.key];

      editing.onMove(
        node.nodeId,
        clamp(
          node.x + dx,
          PLAN_WIDTH,
        ),
        clamp(
          node.y + dy,
          PLAN_HEIGHT,
        ),
      );
    } else if (
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();

      editing.onSelect(
        node.nodeId,
      );
    }
  }

  return (
    <section
      ref={sectionRef}
      className={
        fullscreen
          ? "room-card room-card-plan is-fullscreen"
          : "room-card room-card-plan"
      }
      aria-label={copy.alt}
    >
      <figure className="room-plan-figure">
        <div className="plan-toolbar">
          <div
            className="plan-layers"
            role="group"
            aria-label={copy.layers}
          >
            {(
              [
                "lux",
                "temperature",
              ] as const
            ).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={
                  layer === name
                }
                onClick={() =>
                  setLayer(name)
                }
              >
                {
                  copy.layerNames[
                    name
                  ]
                }
              </button>
            ))}
          </div>

          {onEditModeChange && !fullscreen && (
            <button
              type="button"
              className="plan-move-toggle"
              aria-pressed={
                editing !== undefined
              }
              onClick={() =>
                onEditModeChange(
                  editing === undefined,
                )
              }
            >
              <svg
                viewBox="0 0 16 16"
                width="14"
                height="14"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d="M8 1v14M1 8h14M8 1 6 3M8 1l2 2M8 15l-2-2M8 15l2-2M1 8l2-2M1 8l2 2M15 8l-2-2M15 8l-2 2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              {editing
                ? copy.moveOff
                : copy.moveOn}
            </button>
          )}

          {/* Read-only: flat square label, so it is not mistaken for a button. */}
          {occupancy && (
            <p className="plan-occupancy">
              {translations[language].status.people}:{" "}
              <strong>{occupancy.count}</strong>
            </p>
          )}

          <button
            type="button"
            className="plan-fullscreen-toggle"
            aria-pressed={fullscreen}
            onClick={toggleFullscreen}
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d={
                  fullscreen
                    ? "M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5"
                    : "M1 6V1h5M10 1h5v5M15 10v5h-5M6 15H1v-5"
                }
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>

            {
              FULLSCREEN_COPY[language][
                fullscreen ? "exit" : "enter"
              ]
            }
          </button>
        </div>

        {(picking || editing) && (
          <p className="plan-hint">
            {editing
              ? copy.moveHint
              : copy.pickHint}
          </p>
        )}

        <div className="map-stage">
        <div className="map-container" ref={mapRef}>
          {mapFailed ? (
            <div
              className="room-map-fallback"
              role="status"
            >
              <strong>
                {copy.fallbackTitle}
              </strong>

              <span>
                {copy.fallbackDescription}
              </span>
            </div>
          ) : (
            <svg
              ref={svgRef}
              className={[
                "room-plan-svg",
                editing ? "is-editing" : "",
                picking ? "is-picking" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              viewBox={`0 0 ${PLAN_WIDTH} ${PLAN_HEIGHT}`}
              role="group"
              aria-label={copy.alt}
              onClick={handleMapClick}
            >
              <defs>
                <clipPath id="room-floor">
                  <polygon
                    points={toPointsAttribute(
                      ROOM_OUTLINE,
                    )}
                  />
                </clipPath>

                <pattern
                  id="zone-warning-hatch"
                  width="8"
                  height="8"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="8"
                    stroke="#c0392b"
                    strokeWidth="2.5"
                    strokeOpacity="0.55"
                  />
                </pattern>
              </defs>

              <image
                className="room-plan-image"
                href={ROOM_PLAN_URLS[layer]}
                width={PLAN_WIDTH}
                height={PLAN_HEIGHT}
                onError={() => {
                  setMapFailed(true);
                }}
              />

              {heatUrl && (
                <image
                  className="plan-heat-image"
                  href={heatUrl}
                  width={PLAN_WIDTH}
                  height={PLAN_HEIGHT}
                  preserveAspectRatio="none"
                  clipPath="url(#room-floor)"
                />
              )}

              {heatUrl && (
                <image
                  className="room-plan-image plan-devices-image"
                  href={ROOM_PLAN_URLS[layer]}
                  width={PLAN_WIDTH}
                  height={PLAN_HEIGHT}
                />
              )}

              <g
                className="plan-zones"
                clipPath="url(#room-floor)"
              >
                {[...new Set(groups)]
                  .filter(
                    (group) =>
                      zoneInfo.get(group)?.zone
                        .warning,
                  )
                  .map((group) => (
                    <path
                      key={group}
                      d={cells
                        .filter(
                          (_, index) =>
                            groups[index] ===
                            group,
                        )
                        .join("")}
                      fill="url(#zone-warning-hatch)"
                      shapeRendering="crispEdges"
                    />
                  ))}

                {/* A white line on a soft dark one shows on both yellow and grey. */}
                <path
                  className="plan-zone-casing"
                  d={dividers}
                />

                <path
                  className="plan-zone-divider"
                  d={dividers}
                />
              </g>

              {placed.map((node) => {
                const info =
                  node.zoneId === null
                    ? undefined
                    : zoneInfo.get(
                        node.zoneId,
                      );

                const selected =
                  (editing
                    ? editing.selectedId
                    : picked?.nodeId) ===
                  node.nodeId;

                const description =
                  [
                    node.name,

                    `${copy.zone}: ${
                      info
                        ? info.zone.name
                        : copy.noZone
                    }`,

                    node.stale ||
                    node.lightLux === null
                      ? copy.stale
                      : `${Math.round(
                          node.lightLux,
                        )} lx`,

                    !node.stale &&
                    node.temperatureC !==
                      null
                      ? `${node.temperatureC.toFixed(
                          1,
                        )} °C`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");

                return (
                  <g
                    key={node.nodeId}
                    className={[
                      "plan-node",
                      node.stale
                        ? "is-stale"
                        : "",
                      selected
                        ? "is-selected"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    transform={`translate(${node.x} ${node.y})`}
                    tabIndex={0}
                    role={
                      picking
                        ? "button"
                        : "img"
                    }
                    aria-label={description}
                    onClick={(event) => {
                      event.stopPropagation();

                      if (picking) {
                        pickNode(
                          node.nodeId,
                          event.currentTarget,
                        );
                      }
                    }}
                    onPointerDown={(
                      event,
                    ) =>
                      handleNodePointerDown(
                        event,
                        node,
                      )
                    }
                    onPointerMove={(
                      event,
                    ) =>
                      handleNodePointerMove(
                        event,
                        node,
                      )
                    }
                    onPointerUp={() =>
                      handleNodePointerUp(
                        node,
                      )
                    }
                    onPointerCancel={() =>
                      setDrag(null)
                    }
                    onKeyDown={(event) =>
                      handleNodeKeyDown(
                        event,
                        node,
                      )
                    }
                  >
                    <title>
                      {description}
                    </title>

                    {selected && (
                      <circle
                        className="plan-node-ring"
                        r="15"
                      />
                    )}

                    <circle
                      className="plan-node-dot"
                      r="8"
                      style={{
                        fill: node.stale
                          ? undefined
                          : (info?.color ??
                            NO_ZONE_COLOR),
                        // A light dot needs a dark ring to stand out on the drawing.
                        stroke:
                          !node.stale && info && zoneInk(info.color) !== "#ffffff"
                            ? zoneInk(info.color)
                            : undefined,
                      }}
                    />

                    <text
                      className="plan-node-label"
                      y="23"
                      textAnchor="middle"
                    >
                      {markerLabel(
                        node,
                      )}
                    </text>

                    {timeLabel(node.nodeId) && (
                      <text className="plan-node-label plan-node-time" y="36" textAnchor="middle">
                        {timeLabel(node.nodeId)}
                      </text>
                    )}
                  </g>
                );
              })}

              {layer === "temperature" &&
                placedAcs.map((unit) => {
                  const state =
                    unit.running === null
                      ? copy.stale
                      : unit.running
                        ? copy.acOnKey
                        : copy.acOffKey;

                  const description = `${unit.name} · ${state}`;

                  return (
                    <g
                      key={unit.nodeId}
                      className={[
                        "plan-ac",
                        unit.running === null
                          ? "is-stale"
                          : unit.running
                            ? "is-on"
                            : "is-off",
                        editing?.selectedId === unit.nodeId
                          ? "is-selected"
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      transform={`translate(${unit.x} ${unit.y})`}
                      tabIndex={0}
                      role="img"
                      aria-label={description}
                      onClick={(event) =>
                        event.stopPropagation()
                      }
                      onPointerDown={(event) =>
                        handleNodePointerDown(event, unit)
                      }
                      onPointerMove={(event) =>
                        handleNodePointerMove(event, unit)
                      }
                      onPointerUp={() =>
                        handleNodePointerUp(unit)
                      }
                      onPointerCancel={() =>
                        setDrag(null)
                      }
                      onKeyDown={
                        editing
                          ? (event) =>
                              handleNodeKeyDown(event, unit)
                          : undefined
                      }
                    >
                      <title>{description}</title>

                      {/* The same thin unit the drawing uses (9 x 44), a little larger,
                          with the sensor dots' white ring and shadow. */}
                      <rect
                        className="plan-ac-body"
                        x="-6"
                        y="-24"
                        width="12"
                        height="48"
                        rx="3"
                      />

                      {/* Beside the bar, on the side facing into the room. */}
                      <text
                        className="plan-node-label"
                        y="4"
                        x={unit.x > PLAN_WIDTH - 60 ? -11 : 11}
                        textAnchor={
                          unit.x > PLAN_WIDTH - 60
                            ? "end"
                            : "start"
                        }
                      >
                        {unit.running === null
                          ? "—"
                          : unit.running
                            ? copy.acOn
                            : copy.acOff}
                      </text>

                      {timeLabel(unit.nodeId) && (
                        <text
                          className="plan-node-label plan-node-time"
                          y="18"
                          x={unit.x > PLAN_WIDTH - 60 ? -11 : 11}
                          textAnchor={unit.x > PLAN_WIDTH - 60 ? "end" : "start"}
                        >
                          {timeLabel(unit.nodeId)}
                        </text>
                      )}
                    </g>
                  );
                })}
              {/* People counters on the two doors: smaller than the sensor dots (r 8). */}
              {placedDoors.map((door) => (
                <g
                  key={door.nodeId}
                  className={
                    editing?.selectedId === door.nodeId
                      ? "plan-door is-selected"
                      : "plan-door"
                  }
                  transform={`translate(${door.x} ${door.y})`}
                  tabIndex={editing ? 0 : undefined}
                  role="img"
                  aria-label={copy.doorKey(door.name)}
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={(event) =>
                    handleNodePointerDown(event, door)
                  }
                  onPointerMove={(event) =>
                    handleNodePointerMove(event, door)
                  }
                  onPointerUp={() => handleNodePointerUp(door)}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={
                    editing
                      ? (event) => handleNodeKeyDown(event, door)
                      : undefined
                  }
                >
                  <title>{copy.doorKey(door.name)}</title>
                  {/* The dot is too small to grab; this widens the target while moving. */}
                  {editing && <circle r="14" fill="transparent" />}
                  <circle className="plan-door-dot" r="4.5" />
                  {timeLabel(door.nodeId) && (
                    <text className="plan-node-label plan-node-time" y="18" textAnchor="middle">
                      {timeLabel(door.nodeId)}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          )}

          {/* Ordinary text on top of the drawing, so it stays readable at any width.
              Screen readers get the zone from each sensor and from the legend. */}
          {!mapFailed &&
            [...nameSpots].map(
              ([group, [x, y]], index) => {
                const info =
                  zoneInfo.get(group);

                // The admin's rename pencil, shown in the box or the name tag.
                const renameNode =
                  info && onRenameZone ? (
                    <EditableName
                      value={info.zone.name}
                      label={copy.renameZone(
                        info.zone.name,
                      )}
                      failed={copy.renameFailed}
                      onSave={(name) =>
                        onRenameZone(
                          info.zone.areaId,
                          name,
                        )
                      }
                    >
                      {info.zone.name}
                    </EditableName>
                  ) : null;

                // While sensors are being moved, the small name tag keeps the map clear.
                if (editing === undefined && info) {
                  const [sx, sy] =
                    boxSpots.get(group) ?? [x, y];

                  return (
                    <ZoneSquare
                      key={group}
                      measureRef={
                        index === 0 ? boxRef : undefined
                      }
                      language={language}
                      zone={info.zone}
                      name={info.zone.name}
                      nameNode={renameNode ?? undefined}
                      interactive={renameNode !== null}
                      showMood={fullscreen}
                      bubbleSide={bubbleSides.get(group)}
                      color={info.color}
                      left={`${(sx / PLAN_WIDTH) * 100}%`}
                      top={`${(sy / PLAN_HEIGHT) * 100}%`}
                    />
                  );
                }

                return (
                  <span
                    key={group}
                    className="plan-zone-name"
                    aria-hidden={
                      renameNode
                        ? undefined
                        : "true"
                    }
                    style={{
                      left: `${(x / PLAN_WIDTH) * 100}%`,
                      top: `${(y / PLAN_HEIGHT) * 100}%`,
                      ...zoneStyle(info?.color ?? NO_ZONE_COLOR),
                    } as CSSProperties}
                  >
                    {renameNode ??
                      (info
                        ? info.zone.name
                        : copy.noZone)}
                  </span>
                );
              },
            )}
        </div>

        {picked && (
          <div
            // A new sensor gets a new popup, so focus moves into it again.
            key={picked.nodeId}
            className="plan-pop"
            role="dialog"
            aria-label={copy.zoneFor(
              picked.name,
            )}
            style={{
              "--x": `${(picked.x / PLAN_WIDTH) * 100}%`,
              "--y": `${(picked.y / PLAN_HEIGHT) * 100}%`,
              // Beside the sensor, on the side with more room, and never off the map.
              "--shift-x":
                picked.x < PLAN_WIDTH / 2
                  ? "22px"
                  : "calc(-100% - 22px)",
              "--shift-y": `-${(picked.y / PLAN_HEIGHT) * 100}%`,
            } as CSSProperties}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                closePicker();
              }
            }}
          >
            <div className="plan-pop-title">
              <strong>{picked.name}</strong>

              <button
                type="button"
                className="plan-pop-close"
                aria-label={copy.close}
                onClick={closePicker}
              >
                ×
              </button>
            </div>

            <span className="plan-pop-label">
              {copy.chooseZone}
            </span>

            {[
              ...zones.map((zone) => ({
                id: zone.areaId,
                name: zone.name,
                color:
                  zoneColor.get(
                    zone.areaId,
                  ),
              })),
              {
                id: null,
                name: copy.noZone,
                color: NO_ZONE_COLOR,
              },
            ].map((choice) => (
              <button
                key={choice.id ?? "none"}
                type="button"
                className="plan-assign-zone"
                style={zoneStyle(choice.color ?? NO_ZONE_COLOR) as CSSProperties}
                aria-pressed={
                  picked.zoneId ===
                  choice.id
                }
                autoFocus={
                  picked.zoneId ===
                  choice.id
                }
                onClick={() =>
                  void assign(
                    picked.nodeId,
                    choice.id,
                  )
                }
              >
                {choice.name}
              </button>
            ))}

            {assignFailed && (
              <p
                className="sensor-editor-error"
                role="alert"
              >
                {copy.assignFailed}
              </p>
            )}
          </div>
        )}
        </div>

        {/* Right under the drawing, so it reads as a note about the drawing only. */}
        <p className="room-map-meta-simple">
          <span className="not-to-scale">
            {copy.notToScale}
          </span>
        </p>

        {fullscreen && (
          <p className="plan-fullscreen-note">
            {FULLSCREEN_COPY[language].legend}
          </p>
        )}

        <div className="plan-legend-wrap">
          <ul
            className="plan-legend"
            aria-label={copy.zoneKey}
          >
            {zones.map((zone) => (
              <li key={zone.areaId}>
                <span
                  className="plan-legend-chip"
                  style={{
                    background:
                      zoneColor.get(
                        zone.areaId,
                      ),
                  }}
                />

                {zone.name}
              </li>
            ))}

            {groups.includes(0) && (
              <li>
                <span
                  className="plan-legend-chip"
                  style={{
                    background:
                      NO_ZONE_COLOR,
                  }}
                />

                {copy.noZone}
              </li>
            )}

            {layer === "temperature" &&
              placedAcs.length > 0 && (
                <>
                  <li>
                    <span className="plan-legend-chip plan-legend-ac is-on" />
                    {copy.acOnKey}
                  </li>

                  <li>
                    <span className="plan-legend-chip plan-legend-ac is-off" />
                    {copy.acOffKey}
                  </li>
                </>
              )}

            {(nodes.some(
              (node) => node.stale,
            ) ||
              (layer === "temperature" &&
                placedAcs.some(
                  (unit) => unit.running === null,
                ))) && (
              <li>
                <span className="plan-legend-chip plan-legend-stale" />

                {copy.stale}
              </li>
            )}
          </ul>

          <div className="plan-heat-legend">
            <div className="plan-heat-scale">
              <div
                className="plan-heat-bar"
                style={{
                  background:
                    gradientCss(
                      heatScale,
                    ),
                }}
              />

              {layer === "lux" && (
                <span
                  className="plan-heat-mark"
                  aria-hidden="true"
                  style={{
                    left: `${((DEFAULT_MIN_LUX - heatScale.min) / (heatScale.max - heatScale.min)) * 100}%`,
                  }}
                />
              )}
            </div>

            <div className="plan-heat-ticks">
              {Array.from(
                { length: 5 },
                (_, index) => {
                  const {
                    min,
                    max,
                  } =
                    heatScale;

                  const tick =
                    min +
                    (index *
                      (max - min)) /
                      4;

                  return (
                    <span key={index}>
                      {Number(
                        tick.toFixed(1),
                      )}{" "}
                      {UNITS[layer]}
                    </span>
                  );
                },
              )}
            </div>

            {layer === "lux" && (
              <p className="plan-status">
                {language === "th"
                  ? `เส้นขีด = ${DEFAULT_MIN_LUX} ลักซ์ ค่าแนะนำสำหรับงานบนโต๊ะ `
                  : `Line = ${DEFAULT_MIN_LUX} lux, recommended for desk work. `}
                <a href="#awareness">
                  {language === "th" ? "ทำไม?" : "Why?"}
                </a>
              </p>
            )}

            {!heatUrl && (
              <p className="plan-status">
                {
                  copy.heatNeedsSensors
                }
              </p>
            )}
          </div>

          <p className="plan-status">
            {lastUpdated === null
              ? copy.waiting
              : `${copy.updated} ${lastUpdated}`}

            {isAdmin &&
              unplacedCount > 0 &&
              ` · ${copy.notPlaced(
                unplacedCount,
              )}`}
          </p>
        </div>
      </figure>
    </section>
  );
}
