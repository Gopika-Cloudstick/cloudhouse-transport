package routers

import (
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

func InitRoutes(e *echo.Echo) {
	e.Use(middleware.CORSWithConfig(middleware.CORSConfig{
		AllowOrigins: []string{"*"},
		AllowMethods: []string{"*"},
		AllowHeaders: []string{"*"},
	}))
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
