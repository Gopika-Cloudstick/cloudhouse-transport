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
	"gorm.io/gorm/clause"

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

// ListBusinessUsers lists the business's users: admins first, then staff, by name.
func ListBusinessUsers(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	rows := []MemberRow{}
	err := businessMembers(config.DB, business.ID).Select(memberSelect + ", users.last_login_at AS last_login_at").
		Order("CASE WHEN business_memberships.role = 'admin' THEN 0 ELSE 1 END, users.name ASC, users.id ASC").Scan(&rows).Error
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the users"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": rows})
}

// PlatformUserInput adds a user to a business from the console.
type PlatformUserInput struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Phone string `json:"phone"`
	Role  string `json:"role"`
}

func validRole(role string) bool {
	return role == auth.RoleAdmin || role == auth.RoleStaff
}

// CreateBusinessUser adds a Business Admin or Staff account to the business. The generated password is returned once.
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
	case !validRole(input.Role):
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Role must be admin or staff"})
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
	user := models.User{Name: input.Name, Email: input.Email, Phone: input.Phone, PasswordHash: hash, Role: input.Role, IsActive: &active}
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
// admin. Deactivating ends the user's open sessions at once.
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
	if errors.Is(err, errLastAdmin) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This is the business's last active admin. Add or activate another admin first"})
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

// errNoRoleChange: the user already has the role (another change got there first).
var errNoRoleChange = errors.New("no role change")

// SetBusinessUserRole makes a user an admin or staff of the business. The last active admin cannot become staff.
// Changing the role ends the user's open sessions (their token carries the old role).
func SetBusinessUserRole(c echo.Context) error {
	business, user, failed := loadBusinessUser(c)
	if failed != nil || user.ID == 0 {
		return failed
	}
	var input struct {
		Role string `json:"role"`
	}
	if err := c.Bind(&input); err != nil || !validRole(input.Role) {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Role must be admin or staff"})
	}
	if input.Role == user.Role {
		return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "No change", "data": user})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		var memberships []models.BusinessMembership
		if err := tx.Scopes(ForBusiness(business.ID, "business_memberships")).Clauses(clause.Locking{Strength: "UPDATE"}).Find(&memberships).Error; err != nil {
			return err
		}
		var current *models.BusinessMembership
		for i := range memberships {
			if memberships[i].UserID == user.ID {
				current = &memberships[i]
			}
		}
		if current == nil {
			return gorm.ErrRecordNotFound
		}
		if current.Role == input.Role {
			return errNoRoleChange
		}
		if current.Role == auth.RoleAdmin && current.IsActive {
			count, err := activeAdmins(tx, business.ID)
			if err != nil {
				return err
			}
			if count <= 1 {
				return errLastAdmin
			}
		}
		if err := tx.Scopes(ForBusiness(business.ID, "business_memberships")).Model(&models.BusinessMembership{}).
			Where("user_id = ?", user.ID).Update("role", input.Role).Error; err != nil {
			return err
		}
		// compatibility: users.role follows the membership
		if err := tx.Model(&models.User{}).Where("id = ?", user.ID).Update("role", input.Role).Error; err != nil { // scope: user found in this business above
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditUserRole, Business: &business,
			Before: echo.Map{"user_id": user.ID, "email": user.Email, "role": user.Role},
			After:  echo.Map{"user_id": user.ID, "email": user.Email, "role": input.Role}})
	})
	if errors.Is(err, errLastAdmin) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This is the business's last active admin. Make another user admin first"})
	}
	if errors.Is(err, errNoRoleChange) {
		return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "No change", "data": user})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't change the role, please try again"})
	}
	user, _ = findMember(config.DB, business.ID, user.ID)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Role changed", "data": user})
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
