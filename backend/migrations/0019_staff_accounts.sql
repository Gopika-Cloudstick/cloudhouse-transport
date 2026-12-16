-- +migrate Up

-- Staff (role 'mechanic') can now sign in with a password generated when they are added; it can be reset from Settings → Staff.
-- password_changed_at: set whenever a password is changed or reset; sessions (JWTs) issued before it are refused.
-- created_by: the admin who added the account.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- Emails are compared ignoring case. Skipped (with a notice) if case-only duplicates already exist.
-- +migrate StatementBegin
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM users GROUP BY lower(email) HAVING COUNT(*) > 1) THEN
		RAISE NOTICE 'Emails that differ only by case exist; resolve them, then create uq_users_email_lower';
	ELSE
		CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (lower(email));
	END IF;
END $$;
-- +migrate StatementEnd

-- +migrate Down

DROP INDEX IF EXISTS uq_users_email_lower;
ALTER TABLE users DROP COLUMN IF EXISTS created_by;
ALTER TABLE users DROP COLUMN IF EXISTS password_changed_at;
