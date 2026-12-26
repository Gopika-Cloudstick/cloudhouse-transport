package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var settingPath = "/api/v1/users/:user_id/setting"

func SettingRoutes(e *echo.Echo) *echo.Echo {
	// every signed-in user reads the company details (invoice forms and printed sheets, the Settings screen)
	e.GET(settingPath, controllers.GetSetting, auth.UserMiddleware)
	e.PATCH(settingPath+"/update", controllers.UpdateSetting, auth.Require(auth.PermSettingsManage))
	return e
}
