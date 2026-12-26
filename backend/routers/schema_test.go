package routers_test

// Database-level tenancy rules, read from the live schema so that every future table (drivers, trips, fleet …) is
// checked automatically as soon as it has a business_id column.

import (
	"strings"
	"testing"

	"cloudhouse-transport/config"
)

// businessTables are the tables of business data. Left out: memberships (they link users to businesses) and the
// platform's own records about a business (audit, support sessions, exports, deletions), which are kept with
// business_id cleared when the business is permanently deleted, and are never reachable through business routes.
func businessTables(t *testing.T) []string {
	t.Helper()
	var tables []string
	config.DB.Raw(`SELECT c.table_name FROM information_schema.columns c
		JOIN information_schema.tables tb ON tb.table_name = c.table_name AND tb.table_schema = c.table_schema
		WHERE c.table_schema = 'public' AND c.column_name = 'business_id' AND tb.table_type = 'BASE TABLE'
		AND c.table_name NOT IN ('business_memberships', 'platform_audit_log', 'impersonation_sessions', 'business_exports', 'business_deletions')
		ORDER BY c.table_name`).Scan(&tables)
	if len(tables) < 9 {
		t.Fatalf("expected at least 9 business tables, found %v", tables)
	}
	return tables
}

func TestSchemaBusinessColumns(t *testing.T) {
	var defaultsDropped int64
	config.DB.Raw("SELECT count(*) FROM gorp_migrations WHERE id LIKE '0028_%'").Scan(&defaultsDropped)
	for _, table := range businessTables(t) {
		var col struct {
			IsNullable    string
			ColumnDefault *string
		}
		config.DB.Raw(`SELECT is_nullable, column_default FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = ? AND column_name = 'business_id'`, table).Scan(&col)
		if col.IsNullable != "NO" {
			t.Errorf("%s.business_id must be NOT NULL", table)
		}
		// DEFAULT 1 only bridges the release before 0028; new code always sets business_id itself.
		if col.ColumnDefault != nil && (defaultsDropped > 0 || *col.ColumnDefault != "1") {
			t.Errorf("%s.business_id has default %q", table, *col.ColumnDefault)
		}
		var fk int64
		config.DB.Raw(`SELECT count(*) FROM pg_constraint c
			WHERE c.conrelid = ?::regclass AND c.contype = 'f' AND c.confrelid = 'businesses'::regclass`, table).Scan(&fk)
		if fk == 0 {
			t.Errorf("%s.business_id has no foreign key to businesses", table)
		}
		var indexed int64
		config.DB.Raw(`SELECT count(*) FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
			WHERE i.indrelid = ?::regclass AND a.attname = 'business_id'`, table).Scan(&indexed)
		if indexed == 0 {
			t.Errorf("%s has no index starting with business_id", table)
		}
	}
}

// Every foreign key between two business tables includes business_id on both sides, so the database itself refuses
// a link between businesses.
func TestSchemaForeignKeysIncludeBusiness(t *testing.T) {
	tables := map[string]bool{}
	for _, table := range businessTables(t) {
		tables[table] = true
	}
	var fks []struct {
		Name, Child, Parent, Columns string
	}
	config.DB.Raw(`SELECT c.conname AS name, c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent,
		(SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM unnest(c.conkey) k JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k) AS columns
		FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`).Scan(&fks)
	checked := 0
	for _, fk := range fks {
		if !tables[fk.Child] || !tables[fk.Parent] {
			continue
		}
		checked++
		if !strings.Contains(","+fk.Columns+",", ",business_id,") {
			t.Errorf("foreign key %s (%s -> %s on %s) does not include business_id", fk.Name, fk.Child, fk.Parent, fk.Columns)
		}
	}
	if checked < 6 {
		t.Errorf("expected at least 6 foreign keys between business tables, checked %d", checked)
	}
}

// uniqueWithinBusiness lists unique rules without business_id that still never span two businesses.
var uniqueWithinBusiness = map[string]bool{
	"uq_settings_legacy_id":                  true, // only business #1 may keep id 1 (chk_settings_legacy_id), dropped in 0028
	"uq_vehicles_customer_id_vehicle_number": true, // a customer belongs to exactly one business
}

// Every unique rule on a business table includes business_id: names and numbers are unique within a business only.
func TestSchemaUniqueRulesIncludeBusiness(t *testing.T) {
	for _, table := range businessTables(t) {
		var indexes []struct{ Name, Definition string }
		config.DB.Raw(`SELECT i.relname AS name, pg_get_indexdef(x.indexrelid) AS definition FROM pg_index x
			JOIN pg_class i ON i.oid = x.indexrelid WHERE x.indrelid = ?::regclass AND x.indisunique AND NOT x.indisprimary`, table).Scan(&indexes)
		for _, index := range indexes {
			if !strings.Contains(index.Definition, "business_id") && !uniqueWithinBusiness[index.Name] {
				t.Errorf("unique index %s on %s does not include business_id: %s", index.Name, table, index.Definition)
			}
		}
	}
}

// The composite foreign keys refuse cross-business links even when application code is bypassed.
func TestDatabaseRefusesCrossBusinessLinks(t *testing.T) {
	a := newTenant(t, "DA", "AED")
	b := newTenant(t, "DB", "AED")
	for _, c := range []struct {
		label, sql string
		args       []interface{}
	}{
		{"invoice in A for B's customer", `INSERT INTO invoices (business_id, invoice_number, customer_id, currency, issue_date, due_date, status, subtotal, tax_total, total, paid_amount)
			VALUES (?, 'X-ISO-1', ?, 'AED', CURRENT_DATE, CURRENT_DATE, 'unpaid', 0, 0, 0, 0)`, []interface{}{a.ID, b.Customer}},
		{"vehicle in A for B's customer", `INSERT INTO vehicles (business_id, customer_id, vehicle_number) VALUES (?, ?, 'X ISO 1')`, []interface{}{a.ID, b.Customer}},
		{"payment in A on B's invoice", `INSERT INTO payments (business_id, invoice_id, amount, paid_on, mode) VALUES (?, ?, 1, CURRENT_DATE, 'Cash')`, []interface{}{a.ID, b.Invoice}},
		{"expense in A with B's category", `INSERT INTO expenses (business_id, expense_date, category_id, description, amount, currency, mode, created_by)
			VALUES (?, CURRENT_DATE, ?, 'x', 1, 'AED', 'Cash', ?)`, []interface{}{a.ID, b.Category, a.AdminID}},
		{"attachment in A on B's expense", `INSERT INTO expense_attachments (business_id, expense_id, file_name, content_type, size_bytes, data, uploaded_by)
			VALUES (?, ?, 'x.pdf', 'application/pdf', 1, 'x', ?)`, []interface{}{a.ID, b.Expense, a.AdminID}},
		{"invoice moved to B keeping A's customer", `UPDATE invoices SET business_id = ?, invoice_number = 'X-MOVE-1' WHERE id = ?`, []interface{}{b.ID, a.Invoice}},
		{"row without a business", `INSERT INTO banks (business_id, name) VALUES (0, 'Nobody')`, nil},
	} {
		tx := config.DB.Begin()
		err := tx.Exec(c.sql, c.args...).Error
		tx.Rollback()
		if err == nil {
			t.Errorf("%s: the database accepted it", c.label)
		} else if !strings.Contains(err.Error(), "23503") {
			t.Errorf("%s: refused for another reason than a foreign key: %v", c.label, err)
		}
	}
	// controls: the same statements with A's own records are accepted, so the refusals above come from the business
	for _, c := range []struct {
		label, sql string
		args       []interface{}
	}{
		{"invoice in A for A's customer", `INSERT INTO invoices (business_id, invoice_number, customer_id, currency, issue_date, due_date, status, subtotal, tax_total, total, paid_amount)
			VALUES (?, 'X-ISO-1', ?, 'AED', CURRENT_DATE, CURRENT_DATE, 'unpaid', 0, 0, 0, 0)`, []interface{}{a.ID, a.Customer}},
		{"vehicle in A for A's customer", `INSERT INTO vehicles (business_id, customer_id, vehicle_number) VALUES (?, ?, 'X ISO 1')`, []interface{}{a.ID, a.Customer}},
		{"payment in A on A's invoice", `INSERT INTO payments (business_id, invoice_id, amount, paid_on, mode) VALUES (?, ?, 1, CURRENT_DATE, 'Cash')`, []interface{}{a.ID, a.Invoice}},
		{"expense in A with A's category", `INSERT INTO expenses (business_id, expense_date, category_id, description, amount, currency, mode, created_by)
			VALUES (?, CURRENT_DATE, ?, 'x', 1, 'AED', 'Cash', ?)`, []interface{}{a.ID, a.Category, a.AdminID}},
		{"attachment in A on A's expense", `INSERT INTO expense_attachments (business_id, expense_id, file_name, content_type, size_bytes, data, uploaded_by)
			VALUES (?, ?, 'x.pdf', 'application/pdf', 1, 'x', ?)`, []interface{}{a.ID, a.Expense, a.AdminID}},
	} {
		tx := config.DB.Begin()
		err := tx.Exec(c.sql, c.args...).Error
		tx.Rollback()
		if err != nil {
			t.Errorf("control %s: %v", c.label, err)
		}
	}
	// the same names and numbers are fine in two businesses
	tx := config.DB.Begin()
	defer tx.Rollback()
	if err := tx.Exec(`INSERT INTO banks (business_id, name) VALUES (?, ?)`, b.ID, a.BankName).Error; err != nil {
		t.Errorf("same bank name in another business: %v", err)
	}
}
