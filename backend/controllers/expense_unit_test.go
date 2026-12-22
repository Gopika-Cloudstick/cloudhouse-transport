package controllers

import (
	"testing"
	"time"

	"github.com/shopspring/decimal"
)

func TestWeekStartIsMonday(t *testing.T) {
	for day := 14; day <= 20; day++ { // 14 Dec 2026 is a Monday
		date := time.Date(2026, 12, day, 0, 0, 0, 0, time.UTC)
		if got := weekStart(date); got.Day() != 14 || got.Weekday() != time.Monday {
			t.Errorf("weekStart(%s)=%s", date.Format(dateLayout), got.Format(dateLayout))
		}
	}
}

func TestCleanExpenseInput(t *testing.T) {
	today := time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC)
	valid := func() ExpenseInput {
		return ExpenseInput{ExpenseDate: today.Format(dateLayout), CategoryID: 1, Description: "  Diesel   refill ", Amount: decimal.RequireFromString("120.50"), Mode: "Cash"}
	}
	in := valid()
	if _, msg := cleanExpenseInput(&in, today); msg != "" || in.Description != "Diesel refill" {
		t.Fatalf("valid input rejected: %q (%q)", msg, in.Description)
	}
	bad := []func(*ExpenseInput){
		func(i *ExpenseInput) { i.ExpenseDate = "" },
		func(i *ExpenseInput) { i.ExpenseDate = today.AddDate(0, 0, 1).Format(dateLayout) },
		func(i *ExpenseInput) { i.ExpenseDate = "1999-12-31" },
		func(i *ExpenseInput) { i.CategoryID = 0 },
		func(i *ExpenseInput) { i.Description = " " },
		func(i *ExpenseInput) { i.Amount = decimal.Zero },
		func(i *ExpenseInput) { i.Amount = decimal.RequireFromString("-5") },
		func(i *ExpenseInput) { i.Amount = decimal.RequireFromString("1.234") },
		func(i *ExpenseInput) { i.Amount = decimal.RequireFromString("1000000000000") },
		func(i *ExpenseInput) { i.Mode = "Cheque" },
	}
	for n, mutate := range bad {
		in := valid()
		mutate(&in)
		if _, msg := cleanExpenseInput(&in, today); msg == "" {
			t.Errorf("case %d should be rejected", n)
		}
	}
}
