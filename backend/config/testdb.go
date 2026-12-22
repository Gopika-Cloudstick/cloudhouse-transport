package config

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Databases that tests may migrate and fill with test rows. Nothing else is ever accepted: not the development
// database named in .env, and not production. The list is fixed in code on purpose, so it cannot be widened by an
// environment variable.
const (
	IntegrationTestDatabase = "cloudhouse_test"
	RehearsalTestDatabase   = "cloudhouse_rehearsal_test"
)

// CheckTestDatabaseName refuses a test database that is not the allowed one, or that is the application database
// named in DB_NAME or in a backend .env file (searched from the working directory upwards).
func CheckTestDatabaseName(name, allowed string) error {
	if name == "" {
		return fmt.Errorf("no test database is set")
	}
	if name != allowed {
		return fmt.Errorf("refusing to use database %q: only %q is allowed here", name, allowed)
	}
	for _, appDB := range applicationDatabases() {
		if strings.EqualFold(appDB, name) {
			return fmt.Errorf("refusing to use database %q: it is the application database", name)
		}
	}
	return nil
}

// VerifyConnectedDatabase checks that the open connection really is the expected database, before anything is changed.
func VerifyConnectedDatabase(expected string) error {
	if DB == nil {
		return fmt.Errorf("not connected")
	}
	var current string
	if err := DB.Raw("SELECT current_database()").Scan(&current).Error; err != nil {
		return fmt.Errorf("could not read the database name: %w", err)
	}
	if current != expected {
		return fmt.Errorf("connected to %q, expected %q", current, expected)
	}
	return nil
}

// applicationDatabases lists the DB_NAME values the application itself uses: the shell value (check before a test
// replaces it) and the value in every .env found from the working directory up to the filesystem root.
func applicationDatabases() []string {
	var names []string
	if name := os.Getenv("DB_NAME"); name != "" {
		names = append(names, name)
	}
	dir, err := os.Getwd()
	if err != nil {
		return names
	}
	for {
		for _, candidate := range []string{filepath.Join(dir, ".env"), filepath.Join(dir, "backend", ".env")} {
			if name := envFileValue(candidate, "DB_NAME"); name != "" {
				names = append(names, name)
			}
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return names
		}
		dir = parent
	}
}

func envFileValue(path, key string) string {
	file, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer file.Close()
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if value, ok := strings.CutPrefix(line, key+"="); ok {
			return strings.Trim(strings.TrimSpace(value), `"'`)
		}
	}
	return ""
}
