// A people counter on one of the doors. x and y are on the room drawing (870 x 496).
export interface DoorNode {
  nodeId: string;
  name: string;
  x: number | null;
  y: number | null;
}

// GET /occupancy: people in the room now, kept from the door counters. Resets at midnight.
export interface Occupancy {
  count: number;
  updatedAt: string;
  doors: DoorNode[];
}

// GET /occupancy-history: the count after each change, as a step line.
export interface OccupancyHistory {
  hours: number;
  points: {
    at: string;
    count: number;
  }[];
}
