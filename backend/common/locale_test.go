package common

import (
	"testing"
	"time"
)

func TestLookupCurrency(t *testing.T) {
	for _, code := range []string{"AED", "aed", " SAR "} {
		if _, ok := LookupCurrency(code); !ok {
			t.Errorf("%q should be supported", code)
		}
	}
	for _, code := range []string{"", "OMR", "KWD", "XYZ"} {
		if _, ok := LookupCurrency(code); ok {
			t.Errorf("%q should not be supported", code)
		}
	}
	for _, currency := range SupportedCurrencies() {
		if currency.Decimals != 2 {
			t.Errorf("%s has %d decimals; amounts are stored with 2", currency.Code, currency.Decimals)
		}
	}
}

func TestLoadLocation(t *testing.T) {
	for _, name := range []string{"Asia/Dubai", "Asia/Riyadh", "America/New_York", "UTC"} {
		if _, err := LoadLocation(name); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	for _, name := range []string{"", "Local", "Mars/Olympus", "Asia/Dubai/x"} {
		if _, err := LoadLocation(name); err == nil {
			t.Errorf("%q should be refused", name)
		}
	}
	if MustLocation("nonsense").String() != DefaultTimezone {
		t.Error("an unknown zone should fall back to the default zone")
	}
}

func TestTodayInFollowsTheZone(t *testing.T) {
	for _, name := range []string{"Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Dubai"} {
		location := MustLocation(name)
		want := time.Now().In(location)
		got := TodayIn(location)
		if got.Location() != time.UTC || got.Hour() != 0 {
			t.Errorf("%s: today must be midnight UTC, got %v", name, got)
		}
		// allow for the test running exactly at midnight in that zone
		if got.Format("2006-01-02") != want.Format("2006-01-02") && got.Format("2006-01-02") != want.Add(-time.Minute).Format("2006-01-02") {
			t.Errorf("%s: today %s, want %s", name, got.Format("2006-01-02"), want.Format("2006-01-02"))
		}
	}
	// UTC+14 and UTC-11 are always on different calendar days (25 hours apart)
	if TodayIn(MustLocation("Pacific/Kiritimati")).Equal(TodayIn(MustLocation("Pacific/Pago_Pago"))) {
		t.Error("zones 25 hours apart must have different dates")
	}
}
