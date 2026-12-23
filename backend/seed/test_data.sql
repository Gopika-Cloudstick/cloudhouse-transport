-- Sample data for trying every section of the app by hand. NOT a migration: run it yourself with psql, e.g.
--   psql -h localhost -U postgres -d cloudhouse_transport_test -f seed/test_data.sql
-- It only runs on a database whose name ends in "_test", with no customers, invoices, expenses or staff yet, and it
-- is all-or-nothing. Dates are relative to today, so the dashboard periods and overdue invoices always have data.
-- Every person, company, vehicle and account number is made up. Staff sign in with the password: Staff@1234
-- Everything is added to business #1 (the business created from the original settings by migration 0022).
\set ON_ERROR_STOP on
BEGIN;

DO $$
BEGIN
	IF current_database() NOT LIKE '%\_test' THEN
		RAISE EXCEPTION 'Refusing to add sample data to "%": the database name must end in _test', current_database();
	END IF;
	IF EXISTS (SELECT 1 FROM customers) OR EXISTS (SELECT 1 FROM invoices) OR EXISTS (SELECT 1 FROM expenses)
		OR (SELECT count(*) FROM business_memberships WHERE business_id = 1) > 1 THEN
		RAISE EXCEPTION 'This database already has customers, invoices, expenses or staff; nothing was added';
	END IF;
	IF NOT EXISTS (SELECT 1 FROM businesses WHERE id = 1) THEN
		RAISE EXCEPTION 'Business #1 does not exist: start the backend once first, so the migrations run';
	END IF;
	IF NOT EXISTS (SELECT 1 FROM business_memberships WHERE business_id = 1) THEN
		RAISE EXCEPTION 'Start the backend once first, so the first staff account exists';
	END IF;
END $$;

CREATE TEMP TABLE t ON COMMIT DROP AS SELECT (now() AT TIME ZONE 'Asia/Dubai')::date AS today;

-- Settings: bank block printed on invoices (kept if already filled in)
UPDATE settings SET bank_name = 'Emirates NBD', bank_account_name = 'CLOUDHOUSE TRANSPORT (TEST)', bank_account_no = '0000000000001',
	bank_iban = 'AE00 0000 0000 0000 0000 001', bank_branch = 'Deira', bank_swift = 'TESTAEXX'
WHERE business_id = 1 AND bank_name = '';

INSERT INTO banks (business_id, name)
SELECT 1, v.name FROM (VALUES ('Emirates NBD'), ('ADCB'), ('Mashreq Bank'), ('Dubai Islamic Bank')) AS v(name) ON CONFLICT DO NOTHING;

-- Staff: two active, one deactivated
INSERT INTO users (name, email, password_hash, role, phone, address, city, country, is_active, created_by)
SELECT v.name, v.email, '$2a$10$MzNkPF9/cx59VIh2gzNpBuqNJFESwLxVUbbNKCSggddAYabVVzndq', 'mechanic', v.phone, v.address, v.city, 'UAE', v.active,
	(SELECT min(user_id) FROM business_memberships WHERE business_id = 1)
FROM (VALUES
	('Test Staff One', 'staff1@example.com', '0500000101', 'Al Quoz Industrial 3', 'Dubai', true),
	('Test Staff Two', 'staff2@example.com', '0500000102', 'Industrial Area 11', 'Sharjah', true),
	('Test Staff Inactive', 'staff3@example.com', '0500000103', 'Mussafah M-14', 'Abu Dhabi', false)
) AS v(name, email, phone, address, city, active);

-- Their access to business #1 (role and active status live in the membership)
INSERT INTO business_memberships (user_id, business_id, role, is_active, created_by)
SELECT u.id, 1, u.role, u.is_active, u.created_by FROM users u WHERE u.email IN ('staff1@example.com', 'staff2@example.com', 'staff3@example.com')
ON CONFLICT DO NOTHING;

-- Databases created before the email invitations were removed still need activated_at for staff to sign in
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'activated_at') THEN
		UPDATE users SET activated_at = now() WHERE role = 'mechanic' AND activated_at IS NULL;
	END IF;
END $$;

-- Customers: 13, so the list has a second page. One inactive, one with no invoices (can be deleted), one with no company
INSERT INTO customers (business_id, name, company, phone, email, address, country, tax_id, notes, is_active) VALUES
	(1, 'Omar Test', 'Gulf Horizon Logistics LLC', '0510000001', 'omar@example.com', 'Warehouse 12, Al Quoz, Dubai', 'UAE', '100000000000001', 'Monthly contract customer', true),
	(1, 'Priya Test', 'Blue Dune Trading FZE', '0510000002', 'priya@example.com', 'Jebel Ali Free Zone, Dubai', 'UAE', '100000000000002', '', true),
	(1, 'John Test', 'Marina Build Contracting', '0510000003', 'john@example.com', 'Business Bay, Dubai', 'UAE', '100000000000003', 'Needs project name on invoices', true),
	(1, 'Fatima Test', 'Palm Fresh Foods LLC', '0510000004', 'fatima@example.com', 'Al Aweer Market, Dubai', 'UAE', '100000000000004', '', true),
	(1, 'Chen Test', 'Silk Route Shipping', '0510000005', 'chen@example.com', 'Port Rashid, Dubai', 'UAE', '100000000000005', '', true),
	(1, 'Sara Test', 'Desert Star Events', '0510000006', 'sara@example.com', 'Al Barsha, Dubai', 'UAE', '', 'Not VAT registered', true),
	(1, 'Ahmed Test', 'Northern Cement Supply', '0510000007', 'ahmed@example.com', 'Ras Al Khaimah', 'UAE', '100000000000007', '', true),
	(1, 'Maria Test', 'Creekside Furniture', '0510000008', 'maria@example.com', 'Deira, Dubai', 'UAE', '100000000000008', '', true),
	(1, 'David Test', 'Skyline Steel Works', '0510000009', 'david@example.com', 'Industrial Area 5, Sharjah', 'UAE', '100000000000009', '', true),
	(1, 'Individual Customer Test', '', '0510000010', '', 'Karama, Dubai', 'UAE', '', 'No company, email or TRN', true),
	(1, 'Layla Test', 'Oasis Water Delivery', '0510000011', 'layla@example.com', 'Ajman', 'UAE', '100000000000011', '', true),
	(1, 'No Invoices Test', 'New Customer Co', '0510000012', 'new@example.com', 'Dubai', 'UAE', '', 'Has no invoices, so it can be deleted', true),
	(1, 'Inactive Test', 'Closed Down Trading', '0510000013', 'inactive@example.com', 'Fujairah', 'UAE', '', 'Inactive: must not be offered for new invoices', false);

-- Vehicles: the first customer has several, every other customer has one
INSERT INTO vehicles (business_id, customer_id, vehicle_number, vehicle_type, model)
SELECT c.business_id, c.id, v.number, v.type, v.model
FROM (VALUES
	('0510000001', 'TEST A 10001', 'Truck', 'Mercedes Actros 2645'), ('0510000001', 'TEST A 10002', 'Trailer', 'Schmitz Cargobull'),
	('0510000001', 'TEST A 10003', 'Pickup', 'Toyota Hilux'), ('0510000002', 'TEST B 20001', 'Truck', 'Volvo FH16'),
	('0510000003', 'TEST C 30001', 'Tipper', 'MAN TGS 33.400'), ('0510000004', 'TEST D 40001', 'Reefer Truck', 'Isuzu FVR'),
	('0510000005', 'TEST E 50001', 'Trailer', 'Krone Box Liner'), ('0510000006', 'TEST F 60001', 'Bus', 'Toyota Coaster'),
	('0510000007', 'TEST G 70001', 'Bulker', 'Scania R450'), ('0510000008', 'TEST H 80001', 'Van', 'Nissan Urvan'),
	('0510000009', 'TEST J 90001', 'Low Bed', 'Mercedes Arocs'), ('0510000010', 'TEST K 11001', 'Pickup', 'Mitsubishi L200'),
	('0510000011', 'TEST L 12001', 'Tanker', 'Hino 500'), ('0510000012', 'TEST M 13001', '', ''), ('0510000013', 'TEST N 14001', 'Van', 'Ford Transit')
) AS v(phone, number, type, model)
JOIN customers c ON c.business_id = 1 AND c.phone = v.phone;

-- Invoices. ago = days before today it was issued, terms = days until due. outcome:
--   unpaid, partial, paid, closed (part paid, rest written off), cancelled, cancelled_paid (cancelled after a payment)
CREATE TEMP TABLE s_inv (ago int, vehicle text, terms int, vat numeric, qty numeric, price numeric, discount numeric, descr text, outcome text) ON COMMIT DROP;
INSERT INTO s_inv VALUES
	(320, 'TEST A 10001', 30, 5, 4, 1800, 0, 'Container transport, Jebel Ali to Al Quoz', 'paid'),
	(290, 'TEST B 20001', 30, 5, 2, 2500, 0, 'Dubai to Abu Dhabi full load', 'paid'),
	(260, 'TEST C 30001', 30, 5, 12, 450, 5, 'Sand delivery, per trip', 'paid'),
	(230, 'TEST D 40001', 15, 5, 6, 700, 0, 'Chilled goods delivery', 'paid'),
	(200, 'TEST E 50001', 30, 0, 1, 9500, 0, 'Export haulage (VAT not included)', 'paid'),
	(175, 'TEST G 70001', 30, 5, 8, 1250, 0, 'Cement bulker trips', 'closed'),
	(150, 'TEST A 10002', 30, 5, 3, 2200, 10, 'Trailer hire, per day', 'paid'),
	(130, 'TEST J 90001', 30, 5, 1, 12500, 0, 'Low bed heavy equipment move', 'partial'),
	(110, 'TEST F 60001', 7, 0, 2, 900, 0, 'Guest shuttle for event', 'cancelled'),
	(95, 'TEST H 80001', 15, 5, 5, 380, 0, 'Furniture delivery', 'paid'),
	(80, 'TEST L 12001', 30, 5, 20, 220, 0, 'Water tanker trips', 'unpaid'),
	(65, 'TEST B 20001', 30, 5, 3, 2500, 0, 'Dubai to Fujairah full load', 'partial'),
	(50, 'TEST N 14001', 30, 5, 1, 1400, 0, 'Van hire', 'cancelled_paid'),
	(42, 'TEST A 10001', 30, 5, 6, 1800, 0, 'Container transport, monthly contract', 'paid'),
	(36, 'TEST C 30001', 15, 5, 15, 450, 0, 'Aggregate delivery, per trip', 'unpaid'),
	(28, 'TEST K 11001', 7, 0, 1, 350, 0, 'House move, single trip', 'paid'),
	(24, 'TEST D 40001', 30, 5, 10, 700, 5, 'Chilled goods delivery', 'partial'),
	(18, 'TEST E 50001', 30, 5, 2, 4300, 0, 'Port Rashid container haulage', 'unpaid'),
	(13, 'TEST G 70001', 30, 5, 5, 1250, 0, 'Cement bulker trips', 'paid'),
	(9, 'TEST A 10003', 30, 5, 10, 260, 0, 'Pickup hire, per day', 'partial'),
	(6, 'TEST J 90001', 30, 5, 1, 8200, 0, 'Steel beam transport', 'unpaid'),
	(3, 'TEST H 80001', 15, 5, 3, 380, 0, 'Furniture delivery', 'paid'),
	(1, 'TEST L 12001', 30, 5, 12, 220, 0, 'Water tanker trips', 'unpaid'),
	(0, 'TEST A 10001', 30, 5, 4, 1850, 0, 'Container transport, Jebel Ali to Al Quoz', 'partial'),
	(0, 'TEST C 30001', 30, 5, 7, 450, 0, 'Sand delivery, per trip', 'unpaid');

CREATE TEMP TABLE s_new ON COMMIT DROP AS
SELECT s.*, row_number() OVER (ORDER BY s.ago DESC, s.vehicle) AS n, nextval('invoices_id_seq') AS invoice_id, v.id AS vehicle_id, v.customer_id
FROM s_inv s JOIN vehicles v ON v.business_id = 1 AND v.vehicle_number = s.vehicle;

INSERT INTO invoices (business_id, id, invoice_number, customer_id, vehicle_id, currency, issue_date, due_date, period_from, period_to, ref_number, attention, project_name, payment_terms, notes, created_at)
SELECT 1, s.invoice_id,
	concat_ws('-', NULLIF(st.invoice_prefix, ''), CASE WHEN st.invoice_include_year THEN extract(year FROM t.today)::text END,
		lpad((st.next_invoice_number + s.n - 1)::text, greatest(st.invoice_padding, length((st.next_invoice_number + s.n - 1)::text)), '0')),
	s.customer_id, s.vehicle_id, 'AED', t.today - s.ago, t.today - s.ago + s.terms,
	CASE WHEN s.n % 3 = 0 THEN t.today - s.ago - 30 END, CASE WHEN s.n % 3 = 0 THEN t.today - s.ago - 1 END,
	CASE WHEN s.n % 2 = 0 THEN 'PO-TEST-' || lpad(s.n::text, 3, '0') ELSE '' END,
	CASE WHEN s.n % 4 = 0 THEN 'Accounts Department' ELSE '' END,
	CASE WHEN s.vehicle = 'TEST C 30001' THEN 'Test Tower Phase 2' ELSE '' END,
	s.terms || ' days from invoice date', CASE WHEN s.n % 5 = 0 THEN 'Sample invoice for testing' ELSE '' END, now() - make_interval(days => s.ago)
FROM s_new s CROSS JOIN settings st CROSS JOIN t WHERE st.business_id = 1 ORDER BY s.n;

UPDATE settings SET next_invoice_number = next_invoice_number + (SELECT count(*) FROM s_new), updated_at = now() WHERE business_id = 1;

-- Line items: the main line, plus loading/waiting charges on every second invoice
INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, discount_percent, tax_percent, amount)
SELECT invoice_id, descr, qty, price, discount, vat, round(qty * price * (100 - discount) / 100, 2) FROM s_new ORDER BY n;
INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, discount_percent, tax_percent, amount)
SELECT invoice_id, 'Loading and waiting charges', 2, 125.50, 0, vat, 251.00 FROM s_new WHERE n % 2 = 0 ORDER BY n;

-- Deductions on two invoices
INSERT INTO invoice_deductions (invoice_id, description, amount)
SELECT invoice_id, 'Less: recovery of advance', 500 FROM s_new WHERE n IN (8, 14);
INSERT INTO invoice_deductions (invoice_id, description, amount)
SELECT invoice_id, 'Late delivery penalty', 150 FROM s_new WHERE n = 14;

UPDATE invoices i SET subtotal = x.subtotal, tax_total = x.tax, deduction_total = x.deduction, total = x.subtotal + x.tax - x.deduction
FROM (
	SELECT s.invoice_id, sum(it.amount) AS subtotal, sum(round(it.amount * it.tax_percent / 100, 2)) AS tax,
		COALESCE((SELECT sum(d.amount) FROM invoice_deductions d WHERE d.invoice_id = s.invoice_id), 0) AS deduction
	FROM s_new s JOIN invoice_items it ON it.invoice_id = s.invoice_id GROUP BY s.invoice_id
) x WHERE i.id = x.invoice_id;

-- Payments: 40% first; invoices that end up paid get the rest later. Never before the invoice date or after today
CREATE TEMP TABLE s_pay ON COMMIT DROP AS
SELECT s.invoice_id, s.n, 1 AS part, round(i.total * 0.4, 2) AS amount, least(i.issue_date + 5, t.today) AS paid_on
FROM s_new s JOIN invoices i ON i.id = s.invoice_id CROSS JOIN t WHERE s.outcome IN ('partial', 'paid', 'closed', 'cancelled_paid')
UNION ALL
SELECT s.invoice_id, s.n, 2, i.total - round(i.total * 0.4, 2), least(i.issue_date + 20, t.today)
FROM s_new s JOIN invoices i ON i.id = s.invoice_id CROSS JOIN t WHERE s.outcome = 'paid';

INSERT INTO payments (business_id, invoice_id, amount, paid_on, mode, bank_name, reference, notes, created_at)
SELECT 1, invoice_id, amount, paid_on, mode, CASE mode WHEN 'Bank Transfer' THEN 'Emirates NBD' WHEN 'Card' THEN 'ADCB' ELSE '' END,
	CASE WHEN mode = 'Cash' THEN '' ELSE 'TEST-PAY-' || lpad(n::text, 3, '0') || '-' || part END, CASE WHEN part = 1 THEN 'Part payment' ELSE '' END, paid_on + time '10:00'
FROM (SELECT *, (ARRAY['Cash', 'Bank Transfer', 'UPI', 'Card'])[1 + (n + part) % 4] AS mode FROM s_pay) p ORDER BY paid_on, n, part;

UPDATE invoices i SET paid_amount = COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.invoice_id = i.id), 0) WHERE i.id IN (SELECT invoice_id FROM s_new);
UPDATE invoices i SET status = CASE
		WHEN s.outcome LIKE 'cancelled%' THEN 'cancelled' WHEN s.outcome = 'closed' THEN 'closed'
		WHEN i.paid_amount >= i.total THEN 'paid' WHEN i.paid_amount > 0 THEN 'partial' ELSE 'unpaid' END,
	cancelled_at = CASE WHEN s.outcome LIKE 'cancelled%' THEN now() END,
	cancel_reason = CASE WHEN s.outcome LIKE 'cancelled%' THEN 'Customer cancelled the booking' ELSE '' END,
	closed_at = CASE WHEN s.outcome = 'closed' THEN now() END,
	close_note = CASE WHEN s.outcome = 'closed' THEN 'Customer will not pay the rest; written off' ELSE '' END,
	written_off = CASE WHEN s.outcome = 'closed' THEN i.total - i.paid_amount ELSE 0 END
FROM s_new s WHERE s.invoice_id = i.id;

-- Expense categories: one unused (can be deleted) and one inactive
INSERT INTO expense_categories (business_id, name, is_active) VALUES (1, 'Test Unused Category', true), (1, 'Test Inactive Category', false) ON CONFLICT DO NOTHING;

-- Expenses: every category and mode, by the first staff account and both active staff, spread over the year
INSERT INTO expenses (business_id, expense_date, category_id, description, amount, mode, bank_name, reference, notes, created_by, created_at, updated_at)
SELECT 1, t.today - e.ago, c.id, e.descr, e.amount, e.mode, CASE e.mode WHEN 'Bank Transfer' THEN 'Emirates NBD' WHEN 'Card' THEN 'ADCB' ELSE '' END,
	e.ref, e.notes, CASE e.who WHEN 'owner' THEN (SELECT min(user_id) FROM business_memberships WHERE business_id = 1) ELSE (SELECT id FROM users WHERE email = e.who || '@example.com') END,
	t.today - e.ago + time '09:00', t.today - e.ago + time '09:00'
FROM (VALUES
	(0, 'Fuel', 'Diesel for TEST A 10001', 420.00, 'Card', 'TEST-EXP-01', '', 'staff1'),
	(0, 'Tolls & Parking', 'Salik top-up', 100.00, 'UPI', '', '', 'staff2'),
	(1, 'Vehicle Maintenance & Repairs', 'Brake pads for TEST A 10002', 685.50, 'Cash', '', 'Both axles', 'staff1'),
	(2, 'Office Supplies', 'Printer paper and toner', 215.75, 'Card', 'TEST-EXP-04', '', 'owner'),
	(4, 'Fuel', 'Diesel for TEST B 20001', 510.00, 'Cash', '', '', 'staff2'),
	(7, 'Other', 'Driver uniforms', 340.00, 'Cash', '', '', 'owner'),
	(10, 'Utilities', 'Electricity and water', 890.25, 'Bank Transfer', 'TEST-EXP-07', '', 'owner'),
	(14, 'Rent', 'Yard and office rent', 3500.00, 'Bank Transfer', 'TEST-EXP-08', 'Monthly', 'owner'),
	(15, 'Salaries & Wages', 'Driver salaries', 6200.00, 'Bank Transfer', 'TEST-EXP-09', 'Monthly', 'owner'),
	(20, 'Fuel', 'Diesel for TEST C 30001', 465.00, 'Card', '', '', 'staff1'),
	(26, 'Vehicle Maintenance & Repairs', 'Oil change and filters', 390.00, 'UPI', '', '', 'staff2'),
	(33, 'Tolls & Parking', 'Port entry and parking', 75.00, 'Cash', '', '', 'staff1'),
	(45, 'Salaries & Wages', 'Driver salaries', 6200.00, 'Bank Transfer', 'TEST-EXP-13', 'Monthly', 'owner'),
	(60, 'Fuel', 'Diesel, fleet', 1280.00, 'Card', '', '', 'staff2'),
	(85, 'Vehicle Maintenance & Repairs', 'Two new tyres for TEST G 70001', 1750.00, 'Bank Transfer', 'TEST-EXP-15', '', 'owner'),
	(120, 'Rent', 'Yard and office rent', 3500.00, 'Bank Transfer', 'TEST-EXP-16', 'Monthly', 'owner'),
	(160, 'Utilities', 'Internet and phones', 399.00, 'UPI', '', '', 'owner'),
	(210, 'Fuel', 'Diesel, fleet', 1150.00, 'Cash', '', '', 'staff1'),
	(255, 'Other', 'Vehicle registration renewal', 820.00, 'Card', '', '', 'owner'),
	(300, 'Office Supplies', 'Office chairs', 560.00, 'Card', '', '', 'owner')
) AS e(ago, category, descr, amount, mode, ref, notes, who)
JOIN expense_categories c ON c.business_id = 1 AND c.name = e.category CROSS JOIN t
ORDER BY e.ago DESC;

COMMIT;
