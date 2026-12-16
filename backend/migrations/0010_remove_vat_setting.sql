-- +migrate Up

-- VAT is now chosen per invoice (included / not included) and per line, not a global setting.
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_settings_tax;
ALTER TABLE settings DROP COLUMN IF EXISTS aed_tax_percent;

-- +migrate Down

ALTER TABLE settings ADD COLUMN IF NOT EXISTS aed_tax_percent NUMERIC(5,2) NOT NULL DEFAULT 5;
ALTER TABLE settings ADD CONSTRAINT chk_settings_tax CHECK (aed_tax_percent BETWEEN 0 AND 100);
