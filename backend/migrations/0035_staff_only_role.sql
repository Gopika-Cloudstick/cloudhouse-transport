-- +migrate Up

-- Every account that works in a business is Staff (stored as 'mechanic'). There is no business-level admin role: the
-- platform's Super Admins live in platform_admins and are not touched here.
--
-- What changes: the role of each former 'admin' account becomes 'mechanic', in its membership and in users.role (kept
-- in step for the compatibility period). Nothing is deleted: the accounts keep their business, password, active status,
-- expenses and history. Staff hold every permission (auth/permissions.go), so these accounts can still do everything
-- they could before. Their open sessions end once, because a token carries the role it was issued for; they sign in
-- again with the same email and password.
UPDATE business_memberships SET role = 'mechanic' WHERE role = 'admin';
UPDATE users SET role = 'mechanic' WHERE role = 'admin';

-- From now on a membership can only be Staff, and a new users row is Staff unless told otherwise.
ALTER TABLE business_memberships DROP CONSTRAINT IF EXISTS chk_business_memberships_role;
ALTER TABLE business_memberships ADD CONSTRAINT chk_business_memberships_role CHECK (role = 'mechanic');
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'mechanic';

-- Support sessions opened for a former admin can no longer start or continue (their target's role has changed); they
-- are ended the way a role change ends them. Their rows, like every finished session, keep target_role as it was then:
-- that is the record of what happened, so chk_impersonation_role still accepts the old value.
UPDATE impersonation_sessions SET ended_at = NOW(), ended_by = 'member_unavailable'
	WHERE target_role = 'admin' AND ended_at IS NULL;

-- +migrate Down
-- Puts the old constraint and default back and makes each business's earliest member its admin again (which account
-- was the admin is not recorded, and the earliest member is the one provisioning created).
ALTER TABLE business_memberships DROP CONSTRAINT IF EXISTS chk_business_memberships_role;
ALTER TABLE business_memberships ADD CONSTRAINT chk_business_memberships_role CHECK (role IN ('admin', 'mechanic'));
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'admin';
UPDATE business_memberships m SET role = 'admin'
	WHERE m.user_id = (SELECT min(f.user_id) FROM business_memberships f WHERE f.business_id = m.business_id);
UPDATE users u SET role = 'admin' WHERE EXISTS (SELECT 1 FROM business_memberships m WHERE m.user_id = u.id AND m.role = 'admin');
