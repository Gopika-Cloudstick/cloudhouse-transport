-- +migrate Up

-- users is the sign-in identity (one email, one password); business_memberships says which business a user works in
-- and with which role. For now a user belongs to exactly one business (uq_business_memberships_one_per_user); dropping
-- that index later lets one person work in several businesses without moving any data.
-- users.role and users.is_active are kept in step with the membership during the compatibility period, because the
-- previous backend version still reads them.
CREATE TABLE IF NOT EXISTS business_memberships (
	id SERIAL PRIMARY KEY,
	user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
	role TEXT NOT NULL,
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_business_memberships_role CHECK (role IN ('admin', 'mechanic')),
	CONSTRAINT uq_business_memberships_user_business UNIQUE (user_id, business_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_business_memberships_one_per_user ON business_memberships (user_id);
CREATE INDEX IF NOT EXISTS idx_business_memberships_business ON business_memberships (business_id, role);

ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;

-- Every existing account that can sign in works in business #1. Safe to run again (see the tenancy runbook).
INSERT INTO business_memberships (user_id, business_id, role, is_active, created_by, created_at)
SELECT id, 1, role, is_active, created_by, created_at FROM users WHERE role IN ('admin', 'mechanic')
ON CONFLICT DO NOTHING;

-- +migrate Down

-- +migrate StatementBegin
DO $$
BEGIN
	IF (SELECT count(*) FROM businesses) > 1 THEN
		RAISE EXCEPTION 'Refusing to undo 0023: more than one business exists';
	END IF;
END $$;
-- +migrate StatementEnd
DROP TABLE IF EXISTS business_memberships;
ALTER TABLE users DROP COLUMN IF EXISTS last_login_at;
