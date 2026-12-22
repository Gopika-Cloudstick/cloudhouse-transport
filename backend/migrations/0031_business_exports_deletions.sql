-- +migrate Up

-- Business data exports. A platform admin asks for one; the background maintenance worker builds a ZIP archive in
-- EXPORT_DIR (outside the web root, never served statically) and records its checksum. The file can be downloaded
-- only through the platform API until it expires, then the worker removes it. Names are copied so the history still
-- reads well after the business is permanently deleted.
CREATE TABLE IF NOT EXISTS business_exports (
	id SERIAL PRIMARY KEY,
	business_id INTEGER REFERENCES businesses(id) ON DELETE SET NULL,
	business_name TEXT NOT NULL,
	business_code TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'pending',
	reason TEXT NOT NULL,
	requested_by INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
	requested_by_email TEXT NOT NULL,
	file_name TEXT NOT NULL DEFAULT '',
	size_bytes BIGINT NOT NULL DEFAULT 0,
	sha256 TEXT NOT NULL DEFAULT '',
	manifest JSONB,
	error TEXT NOT NULL DEFAULT '',
	attempts INTEGER NOT NULL DEFAULT 0,
	started_at TIMESTAMP,
	completed_at TIMESTAMP,
	expires_at TIMESTAMP,
	downloaded_at TIMESTAMP,
	download_count INTEGER NOT NULL DEFAULT 0,
	created_at TIMESTAMP NOT NULL,
	CONSTRAINT chk_business_exports_status CHECK (status IN ('pending', 'running', 'completed', 'failed', 'expired')),
	CONSTRAINT chk_business_exports_reason CHECK (length(btrim(reason)) BETWEEN 5 AND 500),
	CONSTRAINT chk_business_exports_completed CHECK (status <> 'completed' OR (file_name <> '' AND sha256 <> '' AND completed_at IS NOT NULL AND expires_at IS NOT NULL)),
	CONSTRAINT chk_business_exports_file CHECK (file_name = '' OR file_name ~ '^export-[0-9]+-[0-9a-f]{32}\.zip$')
);
-- one export at a time per business
CREATE UNIQUE INDEX IF NOT EXISTS uq_business_exports_open ON business_exports(business_id) WHERE status IN ('pending', 'running');
CREATE INDEX IF NOT EXISTS idx_business_exports_business ON business_exports(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_business_exports_work ON business_exports(status) WHERE status IN ('pending', 'running', 'completed');

-- Permanent deletion of a business. Requested (scheduled) on an archived business with a completed export, after a
-- waiting period it is confirmed, and only then the background worker deletes the data, in one transaction. The row
-- is the evidence of who asked, who confirmed, when it ran and how many rows went; it keeps no business data.
CREATE TABLE IF NOT EXISTS business_deletions (
	id SERIAL PRIMARY KEY,
	business_id INTEGER REFERENCES businesses(id) ON DELETE SET NULL,
	deleted_business_id INTEGER NOT NULL,
	business_name TEXT NOT NULL,
	business_code TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'scheduled',
	reason TEXT NOT NULL,
	export_id INTEGER REFERENCES business_exports(id) ON DELETE SET NULL,
	requested_by INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
	requested_by_email TEXT NOT NULL,
	requested_at TIMESTAMP NOT NULL,
	purge_after TIMESTAMP NOT NULL,
	cancelled_by INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
	cancelled_by_email TEXT NOT NULL DEFAULT '',
	cancelled_at TIMESTAMP,
	cancel_reason TEXT NOT NULL DEFAULT '',
	confirmed_by INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
	confirmed_by_email TEXT NOT NULL DEFAULT '',
	confirmed_at TIMESTAMP,
	confirm_export_id INTEGER REFERENCES business_exports(id) ON DELETE SET NULL,
	attempts INTEGER NOT NULL DEFAULT 0,
	last_error TEXT NOT NULL DEFAULT '',
	started_at TIMESTAMP,
	completed_at TIMESTAMP,
	counts JSONB,
	CONSTRAINT chk_business_deletions_status CHECK (status IN ('scheduled', 'cancelled', 'confirmed', 'running', 'completed', 'failed')),
	CONSTRAINT chk_business_deletions_reason CHECK (length(btrim(reason)) BETWEEN 5 AND 500),
	CONSTRAINT chk_business_deletions_wait CHECK (purge_after >= requested_at + INTERVAL '30 days'),
	CONSTRAINT chk_business_deletions_cancelled CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL),
	CONSTRAINT chk_business_deletions_confirmed CHECK (status NOT IN ('confirmed', 'running', 'completed') OR (confirmed_at IS NOT NULL AND confirmed_at >= purge_after)),
	CONSTRAINT chk_business_deletions_completed CHECK (status <> 'completed' OR completed_at IS NOT NULL)
);
-- at most one deletion in progress per business
CREATE UNIQUE INDEX IF NOT EXISTS uq_business_deletions_open ON business_deletions(deleted_business_id) WHERE status IN ('scheduled', 'confirmed', 'running', 'failed');
CREATE INDEX IF NOT EXISTS idx_business_deletions_business ON business_deletions(deleted_business_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_business_deletions_work ON business_deletions(status) WHERE status IN ('confirmed', 'running');

-- +migrate Down

-- the export files themselves live outside the database; the maintenance worker removes files no export row refers to.
-- Without the deletion workflow a scheduled deletion cannot go on, so the business's markers are cleared with it
-- (the business stays archived and keeps all its data).
UPDATE businesses SET deletion_requested_at = NULL, purge_after = NULL WHERE deletion_requested_at IS NOT NULL;
DROP TABLE IF EXISTS business_deletions;
DROP TABLE IF EXISTS business_exports;
