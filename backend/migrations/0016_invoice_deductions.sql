-- +migrate Up

-- Invoice-level deductions (e.g. advance recovered, penalty). Each has a description and an amount; the sum is
-- subtracted from subtotal + VAT to give the payable invoice total.
CREATE TABLE invoice_deductions (
	id SERIAL PRIMARY KEY,
	invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
	description TEXT NOT NULL,
	amount NUMERIC(14,2) NOT NULL,
	CONSTRAINT chk_invoice_deductions_amount CHECK (amount > 0)
);
CREATE INDEX idx_invoice_deductions_invoice_id ON invoice_deductions(invoice_id);

ALTER TABLE invoices ADD COLUMN deduction_total NUMERIC(14,2) NOT NULL DEFAULT 0;

-- +migrate Down

ALTER TABLE invoices DROP COLUMN IF EXISTS deduction_total;
DROP TABLE IF EXISTS invoice_deductions;
