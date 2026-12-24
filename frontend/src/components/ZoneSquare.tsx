import { useEffect, useState, type CSSProperties, type ReactNode, type Ref } from "react";

import type { Language } from "../i18n/translations";
import { BUBBLES } from "../lib/bubbles";
import type { BubbleSide } from "../lib/squareSpot";
import { studyMood } from "../lib/studyMood";
import { zoneStyle } from "../lib/zones";
import type { EnvironmentZone } from "../types/environment";
import { FULLSCREEN_COPY } from "../lib/fullscreenCopy";
import { Capybara } from "./Capybara";

// Each line stays up this long. Zones are offset so they do not change together.
const BUBBLE_SECONDS = 8;

const bubbleTurn = (zoneId: number) =>
  Math.floor((Date.now() / 1000 + zoneId * 3) / BUBBLE_SECONDS);

// The zone's conditions on the map: name, Lux, °C and the Normal / Too dark badge. In full
// screen it also shows a capybara that says whether the light is good for studying.
export function ZoneSquare({
  language,
  zone,
  name,
  nameNode,
  color,
  fit = 1,
  left,
  top,
  showMood,
  bubbleSide = "above",
  interactive,
  measureRef,
}: {
  language: Language;
  zone: EnvironmentZone;
  name: string;
  // Replaces the plain name, for the admin's rename pencil.
  nameNode?: ReactNode;
  color: string;
  // Below 1 when the map has no room for the box at full size.
  fit?: number;
  left: string;
  top: string;
  showMood: boolean;
  bubbleSide?: BubbleSide | null;
  // True when the name holds a control, so screen readers should reach it.
  interactive: boolean;
  measureRef?: Ref<HTMLDivElement>;
}) {
  const copy = FULLSCREEN_COPY[language];
  const mood = studyMood(zone.averageLux, zone.minLux);

  const [turn, setTurn] = useState(() => bubbleTurn(zone.areaId));

  useEffect(() => {
    if (!showMood) {
      return;
    }

    const timer = window.setInterval(() => setTurn(bubbleTurn(zone.areaId)), 1_000);

    return () => window.clearInterval(timer);
  }, [showMood, zone.areaId]);

  const lines = BUBBLES[language][mood];

  return (
    <div
      ref={measureRef}
      className="plan-zone-square"
      aria-hidden={interactive ? undefined : "true"}
      style={{ left, top, "--fit": fit, ...zoneStyle(color) } as CSSProperties}
    >
      {showMood && bubbleSide !== null && (
        <p className={`plan-bubble is-${bubbleSide}${mood === "sleeping" ? " is-thought" : ""}`}>
          {lines[(turn + zone.areaId) % lines.length]}
        </p>
      )}

      <p className="plan-zone-square-name">{nameNode ?? name}</p>

      {showMood && (
        <>
          <Capybara mood={mood} />

          <p className="plan-zone-square-mood">{copy.moods[mood]}</p>
        </>
      )}

      <p className="plan-zone-square-readings">
        <span>
          <strong>
            {zone.averageLux === null ? "—" : Math.round(zone.averageLux)}
          </strong>{" "}
          Lux
        </span>
        <span>
          <strong>
            {zone.averageTemperature === null
              ? "—"
              : zone.averageTemperature.toFixed(1)}
          </strong>{" "}
          °C
        </span>
      </p>

      <span
        className={
          zone.warning
            ? "environment-zone-status warning"
            : "environment-zone-status"
        }
      >
        {zone.warning ? copy.tooDark : copy.normal}
      </span>
    </div>
  );
}
