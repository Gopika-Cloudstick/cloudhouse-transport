package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var staffPath = "/api/v1/users/:user_id/staff"

func StaffRoutes(e *echo.Echo) *echo.Echo {
	e.POST(staffPath, controllers.CreateStaff, auth.Require(auth.PermStaffManage))
	e.GET(staffPath, controllers.ListStaff, auth.Require(auth.PermStaffManage))
	e.PATCH(staffPath+"/:id/update", controllers.UpdateStaff, auth.Require(auth.PermStaffManage))
	e.PATCH(staffPath+"/:id/reset-password", controllers.ResetStaffPassword, auth.Require(auth.PermStaffManage))
	e.DELETE(staffPath+"/:id/delete", controllers.DeleteStaff, auth.Require(auth.PermStaffManage))
	return e
}
