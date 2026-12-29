-- +migrate Up

-- How a business uses CloudHouse Transport: with the mobile app, or on the website. The console's "Login as" follows it:
-- a website business is signed in on its website, a mobile business is shown the real app in a preview window.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS app_type TEXT NOT NULL DEFAULT 'mobile';
ALTER TABLE businesses DROP CONSTRAINT IF EXISTS chk_businesses_app_type;
ALTER TABLE businesses ADD CONSTRAINT chk_businesses_app_type CHECK (app_type IN ('mobile', 'web'));

-- +migrate Down
ALTER TABLE businesses DROP CONSTRAINT IF EXISTS chk_businesses_app_type;
ALTER TABLE businesses DROP COLUMN IF EXISTS app_type;
