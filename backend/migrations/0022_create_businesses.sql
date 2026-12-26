-- +migrate Up

-- A business is one transport company using the app. Everything a business owns carries its business_id (0024).
-- The data that existed before businesses were introduced becomes business #1, named after the company in Settings.
CREATE TABLE IF NOT EXISTS businesses (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL,
	code TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'active',
	status_reason TEXT NOT NULL DEFAULT '',
	status_changed_at TIMESTAMP,
	contact_name TEXT NOT NULL DEFAULT '',
	contact_email TEXT NOT NULL DEFAULT '',
	contact_phone TEXT NOT NULL DEFAULT '',
	address TEXT NOT NULL DEFAULT '',
	country TEXT NOT NULL DEFAULT 'AE',
	currency TEXT NOT NULL DEFAULT 'AED',
	timezone TEXT NOT NULL DEFAULT 'Asia/Dubai',
	logo BYTEA,
	logo_type TEXT NOT NULL DEFAULT '',
	logo_updated_at TIMESTAMP,
	deletion_requested_at TIMESTAMP,
	purge_after TIMESTAMP,
	created_by_admin INTEGER,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_businesses_name CHECK (length(btrim(name)) BETWEEN 1 AND 120),
	CONSTRAINT chk_businesses_code CHECK (code ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
	CONSTRAINT chk_businesses_status CHECK (status IN ('active', 'suspended', 'archived')),
	CONSTRAINT chk_businesses_currency CHECK (currency ~ '^[A-Z]{3}$'),
	CONSTRAINT chk_businesses_country CHECK (country ~ '^[A-Z]{2}$'),
	CONSTRAINT chk_businesses_logo_type CHECK (logo_type IN ('', 'image/png', 'image/jpeg', 'image/webp')),
	CONSTRAINT chk_businesses_purge CHECK (purge_after IS NULL OR deletion_requested_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_businesses_code ON businesses (code);
CREATE INDEX IF NOT EXISTS idx_businesses_status ON businesses (status);

-- Business #1 takes the company details already entered in Settings.
INSERT INTO businesses (id, name, code, contact_email, contact_phone, address)
SELECT 1, COALESCE(NULLIF(btrim(company_name), ''), 'CLOUDHOUSE TRANSPORT'), 'cloudhouse', company_email, company_phone, company_address
FROM settings WHERE id = 1
ON CONFLICT (id) DO NOTHING;
INSERT INTO businesses (id, name, code) VALUES (1, 'CLOUDHOUSE TRANSPORT', 'cloudhouse') ON CONFLICT (id) DO NOTHING;
SELECT setval(pg_get_serial_sequence('businesses', 'id'), (SELECT max(id) FROM businesses));

-- +migrate Down

-- +migrate StatementBegin
DO $$
BEGIN
	IF (SELECT count(*) FROM businesses) > 1 THEN
		RAISE EXCEPTION 'Refusing to undo 0022: more than one business exists, so business data would be lost';
	END IF;
END $$;
-- +migrate StatementEnd
DROP TABLE IF EXISTS businesses;
