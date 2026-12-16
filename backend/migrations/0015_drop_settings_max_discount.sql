-- +migrate Up

-- The discount limit setting was removed. Invoice discounts already saved are not touched.
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_settings_max_discount;
ALTER TABLE settings DROP COLUMN IF EXISTS max_discount_percent;

-- +migrate Down

ALTER TABLE settings ADD COLUMN IF NOT EXISTS max_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 100;
ALTER TABLE settings ADD CONSTRAINT chk_settings_max_discount CHECK (max_discount_percent BETWEEN 0 AND 100);
