-- +migrate Up

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_status;
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_status CHECK (status IN ('unpaid', 'partial', 'paid', 'cancelled'));

-- +migrate Down

UPDATE invoices SET status = 'unpaid' WHERE status = 'cancelled';
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_status;
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_status CHECK (status IN ('unpaid', 'partial', 'paid'));
ALTER TABLE invoices DROP COLUMN IF EXISTS cancel_reason;
ALTER TABLE invoices DROP COLUMN IF EXISTS cancelled_at;
