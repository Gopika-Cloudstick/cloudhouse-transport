-- +migrate Up

CREATE SEQUENCE invoice_seq START 1;

CREATE TABLE invoices (
	id SERIAL PRIMARY KEY,
	invoice_number TEXT NOT NULL UNIQUE,
	customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
	currency TEXT NOT NULL,
	issue_date DATE NOT NULL,
	due_date DATE NOT NULL,
	subtotal NUMERIC(14,2) NOT NULL DEFAULT 0,
	tax_total NUMERIC(14,2) NOT NULL DEFAULT 0,
	total NUMERIC(14,2) NOT NULL DEFAULT 0,
	paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
	status TEXT NOT NULL DEFAULT 'unpaid',
	notes TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_invoices_currency CHECK (currency IN ('AED', 'INR')),
	CONSTRAINT chk_invoices_status CHECK (status IN ('unpaid', 'partial', 'paid')),
	CONSTRAINT chk_invoices_due_date CHECK (due_date >= issue_date)
);

CREATE TABLE invoice_items (
	id SERIAL PRIMARY KEY,
	invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
	description TEXT NOT NULL,
	quantity NUMERIC(14,2) NOT NULL,
	unit_price NUMERIC(14,2) NOT NULL,
	tax_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
	amount NUMERIC(14,2) NOT NULL
);

CREATE INDEX idx_invoices_customer_id ON invoices(customer_id);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_currency ON invoices(currency);
CREATE INDEX idx_invoices_issue_date ON invoices(issue_date);
CREATE INDEX idx_invoices_due_date ON invoices(due_date);
CREATE INDEX idx_invoice_items_invoice_id ON invoice_items(invoice_id);

-- +migrate Down

DROP TABLE IF EXISTS invoice_items;
DROP TABLE IF EXISTS invoices;
DROP SEQUENCE IF EXISTS invoice_seq;
