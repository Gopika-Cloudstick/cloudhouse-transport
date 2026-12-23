-- +migrate Up

-- Production / Demo businesses, as in the other CloudHouse consoles. A demo business is a normal business with an end
-- date: once demo_expires_at passes, its users cannot sign in or use the app (its data is kept, and the console can
-- extend it or convert it to production). Every existing business is production.
ALTER TABLE businesses
	ADD COLUMN IF NOT EXISTS access_mode TEXT NOT NULL DEFAULT 'production',
	ADD COLUMN IF NOT EXISTS demo_expires_at TIMESTAMP NULL;

ALTER TABLE businesses DROP CONSTRAINT IF EXISTS chk_businesses_access_mode;
ALTER TABLE businesses ADD CONSTRAINT chk_businesses_access_mode CHECK (access_mode IN ('production', 'demo'));
-- a demo always has an end date, and a production business never has one
ALTER TABLE businesses DROP CONSTRAINT IF EXISTS chk_businesses_demo_expiry;
ALTER TABLE businesses ADD CONSTRAINT chk_businesses_demo_expiry CHECK ((access_mode = 'demo') = (demo_expires_at IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_businesses_access_mode ON businesses(access_mode);

-- Platform-wide console settings (for now only the default demo period), one row per key.
CREATE TABLE IF NOT EXISTS platform_settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL,
	updated_by INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
	updated_at TIMESTAMP NOT NULL,
	CONSTRAINT chk_platform_settings_key CHECK (key ~ '^[a-z][a-z0-9_]{1,63}$')
);

-- +migrate Down
DROP TABLE IF EXISTS platform_settings;
DROP INDEX IF EXISTS idx_businesses_access_mode;
ALTER TABLE businesses DROP CONSTRAINT IF EXISTS chk_businesses_demo_expiry;
ALTER TABLE businesses DROP CONSTRAINT IF EXISTS chk_businesses_access_mode;
ALTER TABLE businesses DROP COLUMN IF EXISTS demo_expires_at, DROP COLUMN IF EXISTS access_mode;
