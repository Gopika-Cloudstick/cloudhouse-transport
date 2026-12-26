-- +migrate Up

-- Which parts of the app each business uses. The list of modules is in code (modules/registry.go); this table only
-- stores the choice per business. A module without a row uses its default; core modules are always on. Turning a
-- module off hides it and blocks its API for that business, and never deletes its data.
CREATE TABLE IF NOT EXISTS business_modules (
	business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
	module_key TEXT NOT NULL,
	enabled BOOLEAN NOT NULL,
	config JSONB NOT NULL DEFAULT '{}'::jsonb,
	updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
	updated_by_admin INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
	CONSTRAINT pk_business_modules PRIMARY KEY (business_id, module_key),
	CONSTRAINT chk_business_modules_key CHECK (module_key ~ '^[a-z][a-z0-9_]{1,39}$')
);

-- Every existing business keeps everything it has today.
INSERT INTO business_modules (business_id, module_key, enabled)
SELECT b.id, m.key, TRUE FROM businesses b CROSS JOIN (VALUES ('dashboard'), ('customers'), ('invoices'), ('expenses'), ('staff')) AS m(key)
ON CONFLICT DO NOTHING;

-- +migrate Down

DROP TABLE IF EXISTS business_modules;
