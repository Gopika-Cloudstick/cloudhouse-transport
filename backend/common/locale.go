package common

import (
	"errors"
	"sort"
	"strings"
	"sync"
	"time"

	// The IANA time zone database is built into the binary, so business time zones work on every host (Windows and
	// minimal Linux images have no zoneinfo of their own).
	_ "time/tzdata"
)

// Currency describes a currency a business can use. Amounts are stored with 2 decimals (NUMERIC(14,2)), so only
// currencies with 2 minor digits are offered; 3-decimal currencies need a change to how money is stored.
type Currency struct {
	Code      string `json:"code"`
	Symbol    string `json:"symbol"`
	Name      string `json:"name"`
	MajorName string `json:"major_name"` // used when the amount is written in words, e.g. "Dirhams"
	MinorName string `json:"minor_name"` // e.g. "Fils"
	Decimals  int    `json:"decimals"`
}

var currencies = map[string]Currency{
	"AED": {Code: "AED", Symbol: "AED", Name: "UAE Dirham", MajorName: "Dirhams", MinorName: "Fils", Decimals: 2},
	"SAR": {Code: "SAR", Symbol: "SAR", Name: "Saudi Riyal", MajorName: "Riyals", MinorName: "Halalas", Decimals: 2},
	"QAR": {Code: "QAR", Symbol: "QAR", Name: "Qatari Riyal", MajorName: "Riyals", MinorName: "Dirhams", Decimals: 2},
	"INR": {Code: "INR", Symbol: "INR", Name: "Indian Rupee", MajorName: "Rupees", MinorName: "Paise", Decimals: 2},
	"USD": {Code: "USD", Symbol: "USD", Name: "US Dollar", MajorName: "Dollars", MinorName: "Cents", Decimals: 2},
	"EUR": {Code: "EUR", Symbol: "EUR", Name: "Euro", MajorName: "Euros", MinorName: "Cents", Decimals: 2},
	"GBP": {Code: "GBP", Symbol: "GBP", Name: "Pound Sterling", MajorName: "Pounds", MinorName: "Pence", Decimals: 2},
}

// DefaultCurrency and DefaultTimezone are what business #1 has always used.
const (
	DefaultCurrency = "AED"
	DefaultTimezone = "Asia/Dubai"
)

// LookupCurrency returns the currency with this code (upper case), if it is supported.
func LookupCurrency(code string) (Currency, bool) {
	currency, ok := currencies[strings.ToUpper(strings.TrimSpace(code))]
	return currency, ok
}

// SupportedCurrencies lists the supported currencies by code.
func SupportedCurrencies() []Currency {
	list := make([]Currency, 0, len(currencies))
	for _, currency := range currencies {
		list = append(list, currency)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Code < list[j].Code })
	return list
}

var locations sync.Map // time zone name -> *time.Location

// LoadLocation returns the IANA time zone with this name. Names are cached, so this is cheap on every request.
// The empty name and "Local" are refused: a business always has an explicit zone.
func LoadLocation(name string) (*time.Location, error) {
	name = strings.TrimSpace(name)
	if name == "" || name == "Local" {
		return nil, errors.New("time zone is required")
	}
	if cached, ok := locations.Load(name); ok {
		return cached.(*time.Location), nil
	}
	location, err := time.LoadLocation(name)
	if err != nil {
		return nil, err
	}
	locations.Store(name, location)
	return location, nil
}

// MustLocation is LoadLocation for zones that were validated when they were saved; an unknown zone falls back to the
// default zone instead of failing the request.
func MustLocation(name string) *time.Location {
	if location, err := LoadLocation(name); err == nil {
		return location
	}
	location, _ := LoadLocation(DefaultTimezone)
	return location
}

// TodayIn is today's calendar date in the given time zone, as midnight UTC (the way DATE columns are read back).
func TodayIn(location *time.Location) time.Time {
	if location == nil {
		location = MustLocation(DefaultTimezone)
	}
	now := time.Now().In(location)
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}
