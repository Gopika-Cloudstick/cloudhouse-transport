package controllers

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// A business's brand (models.Brand), set in the console's Branding step. Every value is checked against the same
// lists the console's kit editor offers, because the app and the invoice letterhead write them straight into styles.

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// brandFonts are the fonts a business can choose for its invoices: Arimo is embedded in every invoice, the other two
// are on every device (the app's invoice-html.ts, and the console's preview in superadmin-web/src/brand/branding.ts).
var brandFonts = map[string]bool{"arimo": true, "system": true, "serif": true}
var brandFontScales = map[string]bool{"compact": true, "default": true, "comfortable": true}
var brandLogoDisplays = map[string]bool{"transparent": true, "light-pad": true, "dark-pad": true}

const maxHeaderLayoutBytes = 2048

// cleanBrand trims and checks a brand; it returns the problem to show, or "". Hex colours are stored lower-case.
func cleanBrand(b *models.Brand) string {
	colour := func(v *string, name string, optional bool) string {
		*v = strings.ToLower(strings.TrimSpace(*v))
		if *v == "" && optional {
			return ""
		}
		if !hexColor.MatchString(*v) {
			return name + " must be a colour such as #1d4ed8"
		}
		return ""
	}
	if *b == (models.Brand{}) {
		return "" // the default look
	}
	// No primary colour keeps the app's own colours (a brand may set only a short name or subtitle); with one, the
	// resolved colours the console computed from it are required too.
	checks := []string{
		colour(&b.Color, "Primary colour", true),
		colour(&b.SecondaryColor, "Secondary colour", true),
		colour(&b.NavTextColor, "Sidebar text colour", true),
		colour(&b.OnBrandTextColor, "Text on primary colour", true),
	}
	if b.Color == "" {
		if b.SecondaryColor != "" || b.NavTextColor != "" || b.OnBrandTextColor != "" {
			return "Choose a primary colour first"
		}
		b.Resolved = models.ResolvedColors{}
	} else {
		checks = append(checks,
			colour(&b.Resolved.Brand, "Resolved primary colour", false),
			colour(&b.Resolved.Nav, "Resolved secondary colour", false),
			colour(&b.Resolved.Nav2, "Resolved secondary shade", false),
			colour(&b.Resolved.NavFg, "Resolved sidebar text colour", false),
			colour(&b.Resolved.OnBrand, "Resolved text on primary colour", false),
			colour(&b.Resolved.NavInk, "Resolved secondary ink", false))
	}
	for _, check := range checks {
		if check != "" {
			return check
		}
	}
	if !brandLogoDisplays[b.LogoDisplay] {
		return "Logo backing must be None, Light or Dark"
	}
	if !brandFonts[b.FontFamily] {
		return "Choose one of the offered fonts"
	}
	if !brandFontScales[b.FontScale] {
		return "Text size must be Compact, Default or Comfortable"
	}
	b.ShortName = strings.Join(strings.Fields(b.ShortName), " ")
	if len([]rune(b.ShortName)) > 30 {
		return "Short name can be up to 30 characters"
	}
	b.Tagline = strings.TrimSpace(strings.ReplaceAll(b.Tagline, "\r\n", "\n"))
	if len([]rune(b.Tagline)) > 80 || strings.Count(b.Tagline, "\n") > 1 {
		return "Subtitle can be up to 80 characters on at most two lines"
	}
	if b.HeaderLayout != "" {
		if len(b.HeaderLayout) > maxHeaderLayoutBytes || !validHeaderLayout(b.HeaderLayout) {
			return "The header layout is not valid; arrange it again in the Branding step"
		}
	}
	return ""
}

// validHeaderLayout checks the stored arrangement: a tree of rows and columns holding logo, title and subtitle at most
// once each, with the alignment, spacing, logo shape and sizes the kit offers (kit common/headerLayout.ts).
func validHeaderLayout(raw string) bool {
	var layout struct {
		Tree      json.RawMessage `json:"tree"`
		Align     string          `json:"align"`
		Pad       string          `json:"pad"`
		LogoShape string          `json:"logoShape"`
		LogoWidth float64         `json:"logoWidth"`
		TitleSize float64         `json:"titleSize"`
		SubSize   float64         `json:"subSize"`
	}
	if json.Unmarshal([]byte(raw), &layout) != nil {
		return false
	}
	switch {
	case layout.Align != "start" && layout.Align != "center" && layout.Align != "spread":
		return false
	case layout.Pad != "compact" && layout.Pad != "normal" && layout.Pad != "roomy":
		return false
	case layout.LogoShape != "square" && layout.LogoShape != "wide":
		return false
	case layout.LogoWidth < 24 || layout.LogoWidth > 212:
		return false
	case layout.TitleSize != 0 && (layout.TitleSize < 10 || layout.TitleSize > 40):
		return false
	case layout.SubSize != 0 && (layout.SubSize < 6 || layout.SubSize > 16):
		return false
	}
	seen := map[string]bool{}
	var node func(raw json.RawMessage, depth int) bool
	node = func(raw json.RawMessage, depth int) bool {
		var item string
		if json.Unmarshal(raw, &item) == nil {
			if (item != "logo" && item != "title" && item != "sub") || seen[item] {
				return false
			}
			seen[item] = true
			return true
		}
		var n struct {
			Dir      string            `json:"dir"`
			Children []json.RawMessage `json:"children"`
		}
		if depth > 6 || json.Unmarshal(raw, &n) != nil || (n.Dir != "row" && n.Dir != "col") || len(n.Children) > 3 {
			return false
		}
		for _, child := range n.Children {
			if !node(child, depth+1) {
				return false
			}
		}
		return true
	}
	return node(layout.Tree, 0)
}

// SetBusinessBrand saves a business's brand from the console's Branding step. The logo itself is uploaded separately
// (PUT /businesses/:id/logo); the brand says how it is shown.
func SetBusinessBrand(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input models.Brand
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if message := cleanBrand(&input); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	before := business.Brand
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Business{}).Where("id = ?", business.ID). // scope: the business row itself
											Updates(map[string]interface{}{"brand": input, "updated_at": time.Now().UTC()}).Error; err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditBusinessBrand, Business: &business, Before: echo.Map{"brand": before}, After: echo.Map{"brand": input}})
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't save the branding, please try again"})
	}
	business.Brand = input
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Branding saved", "data": business})
}
