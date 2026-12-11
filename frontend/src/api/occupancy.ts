import { apiGet } from "./client";

import type {
  Occupancy,
  OccupancyHistory,
} from "../types/occupancy";

export function getOccupancy(
  signal?: AbortSignal,
): Promise<Occupancy> {
  return apiGet<Occupancy>("/occupancy", signal);
}

// The last `hours` hours, up to now.
export function getOccupancyHistory(
  hours: number,
  signal?: AbortSignal,
): Promise<OccupancyHistory> {
  return apiGet<OccupancyHistory>(
    `/occupancy-history?hours=${hours}`,
    signal,
  );
}
