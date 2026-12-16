-- +migrate Up

-- Payment modes are now Cash, UPI, Card and Bank Transfer. Existing rows move to the closest remaining mode.
-- The old constraint (0009) does not allow UPI, so it has to be dropped before the rows are moved.
ALTER TABLE payments DROP CONSTRAINT IF EXISTS chk_payments_mode;
UPDATE payments SET mode = 'Bank Transfer' WHERE mode = 'Cheque';
UPDATE payments SET mode = 'UPI' WHERE mode = 'Online Link';
ALTER TABLE payments ADD CONSTRAINT chk_payments_mode CHECK (mode IN ('Cash', 'UPI', 'Card', 'Bank Transfer'));

-- +migrate Down

ALTER TABLE payments DROP CONSTRAINT IF EXISTS chk_payments_mode;
ALTER TABLE payments ADD CONSTRAINT chk_payments_mode CHECK (mode IN ('Cash', 'Bank Transfer', 'Cheque', 'Card', 'Online Link'));
