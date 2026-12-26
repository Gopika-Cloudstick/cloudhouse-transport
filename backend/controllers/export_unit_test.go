package controllers

import "testing"

// TestCSVCell: text a spreadsheet would run as a formula is neutralised; numbers stay numbers.
func TestCSVCell(t *testing.T) {
	for value, want := range map[interface{}]string{
		"=SUM(A1:A9)": "'=SUM(A1:A9)", "+971": "'+971", "-cmd": "'-cmd", "@x": "'@x", "plain": "plain",
		-150.5: "-150.5", 42.0: "42", true: "true",
	} {
		if got := csvCell(value); got != want {
			t.Errorf("csvCell(%v) = %q, want %q", value, got, want)
		}
	}
	if csvCell(nil) != "" {
		t.Error("nil is not empty")
	}
}
