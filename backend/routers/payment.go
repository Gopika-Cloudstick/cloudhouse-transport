package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var paymentPath = "/api/v1/users/:user_id/payment"
var invoicePaymentPath = "/api/v1/users/:user_id/invoice/:invoice_id/payment"

func PaymentRoutes(e *echo.Echo) *echo.Echo {
	e.POST(invoicePaymentPath, controllers.CreatePayment, auth.Require(auth.PermPaymentCreate))
	e.DELETE(paymentPath+"/:id/delete", controllers.DeletePayment, auth.Require(auth.PermPaymentDelete))
	return e
}
