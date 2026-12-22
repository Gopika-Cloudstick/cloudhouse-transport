package common

import "strings"

// DevelopmentOrigins are allowed when no browser origin is configured: the console and the app's web build on this
// machine only. A deployed API must set FRONTEND_URL and/or ADMIN_WEB_URL.
var DevelopmentOrigins = []string{
	"http://localhost:5173", "http://127.0.0.1:5173", // admin console (Vite)
	"http://localhost:5174", "http://127.0.0.1:5174",
	"http://localhost:8081", "http://127.0.0.1:8081", // Expo web
}

// AllowedOrigins reads the web pages that may call the API from a browser from FRONTEND_URL and ADMIN_WEB_URL (each
// may list several, separated by commas). It never allows every origin: "*" is ignored, and with nothing configured
// only DevelopmentOrigins are allowed. The warnings say what was ignored or assumed. The mobile app sends no Origin
// header, so it is not affected either way.
func AllowedOrigins(getenv func(string) string) ([]string, []string) {
	var origins, warnings []string
	for _, key := range []string{"FRONTEND_URL", "ADMIN_WEB_URL"} {
		for _, origin := range strings.Split(getenv(key), ",") {
			origin = strings.TrimRight(strings.TrimSpace(origin), "/")
			switch {
			case origin == "":
			case origin == "*" || strings.Contains(origin, "*"):
				warnings = append(warnings, key+": wildcard origins are not allowed and were ignored")
			case !strings.HasPrefix(origin, "https://") && !strings.HasPrefix(origin, "http://"):
				warnings = append(warnings, key+": "+origin+" is not an http(s) origin and was ignored")
			default:
				origins = append(origins, origin)
			}
		}
	}
	if len(origins) == 0 {
		warnings = append(warnings, "FRONTEND_URL and ADMIN_WEB_URL are not set: only local development pages (localhost) may call the API from a browser")
		return append([]string{}, DevelopmentOrigins...), warnings
	}
	return origins, warnings
}
