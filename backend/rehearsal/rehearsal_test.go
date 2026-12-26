package rehearsal_test

// Migration rehearsal on a restored copy of real data. It runs only against cloudhouse_rehearsal_test:
//
//	REHEARSAL_DB_HOST=localhost REHEARSAL_DB_PORT=5432 REHEARSAL_DB_USER=... REHEARSAL_DB_PASSWORD=... \
//	REHEARSAL_DB_NAME=cloudhouse_rehearsal_test go test -count=1 -v ./rehearsal/
//
// Starting from 0021 (or from an empty database, which is first brought to 0021), it:
//  1. records the schema and a fingerprint of every row;
//  2. applies every later migration and checks that no data changed and every row is in business #1;
//  3. undoes them back to 0021 and checks that schema and data are exactly as recorded;
//  4. applies them again and checks again.
// The database is left fully migrated.

import (
	"fmt"
	"os"
	"strings"
	"testing"

	migrate "github.com/rubenv/sql-migrate"

	"cloudhouse-transport/config"
)

const baseline = "0021_expense_attachments.sql"

// Columns added by the tenancy migrations; the fingerprint leaves them out so data before and after compare equal.
var addedColumns = []string{"business_id", "tax_label", "tax_id_label", "invoice_footer_note", "default_payment_terms", "last_login_at"}

var dataTables = []string{"users", "customers", "vehicles", "invoices", "invoice_items", "invoice_deductions", "payments", "banks",
	"expense_categories", "expenses", "expense_attachments", "settings"}

func TestMain(m *testing.M) {
	name := os.Getenv("REHEARSAL_DB_NAME")
	if name == "" {
		fmt.Println("skipping the migration rehearsal: REHEARSAL_DB_NAME is not set")
		os.Exit(0)
	}
	if err := config.CheckTestDatabaseName(name, config.RehearsalTestDatabase); err != nil {
		fmt.Println("rehearsal stopped:", err)
		os.Exit(1)
	}
	for _, key := range []string{"HOST", "PORT", "USER", "PASSWORD", "NAME"} {
		os.Setenv("DB_"+key, os.Getenv("REHEARSAL_DB_"+key))
	}
	if os.Getenv("SSL_MODE") == "" {
		os.Setenv("SSL_MODE", "disable")
	}
	config.Connect()
	if err := config.VerifyConnectedDatabase(config.RehearsalTestDatabase); err != nil {
		fmt.Println("rehearsal stopped:", err)
		os.Exit(1)
	}
	os.Exit(m.Run())
}

func source() migrate.MigrationSource {
	return &migrate.FileMigrationSource{Dir: "../migrations"}
}

func applied(t *testing.T) []string {
	t.Helper()
	var ids []string
	config.DB.Raw("SELECT id FROM gorp_migrations ORDER BY id").Scan(&ids)
	return ids
}

func run(t *testing.T, direction migrate.MigrationDirection, max int) int {
	t.Helper()
	sqlDB, err := config.DB.DB()
	if err != nil {
		t.Fatal(err)
	}
	n, err := migrate.ExecMax(sqlDB, "postgres", source(), direction, max)
	if err != nil {
		t.Fatalf("migration failed: %v", err)
	}
	return n
}

// schema describes every table, column, constraint and index (not gorp_migrations).
func schema(t *testing.T) string {
	t.Helper()
	var parts []string
	for _, query := range []string{
		`SELECT table_name || '.' || column_name || ' ' || data_type || ' null=' || is_nullable || ' default=' || coalesce(column_default, '')
			FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> 'gorp_migrations' ORDER BY table_name, column_name`,
		`SELECT conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) FROM pg_constraint
			WHERE connamespace = 'public'::regnamespace AND conrelid::regclass::text <> 'gorp_migrations' ORDER BY 1`,
		`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename <> 'gorp_migrations' ORDER BY indexname`,
	} {
		var rows []string
		if err := config.DB.Raw(query).Scan(&rows).Error; err != nil {
			t.Fatalf("schema: %v", err)
		}
		parts = append(parts, strings.Join(rows, "\n"))
	}
	return strings.Join(parts, "\n----\n")
}

// fingerprint is a count and checksum of every row of every data table, without the columns the migrations add.
func fingerprint(t *testing.T) map[string]string {
	t.Helper()
	strip := "'" + strings.Join(addedColumns, "' - '") + "'"
	out := map[string]string{}
	for _, table := range dataTables {
		var row struct {
			Rows int64
			Sum  string
		}
		drop := strip
		if table == "settings" {
			// settings.id was the constant 1 of the single settings row; 0028 drops it (the key is business_id)
			drop += " - 'id'"
		}
		query := fmt.Sprintf(`SELECT count(*) AS rows, coalesce(md5(string_agg((to_jsonb(x) - %s)::text, '|' ORDER BY (to_jsonb(x) - %s)::text)), '') AS sum FROM %s x`,
			drop, drop, table)
		if err := config.DB.Raw(query).Scan(&row).Error; err != nil {
			t.Fatalf("fingerprint %s: %v", table, err)
		}
		out[table] = fmt.Sprintf("%d:%s", row.Rows, row.Sum)
	}
	var sequences []string
	// the id sequences of the data tables: tables the migrations add have their own, which are not business data
	var owned []string
	for _, table := range dataTables {
		owned = append(owned, table+"_id_seq")
	}
	config.DB.Raw(`SELECT sequencename || '=' || coalesce(last_value, 0) FROM pg_sequences WHERE schemaname = 'public' AND sequencename IN ? ORDER BY 1`, owned).Scan(&sequences)
	out["sequences"] = strings.Join(sequences, ",")
	return out
}

func compare(t *testing.T, step string, want, got map[string]string) {
	t.Helper()
	for key, value := range want {
		if got[key] != value {
			t.Errorf("%s: %s changed: %s -> %s", step, key, value, got[key])
		}
	}
}

// verifyTenancy checks the migrated data: everything is in business #1 and every account has its membership.
func verifyTenancy(t *testing.T, step string) {
	t.Helper()
	var checks []struct {
		CheckName string
		Ok        bool
		Detail    string
	}
	script, err := os.ReadFile("../seed/verify_tenancy.sql")
	if err != nil {
		t.Fatal(err)
	}
	query := string(script)
	query = query[strings.Index(query, "SELECT check_name"):]
	if err := config.DB.Raw(strings.TrimSuffix(strings.TrimSpace(query), ";")).Scan(&checks).Error; err != nil {
		t.Fatalf("%s: verify_tenancy.sql: %v", step, err)
	}
	if len(checks) < 10 {
		t.Fatalf("%s: verify_tenancy.sql returned %d checks", step, len(checks))
	}
	var users int64
	config.DB.Raw("SELECT count(*) FROM users").Scan(&users)
	for _, check := range checks {
		// A fresh install has no accounts until the backend creates the first admin, after the migrations.
		if users == 0 && check.CheckName == "every active business has an active admin" {
			continue
		}
		if !check.Ok {
			t.Errorf("%s: check failed: %s %s", step, check.CheckName, check.Detail)
		}
	}
	for _, table := range dataTables {
		if table == "users" || table == "invoice_items" || table == "invoice_deductions" {
			continue
		}
		var outside int64
		config.DB.Raw("SELECT count(*) FROM " + table + " WHERE business_id <> 1").Scan(&outside)
		if outside > 0 {
			t.Errorf("%s: %d rows of %s are not in business #1", step, outside, table)
		}
	}
}

func TestMigrationRehearsal(t *testing.T) {
	ids := applied(t)
	if len(ids) == 0 || ids[len(ids)-1] < baseline {
		t.Logf("bringing the database to %s first", baseline)
		var all []*migrate.Migration
		all, err := source().FindMigrations()
		if err != nil {
			t.Fatal(err)
		}
		target := 0
		for i, m := range all {
			if m.Id == baseline {
				target = i + 1
			}
		}
		run(t, migrate.Up, target-len(ids))
		ids = applied(t)
	}
	if ids[len(ids)-1] != baseline {
		t.Fatalf("the rehearsal must start at %s, the database is at %s", baseline, ids[len(ids)-1])
	}
	schema0, data0 := schema(t), fingerprint(t)
	t.Logf("baseline: %v", data0)

	n := run(t, migrate.Up, 0)
	t.Logf("applied %d migrations, now at %s", n, applied(t)[len(applied(t))-1])
	compare(t, "after migrating", data0, fingerprint(t))
	verifyTenancy(t, "after migrating")
	migrated := schema(t)

	undone := run(t, migrate.Down, n)
	if undone != n || applied(t)[len(applied(t))-1] != baseline {
		t.Fatalf("undo stopped early: undid %d of %d, at %s", undone, n, applied(t)[len(applied(t))-1])
	}
	if got := schema(t); got != schema0 {
		t.Errorf("schema after undo differs from the baseline:\n%s", diff(schema0, got))
	}
	compare(t, "after undo", data0, fingerprint(t))

	if again := run(t, migrate.Up, 0); again != n {
		t.Errorf("re-applied %d migrations, want %d", again, n)
	}
	compare(t, "after migrating again", data0, fingerprint(t))
	verifyTenancy(t, "after migrating again")
	if got := schema(t); got != migrated {
		t.Errorf("schema after migrating again differs:\n%s", diff(migrated, got))
	}
}

func diff(want, got string) string {
	wantLines, gotLines := map[string]bool{}, map[string]bool{}
	for _, line := range strings.Split(want, "\n") {
		wantLines[line] = true
	}
	for _, line := range strings.Split(got, "\n") {
		gotLines[line] = true
	}
	var out []string
	for line := range wantLines {
		if !gotLines[line] {
			out = append(out, "- "+line)
		}
	}
	for line := range gotLines {
		if !wantLines[line] {
			out = append(out, "+ "+line)
		}
	}
	return strings.Join(out, "\n")
}
