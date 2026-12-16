package common

import (
	"strings"
	"testing"
	"unicode"
)

func TestPasswordError(t *testing.T) {
	cases := []struct {
		password, email string
		ok              bool
	}{
		{"short1", "", false},
		{"abcdefgh", "", false},
		{"12345678", "", false},
		{"abcdefg1", "", true},
		{"Pässwörd9", "", true},
		{"a1" + string(make([]byte, 80)), "", false},
		{"user1@x.com", "USER1@x.com", false},
	}
	for _, tc := range cases {
		if got := PasswordError(tc.password, tc.email) == ""; got != tc.ok {
			t.Errorf("PasswordError(%q, %q) ok=%v, want %v", tc.password, tc.email, got, tc.ok)
		}
	}
}

func TestGeneratePassword(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		password, err := GeneratePassword()
		if err != nil {
			t.Fatal(err)
		}
		if len(password) != 12 {
			t.Fatalf("length %d, want 12", len(password))
		}
		if msg := PasswordError(password, ""); msg != "" {
			t.Fatalf("generated password %q breaks the policy: %s", password, msg)
		}
		if !strings.ContainsFunc(password, unicode.IsUpper) || !strings.ContainsFunc(password, unicode.IsLower) || !strings.ContainsFunc(password, unicode.IsDigit) {
			t.Fatalf("generated password %q must mix upper case, lower case and digits", password)
		}
		if strings.ContainsAny(password, "0O1lI") {
			t.Fatalf("generated password %q contains a look-alike character", password)
		}
		if seen[password] {
			t.Fatalf("duplicate password %q", password)
		}
		seen[password] = true
	}
}
