-- +goose Up

-- The room count right after each event, so the dashboard can draw people over time.
-- Events stored before this migration keep NULL and are left out of the graph.
ALTER TABLE occupancy_events
    ADD COLUMN count_after INTEGER CHECK (count_after IS NULL OR count_after >= 0);

-- The midnight reset to 0 is stored as a manual_adjustment that belongs to no door.
ALTER TABLE occupancy_events
    ALTER COLUMN node_id DROP NOT NULL;

-- The graph reads events in the order the server received them.
CREATE INDEX idx_occupancy_events_received
    ON occupancy_events(received_at);

-- Where the two counters sit on the room drawing: the dotted openings of the sliding doors.
UPDATE sensor_nodes SET x_pos = 182, y_pos = 246.5
WHERE node_id = 'door_left' AND x_pos IS NULL;

UPDATE sensor_nodes SET x_pos = 358, y_pos = 231.5
WHERE node_id = 'door_right' AND x_pos IS NULL;

-- +goose Down
DROP INDEX idx_occupancy_events_received;

DELETE FROM occupancy_events WHERE node_id IS NULL;

ALTER TABLE occupancy_events
    ALTER COLUMN node_id SET NOT NULL;

ALTER TABLE occupancy_events
    DROP COLUMN count_after;
