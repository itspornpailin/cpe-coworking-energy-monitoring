# People count from the door counters: design

Date: 2026-12-29. Status: approved and built, not deployed yet.

## Why

The dashboard's people count stays at 0. The door counters publish running totals on
`greenoffice/sensor/vl53l5cx/<node>`, but the server counts only messages with a `direction`
on `greenoffice/sensor/door/+`, which nothing sends. The hardware team asked us to work out
people entering and leaving from the in and out counts alone.

## Facts

- `node_16` is on the left door and `node_17` on the right door, facing the 2D map.
- The scanned areas do not overlap, and one person uses one door at a time. No crossing is
  seen by both nodes, so the doors can be added together.
- Each node sends `in_count`, `out_count`, `event` and `occupancy`, at a crossing and about
  every 30 seconds. The counts return to 0 when the board restarts.
- In the messages recorded up to 2026-12-29, `event` missed about 9% of the crossings that
  the counts showed.
- The sensors are not stable. A node may restart, or stop sending for a long time.

## Design

1. For each node, compare `in_count` and `out_count` with its previous message. The increases
   are the people who entered and left. Ignore `event` and `occupancy`.
2. Add both doors into the one room count. Apply the ins of a message before its outs. The
   count never goes below 0, and it still resets at midnight, Thai time.
3. Store one existing `one_in` or `one_out` event per person, in one transaction per message.
   The history graph then works as it is, with no database migration.
4. Keep each node's previous counts in memory. Replace them only after the transaction is
   saved, so the next message retries a failed save.
5. Use a message only as a new starting point, and count nothing, when:
   - it is the node's first message since the API started;
   - the node's previous message is from an earlier day;
   - either count went down (the board restarted);
   - the payload's `node_id` changed (the board was replaced);
   - either count rose by more than 50 (the broker is public; the largest rise seen was 2).
     Log this case.
6. Ignore retained messages and messages with a missing or negative count.
7. Accept only `node_16` (stored as `door_left`) and `node_17` (stored as `door_right`).
   Other `node_NN` names are still logged for the Sensor live tab but not counted.
8. Remove the old `direction` path. `MQTT_DOOR_TOPIC` now defaults to
   `greenoffice/sensor/vl53l5cx/+`, with one subscription that both logs and counts.
9. Change the mock data, tests and documents that use the old path.

## When a node goes silent

The room count keeps its last value, and the other door keeps counting. If the node was only
offline, its next message adds the crossings it counted meanwhile. If it restarted, those
crossings are lost. While one door is silent, the room count can be wrong until midnight.

## Approaches considered

- **Increase since the previous message (chosen).** Survives restarts and repeated messages.
- **Total in minus total out.** Simplest, but a restart erases the totals, and errors build up:
  a replay of 2026-12-29 ended at -19, against 8 with the chosen rule.
- **Count the `event` field.** Closest to the old code, but misses about 9% of crossings.

## Not included

- A new screen, or a warning that a door is silent. The Sensor live tab shows its last message.
- Counting the messages recorded before this change.
- Correcting sensor mistakes.

## Checks

- Unit tests: first message, crossing inside a heartbeat, both directions in one message,
  repeated message, restart, replaced board, previous day, jump over 50, unknown node.
- Database test: both doors change one room count, which never goes below 0.
- Replay of the recorded door messages, compared with an independent script.
- After deployment, when the hardware is working: 10 people in and 10 out at each door. This
  measures accuracy and shows whether a sensor faces the wrong way.
