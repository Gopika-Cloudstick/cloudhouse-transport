-- +migrate Up

-- Fields printed on the tax invoice template.
ALTER TABLE invoices ADD COLUMN period_from DATE;
ALTER TABLE invoices ADD COLUMN period_to DATE;
ALTER TABLE invoices ADD COLUMN ref_number TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN attention TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN project_name TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN payment_terms TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_period CHECK (
	(period_from IS NULL AND period_to IS NULL) OR (period_from IS NOT NULL AND period_to IS NOT NULL AND period_to >= period_from)
);

-- Per-line discount. invoice_items.amount is the taxable value (quantity x unit price, less the discount).
ALTER TABLE invoice_items ADD COLUMN discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE invoice_items ADD CONSTRAINT chk_invoice_items_discount CHECK (discount_percent BETWEEN 0 AND 100);

-- Seller and bank details printed on every invoice, edited on the Settings page.
ALTER TABLE settings ADD COLUMN company_name TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN company_address TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN company_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN company_email TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN company_trn TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN bank_name TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN bank_account_name TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN bank_account_no TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN bank_iban TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN bank_branch TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN bank_swift TEXT NOT NULL DEFAULT '';

UPDATE settings SET
	company_name = 'SEAMENS TRANSPORT L.L.C',
	company_address = 'Office No: Al Rouhani Building, Deira - Dubai - UAE - P.O.B.OX: 82719',
	company_phone = '0426 19 693, +971 55 484 5276, +971 50 225 5145, +971 55 468 2001, +971 52 106 3587',
	company_email = 'Seamenstransport@gmail.com',
	company_trn = '104736357500003'
WHERE id = 1;

-- +migrate Down

ALTER TABLE settings DROP COLUMN IF EXISTS bank_swift;
ALTER TABLE settings DROP COLUMN IF EXISTS bank_branch;
ALTER TABLE settings DROP COLUMN IF EXISTS bank_iban;
ALTER TABLE settings DROP COLUMN IF EXISTS bank_account_no;
ALTER TABLE settings DROP COLUMN IF EXISTS bank_account_name;
ALTER TABLE settings DROP COLUMN IF EXISTS bank_name;
ALTER TABLE settings DROP COLUMN IF EXISTS company_trn;
ALTER TABLE settings DROP COLUMN IF EXISTS company_email;
ALTER TABLE settings DROP COLUMN IF EXISTS company_phone;
ALTER TABLE settings DROP COLUMN IF EXISTS company_address;
ALTER TABLE settings DROP COLUMN IF EXISTS company_name;

ALTER TABLE invoice_items DROP CONSTRAINT IF EXISTS chk_invoice_items_discount;
ALTER TABLE invoice_items DROP COLUMN IF EXISTS discount_percent;

ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_period;
ALTER TABLE invoices DROP COLUMN IF EXISTS payment_terms;
ALTER TABLE invoices DROP COLUMN IF EXISTS project_name;
ALTER TABLE invoices DROP COLUMN IF EXISTS attention;
ALTER TABLE invoices DROP COLUMN IF EXISTS ref_number;
ALTER TABLE invoices DROP COLUMN IF EXISTS period_to;
ALTER TABLE invoices DROP COLUMN IF EXISTS period_from;
