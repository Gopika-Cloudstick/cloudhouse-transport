package controllers

import (
	"errors"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// Business users. users is the sign-in identity; business_memberships says which business a user works in, with which
// role and whether they may use it. During the compatibility period users.role and users.is_active are written in step
// with the membership, because the previous backend version still reads them (see the tenancy runbook).

// errLastAdmin stops a change that would leave a business without an active admin.
var errLastAdmin = errors.New("last active admin")

// errPlanLimit is the plan's active-user limit (optional billing pack); its text is shown as it is.
type errPlanLimit struct{ message string }

func (e errPlanLimit) Error() string { return e.message }

// planLimitResponse answers 409 with the plan's message when err is the plan limit.
func planLimitResponse(c echo.Context, err error) (error, bool) {
	var limit errPlanLimit
	if errors.As(err, &limit) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": limit.message}), true
	}
	return nil, false
}

// memberSelect returns the user's details with the role and active status of their membership.
const memberSelect = "users.id, users.name, users.email, users.phone, users.address, users.city, users.postal_code, " +
	"users.state, users.country, users.created_at, business_memberships.role AS role, business_memberships.is_active AS is_active"

// businessMembers selects the users who work in one business.
func businessMembers(db *gorm.DB, businessID uint) *gorm.DB {
	return db.Table("users").
		Joins("JOIN business_memberships ON business_memberships.user_id = users.id").
		Scopes(ForBusiness(businessID, "business_memberships")).
		Select(memberSelect)
}

// findMember loads one user of the business with their membership role and status; roles limits which roles count.
func findMember(db *gorm.DB, businessID uint, userID uint, roles ...string) (models.User, bool) {
	var user models.User
	query := businessMembers(db, businessID).Where("users.id = ?", userID)
	if len(roles) > 0 {
		query = query.Where("business_memberships.role IN ?", roles)
	}
	err := query.Take(&user).Error
	return user, err == nil && user.ID != 0
}

// emailTaken reports whether another account already uses the email. Emails stay unique across all businesses
// because one person has one sign-in.
func emailTaken(email string, exceptID uint) bool {
	var count int64
	// scope: emails are unique across businesses
	config.DB.Model(&models.User{}).Where("lower(email) = ? AND id <> ?", strings.ToLower(email), exceptID).Count(&count)
	return count > 0
}

// createMember adds the user (whose Role and IsActive are already set) and their membership of the business.
func createMember(tx *gorm.DB, businessID uint, user *models.User, createdBy *uint) error {
	if businessID == 0 {
		return errNoBusiness
	}
	// scope: new identity row; its membership below sets the business
	if err := tx.Create(user).Error; err != nil {
		return err
	}
	active := user.IsActive == nil || *user.IsActive
	if active {
		if message := auth.StaffLimitError(tx, businessID); message != "" {
			return errPlanLimit{message}
		}
	}
	membership := models.BusinessMembership{UserID: user.ID, BusinessID: businessID, Role: user.Role, IsActive: active, CreatedBy: createdBy}
	// scope: membership.BusinessID set above
	return tx.Create(&membership).Error
}

// activeAdmins counts the business's active admins whose own account is active.
func activeAdmins(tx *gorm.DB, businessID uint) (int64, error) {
	var count int64
	err := tx.Table("business_memberships").
		Joins("JOIN users ON users.id = business_memberships.user_id").
		Scopes(ForBusiness(businessID, "business_memberships")).
		Where("business_memberships.role = ? AND business_memberships.is_active = true AND users.is_active = true", auth.RoleAdmin).
		Count(&count).Error
	return count, err
}

// setMemberActive turns the user's access to the business on or off. Turning off the last active admin is refused
// with errLastAdmin, so every business keeps someone who can manage it. Locks the business's memberships so two
// changes at once cannot both pass the check.
func setMemberActive(tx *gorm.DB, businessID, userID uint, active bool) error {
	var memberships []models.BusinessMembership
	if err := tx.Scopes(ForBusiness(businessID, "business_memberships")).Clauses(clause.Locking{Strength: "UPDATE"}).
		Find(&memberships).Error; err != nil {
		return err
	}
	var target *models.BusinessMembership
	for i := range memberships {
		if memberships[i].UserID == userID {
			target = &memberships[i]
		}
	}
	if target == nil {
		return gorm.ErrRecordNotFound
	}
	if !active && target.Role == auth.RoleAdmin && target.IsActive {
		count, err := activeAdmins(tx, businessID)
		if err != nil {
			return err
		}
		if count <= 1 {
			return errLastAdmin
		}
	}
	if active && !target.IsActive {
		if message := auth.StaffLimitError(tx, businessID); message != "" {
			return errPlanLimit{message}
		}
	}
	if err := tx.Scopes(ForBusiness(businessID, "business_memberships")).Model(&models.BusinessMembership{}).
		Where("user_id = ?", userID).Update("is_active", active).Error; err != nil {
		return err
	}
	// compatibility: keep users.is_active in step (the user belongs to this business only)
	// scope: user found in this business above
	return tx.Model(&models.User{}).Where("id = ?", userID).Update("is_active", active).Error
}
