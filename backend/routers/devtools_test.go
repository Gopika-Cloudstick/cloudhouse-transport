package routers_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"cloudhouse-transport/config"
)

// The DevTools PIN, as in POS: the console sets one six-digit PIN, the Transport app checks it before its Developer
// tools open, and the audit log never holds the PIN itself.
func TestDevtoolsPin(t *testing.T) {
	token := platformLogin(t)
	config.DB.Exec("DELETE FROM platform_settings WHERE key = 'devtools_pin'")
	verify := "/api/v1/devtools/verify-pin"

	if res := call(t, "GET", platform+"/devtools-pin", "", nil); res.Status != http.StatusUnauthorized {
		t.Errorf("read without a console token: %d", res.Status)
	}
	if got := data(call(t, "GET", platform+"/devtools-pin", token, nil)); got["pin"] != "" {
		t.Errorf("nothing set yet: %v", got)
	}
	if res := call(t, "POST", verify, "", map[string]string{"pin": "123456"}); res.Status != http.StatusForbidden {
		t.Errorf("verify with no PIN set: %d", res.Status)
	}
	for _, bad := range []string{"12345", "1234567", "12a456", ""} {
		if res := call(t, "PUT", platform+"/devtools-pin", token, map[string]string{"pin": bad}); res.Status != http.StatusBadRequest {
			t.Errorf("PIN %q: %d", bad, res.Status)
		}
	}
	if res := call(t, "PUT", platform+"/devtools-pin", token, map[string]string{"pin": "482913"}); res.Status != 200 {
		t.Fatalf("save: %d %v", res.Status, res.Body)
	}
	if got := data(call(t, "GET", platform+"/devtools-pin", token, nil)); got["pin"] != "482913" || got["updated_at"] == nil {
		t.Errorf("read back: %v", got)
	}

	var logged string
	config.DB.Raw("SELECT detail::text FROM platform_audit_log WHERE action = 'platform.devtools_pin' ORDER BY id DESC LIMIT 1").Scan(&logged)
	if logged == "" || strings.Contains(logged, "482913") {
		t.Errorf("audit entry: %q", logged)
	}

	if res := call(t, "POST", verify, "", map[string]string{"pin": "482913"}); res.Status != 200 || data(res)["valid"] != true {
		t.Errorf("right PIN: %d %v", res.Status, res.Body)
	}
	if res := call(t, "POST", verify, "", map[string]string{"pin": "000000"}); res.Status != http.StatusForbidden {
		t.Errorf("wrong PIN: %d", res.Status)
	}
	// five tries a minute per address: the next ones are refused
	limited := false
	for i := 0; i < 7 && !limited; i++ {
		req := httptest.NewRequest("POST", verify, strings.NewReader(`{"pin":"000000"}`))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = "10.253.0.1:1234"
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, req)
		limited = rec.Code == http.StatusTooManyRequests
	}
	if !limited {
		t.Error("wrong tries are not rate limited")
	}
}
