package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var dashboardPath = "/api/v1/users/:user_id/dashboard"

func DashboardRoutes(e *echo.Echo) *echo.Echo {
	e.GET(dashboardPath, controllers.GetDashboard, auth.Require(auth.PermDashboardView))
	return e
}
