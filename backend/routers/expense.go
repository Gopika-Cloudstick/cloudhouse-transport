package routers

import (
	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"
	"cloudhouse-transport/modules"

	"github.com/labstack/echo/v4"
)

var expensePath = "/api/v1/users/:user_id/expense"
var expenseCategoryPath = "/api/v1/users/:user_id/expense-category"

// ExpenseRoutes are open to signed-in users of a business with the expenses module on; each handler checks the
// permission it needs.
var expensesOn = auth.RequireModule(modules.Expenses)

func ExpenseRoutes(e *echo.Echo) *echo.Echo {
	e.GET(expensePath, controllers.ListExpenses, expensesOn)
	e.POST(expensePath, controllers.CreateExpense, expensesOn)
	e.GET(expensePath+"/summary", controllers.GetExpenseSummary, expensesOn)
	e.GET(expensePath+"/:id", controllers.GetExpenseById, expensesOn)
	e.GET(expensePath+"/:id/attachment/:attachment_id", controllers.GetExpenseAttachment, expensesOn)
	e.PATCH(expensePath+"/:id/update", controllers.UpdateExpense, expensesOn)
	e.DELETE(expensePath+"/:id/delete", controllers.DeleteExpense, expensesOn)
	e.GET(expenseCategoryPath, controllers.ListExpenseCategories, expensesOn)
	e.POST(expenseCategoryPath, controllers.CreateExpenseCategory, expensesOn)
	e.PATCH(expenseCategoryPath+"/:id/update", controllers.UpdateExpenseCategory, expensesOn)
	e.DELETE(expenseCategoryPath+"/:id/delete", controllers.DeleteExpenseCategory, expensesOn)
	return e
}
