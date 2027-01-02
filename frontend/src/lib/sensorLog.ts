// The raw sensor log: [time "YYYY-MM-DD HH:MM:SS" in Thailand, sensor, payload as sent].
export type SensorMessage = [time: string, sensor: string, payload: string];

export interface SensorDayCount {
  day: string;
  sensor: string;
  count: number;
}

// The section's tabs, by the first part of the sensor's topic.
export const SENSOR_KINDS = {
  all: "",
  env: "env/",
  ac: "vibration/",
  door: "vl53l5cx/",
} as const;

export type SensorKind = keyof typeof SENSOR_KINDS;

const AC_WINDOW_MS = 600_000; // the "ON in last 10 min" column

const ROOM_OFFSET_MS = 7 * 3_600_000; // Thailand has no daylight saving

const roomText = (ms: number) => new Date(ms + ROOM_OFFSET_MS).toISOString();

export const roomDay = (now: Date) => roomText(now.getTime()).slice(0, 10);

export const messageMs = (time: string) => Date.parse(`${time.replace(" ", "T")}+07:00`);

function parseMessage(payload: string): Record<string, unknown> {
  try {
    const data = JSON.parse(payload);
    return data !== null && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

export function describeMessage(payload: string): string {
  const data = parseMessage(payload);
  const parts = [["temperature_c", " °C"], ["humidity_percent", " % humidity"], ["light_lux", " lux"]]
    .filter(([key]) => typeof data[key] === "number")
    .map(([key, unit]) => `${data[key]}${unit}`);

  if (typeof data.pulse_count === "number") {
    parts.push(`${data.pulse_count} ${data.pulse_count === 1 ? "pulse" : "pulses"}`);
  }

  if (typeof data.vibration === "number") {
    parts.push(`vibration ${data.vibration}`);
  }

  return parts.join(", ") || payload;
}

// Where the next poll starts: ten minutes before the newest row, so nothing saved late is missed.
export function overlapStart(rows: SensorMessage[]): string {
  if (rows.length === 0) {
    return "00:00:00";
  }

  const newest = rows[0][0];
  const start = roomText(messageMs(newest) - AC_WINDOW_MS);

  return start.slice(0, 10) === newest.slice(0, 10) ? start.slice(11, 19) : "00:00:00";
}

// fetched holds everything from `after` on, so it replaces that part of rows.
export function mergeNewer(rows: SensorMessage[], fetched: SensorMessage[], after: string): SensorMessage[] {
  return [...fetched, ...rows.filter(([time]) => time.slice(11) < after)];
}

export const bySensor = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

// Both lists may hold a sensor; today's rows are newer than the summary.
export function latestPerSensor(summary: SensorMessage[], today: SensorMessage[]): SensorMessage[] {
  const latest = new Map(summary.map((message) => [message[1], message]));
  const seen = new Set<string>();

  for (const message of today) {
    if (!seen.has(message[1])) {
      seen.add(message[1]);
      latest.set(message[1], message);
    }
  }

  return [...latest.values()].sort((a, b) => bySensor(a[1], b[1]));
}

// From the hardware team's mapping sheet, plus the two door counters.
// Any other sensor shows up by itself once it sends.
const INSTALLED = [
  ...[1, 2, 3, 4, 5, 6, 7].flatMap((n) => [`env/desk_0${n}`, `vibration/ac${n}`]),
  "vl53l5cx/node_16",
  "vl53l5cx/node_17",
];

// Adds the installed sensors that have no message, with an empty time and payload.
export function withInstalled(latest: SensorMessage[]): SensorMessage[] {
  const sent = new Set(latest.map(([, sensor]) => sensor));
  const silent = INSTALLED.filter((sensor) => !sent.has(sensor)).map((sensor): SensorMessage => ["", sensor, ""]);

  return [...latest, ...silent].sort((a, b) => bySensor(a[1], b[1]));
}

// Same limit as acOnPulses in backend/internal/telemetry/ac.go.
const AC_ON_PULSES = 5;

// Boards that do not send pulse_count yet are counted by vibration here; the map shows no state for them.
function saysOn(payload: string): boolean {
  const { pulse_count: pulses, vibration } = parseMessage(payload);

  return typeof pulses === "number" ? pulses >= AC_ON_PULSES : vibration === 1;
}

export function acOnShare(today: SensorMessage[], sensor: string, now: Date): { on: number; total: number } | null {
  if (!sensor.startsWith(SENSOR_KINDS.ac)) {
    return null;
  }

  const from = now.getTime() - AC_WINDOW_MS;
  let on = 0;
  let total = 0;

  for (const [time, name, payload] of today) {
    if (messageMs(time) < from) {
      break; // newest first
    }

    if (name === sensor) {
      total += 1;
      on += saysOn(payload) ? 1 : 0;
    }
  }

  return total > 0 ? { on, total } : null;
}

export function countDay(counts: SensorDayCount[], day: string, match: (sensor: string) => boolean): number {
  return counts.reduce((sum, c) => (c.day === day && match(c.sensor) ? sum + c.count : sum), 0);
}
