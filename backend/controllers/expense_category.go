package controllers

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

const maxCategoryName = 60

type ExpenseCategoryInput struct {
	Name     string `json:"name"`
	IsActive *bool  `json:"is_active"`
}

type ExpenseCategoryRow struct {
	models.ExpenseCategory
	ExpenseCount int64 `json:"expense_count"`
}

func cleanCategoryName(value string) (string, string) {
	name := strings.Join(strings.Fields(value), " ")
	if name == "" {
		return "", "Category name is required"
	}
	if len([]rune(name)) > maxCategoryName {
		return "", "Category name can be up to 60 characters"
	}
	return name, ""
}

func categoryNameTaken(businessID uint, name string, exceptID uint) bool {
	var count int64
	config.DB.Scopes(ForBusiness(businessID, "expense_categories")).Model(&models.ExpenseCategory{}).Where("lower(name) = lower(?) AND id <> ?", name, exceptID).Count(&count)
	return count > 0
}

func findCategory(c echo.Context) (models.ExpenseCategory, bool) {
	var category models.ExpenseCategory
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		return category, false
	}
	return category, config.DB.Scopes(ForBusiness(businessOf(c), "expense_categories")).First(&category, id).Error == nil
}

// ListExpenseCategories is open to every signed-in user (the expense form needs it). ?active=true lists only active ones.
func ListExpenseCategories(c echo.Context) error {
	rows := []ExpenseCategoryRow{}
	query := config.DB.Scopes(ForBusiness(businessOf(c), "expense_categories")).Table("expense_categories").
		Select("expense_categories.*, (SELECT COUNT(*) FROM expenses WHERE expenses.business_id = expense_categories.business_id AND expenses.category_id = expense_categories.id) AS expense_count")
	if c.QueryParam("active") == "true" {
		query = query.Where("is_active = true")
	}
	if err := query.Order("lower(name) ASC").Scan(&rows).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to load the categories, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": rows})
}

func CreateExpenseCategory(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseCategoryManage) {
		return auth.Forbidden(c)
	}
	var input ExpenseCategoryInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	name, message := cleanCategoryName(input.Name)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if categoryNameTaken(businessOf(c), name, 0) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This category already exists"})
	}
	isActive := true
	category := models.ExpenseCategory{BusinessID: businessOf(c), Name: name, IsActive: &isActive}
	if err := config.DB.Create(&category).Error; err != nil { // scope: category.BusinessID set above
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to add the category, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Category added", "data": ExpenseCategoryRow{ExpenseCategory: category}})
}

func UpdateExpenseCategory(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseCategoryManage) {
		return auth.Forbidden(c)
	}
	var input ExpenseCategoryInput
	category, found := findCategory(c)
	if !found {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Category not found"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	updates := map[string]interface{}{"updated_at": gorm.Expr("NOW()")}
	if strings.TrimSpace(input.Name) != "" {
		name, message := cleanCategoryName(input.Name)
		if message != "" {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
		}
		if categoryNameTaken(businessOf(c), name, category.ID) {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This category already exists"})
		}
		updates["name"] = name
	}
	if input.IsActive != nil {
		updates["is_active"] = *input.IsActive
	}
	if err := config.DB.Scopes(ForBusiness(businessOf(c), "expense_categories")).Model(&category).Updates(updates).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to update the category, please try again"})
	}
	config.DB.Scopes(ForBusiness(businessOf(c), "expense_categories")).First(&category, category.ID)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Category updated", "data": category})
}

func DeleteExpenseCategory(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseCategoryManage) {
		return auth.Forbidden(c)
	}
	var used int64
	category, found := findCategory(c)
	if !found {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Category not found"})
	}
	config.DB.Scopes(ForBusiness(businessOf(c), "expenses")).Model(&models.Expense{}).Where("category_id = ?", category.ID).Count(&used)
	if used > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This category is used by expenses, so it cannot be deleted. Deactivate it instead"})
	}
	if err := config.DB.Scopes(ForBusiness(businessOf(c), "expense_categories")).Delete(&category).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to delete the category, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Category deleted"})
}
