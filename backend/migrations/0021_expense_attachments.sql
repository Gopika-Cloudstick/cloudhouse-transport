-- +migrate Up

-- Receipts and bills attached to an expense. The file itself is kept in the database so it is backed up with the
-- expense and removed with it. Size and type limits are enforced by the server (controllers/expense_attachment.go).
CREATE TABLE expense_attachments (
	id SERIAL PRIMARY KEY,
	expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
	file_name TEXT NOT NULL,
	content_type TEXT NOT NULL,
	size_bytes INTEGER NOT NULL,
	data BYTEA NOT NULL,
	uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_expense_attachments_name CHECK (length(btrim(file_name)) BETWEEN 1 AND 150),
	CONSTRAINT chk_expense_attachments_type CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT chk_expense_attachments_size CHECK (size_bytes > 0 AND size_bytes = octet_length(data))
);
CREATE INDEX idx_expense_attachments_expense_id ON expense_attachments(expense_id);

-- +migrate Down

DROP TABLE IF EXISTS expense_attachments;
