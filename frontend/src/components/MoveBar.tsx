import { useEffect } from "react";

import type { Language } from "../i18n/translations";

const COPY = {
  en: {
    editing: "Editing sensor positions",
    done: "Done, back to Sensors and zones",
    hint: "Press Esc to finish.",
    place: (name: string) => `Click the map to place ${name}.`,
  },
  th: {
    editing: "กำลังแก้ไขตำแหน่งเซนเซอร์",
    done: "เสร็จสิ้น กลับไปเซนเซอร์และโซน",
    hint: "กด Esc เพื่อเสร็จสิ้น",
    place: (name: string) => `คลิกบนแผนผังเพื่อวาง ${name}`,
  },
} as const;

// Shown above the map when an admin arrives from "Move sensors on the map", so the way
// back to the list is always one click (or Esc) away.
export function MoveBar({
  language,
  placing,
  onDone,
}: {
  language: Language;
  // Name of the selected sensor that has no place on the map yet, if any.
  placing?: string;
  onDone: () => void;
}) {
  const copy = COPY[language];

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onDone();
      }
    }

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDone]);

  return (
    <div className="move-bar" role="status">
      <p>
        <strong>{copy.editing}</strong>
        <span>{placing ? copy.place(placing) : copy.hint}</span>
      </p>

      <button type="button" onClick={onDone}>
        {copy.done}
      </button>
    </div>
  );
}
