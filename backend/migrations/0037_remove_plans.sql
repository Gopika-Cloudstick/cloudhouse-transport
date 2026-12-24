-- +migrate Up

-- Plans are no longer part of CloudHouse Transport. A business's subscription keeps its own price, currency, cycle
-- and grace period (they were always copied onto it), so it works without a plan. Subscriptions, their history,
-- charges and payments are kept as they are; only the plan catalogue and the links to it go.

-- the subscription history no longer names a plan
ALTER TABLE business_subscription_history DROP COLUMN IF EXISTS plan_id;
ALTER TABLE business_subscription_history DROP COLUMN IF EXISTS plan_name;
UPDATE business_subscription_history SET event = 'changed' WHERE event = 'plan_changed';

-- a subscription no longer points at a plan (drops fk to plans and idx_business_subscriptions_plan with it)
DROP INDEX IF EXISTS idx_business_subscriptions_plan;
ALTER TABLE business_subscriptions DROP COLUMN IF EXISTS plan_id;

-- the plan catalogue itself, with its unique name index and checks
DROP INDEX IF EXISTS uq_plans_name;
DROP TABLE IF EXISTS plans;

-- console audit entries about the plan catalogue (create / edit / delete a plan). They belong to no business and
-- hold no billing or financial data; entries about businesses' subscriptions, charges and payments stay.
DELETE FROM platform_audit_log WHERE action IN ('billing.plan_create', 'billing.plan_update', 'billing.plan_delete');

-- +migrate Down

-- Restores the shape only: removed plans, links and audit entries cannot be brought back (use the backup).
CREATE TABLE IF NOT EXISTS plans (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	price NUMERIC(14,2) NOT NULL,
	currency TEXT NOT NULL,
	cycle TEXT NOT NULL,
	trial_days INTEGER NOT NULL DEFAULT 0,
	grace_days INTEGER NOT NULL DEFAULT 7,
	max_staff INTEGER,
	modules JSONB NOT NULL DEFAULT '[]',
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	created_at TIMESTAMP NOT NULL,
	updated_at TIMESTAMP NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plans_name ON plans (lower(btrim(name)));
ALTER TABLE business_subscriptions ADD COLUMN IF NOT EXISTS plan_id INTEGER REFERENCES plans(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_business_subscriptions_plan ON business_subscriptions(plan_id);
ALTER TABLE business_subscription_history ADD COLUMN IF NOT EXISTS plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL;
ALTER TABLE business_subscription_history ADD COLUMN IF NOT EXISTS plan_name TEXT NOT NULL DEFAULT '';
UPDATE business_subscription_history SET event = 'plan_changed' WHERE event = 'changed';
