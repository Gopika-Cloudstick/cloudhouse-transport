package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var bankPath = "/api/v1/users/:user_id/bank"

func BankRoutes(e *echo.Echo) *echo.Echo {
	e.GET(bankPath, controllers.ListBanks, auth.Require(auth.PermBankView))
	e.POST(bankPath, controllers.CreateBank, auth.Require(auth.PermBankManage))
	e.DELETE(bankPath+"/:id/delete", controllers.DeleteBank, auth.Require(auth.PermBankManage))
	return e
}
