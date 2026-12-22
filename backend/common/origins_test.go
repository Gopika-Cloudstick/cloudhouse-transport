package common

import (
	"reflect"
	"testing"
)

func env(values map[string]string) func(string) string {
	return func(key string) string { return values[key] }
}

func TestAllowedOriginsNeverAllowEveryone(t *testing.T) {
	origins, warnings := AllowedOrigins(env(nil))
	if !reflect.DeepEqual(origins, DevelopmentOrigins) || len(warnings) != 1 {
		t.Fatalf("nothing configured: %v %v", origins, warnings)
	}
	for _, origin := range origins {
		if origin == "*" {
			t.Fatal("every origin allowed")
		}
	}
	origins, warnings = AllowedOrigins(env(map[string]string{"FRONTEND_URL": "*", "ADMIN_WEB_URL": "https://*.example.com"}))
	if !reflect.DeepEqual(origins, DevelopmentOrigins) || len(warnings) != 3 {
		t.Fatalf("wildcards: %v %v", origins, warnings)
	}
}

func TestAllowedOriginsFromConfiguration(t *testing.T) {
	origins, warnings := AllowedOrigins(env(map[string]string{
		"FRONTEND_URL":  " https://app.example.com/ , ftp://files.example.com",
		"ADMIN_WEB_URL": "https://console.example.com",
	}))
	if !reflect.DeepEqual(origins, []string{"https://app.example.com", "https://console.example.com"}) || len(warnings) != 1 {
		t.Fatalf("configured: %v %v", origins, warnings)
	}
}
