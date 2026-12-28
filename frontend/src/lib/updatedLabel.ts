import type { Language } from "../i18n/translations";

// The clock time of a message, with the date when that was not today.
function clockTime(iso: string, language: Language, now: Date): string {
  const at = new Date(iso);
  const locale = language === "th" ? "th-TH" : "en-GB";
  const time = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }).replace(/ น\.$/, "");
  const day =
    at.toDateString() === now.toDateString()
      ? ""
      : `${at.toLocaleDateString(locale, { day: "numeric", month: "short" })} `;

  return `${day}${time}`;
}

// "Updated 15:15" for when the shown value was last set. Null when the sensor never reported.
export function updatedLabel(
  iso: string | null | undefined,
  language: Language,
  now: Date = new Date(),
): string | null {
  if (!iso) {
    return null;
  }

  return language === "th" ? `อัปเดตเมื่อ ${clockTime(iso, language, now)} น.` : `Updated ${clockTime(iso, language, now)}`;
}

// "Received 15:17" for when the server last heard from the sensor.
export function receivedLabel(
  iso: string | undefined,
  language: Language,
  now: Date = new Date(),
): string | null {
  if (!iso) {
    return null;
  }

  return language === "th"
    ? `ได้รับข้อมูลเมื่อ ${clockTime(iso, language, now)} น.`
    : `Received ${clockTime(iso, language, now)}`;
}

// Both lines for one sensor, as the map pop-up and the sensor list show them.
export function timeLines(
  times: { updated: string | null; received: string } | undefined,
  language: Language,
  now: Date = new Date(),
): string[] {
  return [
    updatedLabel(times?.updated, language, now),
    receivedLabel(times?.received, language, now),
  ].filter((line) => line !== null);
}
