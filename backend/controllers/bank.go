package controllers

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

const maxBankName = 100

type BankInput struct {
	Name string `json:"name"`
}

func ListBanks(c echo.Context) error {
	var banks []models.Bank
	if _, err := FindActiveUser(c.Param("user_id")); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if err := config.DB.Order("lower(name) ASC").Find(&banks).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to load the banks, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": banks})
}

func CreateBank(c echo.Context) error {
	var input BankInput
	var existing models.Bank
	if _, err := FindActiveUser(c.Param("user_id")); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	name := strings.Join(strings.Fields(input.Name), " ")
	if name == "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Bank name is required"})
	}
	if len([]rune(name)) > maxBankName {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Bank name can be up to 100 characters"})
	}
	if err := config.DB.Where("lower(name) = lower(?)", name).First(&existing).Error; err == nil {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This bank is already in the list"})
	}
	bank := models.Bank{Name: name}
	if err := config.DB.Create(&bank).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to add the bank, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Bank added", "data": bank})
}

func DeleteBank(c echo.Context) error {
	id, idErr := strconv.Atoi(c.Param("id"))
	var bank models.Bank
	if _, err := FindActiveUser(c.Param("user_id")); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid bank"})
	}
	if err := config.DB.First(&bank, id).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Bank not found"})
	}
	if err := config.DB.Delete(&bank).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to delete the bank, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Bank deleted"})
}
