-- +migrate Up

-- Optional SaaS billing pack. The tables always exist, but nothing reads them unless the API runs with
-- SAAS_BILLING_ENABLED=true; with the flag off no business is limited or blocked by billing. There is no payment
-- provider: charges and payments are recorded by platform admins (money received by bank transfer, cash, ...).
-- Businesses without a subscription are never limited.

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
	updated_at TIMESTAMP NOT NULL,
	CONSTRAINT chk_plans_name CHECK (length(btrim(name)) BETWEEN 2 AND 80),
	CONSTRAINT chk_plans_price CHECK (price >= 0),
	CONSTRAINT chk_plans_currency CHECK (currency ~ '^[A-Z]{3}$'),
	CONSTRAINT chk_plans_cycle CHECK (cycle IN ('monthly', 'yearly')),
	CONSTRAINT chk_plans_trial CHECK (trial_days BETWEEN 0 AND 365),
	CONSTRAINT chk_plans_grace CHECK (grace_days BETWEEN 0 AND 90),
	CONSTRAINT chk_plans_staff CHECK (max_staff IS NULL OR max_staff >= 1),
	CONSTRAINT chk_plans_modules CHECK (jsonb_typeof(modules) = 'array')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plans_name ON plans (lower(btrim(name)));

-- One current subscription per business. Price, currency and cycle are copied from the plan when it is assigned,
-- so changing a plan later does not change what existing customers pay.
CREATE TABLE IF NOT EXISTS business_subscriptions (
	id SERIAL PRIMARY KEY,
	business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
	plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
	status TEXT NOT NULL,
	price NUMERIC(14,2) NOT NULL,
	currency TEXT NOT NULL,
	cycle TEXT NOT NULL,
	starts_on DATE NOT NULL,
	period_end DATE,
	grace_days INTEGER NOT NULL DEFAULT 7,
	status_reason TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL,
	updated_at TIMESTAMP NOT NULL,
	CONSTRAINT chk_business_subscriptions_status CHECK (status IN ('trial', 'active', 'past_due', 'suspended', 'cancelled')),
	CONSTRAINT chk_business_subscriptions_price CHECK (price >= 0),
	CONSTRAINT chk_business_subscriptions_currency CHECK (currency ~ '^[A-Z]{3}$'),
	CONSTRAINT chk_business_subscriptions_cycle CHECK (cycle IN ('monthly', 'yearly')),
	CONSTRAINT chk_business_subscriptions_grace CHECK (grace_days BETWEEN 0 AND 90),
	CONSTRAINT chk_business_subscriptions_period CHECK (period_end IS NULL OR period_end >= starts_on),
	CONSTRAINT uq_business_subscriptions_business UNIQUE (business_id),
	CONSTRAINT uq_business_subscriptions_business_id UNIQUE (business_id, id)
);
CREATE INDEX IF NOT EXISTS idx_business_subscriptions_plan ON business_subscriptions(plan_id);

-- Every change of plan or status, for the console's history (the platform audit log has the same with the admin).
CREATE TABLE IF NOT EXISTS business_subscription_history (
	id SERIAL PRIMARY KEY,
	business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
	subscription_id INTEGER NOT NULL,
	event TEXT NOT NULL,
	plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
	plan_name TEXT NOT NULL DEFAULT '',
	from_status TEXT NOT NULL DEFAULT '',
	to_status TEXT NOT NULL DEFAULT '',
	reason TEXT NOT NULL DEFAULT '',
	admin_email TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL,
	CONSTRAINT fk_subscription_history_subscription FOREIGN KEY (business_id, subscription_id)
		REFERENCES business_subscriptions(business_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_subscription_history_business ON business_subscription_history(business_id, created_at DESC);

-- Charges raised to a business and payments recorded against them. No card or account details are stored.
CREATE TABLE IF NOT EXISTS business_charges (
	id SERIAL PRIMARY KEY,
	business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
	subscription_id INTEGER,
	description TEXT NOT NULL,
	amount NUMERIC(14,2) NOT NULL,
	currency TEXT NOT NULL,
	due_on DATE NOT NULL,
	status TEXT NOT NULL DEFAULT 'due',
	created_by_email TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL,
	paid_at TIMESTAMP,
	cancelled_at TIMESTAMP,
	CONSTRAINT chk_business_charges_description CHECK (length(btrim(description)) BETWEEN 2 AND 200),
	CONSTRAINT chk_business_charges_amount CHECK (amount > 0),
	CONSTRAINT chk_business_charges_currency CHECK (currency ~ '^[A-Z]{3}$'),
	CONSTRAINT chk_business_charges_status CHECK (status IN ('due', 'paid', 'cancelled')),
	CONSTRAINT uq_business_charges_business_id UNIQUE (business_id, id),
	CONSTRAINT fk_business_charges_subscription FOREIGN KEY (business_id, subscription_id)
		REFERENCES business_subscriptions(business_id, id)
);
CREATE INDEX IF NOT EXISTS idx_business_charges_business ON business_charges(business_id, due_on DESC);

CREATE TABLE IF NOT EXISTS business_payments (
	id SERIAL PRIMARY KEY,
	business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
	charge_id INTEGER NOT NULL,
	amount NUMERIC(14,2) NOT NULL,
	paid_on DATE NOT NULL,
	mode TEXT NOT NULL,
	reference TEXT NOT NULL DEFAULT '',
	recorded_by_email TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL,
	CONSTRAINT chk_business_payments_amount CHECK (amount > 0),
	CONSTRAINT chk_business_payments_mode CHECK (mode IN ('bank_transfer', 'cash', 'cheque', 'other')),
	CONSTRAINT chk_business_payments_reference CHECK (length(reference) <= 100),
	CONSTRAINT fk_business_payments_charge FOREIGN KEY (business_id, charge_id)
		REFERENCES business_charges(business_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_business_payments_business ON business_payments(business_id, charge_id);

-- +migrate Down

DROP TABLE IF EXISTS business_payments;
DROP TABLE IF EXISTS business_charges;
DROP TABLE IF EXISTS business_subscription_history;
DROP TABLE IF EXISTS business_subscriptions;
DROP TABLE IF EXISTS plans;
