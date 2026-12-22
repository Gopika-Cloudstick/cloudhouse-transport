package modules

import "testing"

func TestEnabledFollowsDefaultsCoreAndDependencies(t *testing.T) {
	on := Enabled(map[string]bool{})
	for _, m := range All() {
		if on[m.Key] != (m.Core || m.DefaultEnabled) {
			t.Errorf("%s default: %v", m.Key, on[m.Key])
		}
	}
	on = Enabled(map[string]bool{Dashboard: false, Customers: false, Invoices: true})
	if !on[Dashboard] {
		t.Error("core modules cannot be turned off")
	}
	if on[Invoices] {
		t.Error("invoices must be off when customers is off")
	}
}

func TestNormalize(t *testing.T) {
	if _, msg := Normalize([]string{Invoices}); msg == "" {
		t.Error("invoices without customers must be refused")
	}
	if _, msg := Normalize([]string{"gps"}); msg == "" {
		t.Error("unknown module must be refused")
	}
	choice, msg := Normalize([]string{Customers, Invoices})
	if msg != "" || !choice[Dashboard] || !choice[Invoices] || choice[Expenses] {
		t.Errorf("normalize: %v %q", choice, msg)
	}
}

func TestFilterPermissions(t *testing.T) {
	on := Enabled(map[string]bool{Expenses: false})
	got := Filter([]string{"expense.create", "dashboard.finance", "invoice.view", "settings.manage", "bank.view"}, on)
	want := "bank.view,invoice.view,settings.manage"
	if joined := join(got); joined != want {
		t.Errorf("filter: %s, want %s", joined, want)
	}
	if ForPermission("settings.manage") != "" || ForPermission("payment.create") != Invoices {
		t.Error("permission to module mapping")
	}
}

func join(list []string) string {
	out := ""
	for i, s := range list {
		if i > 0 {
			out += ","
		}
		out += s
	}
	return out
}
