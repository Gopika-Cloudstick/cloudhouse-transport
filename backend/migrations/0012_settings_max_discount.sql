-- +migrate Up

-- Highest discount (percent) that can be given on an invoice line. 100 means no limit.
ALTER TABLE settings ADD COLUMN max_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 100;
ALTER TABLE settings ADD CONSTRAINT chk_settings_max_discount CHECK (max_discount_percent BETWEEN 0 AND 100);

-- +migrate Down

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_settings_max_discount;
ALTER TABLE settings DROP COLUMN IF EXISTS max_discount_percent;
