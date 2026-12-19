import type { CSSProperties, ReactNode, Ref } from "react";

import type { Language } from "../i18n/translations";
import { studyMood } from "../lib/studyMood";
import type { EnvironmentZone } from "../types/environment";
import { FULLSCREEN_COPY } from "../lib/fullscreenCopy";
import { Capybara } from "./Capybara";

// The zone's conditions on the map: name, Lux, °C and the Normal / Too dark badge. In full
// screen it also shows a capybara that says whether the light is good for studying.
export function ZoneSquare({
  language,
  zone,
  name,
  nameNode,
  color,
  left,
  top,
  showMood,
  interactive,
  measureRef,
}: {
  language: Language;
  zone: EnvironmentZone;
  name: string;
  // Replaces the plain name, for the admin's rename pencil.
  nameNode?: ReactNode;
  color: string;
  left: string;
  top: string;
  showMood: boolean;
  // True when the name holds a control, so screen readers should reach it.
  interactive: boolean;
  measureRef?: Ref<HTMLDivElement>;
}) {
  const copy = FULLSCREEN_COPY[language];
  const mood = studyMood(zone.averageLux, zone.minLux);

  return (
    <div
      ref={measureRef}
      className="plan-zone-square"
      aria-hidden={interactive ? undefined : "true"}
      style={{ left, top, "--zone": color } as CSSProperties}
    >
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
