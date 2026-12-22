package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var loginPath = "/api/v1/login"
var sessionPath = "/api/v1/users/:user_id/session"
var passwordPath = "/api/v1/users/:user_id/password"

func LoginRoutes(e *echo.Echo) *echo.Echo {
	e.POST(loginPath, controllers.Login, auth.LoginRateLimit())
	// login-as: a one-time code from the platform console becomes a support token (its own limiter)
	e.POST(loginPath+"/support", controllers.SupportLogin, auth.SupportLoginRateLimit())
	e.POST("/api/v1/users/:user_id/support-session/end", controllers.EndOwnSupportSession, auth.UserMiddleware)
	// the Business Admin's history of support sessions in their business
	e.GET("/api/v1/users/:user_id/support-sessions", controllers.ListBusinessSupportSessions, auth.Require(auth.PermSettingsManage))
	e.GET(sessionPath, controllers.GetSession, auth.UserMiddleware)
	e.PATCH(passwordPath, controllers.ChangePassword, auth.UserMiddleware)
	// the business's logo, printed on invoices
	e.GET("/api/v1/users/:user_id/business/logo", controllers.GetBusinessLogo, auth.UserMiddleware)
	return e
}
