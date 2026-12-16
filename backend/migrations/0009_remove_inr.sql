-- +migrate Up

UPDATE invoices SET currency = 'AED' WHERE currency <> 'AED';
UPDATE customers SET default_currency = 'AED' WHERE default_currency <> 'AED';
UPDATE customers SET country = 'UAE' WHERE country = 'India';
UPDATE payments SET mode = 'Online Link' WHERE mode = 'UPI';

ALTER TABLE customers DROP CONSTRAINT IF EXISTS chk_customers_default_currency;
ALTER TABLE customers ADD CONSTRAINT chk_customers_default_currency CHECK (default_currency = 'AED');
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_currency;
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_currency CHECK (currency = 'AED');
ALTER TABLE payments DROP CONSTRAINT IF EXISTS chk_payments_mode;
ALTER TABLE payments ADD CONSTRAINT chk_payments_mode CHECK (mode IN ('Cash', 'Bank Transfer', 'Cheque', 'Card', 'Online Link'));

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_settings_tax;
ALTER TABLE settings DROP COLUMN IF EXISTS inr_tax_percent;
ALTER TABLE settings ADD CONSTRAINT chk_settings_tax CHECK (aed_tax_percent BETWEEN 0 AND 100);

-- +migrate Down

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_settings_tax;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS inr_tax_percent NUMERIC(5,2) NOT NULL DEFAULT 18;
ALTER TABLE settings ADD CONSTRAINT chk_settings_tax CHECK (aed_tax_percent BETWEEN 0 AND 100 AND inr_tax_percent BETWEEN 0 AND 100);

ALTER TABLE payments DROP CONSTRAINT IF EXISTS chk_payments_mode;
ALTER TABLE payments ADD CONSTRAINT chk_payments_mode CHECK (mode IN ('Cash', 'Bank Transfer', 'Cheque', 'Card', 'UPI', 'Online Link'));
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_currency;
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_currency CHECK (currency IN ('AED', 'INR'));
ALTER TABLE customers DROP CONSTRAINT IF EXISTS chk_customers_default_currency;
ALTER TABLE customers ADD CONSTRAINT chk_customers_default_currency CHECK (default_currency IN ('AED', 'INR'));
