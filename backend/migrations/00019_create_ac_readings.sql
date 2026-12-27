-- +goose Up

-- Every raw ON/OFF message from the AC vibration sensors, kept for testing.
-- The dashboard does not read this table; it uses the 10-minute vote and sensor_hourly_logs.
--
-- Measured size: 7 ACs x 1 message/minute = about 10,000 rows (0.9 MB) a day.
CREATE TABLE ac_readings (
    node_id VARCHAR(100) NOT NULL
        REFERENCES sensor_nodes(node_id)
        ON DELETE CASCADE,

    -- Whole seconds, so a flood on the public broker adds at most one row per AC per second.
    recorded_at TIMESTAMPTZ NOT NULL,

    vibration SMALLINT NOT NULL CHECK (vibration IN (0, 1)),

    PRIMARY KEY (node_id, recorded_at)
);

-- +goose Down

DROP TABLE ac_readings;
