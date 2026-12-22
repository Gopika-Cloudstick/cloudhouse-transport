package controllers

import (
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// RoleMechanic is the stored role of staff accounts (shown as "Staff" in the app).
const RoleMechanic = auth.RoleStaff

// StaffInput has no password: the server generates one when the staff member is added (see ResetStaffPassword for changing it).
type StaffInput struct {
	Name       string `json:"name"`
	Email      string `json:"email"`
	Phone      string `json:"phone"`
	Address    string `json:"address"`
	City       string `json:"city"`
	PostalCode string `json:"postal_code"`
	State      string `json:"state"`
	Country    string `json:"country"`
	IsActive   *bool  `json:"is_active"`
}

func cleanStaffInput(input *StaffInput) string {
	input.Name = strings.TrimSpace(input.Name)
	input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	input.Phone = strings.TrimSpace(input.Phone)
	input.Address = strings.TrimSpace(input.Address)
	input.City = strings.TrimSpace(input.City)
	input.PostalCode = strings.TrimSpace(input.PostalCode)
	input.State = strings.TrimSpace(input.State)
	input.Country = strings.TrimSpace(input.Country)
	if input.Name == "" || input.Email == "" || input.Phone == "" {
		return "Name, email and phone are mandatory"
	}
	if len([]rune(input.Name)) > 100 {
		return "Name can be up to 100 characters"
	}
	if !regexp.MustCompile(config.EmailRegex).MatchString(input.Email) {
		return "Please enter a valid email address"
	}
	if !regexp.MustCompile(config.PhoneRegex).MatchString(input.Phone) {
		return "Phone number must be exactly 10 digits"
	}
	return ""
}

// findStaff loads a staff account of the signed-in user's business. Admins and other businesses' users are not found.
func findStaff(c echo.Context) (models.User, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		return models.User{}, false
	}
	return findMember(config.DB, businessOf(c), uint(id), RoleMechanic)
}

// ListStaff lists everyone who works in the app: the admin first, then the staff by name. The admin is only shown here;
// the update, reset-password and delete routes accept staff accounts only (findStaff).
func ListStaff(c echo.Context) error {
	staff := []models.User{}
	if err := businessMembers(config.DB, businessOf(c)).
		Order("CASE WHEN business_memberships.role = 'admin' THEN 0 ELSE 1 END, users.name ASC, users.id ASC").Scan(&staff).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the staff"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": staff})
}

// CreateStaff adds an active staff account with a generated password. The password is returned once, in this
// response, so it can be given to the staff member; only its hash is stored.
// The staff member works in the signed-in user's business.
func CreateStaff(c echo.Context) error {
	var input StaffInput
	creator := auth.CurrentUser(c)
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if message := cleanStaffInput(&input); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if emailTaken(input.Email, 0) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A user with this email already exists"})
	}
	password, err := common.GeneratePassword()
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to add the staff member, please try again"})
	}
	hash, err := common.HashPassword(password)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to add the staff member, please try again"})
	}
	isActive := true
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	staff := models.User{
		Name: input.Name, Email: input.Email, PasswordHash: hash, Role: RoleMechanic, Phone: input.Phone, Address: input.Address,
		City: input.City, PostalCode: input.PostalCode, State: input.State, Country: input.Country, IsActive: &isActive, CreatedBy: &creator.ID,
	}
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		return createMember(tx, businessOf(c), &staff, &creator.ID)
	})
	if response, limited := planLimitResponse(c, err); limited {
		return response
	}
	if err != nil {
		if emailTaken(input.Email, 0) {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A user with this email already exists"})
		}
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to add the staff member, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Staff member added", "data": echo.Map{"staff": staff, "password": password}})
}

// UpdateStaff edits a staff member's details and active status. Deactivating takes effect at once: the next request
// of any open session is refused, and they cannot sign in.
func UpdateStaff(c echo.Context) error {
	var input StaffInput
	staff, found := findStaff(c)
	if !found {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Staff member not found"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if input.IsActive != nil && !*input.IsActive && staff.ID == auth.CurrentUser(c).ID {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "You cannot deactivate your own account"})
	}
	if message := cleanStaffInput(&input); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if emailTaken(input.Email, staff.ID) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A user with this email already exists"})
	}
	updates := map[string]interface{}{
		"name": input.Name, "email": input.Email, "phone": input.Phone, "address": input.Address,
		"city": input.City, "postal_code": input.PostalCode, "state": input.State, "country": input.Country,
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		// scope: staff found in this business (findStaff)
		if err := tx.Model(&models.User{}).Where("id = ?", staff.ID).Updates(updates).Error; err != nil {
			return err
		}
		if input.IsActive != nil {
			return setMemberActive(tx, businessOf(c), staff.ID, *input.IsActive)
		}
		return nil
	})
	if response, limited := planLimitResponse(c, err); limited {
		return response
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to update the staff member, please try again"})
	}
	staff, _ = findMember(config.DB, businessOf(c), staff.ID)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Staff member updated successfully", "data": staff})
}

// ResetStaffPassword sets a staff member's new password, typed by the person resetting it, and signs out all of their
// open sessions. Passwords are generated only when a staff member is added.
func ResetStaffPassword(c echo.Context) error {
	staff, found := findStaff(c)
	if !found {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Staff member not found"})
	}
	if staff.ID == auth.CurrentUser(c).ID {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "Use Change password in Settings to change your own password"})
	}
	var input struct {
		Password string `json:"password"`
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if input.Password == "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "New password is required"})
	}
	if message := common.PasswordError(input.Password, staff.Email); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	hash, err := common.HashPassword(input.Password)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not reset the password, please try again"})
	}
	// scope: staff found in this business (findStaff)
	if err := config.DB.Model(&models.User{}).Where("id = ?", staff.ID).Updates(map[string]interface{}{"password_hash": hash, "password_changed_at": gorm.Expr("NOW()")}).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not reset the password, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password changed for " + staff.Name})
}

// DeleteStaff removes a staff member who has not recorded any expenses or attached files to one; otherwise they must
// be deactivated.
func DeleteStaff(c echo.Context) error {
	var expenseCount, attachmentCount int64
	staff, found := findStaff(c)
	if !found {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Staff member not found"})
	}
	if staff.ID == auth.CurrentUser(c).ID {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "You cannot delete your own account"})
	}
	// Counted across every business: the user row is shared, and expenses keep pointing at the person who recorded them.
	config.DB.Model(&models.Expense{}).Where("created_by = ?", staff.ID).Count(&expenseCount) // scope: global on purpose (see above)
	if expenseCount > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This staff member has recorded expenses, so they cannot be deleted. Deactivate them instead"})
	}
	config.DB.Model(&models.ExpenseAttachment{}).Where("uploaded_by = ?", staff.ID).Count(&attachmentCount) // scope: global on purpose
	if attachmentCount > 0 {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This staff member has attached files to expenses, so they cannot be deleted. Deactivate them instead"})
	}
	// The membership goes with the user (ON DELETE CASCADE).
	// scope: staff found in this business (findStaff)
	if err := config.DB.Delete(&models.User{}, staff.ID).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to delete the staff member, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Staff member deleted successfully"})
}
