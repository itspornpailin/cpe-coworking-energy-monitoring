-- +goose Up

-- Every live message from the known sensors, exactly as sent, for the admin's Sensor live
-- section. Humidity and the door counters' heartbeats are kept nowhere else.
--
-- Rough size: 7 ACs x 1/minute + 1 door counter x 2/minute = about 13,000 rows (2 to 3 MB) a day.
CREATE TABLE sensor_messages (
    -- The last two parts of the topic, such as env/desk_01.
    sensor VARCHAR(60) NOT NULL,

    -- Server time in whole seconds, so a flood on the public broker adds at most one row
    -- per sensor per second.
    received_at TIMESTAMPTZ NOT NULL,

    payload TEXT NOT NULL,

    PRIMARY KEY (sensor, received_at)
);

CREATE INDEX idx_sensor_messages_received
ON sensor_messages(received_at);

-- +goose Down

DROP TABLE sensor_messages;
