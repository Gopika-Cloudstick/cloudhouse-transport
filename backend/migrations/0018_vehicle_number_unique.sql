-- +migrate Up

-- A vehicle number belongs to one customer across the whole application (compared ignoring case and surrounding spaces).
-- If duplicates already exist the index is skipped (the application still rejects new ones); resolve them, then create the index by hand.
-- +migrate StatementBegin
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM vehicles GROUP BY UPPER(TRIM(vehicle_number)) HAVING COUNT(*) > 1) THEN
		RAISE NOTICE 'Duplicate vehicle numbers exist across customers; resolve them, then create idx_vehicles_number_unique';
	ELSE
		CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicles_number_unique ON vehicles (UPPER(TRIM(vehicle_number)));
	END IF;
END $$;
-- +migrate StatementEnd

-- +migrate Down

DROP INDEX IF EXISTS idx_vehicles_number_unique;
