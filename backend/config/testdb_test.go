package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestCheckTestDatabaseName(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, ".env"), []byte("DB_HOST=localhost\nDB_NAME=cloudhouse_test\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	wd, _ := os.Getwd()
	t.Cleanup(func() { _ = os.Chdir(wd) })

	// outside any project with a .env: only the allowed name passes
	empty := t.TempDir()
	if err := os.Chdir(empty); err != nil {
		t.Fatal(err)
	}
	t.Setenv("DB_NAME", "")
	for _, c := range []struct {
		name, allowed string
		ok            bool
	}{
		{"cloudhouse_test", IntegrationTestDatabase, true},
		{"cloudhouse_rehearsal_test", RehearsalTestDatabase, true},
		{"", IntegrationTestDatabase, false},
		{"cloudhouse_transport_test", IntegrationTestDatabase, false},
		{"cloudhouse_rehearsal_test", IntegrationTestDatabase, false},
		{"cloudhouse_test", RehearsalTestDatabase, false},
		{"CLOUDHOUSE_TEST", IntegrationTestDatabase, false},
		{"postgres", IntegrationTestDatabase, false},
	} {
		if err := CheckTestDatabaseName(c.name, c.allowed); (err == nil) != c.ok {
			t.Errorf("CheckTestDatabaseName(%q, %q) = %v, want ok=%v", c.name, c.allowed, err, c.ok)
		}
	}

	// the application's own database (shell DB_NAME or a .env above the working directory) is refused even if allowed
	t.Setenv("DB_NAME", "cloudhouse_test")
	if CheckTestDatabaseName("cloudhouse_test", IntegrationTestDatabase) == nil {
		t.Error("the database in DB_NAME must be refused")
	}
	t.Setenv("DB_NAME", "")
	sub := filepath.Join(dir, "routers")
	_ = os.Mkdir(sub, 0o700)
	if err := os.Chdir(sub); err != nil {
		t.Fatal(err)
	}
	if CheckTestDatabaseName("cloudhouse_test", IntegrationTestDatabase) == nil {
		t.Error("the database named in a parent .env must be refused")
	}
}
