-- +migrate Up

CREATE TABLE customers (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL,
	company TEXT NOT NULL DEFAULT '',
	phone TEXT NOT NULL,
	email TEXT NOT NULL DEFAULT '',
	address TEXT NOT NULL DEFAULT '',
	country TEXT NOT NULL DEFAULT 'UAE',
	tax_id TEXT NOT NULL DEFAULT '',
	default_currency TEXT NOT NULL DEFAULT 'AED',
	notes TEXT NOT NULL DEFAULT '',
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_customers_default_currency CHECK (default_currency IN ('AED', 'INR'))
);

CREATE INDEX idx_customers_name ON customers(name);
CREATE INDEX idx_customers_company ON customers(company);
CREATE INDEX idx_customers_is_active ON customers(is_active);

-- +migrate Down

DROP TABLE IF EXISTS customers;
