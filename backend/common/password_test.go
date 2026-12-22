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

func TestCheckSignInPassword(t *testing.T) {
	hash, err := HashPassword("Correct-horse-9")
	if err != nil {
		t.Fatal(err)
	}
	if !CheckSignInPassword(true, hash, "Correct-horse-9") {
		t.Error("the right password was refused")
	}
	if CheckSignInPassword(true, hash, "wrong") || CheckSignInPassword(true, "", "") {
		t.Error("a wrong password or an account without one was accepted")
	}
	// no account: always refused, even for the placeholder's own text
	if CheckSignInPassword(false, hash, "Correct-horse-9") || CheckSignInPassword(false, "", "no account has this password") {
		t.Error("a sign-in without an account was accepted")
	}
}
