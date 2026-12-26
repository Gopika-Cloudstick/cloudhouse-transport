package routers_test

import (
	"bytes"
	"fmt"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"cloudhouse-transport/controllers"
)

func TestRequestSizeLimits(t *testing.T) {
	send := func(method, path, token, contentType string, body []byte) int {
		req := httptest.NewRequest(method, path, bytes.NewReader(body))
		req.Header.Set("Content-Type", contentType)
		req.RemoteAddr = "10.251.0.1:1234"
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, req)
		return rec.Code
	}
	// anything larger than the largest legitimate request is refused before it is read
	huge := bytes.Repeat([]byte("a"), int(controllers.MaxRequestBytes)+1)
	if status := send("POST", "/api/v1/login", "", "application/json", huge); status != 413 {
		t.Errorf("oversized sign-in body: %d", status)
	}
	// the logo upload has its own, smaller limit
	token := platformLogin(t)
	businessID, _, _, _ := provision(t, token, nil)
	body := "--x\r\nContent-Disposition: form-data; name=\"logo\"; filename=\"a.png\"\r\nContent-Type: image/png\r\n\r\n" + strings.Repeat("a", 2<<20) + "\r\n--x--\r\n"
	if status := send("PUT", platform+"/businesses/"+strconv.Itoa(int(businessID))+"/logo", token, "multipart/form-data; boundary=x", []byte(body)); status != 413 {
		t.Errorf("oversized logo upload: %d", status)
	}
	// ordinary requests are unaffected
	if res := call(t, "GET", platform+"/businesses/"+strconv.Itoa(int(businessID)), token, nil); res.Status != 200 {
		t.Errorf("ordinary request: %d", res.Status)
	}
}

func TestRateLimitIgnoresForwardedHeaders(t *testing.T) {
	// one client, a different made-up X-Forwarded-For on every attempt: still the same client for the limit
	limited := false
	for i := 0; i < 12 && !limited; i++ {
		req := httptest.NewRequest("POST", platform+"/login", strings.NewReader(`{"email":"nobody@test.local","password":"wrong-password"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Forwarded-For", fmt.Sprintf("203.0.113.%d", i))
		req.Header.Set("X-Real-IP", fmt.Sprintf("198.51.100.%d", i))
		req.RemoteAddr = "10.252.0.1:1234"
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, req)
		limited = rec.Code == 429
	}
	if !limited {
		t.Fatal("changing X-Forwarded-For got round the sign-in rate limit")
	}
}
