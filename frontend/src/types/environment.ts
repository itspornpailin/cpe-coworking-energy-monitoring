export type LightingMode =
  | "bright_required"
  | "dark_allowed";

export interface EnvironmentZone {
  areaId: number;

  code: string;
  name: string;

  // Null until an admin picks one.
  color?: string | null;

  averageLux:
    number | null;

  averageTemperature:
    number | null;

  minLux: number;

  lightingMode:
    LightingMode;

  warning: boolean;
}

// One environment sensor node. x and y are positions on the room drawing
// (870 x 496 units), or null while the node has not been placed yet.
export interface EnvironmentNode {
  nodeId: string;
  name: string;

  x: number | null;
  y: number | null;

  zoneId: number | null;
  zoneCode: string | null;

  lightLux: number | null;
  temperatureC: number | null;

  updatedAt: string | null;

  // True when the node has not reported recently, or never.
  stale: boolean;
}

// One air conditioner on the room drawing. Mirrors acUnitStatus in
// backend/internal/http/handler/node_handler.go.
export interface AcUnitStatus {
  nodeId: string;
  name: string;

  // Null until an admin places it; the map then uses the drawn AC shapes.
  x: number | null;
  y: number | null;

  // Null when the vibration sensor has not reported recently.
  running: boolean | null;
}
