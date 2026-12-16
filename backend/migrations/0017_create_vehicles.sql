-- +migrate Up

CREATE TABLE vehicles (
	id SERIAL PRIMARY KEY,
	customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
	vehicle_number TEXT NOT NULL,
	vehicle_type TEXT NOT NULL DEFAULT '',
	model TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT uq_vehicles_customer_id_vehicle_number UNIQUE (customer_id, vehicle_number)
);

CREATE INDEX idx_vehicles_customer_id ON vehicles(customer_id);

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE RESTRICT;

CREATE INDEX idx_invoices_vehicle_id ON invoices(vehicle_id);

-- +migrate Down

DROP INDEX IF EXISTS idx_invoices_vehicle_id;
ALTER TABLE invoices DROP COLUMN IF EXISTS vehicle_id;
DROP TABLE IF EXISTS vehicles;
