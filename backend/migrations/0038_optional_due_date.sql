-- +migrate Up

-- An invoice has a due date only when one was agreed with the customer. NULL means "invoice on due".
ALTER TABLE invoices ALTER COLUMN due_date DROP NOT NULL;

-- The form used to fill in "30 days after today" by itself. Those dates are taken off the existing invoices too. The
-- removed date is kept here, only so that this change can be undone.
ALTER TABLE invoices ADD COLUMN automatic_due_date DATE;

-- Automatic: exactly 30 days after the day the invoice was created, on the business's own calendar (created_at is UTC).
-- A due date on the invoice date was printed as "On receipt", which is the same as having none. Any other date was
-- chosen by someone and stays.
-- +migrate StatementBegin
DO $$
BEGIN
	IF to_regclass('businesses') IS NOT NULL THEN
		UPDATE invoices i SET automatic_due_date = i.due_date, due_date = NULL
		FROM businesses b
		WHERE b.id = i.business_id
			AND (i.due_date = (i.created_at AT TIME ZONE 'UTC' AT TIME ZONE b.timezone)::date + 30 OR i.due_date = i.issue_date);
	ELSE
		UPDATE invoices SET automatic_due_date = due_date, due_date = NULL
		WHERE due_date = (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dubai')::date + 30 OR due_date = issue_date;
	END IF;
END $$;
-- +migrate StatementEnd

-- +migrate Down

-- the invoice date may have been edited since, so the restored date is never before it
UPDATE invoices SET due_date = GREATEST(COALESCE(automatic_due_date, issue_date), issue_date) WHERE due_date IS NULL;
ALTER TABLE invoices DROP COLUMN IF EXISTS automatic_due_date;
ALTER TABLE invoices ALTER COLUMN due_date SET NOT NULL;
