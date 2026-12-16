package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var customerPath = "/api/v1/users/:user_id/customer"

func CustomerRoutes(e *echo.Echo) *echo.Echo {
	e.POST(customerPath, controllers.CreateCustomer, auth.Require(auth.PermCustomerCreate))
	e.GET(customerPath, controllers.ListCustomers, auth.Require(auth.PermCustomerView))
	e.GET(customerPath+"/:id", controllers.GetCustomerById, auth.Require(auth.PermCustomerView))
	e.PATCH(customerPath+"/:id/update", controllers.UpdateCustomer, auth.Require(auth.PermCustomerEdit))
	e.DELETE(customerPath+"/:id/delete", controllers.DeleteCustomer, auth.Require(auth.PermCustomerDelete))
	return e
}
