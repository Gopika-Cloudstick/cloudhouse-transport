package models

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
)

// Brand is a business's look, set in the console's Branding step (the shared kit editor POS uses): its colours, logo
// presentation, letterhead arrangement and type. The app paints its accent and top bar with it, and invoices print
// their letterhead with it. Empty fields mean the default CloudHouse Transport look.
//
// The colour fields hold what was picked ("" = automatic); Resolved holds the colours that choice works out to, as the
// console's live preview computes them (kit appTheme.resolveBrandColors), so the app and invoices draw exactly what
// the preview showed without repeating the colour maths.
type Brand struct {
	Color            string         `json:"color"`
	SecondaryColor   string         `json:"secondary_color"`
	NavTextColor     string         `json:"nav_text_color"`
	OnBrandTextColor string         `json:"on_brand_text_color"`
	LogoDisplay      string         `json:"logo_display"`
	LogoAvatar       bool           `json:"logo_avatar"`
	FontFamily       string         `json:"font_family"`
	FontScale        string         `json:"font_scale"`
	HeaderLayout     string         `json:"header_layout"`
	ShortName        string         `json:"short_name"`
	Tagline          string         `json:"tagline"`
	Resolved         ResolvedColors `json:"resolved"`
}

// ResolvedColors are the brand's colours as drawn: Brand fills buttons and highlights with OnBrand text on them; Nav is
// the letterhead / sidebar ground with NavFg text; NavInk is the nav colour as text on white (never pale).
type ResolvedColors struct {
	Brand   string `json:"brand"`
	Nav     string `json:"nav"`
	Nav2    string `json:"nav2"`
	NavFg   string `json:"nav_fg"`
	OnBrand string `json:"on_brand"`
	NavInk  string `json:"nav_ink"`
}

// IsSet reports whether a brand colour has been chosen (otherwise the default look applies).
func (b Brand) IsSet() bool { return b.Color != "" }

// Value stores the brand as JSON (column businesses.brand, jsonb).
func (b Brand) Value() (driver.Value, error) {
	data, err := json.Marshal(b)
	return string(data), err
}

// Scan reads the stored JSON; an empty or NULL value is the default look.
func (b *Brand) Scan(value interface{}) error {
	*b = Brand{}
	var data []byte
	switch v := value.(type) {
	case nil:
		return nil
	case []byte:
		data = v
	case string:
		data = []byte(v)
	default:
		return errors.New("brand: unsupported type")
	}
	if len(data) == 0 {
		return nil
	}
	return json.Unmarshal(data, b)
}
