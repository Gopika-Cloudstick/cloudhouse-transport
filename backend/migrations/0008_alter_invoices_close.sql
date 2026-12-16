-- +migrate Up

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS close_note TEXT NOT NULL DEFAULT '';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS written_off NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_status;
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_status CHECK (status IN ('unpaid', 'partial', 'paid', 'cancelled', 'closed'));

-- +migrate Down

UPDATE invoices SET status = CASE WHEN paid_amount > 0 THEN 'partial' ELSE 'unpaid' END WHERE status = 'closed';
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS chk_invoices_status;
ALTER TABLE invoices ADD CONSTRAINT chk_invoices_status CHECK (status IN ('unpaid', 'partial', 'paid', 'cancelled'));
ALTER TABLE invoices DROP COLUMN IF EXISTS written_off;
ALTER TABLE invoices DROP COLUMN IF EXISTS close_note;
ALTER TABLE invoices DROP COLUMN IF EXISTS closed_at;
