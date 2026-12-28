import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
} from "./client";

// Admin-only calls: they need the admin session cookie.

// zoneId = null removes the node from every zone.
export function setNodeZone(
  nodeId: string,
  zoneId: number | null,
): Promise<{ nodeId: string; zoneId: number | null }> {
  return apiPut(
    `/admin/nodes/${encodeURIComponent(nodeId)}/zone`,
    { zoneId },
  );
}

// position = null removes the node from the room plan.
export function setNodePosition(
  nodeId: string,
  position: { x: number; y: number } | null,
): Promise<unknown> {
  return apiPut(
    `/admin/nodes/${encodeURIComponent(nodeId)}/position`,
    position ?? { x: null, y: null },
  );
}

// The signed-in admin's own names for sensors, as { nodeId: name }.
export function getNodeLabels(): Promise<Record<string, string>> {
  return apiGet("/admin/node-labels");
}

// Saves this admin's own display name. Other admins are not affected, and the
// node id from the MQTT topic stays the same. An empty name removes the label.
export function renameNode(
  nodeId: string,
  name: string,
): Promise<{ nodeId: string; name: string | null }> {
  return apiPatch(
    `/admin/nodes/${encodeURIComponent(nodeId)}`,
    { name },
  );
}

export function setZoneColor(
  areaId: number,
  color: string,
): Promise<unknown> {
  return apiPut(`/admin/zones/${areaId}/color`, { color });
}

// For each sensor: when its shown value was last set, and when the server last heard from
// it. The two differ for air conditioners, because not every message settles ON or OFF;
// updated is null until the first one that does.
export type NodeTimes = Record<string, { updated: string | null; received: string }>;

export function getNodeTimes(
  signal?: AbortSignal,
): Promise<NodeTimes> {
  return apiGet("/admin/node-times", signal);
}

export function createZone(
  name: string,
): Promise<{ areaId: number; code: string; name: string }> {
  return apiPost("/admin/zones", { name });
}

export function renameZone(
  areaId: number,
  name: string,
): Promise<unknown> {
  return apiPatch(`/admin/zones/${areaId}`, { name });
}

export function deleteZone(
  areaId: number,
): Promise<unknown> {
  return apiDelete(`/admin/zones/${areaId}`);
}
