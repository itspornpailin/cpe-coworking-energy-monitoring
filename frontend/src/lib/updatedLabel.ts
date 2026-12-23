import type { Language } from "../i18n/translations";

// "Updated 15:15" for when the server last heard from a sensor, with the date when that was
// not today. Null when it never has.
export function updatedLabel(
  iso: string | undefined,
  language: Language,
  now: Date = new Date(),
): string | null {
  if (!iso) {
    return null;
  }

  const at = new Date(iso);
  const locale = language === "th" ? "th-TH" : "en-GB";
  const time = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }).replace(/ น\.$/, "");
  const day =
    at.toDateString() === now.toDateString()
      ? ""
      : `${at.toLocaleDateString(locale, { day: "numeric", month: "short" })} `;

  return language === "th" ? `อัปเดต ${day}${time} น.` : `Updated ${day}${time}`;
}
