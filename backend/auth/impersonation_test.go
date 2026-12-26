package auth

import (
	"strings"
	"testing"
)

func TestSupportCodes(t *testing.T) {
	if len(supportAlphabet) != 32 {
		t.Fatalf("the alphabet has %d symbols, want 32 for unbiased codes", len(supportAlphabet))
	}
	seen := map[rune]bool{}
	for _, r := range supportAlphabet {
		if seen[r] || strings.ContainsRune("01IO", r) {
			t.Fatalf("symbol %q repeated or ambiguous", r)
		}
		seen[r] = true
	}
	codes := map[string]bool{}
	for i := 0; i < 2000; i++ {
		code, err := NewSupportCode()
		if err != nil {
			t.Fatal(err)
		}
		if len(code) != SupportCodeLength || strings.Trim(code, supportAlphabet) != "" {
			t.Fatalf("bad code %q", code)
		}
		if codes[code] {
			t.Fatalf("code %q repeated", code)
		}
		codes[code] = true
	}
}

func TestSupportCodeHash(t *testing.T) {
	LoadSecret(strings.Repeat("a", 40))
	hash := HashSupportCode("ABCD2345")
	if hash == "ABCD2345" || len(hash) != 64 {
		t.Fatalf("hash %q", hash)
	}
	if HashSupportCode("abcd-2345") != hash || HashSupportCode(" ABCD 2345 ") != hash {
		t.Error("the same code typed differently must give the same hash")
	}
	if HashSupportCode("ABCD2346") == hash {
		t.Error("different codes, same hash")
	}
	LoadSecret(strings.Repeat("b", 40))
	if HashSupportCode("ABCD2345") == hash {
		t.Error("the hash must depend on the server secret")
	}
}
