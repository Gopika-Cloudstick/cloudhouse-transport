-- +migrate Up

-- Each business has its own settings row, keyed by business_id. The old key column id is kept for the compatibility
-- period: business #1's row keeps id = 1, so the previous backend version (which reads WHERE id = 1) still works.
-- Rows of other businesses have no id, and chk_settings_legacy_id makes sure only business #1 can ever carry id = 1.
-- id is dropped in 0028.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS business_id INTEGER;
UPDATE settings SET business_id = 1 WHERE id = 1 AND business_id IS NULL;
-- +migrate StatementBegin
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM settings WHERE business_id IS NULL) THEN
		RAISE EXCEPTION 'A settings row has no business; nothing was changed';
	END IF;
END $$;
-- +migrate StatementEnd
ALTER TABLE settings ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_settings_single_row;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey;
ALTER TABLE settings ALTER COLUMN id DROP DEFAULT;
ALTER TABLE settings ALTER COLUMN id DROP NOT NULL;
ALTER TABLE settings ADD CONSTRAINT settings_pkey PRIMARY KEY (business_id);
ALTER TABLE settings ADD CONSTRAINT fk_settings_business FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE RESTRICT;
ALTER TABLE settings ADD CONSTRAINT uq_settings_legacy_id UNIQUE (id);
ALTER TABLE settings ADD CONSTRAINT chk_settings_legacy_id CHECK (id IS NULL OR (id = 1 AND business_id = 1));

-- wording printed on invoices, set per business
ALTER TABLE settings ADD COLUMN IF NOT EXISTS tax_label TEXT NOT NULL DEFAULT 'VAT';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS tax_id_label TEXT NOT NULL DEFAULT 'TRN';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS invoice_footer_note TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS default_payment_terms TEXT NOT NULL DEFAULT '';

-- +migrate Down

-- +migrate StatementBegin
DO $$
BEGIN
	IF (SELECT count(*) FROM businesses) > 1 OR (SELECT count(*) FROM settings) <> 1 THEN
		RAISE EXCEPTION 'Refusing to undo 0026: settings exist for more than one business';
	END IF;
END $$;
-- +migrate StatementEnd
ALTER TABLE settings DROP COLUMN IF EXISTS default_payment_terms;
ALTER TABLE settings DROP COLUMN IF EXISTS invoice_footer_note;
ALTER TABLE settings DROP COLUMN IF EXISTS tax_id_label;
ALTER TABLE settings DROP COLUMN IF EXISTS tax_label;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_settings_legacy_id;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS uq_settings_legacy_id;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS fk_settings_business;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey;
UPDATE settings SET id = 1 WHERE id IS NULL;
ALTER TABLE settings ALTER COLUMN id SET NOT NULL;
ALTER TABLE settings ALTER COLUMN id SET DEFAULT 1;
ALTER TABLE settings ADD CONSTRAINT settings_pkey PRIMARY KEY (id);
ALTER TABLE settings ADD CONSTRAINT chk_settings_single_row CHECK (id = 1);
ALTER TABLE settings DROP COLUMN IF EXISTS business_id;
