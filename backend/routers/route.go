package routers

import (
	"fmt"
	"net/http"
	"os"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

func InitRoutes(e *echo.Echo) {
	// who the client is: the connection's address, or what a trusted reverse proxy says (rate limits and audit use it)
	e.IPExtractor = ipExtractor(os.Getenv("TRUSTED_PROXIES"))
	// the largest request the API accepts is an expense with all its attachments; everything else is far smaller
	e.Use(BodyLimit(controllers.MaxRequestBytes))
	e.Use(middleware.CORSWithConfig(middleware.CORSConfig{
		AllowOrigins: allowedOrigins(),
		AllowMethods: []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders: []string{"Authorization", "Content-Type", controllers.AuditReasonHeader},
	}))
	e.Use(middleware.SecureWithConfig(middleware.SecureConfig{
		XSSProtection: "0", ContentTypeNosniff: "nosniff", XFrameOptions: "DENY", ReferrerPolicy: "no-referrer",
	}))
	// every request made with a support (login-as) token is written to the platform audit log, with its outcome
	e.Use(auth.SupportRequestLog)
	PlatformRoutes(e)
	LoginRoutes(e)
	DashboardRoutes(e)
	CustomerRoutes(e)
	VehicleRoutes(e)
	InvoiceRoutes(e)
	PaymentRoutes(e)
	BankRoutes(e)
	SettingRoutes(e)
	StaffRoutes(e)
	ExpenseRoutes(e)
}

// allowedOrigins are the web pages that may call the API from a browser (see common.AllowedOrigins: never "*").
func allowedOrigins() []string {
	origins, warnings := common.AllowedOrigins(os.Getenv)
	for _, warning := range warnings {
		fmt.Println("⚠️ ", warning)
	}
	return origins
}

// ipExtractor trusts X-Forwarded-For only from the proxies in TRUSTED_PROXIES. With none, it uses the address of the
// connection itself: without this, Echo would believe any X-Forwarded-For or X-Real-IP header a client sends.
func ipExtractor(trusted string) echo.IPExtractor {
	ranges, bad := common.TrustedProxyRanges(trusted)
	for _, entry := range bad {
		fmt.Println("⚠️  TRUSTED_PROXIES: ignored", entry)
	}
	if len(ranges) == 0 {
		return echo.ExtractIPDirect()
	}
	options := []echo.TrustOption{echo.TrustLoopback(false), echo.TrustLinkLocal(false), echo.TrustPrivateNet(false)}
	for _, network := range ranges {
		options = append(options, echo.TrustIPRange(network))
	}
	return echo.ExtractIPFromXFFHeader(options...)
}

// BodyLimit refuses request bodies larger than limit bytes (413), before a handler reads or parses them, so a large
// upload cannot fill memory or temporary files.
func BodyLimit(limit int64) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			req := c.Request()
			if req.ContentLength > limit {
				return c.JSON(http.StatusRequestEntityTooLarge, echo.Map{"success": false, "error": "The request is too large"})
			}
			req.Body = http.MaxBytesReader(c.Response(), req.Body, limit)
			return next(c)
		}
	}
}
