-- +migrate Up

CREATE TABLE payments (
	id SERIAL PRIMARY KEY,
	invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
	amount NUMERIC(14,2) NOT NULL,
	paid_on DATE NOT NULL,
	mode TEXT NOT NULL,
	reference TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_payments_amount CHECK (amount > 0),
	CONSTRAINT chk_payments_mode CHECK (mode IN ('Cash', 'Bank Transfer', 'Cheque', 'Card', 'UPI', 'Online Link'))
);

CREATE INDEX idx_payments_invoice_id ON payments(invoice_id);
CREATE INDEX idx_payments_paid_on ON payments(paid_on);
CREATE INDEX idx_payments_mode ON payments(mode);

-- +migrate Down

DROP TABLE IF EXISTS payments;
