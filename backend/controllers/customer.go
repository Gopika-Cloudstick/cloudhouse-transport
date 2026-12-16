package controllers

import (
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

type CustomerInput struct {
	Name            string         `json:"name"`
	Company         string         `json:"company"`
	Phone           string         `json:"phone"`
	Email           string         `json:"email"`
	Address         string         `json:"address"`
	Country         string         `json:"country"`
	TaxID           string         `json:"tax_id"`
	DefaultCurrency string         `json:"default_currency"`
	Notes           string         `json:"notes"`
	IsActive        *bool          `json:"is_active"`
	Vehicles        []VehicleInput `json:"vehicles"`
}

type CurrencyAmount struct {
	CustomerID uint            `json:"-"`
	Currency   string          `json:"currency"`
	Amount     decimal.Decimal `json:"amount"`
}

type CustomerRow struct {
	models.Customer
	Outstanding []CurrencyAmount `json:"outstanding"`
}

func cleanCustomerInput(input *CustomerInput) string {
	input.Name = strings.TrimSpace(input.Name)
	input.Company = strings.TrimSpace(input.Company)
	input.Phone = strings.TrimSpace(input.Phone)
	input.Email = strings.TrimSpace(input.Email)
	input.Address = strings.TrimSpace(input.Address)
	input.Country = strings.TrimSpace(input.Country)
	input.TaxID = strings.ToUpper(strings.TrimSpace(input.TaxID))
	input.Notes = strings.TrimSpace(input.Notes)
	if input.DefaultCurrency == "" {
		input.DefaultCurrency = "AED"
	}
	if input.Country == "" {
		input.Country = "UAE"
	}
	if input.Name == "" || input.Phone == "" {
		return "Name and phone are mandatory"
	}
	if !regexp.MustCompile(config.PhoneRegex).MatchString(input.Phone) {
		return "Phone number must be exactly 10 digits"
	}
	if input.Email != "" && !regexp.MustCompile(config.EmailRegex).MatchString(input.Email) {
		return "Please enter a valid email address"
	}
	if !Currencies[input.DefaultCurrency] {
		return "Currency must be AED"
	}
	return ""
}

func attachOutstanding(rows []CustomerRow) error {
	ids := make([]uint, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.ID)
	}
	if len(ids) == 0 {
		return nil
	}
	var sums []CurrencyAmount
	err := config.DB.Table("invoices").
		Select("customer_id, currency, COALESCE(SUM(total - paid_amount), 0) AS amount").
		Where("customer_id IN ? AND status NOT IN ('paid', 'cancelled', 'closed')", ids).
		Group("customer_id, currency").Order("currency ASC").Scan(&sums).Error
	if err != nil {
		return err
	}
	byCustomer := map[uint][]CurrencyAmount{}
	for _, sum := range sums {
		byCustomer[sum.CustomerID] = append(byCustomer[sum.CustomerID], sum)
	}
	for i := range rows {
		rows[i].Outstanding = byCustomer[rows[i].ID]
		if rows[i].Outstanding == nil {
			rows[i].Outstanding = []CurrencyAmount{}
		}
	}
	return nil
}

func CreateCustomer(c echo.Context) error {
	userID := c.Param("user_id")
	var input CustomerInput
	var duplicate int64
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if message := cleanCustomerInput(&input); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	vehicleNumbers, status, message := CheckVehicleList(input.Vehicles)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	if owners := FindVehicleOwners(vehicleNumbers, 0); len(owners) > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": VehicleOwnerMessage(owners[0], 0)})
	}
	config.DB.Model(&models.Customer{}).Where("phone = ?", input.Phone).Count(&duplicate)
	if duplicate > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A customer with this phone number already exists"})
	}
	isActive := true
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	customer := models.Customer{
		Name: input.Name, Company: input.Company, Phone: input.Phone, Email: input.Email, Address: input.Address,
		Country: input.Country, TaxID: input.TaxID, DefaultCurrency: input.DefaultCurrency, Notes: input.Notes, IsActive: &isActive,
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&customer).Error; err != nil {
			return err
		}
		if len(input.Vehicles) == 0 {
			return nil
		}
		return tx.Create(BuildVehicles(customer.ID, input.Vehicles)).Error
	})
	if err != nil {
		if owners := FindVehicleOwners(vehicleNumbers, 0); len(owners) > 0 {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": VehicleOwnerMessage(owners[0], 0)})
		}
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to create the customer, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Customer created successfully", "data": customer})
}

func ListCustomers(c echo.Context) error {
	userID := c.Param("user_id")
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	search := strings.TrimSpace(c.QueryParam("search"))
	isActive := c.QueryParam("is_active")
	var customers []models.Customer
	var total int64
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	query := config.DB.Model(&models.Customer{})
	if search != "" {
		pattern := "%" + search + "%"
		query = query.Where("(name ILIKE ? OR company ILIKE ? OR phone ILIKE ? OR email ILIKE ?)", pattern, pattern, pattern, pattern)
	}
	if isActive != "" {
		query = query.Where("is_active = ?", isActive == "true")
	}
	query.Count(&total)
	query = query.Order("company ASC, name ASC, id ASC")
	if page > 0 && limit > 0 {
		query = query.Limit(limit).Offset((page - 1) * limit)
	}
	if err := query.Find(&customers).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the customers"})
	}
	rows := make([]CustomerRow, 0, len(customers))
	for _, customer := range customers {
		rows = append(rows, CustomerRow{Customer: customer})
	}
	if err := attachOutstanding(rows); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the customer balances"})
	}
	return c.JSON(http.StatusOK, echo.Map{
		"success": true,
		"message": echo.Map{"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "data": rows},
	})
}

func GetCustomerById(c echo.Context) error {
	userID := c.Param("user_id")
	id, idErr := strconv.Atoi(c.Param("id"))
	var customer models.Customer
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid customer"})
	}
	if err := config.DB.First(&customer, id).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Customer not found"})
	}
	rows := []CustomerRow{{Customer: customer}}
	if err := attachOutstanding(rows); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the customer balances"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": rows[0]})
}

func UpdateCustomer(c echo.Context) error {
	userID := c.Param("user_id")
	id, idErr := strconv.Atoi(c.Param("id"))
	var customer models.Customer
	var input CustomerInput
	var duplicate int64
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid customer"})
	}
	if err := config.DB.First(&customer, id).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Customer not found"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if message := cleanCustomerInput(&input); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	config.DB.Model(&models.Customer{}).Where("phone = ? AND id <> ?", input.Phone, id).Count(&duplicate)
	if duplicate > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A customer with this phone number already exists"})
	}
	customer.Name, customer.Company, customer.Phone, customer.Email = input.Name, input.Company, input.Phone, input.Email
	customer.Address, customer.Country, customer.TaxID = input.Address, input.Country, input.TaxID
	customer.DefaultCurrency, customer.Notes = input.DefaultCurrency, input.Notes
	if input.IsActive != nil {
		customer.IsActive = input.IsActive
	}
	if err := config.DB.Save(&customer).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to update the customer, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Customer updated successfully", "data": customer})
}

func DeleteCustomer(c echo.Context) error {
	userID := c.Param("user_id")
	id, idErr := strconv.Atoi(c.Param("id"))
	var customer models.Customer
	var invoiceCount int64
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid customer"})
	}
	if err := config.DB.First(&customer, id).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Customer not found"})
	}
	config.DB.Model(&models.Invoice{}).Where("customer_id = ?", id).Count(&invoiceCount)
	if invoiceCount > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "Cannot delete: this customer has invoices. Mark the customer inactive instead"})
	}
	if err := config.DB.Delete(&customer).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to delete the customer, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Customer deleted successfully"})
}
