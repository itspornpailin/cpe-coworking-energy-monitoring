-- +goose Up

-- A palette name the admin picked. NULL means the automatic rainbow colour.
ALTER TABLE zones
    ADD COLUMN color TEXT;

-- +goose Down

ALTER TABLE zones
    DROP COLUMN color;
