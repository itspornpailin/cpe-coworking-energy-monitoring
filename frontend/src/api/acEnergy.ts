import {
  apiGet,
  apiPut,
} from "./client";

import type {
  AcEnergy,
  AcEnergyHistory,
  AcSpecs,
} from "../types/acEnergy";

// Admin only. Covers the last `hours` full hours.
export function getAcEnergy(
  hours: number,
  signal?: AbortSignal,
): Promise<AcEnergy> {
  return apiGet<AcEnergy>(
    `/ac-energy?hours=${hours}`,
    signal,
  );
}

// Admin only.
export function setAcSpecs(
  nodeId: string,
  specs: AcSpecs,
): Promise<unknown> {
  return apiPut(
    `/admin/ac-units/${encodeURIComponent(nodeId)}`,
    specs,
  );
}

// Admin only. kWh per hour for up to 2 days, per day for longer.
export function getAcEnergyHistory(
  hours: number,
  signal?: AbortSignal,
): Promise<AcEnergyHistory> {
  return apiGet<AcEnergyHistory>(
    `/ac-energy-history?hours=${hours}`,
    signal,
  );
}
