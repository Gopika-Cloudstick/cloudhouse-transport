-- +migrate Up

-- Platform (CloudHouse) administrators sign in to the platform console. They are not business users: separate table,
-- separate sign-in and separate tokens (aud=platform), so neither kind of token works on the other's API.
CREATE TABLE IF NOT EXISTS platform_admins (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL DEFAULT '',
	email TEXT NOT NULL,
	password_hash TEXT NOT NULL,
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	password_changed_at TIMESTAMP,
	last_login_at TIMESTAMP,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_platform_admins_email CHECK (email = lower(btrim(email)) AND email <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_admins_email ON platform_admins (email);

-- Every platform action. Rows outlive the business and the admin (SET NULL keeps the snapshot of names).
CREATE TABLE IF NOT EXISTS platform_audit_log (
	id BIGSERIAL PRIMARY KEY,
	admin_id INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
	admin_email TEXT NOT NULL DEFAULT '',
	business_id INTEGER REFERENCES businesses(id) ON DELETE SET NULL,
	business_name TEXT NOT NULL DEFAULT '',
	action TEXT NOT NULL,
	reason TEXT NOT NULL DEFAULT '',
	detail JSONB NOT NULL DEFAULT '{}'::jsonb,
	ip TEXT NOT NULL DEFAULT '',
	user_agent TEXT NOT NULL DEFAULT '',
	impersonation_id INTEGER,
	created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_platform_audit_log_created ON platform_audit_log (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_platform_audit_log_business ON platform_audit_log (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_audit_log_action ON platform_audit_log (action, created_at DESC);

ALTER TABLE businesses DROP CONSTRAINT IF EXISTS fk_businesses_created_by_admin;
ALTER TABLE businesses ADD CONSTRAINT fk_businesses_created_by_admin FOREIGN KEY (created_by_admin) REFERENCES platform_admins(id) ON DELETE SET NULL;

-- End of the compatibility period started in 0024/0026: the backend always sets business_id itself, so the
-- temporary DEFAULT 1 goes (a forgotten business_id now fails instead of landing in business #1), and the old
-- settings key column id goes.
-- +migrate StatementBegin
DO $$
DECLARE t TEXT;
BEGIN
	FOREACH t IN ARRAY ARRAY['customers', 'vehicles', 'invoices', 'payments', 'banks', 'expense_categories', 'expenses', 'expense_attachments'] LOOP
		EXECUTE format('ALTER TABLE %I ALTER COLUMN business_id DROP DEFAULT', t);
	END LOOP;
END $$;
-- +migrate StatementEnd
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_settings_legacy_id;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS uq_settings_legacy_id;
ALTER TABLE settings DROP COLUMN IF EXISTS id;

-- +migrate Down

-- +migrate StatementBegin
DO $$
BEGIN
	IF (SELECT count(*) FROM businesses) > 1 THEN
		RAISE EXCEPTION 'Refusing to undo 0028: more than one business exists';
	END IF;
END $$;
-- +migrate StatementEnd
ALTER TABLE settings ADD COLUMN IF NOT EXISTS id INTEGER;
UPDATE settings SET id = 1 WHERE business_id = 1;
ALTER TABLE settings ADD CONSTRAINT uq_settings_legacy_id UNIQUE (id);
ALTER TABLE settings ADD CONSTRAINT chk_settings_legacy_id CHECK (id IS NULL OR (id = 1 AND business_id = 1));
-- +migrate StatementBegin
DO $$
DECLARE t TEXT;
BEGIN
	FOREACH t IN ARRAY ARRAY['customers', 'vehicles', 'invoices', 'payments', 'banks', 'expense_categories', 'expenses', 'expense_attachments'] LOOP
		EXECUTE format('ALTER TABLE %I ALTER COLUMN business_id SET DEFAULT 1', t);
	END LOOP;
END $$;
-- +migrate StatementEnd
ALTER TABLE businesses DROP CONSTRAINT IF EXISTS fk_businesses_created_by_admin;
DROP TABLE IF EXISTS platform_audit_log;
DROP TABLE IF EXISTS platform_admins;
