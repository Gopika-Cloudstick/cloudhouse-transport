package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"

	"github.com/labstack/echo/v4"
)

var expensePath = "/api/v1/users/:user_id/expense"
var expenseCategoryPath = "/api/v1/users/:user_id/expense-category"

// ExpenseRoutes are open to any signed-in user; each handler checks the permission it needs.
func ExpenseRoutes(e *echo.Echo) *echo.Echo {
	e.GET(expensePath, controllers.ListExpenses, auth.UserMiddleware)
	e.POST(expensePath, controllers.CreateExpense, auth.UserMiddleware)
	e.GET(expensePath+"/summary", controllers.GetExpenseSummary, auth.UserMiddleware)
	e.GET(expensePath+"/:id", controllers.GetExpenseById, auth.UserMiddleware)
	e.GET(expensePath+"/:id/attachment/:attachment_id", controllers.GetExpenseAttachment, auth.UserMiddleware)
	e.PATCH(expensePath+"/:id/update", controllers.UpdateExpense, auth.UserMiddleware)
	e.DELETE(expensePath+"/:id/delete", controllers.DeleteExpense, auth.UserMiddleware)
	e.GET(expenseCategoryPath, controllers.ListExpenseCategories, auth.UserMiddleware)
	e.POST(expenseCategoryPath, controllers.CreateExpenseCategory, auth.UserMiddleware)
	e.PATCH(expenseCategoryPath+"/:id/update", controllers.UpdateExpenseCategory, auth.UserMiddleware)
	e.DELETE(expenseCategoryPath+"/:id/delete", controllers.DeleteExpenseCategory, auth.UserMiddleware)
	return e
}
