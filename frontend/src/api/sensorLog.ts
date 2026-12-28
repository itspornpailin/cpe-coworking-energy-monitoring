import { API_BASE_URL, apiGet } from "./client";

import type { SensorDayCount, SensorKind, SensorMessage } from "../lib/sensorLog";

// Admin only.
export function getSensorLogSummary(
  signal?: AbortSignal,
): Promise<{ counts: SensorDayCount[]; latest: SensorMessage[] }> {
  return apiGet("/admin/sensor-log", signal);
}

// One day, newest first. `after` (HH:MM:SS) leaves out everything earlier.
export function getSensorLogDay(
  day: string,
  after?: string,
  signal?: AbortSignal,
): Promise<SensorMessage[]> {
  return apiGet(`/admin/sensor-log/${day}${after ? `?after=${after}` : ""}`, signal);
}

// A download link: the server writes the file, so it holds every day, not only the open ones.
export function sensorLogCsvUrl(kind: SensorKind, sensor: string): string {
  return `${API_BASE_URL}/admin/sensor-log.csv?${new URLSearchParams(sensor ? { sensor } : { kind })}`;
}
