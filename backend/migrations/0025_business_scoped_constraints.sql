-- +migrate Up

-- Rules that were unique across the whole database become unique per business, and every link between two tables
-- of a business becomes a composite foreign key (business_id, x_id), so the database itself refuses a record that
-- points at another business's data. Each new rule is created (and checked against the existing rows) before the
-- old one is dropped. ON DELETE behaviour is unchanged. The whole file runs in one transaction.

-- +migrate StatementBegin
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM invoices GROUP BY business_id, invoice_number HAVING count(*) > 1) THEN
		RAISE EXCEPTION 'Duplicate invoice numbers within a business; nothing was changed';
	END IF;
	IF EXISTS (SELECT 1 FROM banks GROUP BY business_id, lower(name) HAVING count(*) > 1) THEN
		RAISE EXCEPTION 'Duplicate bank names within a business; nothing was changed';
	END IF;
	IF EXISTS (SELECT 1 FROM expense_categories GROUP BY business_id, lower(name) HAVING count(*) > 1) THEN
		RAISE EXCEPTION 'Duplicate expense category names within a business; nothing was changed';
	END IF;
	IF EXISTS (SELECT 1 FROM vehicles GROUP BY business_id, UPPER(TRIM(vehicle_number)) HAVING count(*) > 1) THEN
		RAISE EXCEPTION 'Duplicate vehicle numbers within a business; nothing was changed';
	END IF;
	-- a child row whose parent belongs to another business would make the composite keys below fail
	IF EXISTS (SELECT 1 FROM vehicles v JOIN customers c ON c.id = v.customer_id WHERE c.business_id <> v.business_id)
		OR EXISTS (SELECT 1 FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE c.business_id <> i.business_id)
		OR EXISTS (SELECT 1 FROM invoices i JOIN vehicles v ON v.id = i.vehicle_id WHERE v.business_id <> i.business_id)
		OR EXISTS (SELECT 1 FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.business_id <> p.business_id)
		OR EXISTS (SELECT 1 FROM expenses e JOIN expense_categories k ON k.id = e.category_id WHERE k.business_id <> e.business_id)
		OR EXISTS (SELECT 1 FROM expense_attachments a JOIN expenses e ON e.id = a.expense_id WHERE e.business_id <> a.business_id) THEN
		RAISE EXCEPTION 'A record points at a record of another business; nothing was changed';
	END IF;
END $$;
-- +migrate StatementEnd

-- (business_id, id) on every parent table, so children can reference both columns
ALTER TABLE customers ADD CONSTRAINT uq_customers_business_row UNIQUE (business_id, id);
ALTER TABLE vehicles ADD CONSTRAINT uq_vehicles_business_row UNIQUE (business_id, id);
ALTER TABLE invoices ADD CONSTRAINT uq_invoices_business_row UNIQUE (business_id, id);
ALTER TABLE expense_categories ADD CONSTRAINT uq_expense_categories_business_row UNIQUE (business_id, id);
ALTER TABLE expenses ADD CONSTRAINT uq_expenses_business_row UNIQUE (business_id, id);

-- per-business unique rules, then the old global ones
ALTER TABLE invoices ADD CONSTRAINT uq_invoices_business_number UNIQUE (business_id, invoice_number);
CREATE UNIQUE INDEX uq_banks_business_name ON banks (business_id, lower(name));
CREATE UNIQUE INDEX uq_expense_categories_business_name ON expense_categories (business_id, lower(name));
CREATE UNIQUE INDEX uq_vehicles_business_number ON vehicles (business_id, UPPER(TRIM(vehicle_number)));
-- +migrate StatementBegin
DO $$
DECLARE
	c TEXT;
BEGIN
	SELECT conname INTO c FROM pg_constraint
	WHERE conrelid = 'invoices'::regclass AND contype = 'u' AND pg_get_constraintdef(oid) = 'UNIQUE (invoice_number)';
	IF c IS NOT NULL THEN
		EXECUTE format('ALTER TABLE invoices DROP CONSTRAINT %I', c);
	END IF;
END $$;
-- +migrate StatementEnd
DROP INDEX IF EXISTS uq_banks_name;
DROP INDEX IF EXISTS uq_expense_categories_name;
DROP INDEX IF EXISTS idx_vehicles_number_unique;

-- composite foreign keys, then the old single-column ones (found by what they reference, not by name)
ALTER TABLE vehicles ADD CONSTRAINT fk_vehicles_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id) ON DELETE CASCADE;
ALTER TABLE invoices ADD CONSTRAINT fk_invoices_customer FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id) ON DELETE RESTRICT;
ALTER TABLE invoices ADD CONSTRAINT fk_invoices_vehicle FOREIGN KEY (business_id, vehicle_id) REFERENCES vehicles (business_id, id) ON DELETE RESTRICT;
ALTER TABLE payments ADD CONSTRAINT fk_payments_invoice FOREIGN KEY (business_id, invoice_id) REFERENCES invoices (business_id, id) ON DELETE RESTRICT;
ALTER TABLE expenses ADD CONSTRAINT fk_expenses_category FOREIGN KEY (business_id, category_id) REFERENCES expense_categories (business_id, id) ON DELETE RESTRICT;
ALTER TABLE expense_attachments ADD CONSTRAINT fk_expense_attachments_expense FOREIGN KEY (business_id, expense_id) REFERENCES expenses (business_id, id) ON DELETE CASCADE;
-- +migrate StatementBegin
DO $$
DECLARE
	r RECORD;
BEGIN
	FOR r IN
		SELECT con.conrelid::regclass::text AS tbl, con.conname
		FROM pg_constraint con
		WHERE con.contype = 'f' AND array_length(con.conkey, 1) = 1 AND (con.conrelid::regclass::text, con.confrelid::regclass::text) IN (
			('vehicles', 'customers'), ('invoices', 'customers'), ('invoices', 'vehicles'),
			('payments', 'invoices'), ('expenses', 'expense_categories'), ('expense_attachments', 'expenses'))
	LOOP
		EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', r.tbl, r.conname);
	END LOOP;
END $$;
-- +migrate StatementEnd

-- +migrate Down

-- +migrate StatementBegin
DO $$
BEGIN
	IF (SELECT count(*) FROM businesses) > 1 THEN
		RAISE EXCEPTION 'Refusing to undo 0025: more than one business exists, so the global rules could be broken';
	END IF;
	IF EXISTS (SELECT 1 FROM invoices GROUP BY invoice_number HAVING count(*) > 1)
		OR EXISTS (SELECT 1 FROM banks GROUP BY lower(name) HAVING count(*) > 1)
		OR EXISTS (SELECT 1 FROM expense_categories GROUP BY lower(name) HAVING count(*) > 1)
		OR EXISTS (SELECT 1 FROM vehicles GROUP BY UPPER(TRIM(vehicle_number)) HAVING count(*) > 1) THEN
		RAISE EXCEPTION 'Refusing to undo 0025: duplicates exist that the global rules would not allow';
	END IF;
END $$;
-- +migrate StatementEnd

-- the original single-column foreign keys, with their original names and delete rules
ALTER TABLE vehicles ADD CONSTRAINT vehicles_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE;
ALTER TABLE invoices ADD CONSTRAINT invoices_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT;
ALTER TABLE invoices ADD CONSTRAINT invoices_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT;
ALTER TABLE payments ADD CONSTRAINT payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE RESTRICT;
ALTER TABLE expenses ADD CONSTRAINT expenses_category_id_fkey FOREIGN KEY (category_id) REFERENCES expense_categories(id) ON DELETE RESTRICT;
ALTER TABLE expense_attachments ADD CONSTRAINT expense_attachments_expense_id_fkey FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE;
ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS fk_vehicles_customer;
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS fk_invoices_customer;
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS fk_invoices_vehicle;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS fk_payments_invoice;
ALTER TABLE expenses DROP CONSTRAINT IF EXISTS fk_expenses_category;
ALTER TABLE expense_attachments DROP CONSTRAINT IF EXISTS fk_expense_attachments_expense;

-- the original global unique rules
ALTER TABLE invoices ADD CONSTRAINT invoices_invoice_number_key UNIQUE (invoice_number);
CREATE UNIQUE INDEX uq_banks_name ON banks (lower(name));
CREATE UNIQUE INDEX uq_expense_categories_name ON expense_categories (lower(name));
CREATE UNIQUE INDEX idx_vehicles_number_unique ON vehicles (UPPER(TRIM(vehicle_number)));
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS uq_invoices_business_number;
DROP INDEX IF EXISTS uq_banks_business_name;
DROP INDEX IF EXISTS uq_expense_categories_business_name;
DROP INDEX IF EXISTS uq_vehicles_business_number;

ALTER TABLE customers DROP CONSTRAINT IF EXISTS uq_customers_business_row;
ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS uq_vehicles_business_row;
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS uq_invoices_business_row;
ALTER TABLE expense_categories DROP CONSTRAINT IF EXISTS uq_expense_categories_business_row;
ALTER TABLE expenses DROP CONSTRAINT IF EXISTS uq_expenses_business_row;
