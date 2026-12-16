package controllers

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

type VehicleInput struct {
	VehicleNumber string `json:"vehicle_number"`
	VehicleType   string `json:"vehicle_type"`
	Model         string `json:"model"`
}

type VehicleBatchInput struct {
	Vehicles []VehicleInput `json:"vehicles"`
}

func CreateVehicles(c echo.Context) error {
	userID := c.Param("user_id")
	customerID, customerErr := strconv.Atoi(c.Param("customer_id"))
	var input VehicleBatchInput
	var customer models.Customer
	var vehicles []models.Vehicle
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if customerErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid customer"})
	}
	if err := config.DB.First(&customer, customerID).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Customer not found"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if len(input.Vehicles) == 0 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Add at least one vehicle"})
	}
	numbers, status, message := CheckVehicleList(input.Vehicles)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	vehicles = BuildVehicles(customer.ID, input.Vehicles)
	if owners := FindVehicleOwners(numbers, 0); len(owners) > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": VehicleOwnerMessage(owners[0], customer.ID)})
	}
	if err := config.DB.Create(&vehicles).Error; err != nil {
		// two people adding the same number at once: the unique index stops the second one
		if owners := FindVehicleOwners(numbers, 0); len(owners) > 0 {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": VehicleOwnerMessage(owners[0], customer.ID)})
		}
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to add the vehicles, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Vehicles added successfully", "data": vehicles})
}

func ListVehicles(c echo.Context) error {
	userID := c.Param("user_id")
	customerID, customerErr := strconv.Atoi(c.Param("customer_id"))
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	search := strings.TrimSpace(c.QueryParam("search"))
	var vehicles []models.Vehicle
	var total int64
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if customerErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid customer"})
	}
	query := config.DB.Model(&models.Vehicle{}).Where("customer_id = ?", customerID)
	if search != "" {
		pattern := "%" + search + "%"
		query = query.Where("(vehicle_number ILIKE ? OR vehicle_type ILIKE ? OR model ILIKE ?)", pattern, pattern, pattern)
	}
	query.Count(&total)
	query = query.Order("vehicle_number ASC, id ASC")
	if page > 0 && limit > 0 {
		query = query.Limit(limit).Offset((page - 1) * limit)
	}
	if err := query.Find(&vehicles).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the vehicles"})
	}
	return c.JSON(http.StatusOK, echo.Map{
		"success": true,
		"message": echo.Map{"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "data": vehicles},
	})
}

func UpdateVehicle(c echo.Context) error {
	userID := c.Param("user_id")
	customerID, customerErr := strconv.Atoi(c.Param("customer_id"))
	id, idErr := strconv.Atoi(c.Param("id"))
	var input VehicleInput
	var vehicle models.Vehicle
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if customerErr != nil || idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid vehicle"})
	}
	if err := config.DB.Where("id = ? AND customer_id = ?", id, customerID).First(&vehicle).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Vehicle not found"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if message := cleanVehicleInput(&input); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if owners := FindVehicleOwners([]string{input.VehicleNumber}, vehicle.ID); len(owners) > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": VehicleOwnerMessage(owners[0], vehicle.CustomerID)})
	}
	vehicle.VehicleNumber, vehicle.VehicleType, vehicle.Model = input.VehicleNumber, input.VehicleType, input.Model
	if err := config.DB.Save(&vehicle).Error; err != nil {
		if owners := FindVehicleOwners([]string{input.VehicleNumber}, vehicle.ID); len(owners) > 0 {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": VehicleOwnerMessage(owners[0], vehicle.CustomerID)})
		}
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to update the vehicle, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Vehicle updated successfully", "data": vehicle})
}

func DeleteVehicle(c echo.Context) error {
	userID := c.Param("user_id")
	customerID, customerErr := strconv.Atoi(c.Param("customer_id"))
	id, idErr := strconv.Atoi(c.Param("id"))
	var vehicle models.Vehicle
	var invoiceCount int64
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if customerErr != nil || idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid vehicle"})
	}
	if err := config.DB.Where("id = ? AND customer_id = ?", id, customerID).First(&vehicle).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Vehicle not found"})
	}
	config.DB.Model(&models.Invoice{}).Where("vehicle_id = ?", id).Count(&invoiceCount)
	if invoiceCount > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "Cannot delete: this vehicle is used in invoices"})
	}
	if err := config.DB.Delete(&vehicle).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to delete the vehicle, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Vehicle deleted successfully"})
}

type VehicleCheckInput struct {
	Numbers          []string `json:"numbers"`
	CustomerID       uint     `json:"customer_id"`
	ExcludeVehicleID uint     `json:"exclude_vehicle_id"`
}

// CheckVehicles tells the forms, before they save, which of the typed vehicle numbers are already registered (to this or another customer).
func CheckVehicles(c echo.Context) error {
	userID := c.Param("user_id")
	var input VehicleCheckInput
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if err := c.Bind(&input); err != nil || len(input.Numbers) > 50 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	conflicts := []echo.Map{}
	for _, owner := range FindVehicleOwners(input.Numbers, input.ExcludeVehicleID) {
		conflicts = append(conflicts, echo.Map{
			"vehicle_number": owner.VehicleNumber,
			"message":        VehicleOwnerMessage(owner, input.CustomerID),
		})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": conflicts})
}
