-- +goose Up

-- Display names that an admin gives to sensors and air conditioners.
-- Each admin has their own labels, so one admin's names never change another's.
-- The node id (from the MQTT topic) is untouched; only what that admin sees changes.
CREATE TABLE admin_node_labels (
    user_id BIGINT NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,

    node_id VARCHAR(100) NOT NULL
        REFERENCES sensor_nodes(node_id) ON DELETE CASCADE,

    name VARCHAR(255) NOT NULL,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (user_id, node_id)
);

-- +goose Down
DROP TABLE admin_node_labels;
