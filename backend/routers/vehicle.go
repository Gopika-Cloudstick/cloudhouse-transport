package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var vehiclePath = "/api/v1/users/:user_id/customer/:customer_id/vehicle"

func VehicleRoutes(e *echo.Echo) *echo.Echo {
	e.POST("/api/v1/users/:user_id/vehicle/check", controllers.CheckVehicles, auth.Require(auth.PermCustomerView))
	e.POST(vehiclePath, controllers.CreateVehicles, auth.Require(auth.PermCustomerEdit))
	e.GET(vehiclePath, controllers.ListVehicles, auth.Require(auth.PermCustomerView))
	e.PATCH(vehiclePath+"/:id/update", controllers.UpdateVehicle, auth.Require(auth.PermCustomerEdit))
	e.DELETE(vehiclePath+"/:id/delete", controllers.DeleteVehicle, auth.Require(auth.PermCustomerDelete))
	return e
}
