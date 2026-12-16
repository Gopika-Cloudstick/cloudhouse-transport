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
	e.GET(sessionPath, controllers.GetSession, auth.UserMiddleware)
	e.PATCH(passwordPath, controllers.ChangePassword, auth.UserMiddleware)
	return e
}
