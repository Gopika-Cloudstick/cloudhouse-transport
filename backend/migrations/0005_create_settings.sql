-- +migrate Up

CREATE TABLE settings (
	id INTEGER PRIMARY KEY DEFAULT 1,
	invoice_prefix TEXT NOT NULL DEFAULT 'INV',
	invoice_include_year BOOLEAN NOT NULL DEFAULT TRUE,
	invoice_padding INTEGER NOT NULL DEFAULT 4,
	next_invoice_number BIGINT NOT NULL DEFAULT 1,
	aed_tax_percent NUMERIC(5,2) NOT NULL DEFAULT 5,
	inr_tax_percent NUMERIC(5,2) NOT NULL DEFAULT 18,
	updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_settings_single_row CHECK (id = 1),
	CONSTRAINT chk_settings_padding CHECK (invoice_padding BETWEEN 1 AND 10),
	CONSTRAINT chk_settings_next_number CHECK (next_invoice_number >= 1),
	CONSTRAINT chk_settings_tax CHECK (aed_tax_percent BETWEEN 0 AND 100 AND inr_tax_percent BETWEEN 0 AND 100)
);

INSERT INTO settings (id, next_invoice_number)
SELECT 1, CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM invoice_seq;

DROP SEQUENCE invoice_seq;

-- +migrate Down

CREATE SEQUENCE invoice_seq START 1;
SELECT setval('invoice_seq', (SELECT next_invoice_number FROM settings WHERE id = 1), false);
DROP TABLE IF EXISTS settings;
