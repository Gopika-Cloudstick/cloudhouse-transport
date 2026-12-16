package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var invoicePath = "/api/v1/users/:user_id/invoice"

func InvoiceRoutes(e *echo.Echo) *echo.Echo {
	e.POST(invoicePath, controllers.CreateInvoice, auth.Require(auth.PermInvoiceCreate))
	e.GET(invoicePath, controllers.ListInvoices, auth.Require(auth.PermInvoiceView))
	e.GET(invoicePath+"/:id", controllers.GetInvoiceById, auth.Require(auth.PermInvoiceView))
	e.PATCH(invoicePath+"/:id/update", controllers.UpdateInvoice, auth.Require(auth.PermInvoiceEdit))
	e.PATCH(invoicePath+"/:id/cancel", controllers.CancelInvoice, auth.Require(auth.PermInvoiceManage))
	e.PATCH(invoicePath+"/:id/close", controllers.CloseInvoice, auth.Require(auth.PermInvoiceManage))
	e.PATCH(invoicePath+"/:id/reopen", controllers.ReopenInvoice, auth.Require(auth.PermInvoiceManage))
	e.DELETE(invoicePath+"/:id/delete", controllers.DeleteInvoice, auth.Require(auth.PermInvoiceDelete))
	return e
}
