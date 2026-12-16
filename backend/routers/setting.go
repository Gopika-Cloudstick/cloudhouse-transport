package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var settingPath = "/api/v1/users/:user_id/setting"

func SettingRoutes(e *echo.Echo) *echo.Echo {
	// read access comes with invoices: the form and the printed sheet show the company details
	e.GET(settingPath, controllers.GetSetting, auth.Require(auth.PermInvoiceView))
	e.PATCH(settingPath+"/update", controllers.UpdateSetting, auth.Require(auth.PermSettingsManage))
	return e
}
