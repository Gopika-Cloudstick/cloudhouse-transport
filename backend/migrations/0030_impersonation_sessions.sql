-- +migrate Up

-- Login-as ("support sessions"). A platform admin asks for a one-time code in the console; the code is exchanged in
-- the app for a support token (aud=support, imp=<id>) that acts as one member of one business for at most 60 minutes.
-- Only a keyed hash of the code is stored. Names are copied so the history still reads well after a user is removed.
CREATE TABLE IF NOT EXISTS impersonation_sessions (
	id SERIAL PRIMARY KEY,
	admin_id INTEGER NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
	admin_email TEXT NOT NULL,
	admin_name TEXT NOT NULL DEFAULT '',
	business_id INTEGER REFERENCES businesses(id) ON DELETE SET NULL,
	business_name TEXT NOT NULL DEFAULT '',
	target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
	target_name TEXT NOT NULL DEFAULT '',
	target_email TEXT NOT NULL DEFAULT '',
	target_role TEXT NOT NULL,
	mode TEXT NOT NULL DEFAULT 'read',
	reason TEXT NOT NULL,
	write_reason TEXT NOT NULL DEFAULT '',
	code_hash TEXT NOT NULL,
	code_expires_at TIMESTAMP NOT NULL,
	code_used_at TIMESTAMP,
	started_at TIMESTAMP,
	expires_at TIMESTAMP,
	ended_at TIMESTAMP,
	ended_by TEXT NOT NULL DEFAULT '',
	ip TEXT NOT NULL DEFAULT '',
	user_agent TEXT NOT NULL DEFAULT '',
	started_ip TEXT NOT NULL DEFAULT '',
	started_user_agent TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_impersonation_mode CHECK (mode IN ('read', 'write')),
	CONSTRAINT chk_impersonation_role CHECK (target_role IN ('admin', 'mechanic')),
	CONSTRAINT chk_impersonation_reason CHECK (char_length(btrim(reason)) >= 10),
	CONSTRAINT chk_impersonation_write_reason CHECK (mode = 'read' OR char_length(btrim(write_reason)) >= 10),
	CONSTRAINT chk_impersonation_started CHECK ((started_at IS NULL) = (expires_at IS NULL)),
	CONSTRAINT chk_impersonation_used CHECK (started_at IS NULL OR code_used_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_impersonation_sessions_code_hash ON impersonation_sessions (code_hash);
CREATE INDEX IF NOT EXISTS idx_impersonation_sessions_business ON impersonation_sessions (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_impersonation_sessions_open ON impersonation_sessions (admin_id) WHERE ended_at IS NULL;

ALTER TABLE platform_audit_log DROP CONSTRAINT IF EXISTS fk_platform_audit_log_impersonation;
ALTER TABLE platform_audit_log ADD CONSTRAINT fk_platform_audit_log_impersonation
	FOREIGN KEY (impersonation_id) REFERENCES impersonation_sessions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_platform_audit_log_impersonation ON platform_audit_log (impersonation_id) WHERE impersonation_id IS NOT NULL;

-- +migrate Down

DROP INDEX IF EXISTS idx_platform_audit_log_impersonation;
ALTER TABLE platform_audit_log DROP CONSTRAINT IF EXISTS fk_platform_audit_log_impersonation;
UPDATE platform_audit_log SET impersonation_id = NULL WHERE impersonation_id IS NOT NULL;
DROP TABLE IF EXISTS impersonation_sessions;
