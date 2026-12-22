-- +migrate Up

-- Each business has its own currency (businesses.currency). The database now only checks that a currency is a
-- three-letter code; the backend checks that it is the business's currency. The new check is added before the
-- AED-only one is dropped.
ALTER TABLE customers ADD CONSTRAINT chk_customers_currency_code CHECK (default_currency ~ '^[A-Z]{3}$');
ALTER TABLE customers DROP CONSTRAINT IF EXISTS chk_customers_default_currency;
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_currency_code CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_currency;
ALTER TABLE expenses ADD CONSTRAINT chk_expenses_currency_code CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE expenses DROP CONSTRAINT IF EXISTS chk_expenses_currency;

-- +migrate Down

-- +migrate StatementBegin
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM customers WHERE default_currency <> 'AED') OR EXISTS (SELECT 1 FROM invoices WHERE currency <> 'AED')
		OR EXISTS (SELECT 1 FROM expenses WHERE currency <> 'AED') THEN
		RAISE EXCEPTION 'Refusing to undo 0027: records in a currency other than AED exist';
	END IF;
END $$;
-- +migrate StatementEnd
ALTER TABLE customers ADD CONSTRAINT chk_customers_default_currency CHECK (default_currency = 'AED');
ALTER TABLE customers DROP CONSTRAINT IF EXISTS chk_customers_currency_code;
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_currency CHECK (currency = 'AED');
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_currency_code;
ALTER TABLE expenses ADD CONSTRAINT chk_expenses_currency CHECK (currency = 'AED');
ALTER TABLE expenses DROP CONSTRAINT IF EXISTS chk_expenses_currency_code;
