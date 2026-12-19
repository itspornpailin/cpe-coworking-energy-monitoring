// How suitable a zone is for studying, from its average light.
//
// The bands are shares of the zone's own minimum (500 lux unless an admin changed it), not
// fixed lux values. On the real sensors the room peaks near 500 lux with every light on and
// sits at 250-350 lux in normal use, so "ready" starts at half the minimum. A zone with a
// lower or higher minimum moves all three bands with it.
export type StudyMood = "unknown" | "sleeping" | "drowsy" | "ready";

export const READY_SHARE = 0.5;
export const DROWSY_SHARE = 0.2;

// Too bright is still "ready": the dashboard has no too-bright mood.
export function studyMood(
  averageLux: number | null,
  minLux: number,
): StudyMood {
  if (averageLux === null || !(minLux > 0)) {
    return "unknown";
  }

  const share = averageLux / minLux;

  if (share >= READY_SHARE) {
    return "ready";
  }

  return share >= DROWSY_SHARE ? "drowsy" : "sleeping";
}
