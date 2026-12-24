package routers_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"cloudhouse-transport/config"
)

// validBrand is a complete brand as the console's Branding step sends it.
func validBrand() map[string]interface{} {
	return map[string]interface{}{
		"color": "#1D4ED8", "secondary_color": "", "nav_text_color": "", "on_brand_text_color": "",
		"logo_display": "light-pad", "logo_avatar": true, "font_family": "serif", "font_scale": "comfortable",
		"header_layout": `{"v":1,"tree":{"dir":"row","children":["logo",{"dir":"col","children":["title","sub"]}]},"align":"start","pad":"normal","logoShape":"square","logoWidth":48,"titleSize":0,"subSize":0}`,
		"short_name":    "  Gulf   Haul ", "tagline": "Heavy transport\nDubai",
		"resolved": map[string]string{"brand": "#1d4ed8", "nav": "#0e1f4d", "nav2": "#18306b", "nav_fg": "#ffffff", "on_brand": "#ffffff", "nav_ink": "#0e1f4d"},
	}
}

// TestBusinessBrand: a brand set while creating, refused when invalid, changed from the console (audited), and sent to
// the app with the session so it can paint its accent and the invoice letterhead.
func TestBusinessBrand(t *testing.T) {
	token := platformLogin(t)
	businessID, staffID, email, password := provision(t, token, map[string]interface{}{"brand": validBrand()})
	base := platform + "/businesses/" + strconv.Itoa(int(businessID))

	business := data(call(t, "GET", base, token, nil))["business"].(map[string]interface{})
	brand := business["brand"].(map[string]interface{})
	if brand["color"] != "#1d4ed8" || brand["short_name"] != "Gulf Haul" || brand["font_family"] != "serif" || brand["logo_avatar"] != true {
		t.Errorf("brand after create: %v", brand)
	}

	// the app's session carries it
	_, appToken := appLogin(t, email, password)
	session := data(call(t, "GET", appPath(staffID)+"/session", appToken, nil))
	if got := session["business"].(map[string]interface{})["brand"].(map[string]interface{}); got["color"] != "#1d4ed8" ||
		got["resolved"].(map[string]interface{})["nav"] != "#0e1f4d" || got["tagline"] != "Heavy transport\nDubai" {
		t.Errorf("session brand: %v", got)
	}

	// each kind of bad value is refused, on create and on change, and nothing is saved
	bad := map[string]func(b map[string]interface{}){
		"colour":      func(b map[string]interface{}) { b["color"] = "blue" },
		"secondary":   func(b map[string]interface{}) { b["secondary_color"] = "#12345" },
		"resolved":    func(b map[string]interface{}) { b["resolved"].(map[string]string)["nav_fg"] = "white" },
		"font":        func(b map[string]interface{}) { b["font_family"] = "comic" },
		"scale":       func(b map[string]interface{}) { b["font_scale"] = "huge" },
		"backing":     func(b map[string]interface{}) { b["logo_display"] = "glow" },
		"short name":  func(b map[string]interface{}) { b["short_name"] = strings.Repeat("x", 31) },
		"three lines": func(b map[string]interface{}) { b["tagline"] = "a\nb\nc" },
		"layout json": func(b map[string]interface{}) { b["header_layout"] = "{not json" },
		"layout item": func(b map[string]interface{}) {
			b["header_layout"] = strings.Replace(b["header_layout"].(string), `"sub"`, `"<img>"`, 1)
		},
		"layout twice": func(b map[string]interface{}) {
			b["header_layout"] = strings.Replace(b["header_layout"].(string), `"sub"`, `"title"`, 1)
		},
		"logo width": func(b map[string]interface{}) {
			b["header_layout"] = strings.Replace(b["header_layout"].(string), `"logoWidth":48`, `"logoWidth":900`, 1)
		},
	}
	for name, spoil := range bad {
		b := validBrand()
		spoil(b)
		if res := call(t, "PUT", base+"/brand", token, b); res.Status != http.StatusBadRequest {
			t.Errorf("%s: %d %v, want 400", name, res.Status, res.Body)
		}
		if res := call(t, "POST", platform+"/businesses", token, map[string]interface{}{"name": "Bad Brand", "staff": map[string]string{"name": "X", "email": unique("badbrand")}, "brand": b}); res.Status != http.StatusBadRequest {
			t.Errorf("create with %s: %d, want 400", name, res.Status)
		}
	}
	if got := data(call(t, "GET", base, token, nil))["business"].(map[string]interface{})["brand"].(map[string]interface{}); got["color"] != "#1d4ed8" {
		t.Errorf("a refused change was saved: %v", got)
	}

	// a change from the console is saved and audited; an empty brand puts the default look back
	change := validBrand()
	change["color"] = "#B45309"
	change["font_family"] = "arimo"
	if res := call(t, "PUT", base+"/brand", token, change); res.Status != 200 || data(res)["brand"].(map[string]interface{})["color"] != "#b45309" {
		t.Fatalf("change brand: %d %v", res.Status, res.Body)
	}
	if !strings.Contains(strings.Join(auditActions(t, businessID), ","), "business.brand") {
		t.Error("the brand change is not in the audit log")
	}
	if res := call(t, "PUT", base+"/brand", token, map[string]interface{}{}); res.Status != 200 || data(res)["brand"].(map[string]interface{})["color"] != "" {
		t.Errorf("reset to the default look: %d %v", res.Status, res.Body)
	}
	// a brand with only a short name keeps the app's colours; secondary colours need a primary one
	nameOnly := map[string]interface{}{"short_name": "GH", "logo_display": "transparent", "font_family": "arimo", "font_scale": "default"}
	if res := call(t, "PUT", base+"/brand", token, nameOnly); res.Status != 200 || data(res)["brand"].(map[string]interface{})["short_name"] != "GH" {
		t.Errorf("short name only: %d %v", res.Status, res.Body)
	}
	nameOnly["secondary_color"] = "#112233"
	if res := call(t, "PUT", base+"/brand", token, nameOnly); res.Status != http.StatusBadRequest {
		t.Errorf("secondary without primary: %d, want 400", res.Status)
	}
	// a business created without one has the default look
	otherID, _, _, _ := provision(t, token, nil)
	if got := data(call(t, "GET", platform+"/businesses/"+strconv.Itoa(int(otherID)), token, nil))["business"].(map[string]interface{})["brand"].(map[string]interface{}); got["color"] != "" {
		t.Errorf("default brand: %v", got)
	}
	// the app cannot change it
	if res := call(t, "PUT", base+"/brand", appToken, change); res.Status != http.StatusUnauthorized {
		t.Errorf("app token on the brand route: %d, want 401", res.Status)
	}
}

// TestWizardAuditReason: the wizard's optional reason (POS's "Reason (optional)" on its Review step) is sent once as a
// header and recorded on every audit row of that save; without it nothing is recorded, and an action's own reason wins.
func TestWizardAuditReason(t *testing.T) {
	token := platformLogin(t)
	businessID, _, _, _ := provision(t, token, nil)
	base := platform + "/businesses/" + strconv.Itoa(int(businessID))
	send := func(path, reason string, body interface{}) int {
		data, _ := json.Marshal(body)
		req := httptest.NewRequest("PUT", path, bytes.NewReader(data))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		if reason != "" {
			req.Header.Set("X-Audit-Reason", url.QueryEscape(reason))
		}
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, req)
		return rec.Code
	}
	lastReason := func() string {
		var reason string
		config.DB.Raw("SELECT reason FROM platform_audit_log WHERE business_id = ? AND action = 'business.brand' ORDER BY id DESC LIMIT 1", businessID).Scan(&reason)
		return reason
	}
	if code := send(base+"/brand", "  Rebrand   for the client ✓ ", validBrand()); code != 200 {
		t.Fatalf("brand with a reason: %d", code)
	}
	if got := lastReason(); got != "Rebrand for the client ✓" {
		t.Errorf("recorded reason %q", got)
	}
	if code := send(base+"/brand", strings.Repeat("é", 600), validBrand()); code != 200 || len([]rune(lastReason())) != 500 {
		t.Errorf("a long reason is cut to 500 characters: %d %d", code, len([]rune(lastReason())))
	}
	if code := send(base+"/brand", "", validBrand()); code != 200 || lastReason() != "" {
		t.Errorf("no reason: %d %q", code, lastReason())
	}
}
