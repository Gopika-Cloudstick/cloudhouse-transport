-- +migrate Up

-- "Login as" in the console is one click per person, as in the POS console: a read-only support session no longer needs
-- a typed reason (every use is still in the activity log and on the business's Support access list). A reason that is
-- given still needs 10 characters, and a session that may change data still needs both of its reasons.
ALTER TABLE impersonation_sessions DROP CONSTRAINT IF EXISTS chk_impersonation_reason;
ALTER TABLE impersonation_sessions ADD CONSTRAINT chk_impersonation_reason
	CHECK ((mode = 'read' AND btrim(reason) = '') OR char_length(btrim(reason)) >= 10);

-- +migrate Down
UPDATE impersonation_sessions SET reason = 'Login as from the console' WHERE btrim(reason) = '';
ALTER TABLE impersonation_sessions DROP CONSTRAINT IF EXISTS chk_impersonation_reason;
ALTER TABLE impersonation_sessions ADD CONSTRAINT chk_impersonation_reason CHECK (char_length(btrim(reason)) >= 10);
