// Package modules is the list of the app's modules: what each one is called, what it needs, which permissions belong
// to it and whether a new business gets it. Adding a module (drivers, trips, fleet, fuel logs …) means adding an entry
// here with its permissions and routes; tenancy, auth and the console pick it up from this list.
package modules

import "sort"

// Module is one part of the app that can be turned on or off per business.
type Module struct {
	Key            string   `json:"key"`
	Name           string   `json:"name"`
	Description    string   `json:"description"`
	DependsOn      []string `json:"depends_on"`
	Core           bool     `json:"core"`
	DefaultEnabled bool     `json:"-"`
	Permissions    []string `json:"-"`
}

const (
	Dashboard = "dashboard"
	Customers = "customers"
	Invoices  = "invoices"
	Expenses  = "expenses"
	Staff     = "staff"
)

// registry is in display order. Permissions not listed under any module (settings, banks) are always available.
var registry = []Module{
	{Key: Dashboard, Name: "Dashboard", Description: "Home screen with billing and payment figures.", Core: true, DefaultEnabled: true,
		Permissions: []string{"dashboard.view"}},
	{Key: Customers, Name: "Customers & vehicles", Description: "Customer records and their vehicles.", DefaultEnabled: true,
		Permissions: []string{"customer.view", "customer.create", "customer.edit", "customer.delete"}},
	{Key: Invoices, Name: "Invoices & payments", Description: "Invoices, payments received, overdue tracking.", DependsOn: []string{Customers}, DefaultEnabled: true,
		Permissions: []string{"invoice.view", "invoice.create", "invoice.edit", "invoice.manage", "invoice.delete", "payment.create", "payment.delete"}},
	{Key: Expenses, Name: "Expenses", Description: "Money paid out, receipts, categories and the financial overview.", DefaultEnabled: true,
		Permissions: []string{"expense.create", "expense.view_all", "expense.view_own", "expense.edit", "expense.delete", "expense_category.manage", "dashboard.finance"}},
	{Key: Staff, Name: "Staff accounts", Description: "Lets the Business Admin add and manage staff in the app.", DefaultEnabled: true,
		Permissions: []string{"staff.manage"}},
}

var (
	byKey        = map[string]Module{}
	byPermission = map[string]string{}
)

func init() {
	for _, m := range registry {
		if _, dup := byKey[m.Key]; dup {
			panic("modules: duplicate key " + m.Key)
		}
		byKey[m.Key] = m
		for _, p := range m.Permissions {
			if other, dup := byPermission[p]; dup {
				panic("modules: permission " + p + " is in " + other + " and " + m.Key)
			}
			byPermission[p] = m.Key
		}
	}
	for _, m := range registry {
		for _, d := range m.DependsOn {
			if _, ok := byKey[d]; !ok {
				panic("modules: " + m.Key + " depends on unknown module " + d)
			}
		}
	}
}

// All returns the modules in display order.
func All() []Module {
	return append([]Module{}, registry...)
}

// Get returns a module by key.
func Get(key string) (Module, bool) {
	m, ok := byKey[key]
	return m, ok
}

// ForPermission is the module a permission belongs to, or "" when it is always available.
func ForPermission(permission string) string {
	return byPermission[permission]
}

// Enabled works out which modules are on from the stored choices: a stored row wins, otherwise the module's
// default; core modules are always on. A module whose dependency is off is off too.
func Enabled(stored map[string]bool) map[string]bool {
	on := map[string]bool{}
	for _, m := range registry {
		value, ok := stored[m.Key]
		on[m.Key] = m.Core || (ok && value) || (!ok && m.DefaultEnabled)
	}
	changed := true
	for changed {
		changed = false
		for _, m := range registry {
			for _, d := range m.DependsOn {
				if on[m.Key] && !on[d] {
					on[m.Key], changed = false, true
				}
			}
		}
	}
	return on
}

// Normalize turns a requested list of modules into a full, consistent choice: core modules on, unknown keys
// reported, and dependencies required (not silently added, so the console shows what is wrong).
func Normalize(requested []string) (map[string]bool, string) {
	choice := map[string]bool{}
	for _, m := range registry {
		choice[m.Key] = m.Core
	}
	for _, key := range requested {
		if _, ok := byKey[key]; !ok {
			return nil, "Unknown module " + key
		}
		choice[key] = true
	}
	for _, m := range registry {
		if !choice[m.Key] {
			continue
		}
		for _, d := range m.DependsOn {
			if !choice[d] {
				return nil, byKey[m.Key].Name + " needs " + byKey[d].Name
			}
		}
	}
	return choice, ""
}

// Defaults is the choice for a new business when none is given.
func Defaults() map[string]bool {
	choice := map[string]bool{}
	for _, m := range registry {
		choice[m.Key] = m.Core || m.DefaultEnabled
	}
	return choice
}

// Keys returns the keys that are on, in display order.
func Keys(on map[string]bool) []string {
	keys := []string{}
	for _, m := range registry {
		if on[m.Key] {
			keys = append(keys, m.Key)
		}
	}
	return keys
}

// Filter keeps the permissions whose module is on (and those that belong to no module).
func Filter(permissions []string, on map[string]bool) []string {
	out := []string{}
	for _, p := range permissions {
		if key := byPermission[p]; key == "" || on[key] {
			out = append(out, p)
		}
	}
	sort.Strings(out)
	return out
}
