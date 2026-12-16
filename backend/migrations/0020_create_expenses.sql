-- +migrate Up

-- Expense categories are managed by the admin (Settings). A category in use cannot be deleted, only deactivated.
CREATE TABLE expense_categories (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL,
	is_active BOOLEAN NOT NULL DEFAULT TRUE,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_expense_categories_name CHECK (length(btrim(name)) BETWEEN 1 AND 60)
);
CREATE UNIQUE INDEX uq_expense_categories_name ON expense_categories (lower(name));

INSERT INTO expense_categories (name) VALUES
	('Fuel'), ('Vehicle Maintenance & Repairs'), ('Salaries & Wages'), ('Rent'),
	('Utilities'), ('Office Supplies'), ('Tolls & Parking'), ('Other');

-- Money paid out by the business. Payment modes match the payments table.
CREATE TABLE expenses (
	id SERIAL PRIMARY KEY,
	expense_date DATE NOT NULL,
	category_id INTEGER NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
	description TEXT NOT NULL,
	amount NUMERIC(14,2) NOT NULL,
	currency TEXT NOT NULL DEFAULT 'AED',
	mode TEXT NOT NULL,
	bank_name TEXT NOT NULL DEFAULT '',
	reference TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
	updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_expenses_amount CHECK (amount > 0),
	CONSTRAINT chk_expenses_currency CHECK (currency = 'AED'),
	CONSTRAINT chk_expenses_mode CHECK (mode IN ('Cash', 'UPI', 'Card', 'Bank Transfer'))
);
CREATE INDEX idx_expenses_date ON expenses(expense_date);
CREATE INDEX idx_expenses_category_id ON expenses(category_id);
CREATE INDEX idx_expenses_mode ON expenses(mode);
CREATE INDEX idx_expenses_created_by ON expenses(created_by);

-- +migrate Down

DROP TABLE IF EXISTS expenses;
DROP TABLE IF EXISTS expense_categories;
