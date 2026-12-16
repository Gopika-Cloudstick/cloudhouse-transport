-- +migrate Up

-- Banks an admin can pick when a payment is received by bank transfer.
CREATE TABLE banks (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_banks_name CHECK (length(btrim(name)) BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX uq_banks_name ON banks (lower(name));

-- The bank is optional and stored by name, so deleting a bank never changes recorded payments.
ALTER TABLE payments ADD COLUMN bank_name TEXT NOT NULL DEFAULT '';

-- +migrate Down

ALTER TABLE payments DROP COLUMN IF EXISTS bank_name;
DROP TABLE IF EXISTS banks;
