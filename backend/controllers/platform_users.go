package controllers

import (
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// MemberRow is a business user in the console, with their last sign-in.
type MemberRow struct {
	ID          uint       `json:"id"`
	Name        string     `json:"name"`
	Email       string     `json:"email"`
	Phone       string     `json:"phone"`
	Role        string     `json:"role"`
	IsActive    bool       `json:"is_active"`
	CreatedAt   time.Time  `json:"created_at"`
	LastLoginAt *time.Time `json:"last_login_at"`
}

// ListBusinessUsers lists the business's users (all Staff) by name.
func ListBusinessUsers(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	rows := []MemberRow{}
	err := businessMembers(config.DB, business.ID).Select(memberSelect + ", users.last_login_at AS last_login_at").
		Order("users.name ASC, users.id ASC").Scan(&rows).Error
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the users"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": rows})
}

// PlatformUserInput adds a staff member to a business from the console. Role is optional: Staff is the only business
// role, so anything else is refused rather than quietly creating a different kind of account.
type PlatformUserInput struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Phone string `json:"phone"`
	Role  string `json:"role"`
}

// CreateBusinessUser adds a staff account to the business. The generated password is returned once.
func CreateBusinessUser(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input PlatformUserInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	input.Name = strings.Join(strings.Fields(input.Name), " ")
	input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	input.Phone = strings.TrimSpace(input.Phone)
	switch {
	case input.Name == "" || input.Email == "":
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Name and email are mandatory"})
	case len([]rune(input.Name)) > 100:
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Name can be up to 100 characters"})
	case !regexp.MustCompile(config.EmailRegex).MatchString(input.Email):
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Please enter a valid email address"})
	case input.Phone != "" && !regexp.MustCompile(config.PhoneRegex).MatchString(input.Phone):
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Phone number must be exactly 10 digits"})
	case input.Role != "" && input.Role != auth.RoleStaff:
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Every business user is Staff"})
	}
	if emailTaken(input.Email, 0) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A user with this email already exists"})
	}
	password, err := common.GeneratePassword()
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't add the user, please try again"})
	}
	hash, err := common.HashPassword(password)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't add the user, please try again"})
	}
	active := true
	user := models.User{Name: input.Name, Email: input.Email, Phone: input.Phone, PasswordHash: hash, Role: auth.RoleStaff, IsActive: &active}
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		if err := createMember(tx, business.ID, &user, nil); err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditUserCreate, Business: &business,
			After: echo.Map{"user_id": user.ID, "email": user.Email, "name": user.Name, "role": user.Role}})
	})
	if response, limited := planLimitResponse(c, err); limited {
		return response
	}
	if err != nil {
		if emailTaken(input.Email, 0) {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A user with this email already exists"})
		}
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't add the user, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "User added", "data": echo.Map{"user": user, "password": password}})
}

// loadBusinessUser reads :id business and its user :uid.
func loadBusinessUser(c echo.Context) (models.Business, models.User, error) {
	business, found := loadBusiness(c)
	if !found {
		return business, models.User{}, businessNotFound(c)
	}
	uid, err := strconv.Atoi(c.Param("uid"))
	if err != nil || uid <= 0 {
		return business, models.User{}, c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "User not found"})
	}
	user, found := findMember(config.DB, business.ID, uint(uid))
	if !found {
		return business, user, c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "User not found"})
	}
	return business, user, nil
}

// SetBusinessUserStatus activates or deactivates a user's access to the business. A business always keeps one active
// staff member. Deactivating ends the user's open sessions at once.
func SetBusinessUserStatus(c echo.Context) error {
	business, user, failed := loadBusinessUser(c)
	if failed != nil || user.ID == 0 {
		return failed
	}
	var input struct {
		IsActive *bool  `json:"is_active"`
		Reason   string `json:"reason"`
	}
	if err := c.Bind(&input); err != nil || input.IsActive == nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "is_active is required"})
	}
	reason := strings.TrimSpace(input.Reason)
	if !*input.IsActive && len([]rune(reason)) < 5 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Please give a reason (at least 5 characters)"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := setMemberActive(tx, business.ID, user.ID, *input.IsActive); err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditUserStatus, Business: &business, Reason: reason,
			Before: echo.Map{"user_id": user.ID, "email": user.Email, "is_active": user.IsActive},
			After:  echo.Map{"user_id": user.ID, "email": user.Email, "is_active": *input.IsActive}})
	})
	if errors.Is(err, errLastStaff) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This is the business's last active staff member. Add or activate another staff member first"})
	}
	if response, limited := planLimitResponse(c, err); limited {
		return response
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't change the user, please try again"})
	}
	user, _ = findMember(config.DB, business.ID, user.ID)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "User updated", "data": user})
}

// ResetBusinessUserPassword gives the user a new generated password, returned once, and ends their open sessions.
func ResetBusinessUserPassword(c echo.Context) error {
	business, user, failed := loadBusinessUser(c)
	if failed != nil || user.ID == 0 {
		return failed
	}
	reason, message := readReason(c)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	password, err := common.GeneratePassword()
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't reset the password, please try again"})
	}
	hash, err := common.HashPassword(password)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't reset the password, please try again"})
	}
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.User{}).Where("id = ?", user.ID). // scope: user found in this business above
										Updates(map[string]interface{}{"password_hash": hash, "password_changed_at": gorm.Expr("NOW()")}).Error; err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditUserPasswordReset, Business: &business, Reason: reason,
			After: echo.Map{"user_id": user.ID, "email": user.Email}})
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't reset the password, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password reset", "data": echo.Map{"password": password}})
}
