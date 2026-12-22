-- Read-only checks after the multi-business migrations (0022 onwards). Changes nothing; run it any time, e.g.
--   psql -h localhost -U postgres -d <database> -f seed/verify_tenancy.sql
-- Every row must show ok = true. See docs/TENANCY_MIGRATION_RUNBOOK.md for what to do when one does not.
SELECT check_name, ok, detail FROM (
	SELECT 1 AS n, 'business #1 exists' AS check_name, EXISTS (SELECT 1 FROM businesses WHERE id = 1) AS ok, '' AS detail
	UNION ALL
	SELECT 2, 'every business has exactly one settings row',
		NOT EXISTS (SELECT 1 FROM businesses b WHERE (SELECT count(*) FROM settings s WHERE s.business_id = b.id) <> 1),
		(SELECT coalesce(string_agg(b.id::text, ','), '') FROM businesses b WHERE (SELECT count(*) FROM settings s WHERE s.business_id = b.id) <> 1)
	UNION ALL
	SELECT 3, 'every account that can sign in has a membership',
		NOT EXISTS (SELECT 1 FROM users u WHERE u.role IN ('admin', 'mechanic') AND NOT EXISTS (SELECT 1 FROM business_memberships m WHERE m.user_id = u.id)),
		(SELECT coalesce(string_agg(u.id::text, ','), '') FROM users u WHERE u.role IN ('admin', 'mechanic') AND NOT EXISTS (SELECT 1 FROM business_memberships m WHERE m.user_id = u.id))
	UNION ALL
	SELECT 4, 'membership role and status match users (compatibility period)',
		NOT EXISTS (SELECT 1 FROM users u JOIN business_memberships m ON m.user_id = u.id WHERE m.role <> u.role OR m.is_active IS DISTINCT FROM u.is_active),
		(SELECT coalesce(string_agg(u.id::text, ','), '') FROM users u JOIN business_memberships m ON m.user_id = u.id WHERE m.role <> u.role OR m.is_active IS DISTINCT FROM u.is_active)
	UNION ALL
	SELECT 5, 'every active business has an active admin',
		NOT EXISTS (SELECT 1 FROM businesses b WHERE b.status = 'active' AND NOT EXISTS (
			SELECT 1 FROM business_memberships m JOIN users u ON u.id = m.user_id WHERE m.business_id = b.id AND m.role = 'admin' AND m.is_active AND u.is_active)),
		(SELECT coalesce(string_agg(b.id::text, ','), '') FROM businesses b WHERE b.status = 'active' AND NOT EXISTS (
			SELECT 1 FROM business_memberships m JOIN users u ON u.id = m.user_id WHERE m.business_id = b.id AND m.role = 'admin' AND m.is_active AND u.is_active))
	UNION ALL
	SELECT 6, 'vehicles belong to a customer of the same business',
		NOT EXISTS (SELECT 1 FROM vehicles v JOIN customers c ON c.id = v.customer_id WHERE c.business_id <> v.business_id), ''
	UNION ALL
	SELECT 7, 'invoices use a customer and vehicle of the same business',
		NOT EXISTS (SELECT 1 FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE c.business_id <> i.business_id)
		AND NOT EXISTS (SELECT 1 FROM invoices i JOIN vehicles v ON v.id = i.vehicle_id WHERE v.business_id <> i.business_id), ''
	UNION ALL
	SELECT 8, 'payments belong to an invoice of the same business',
		NOT EXISTS (SELECT 1 FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.business_id <> p.business_id), ''
	UNION ALL
	SELECT 9, 'expenses and attachments stay in one business',
		NOT EXISTS (SELECT 1 FROM expenses e JOIN expense_categories c ON c.id = e.category_id WHERE c.business_id <> e.business_id)
		AND NOT EXISTS (SELECT 1 FROM expense_attachments a JOIN expenses e ON e.id = a.expense_id WHERE e.business_id <> a.business_id), ''
	UNION ALL
	SELECT 10, 'invoice amounts use the business currency',
		NOT EXISTS (SELECT 1 FROM invoices i JOIN businesses b ON b.id = i.business_id WHERE i.currency <> b.currency)
		AND NOT EXISTS (SELECT 1 FROM expenses e JOIN businesses b ON b.id = e.business_id WHERE e.currency <> b.currency),
		(SELECT coalesce(string_agg(DISTINCT i.business_id::text, ','), '') FROM invoices i JOIN businesses b ON b.id = i.business_id WHERE i.currency <> b.currency)
	UNION ALL
	SELECT 11, 'the next invoice number is above every number already used',
		NOT EXISTS (SELECT 1 FROM settings s JOIN invoices i ON i.business_id = s.business_id
			WHERE i.invoice_number = concat_ws('-', NULLIF(s.invoice_prefix, ''),
				CASE WHEN s.invoice_include_year THEN extract(year FROM (now() AT TIME ZONE (SELECT timezone FROM businesses WHERE id = s.business_id)))::text END,
				lpad(s.next_invoice_number::text, greatest(s.invoice_padding, length(s.next_invoice_number::text)), '0'))), ''
) checks ORDER BY n;
