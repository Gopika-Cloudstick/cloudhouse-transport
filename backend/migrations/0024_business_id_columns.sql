-- +migrate Up

-- Every table a business owns gets business_id. invoice_items and invoice_deductions are only ever reached through
-- their invoice, so they inherit it. The DEFAULT 1 is temporary: it keeps the previous backend version working on
-- this schema (it does not know the column) and is removed in 0028, before a second business can be created.
-- The current backend always sets business_id itself; a row with business_id 0 is refused by the foreign key.
-- +migrate StatementBegin
DO $$
DECLARE
	t TEXT;
BEGIN
	FOREACH t IN ARRAY ARRAY['customers', 'vehicles', 'invoices', 'payments', 'banks', 'expense_categories', 'expenses', 'expense_attachments'] LOOP
		EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS business_id INTEGER NOT NULL DEFAULT 1', t);
		IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_' || t || '_business') THEN
			EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE RESTRICT', t, 'fk_' || t || '_business');
		END IF;
		EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (business_id)', 'idx_' || t || '_business', t);
	END LOOP;
END $$;
-- +migrate StatementEnd

-- +migrate Down

-- +migrate StatementBegin
DO $$
DECLARE
	t TEXT;
BEGIN
	IF (SELECT count(*) FROM businesses) > 1 THEN
		RAISE EXCEPTION 'Refusing to undo 0024: more than one business exists, so their data would be merged';
	END IF;
	FOREACH t IN ARRAY ARRAY['customers', 'vehicles', 'invoices', 'payments', 'banks', 'expense_categories', 'expenses', 'expense_attachments'] LOOP
		EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, 'fk_' || t || '_business');
		EXECUTE format('DROP INDEX IF EXISTS %I', 'idx_' || t || '_business');
		EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS business_id', t);
	END LOOP;
END $$;
-- +migrate StatementEnd
