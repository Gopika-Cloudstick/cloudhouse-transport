-- +migrate Up

-- A business's look, set in the console's Branding step: colours, logo presentation, letterhead arrangement and type
-- (models.Brand). The app's accent and top bar and the invoice letterhead are drawn from it. '{}' is the default
-- CloudHouse Transport look, which every existing business keeps until a brand is saved for it.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS brand JSONB NOT NULL DEFAULT '{}';

-- +migrate Down
ALTER TABLE businesses DROP COLUMN IF EXISTS brand;
