package controllers

import (
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

type LoginInput struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type PasswordInput struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
	ConfirmPassword string `json:"confirm_password"`
}

// SessionUser is the signed-in user with the permissions of their role.
type SessionUser struct {
	models.User
	Permissions []string `json:"permissions"`
}

func sessionUser(user models.User) SessionUser {
	return SessionUser{User: user, Permissions: auth.PermissionsFor(user.Role)}
}

// Login signs in an active admin or staff account.
func Login(c echo.Context) error {
	var input LoginInput
	var user models.User
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	if email == "" || input.Password == "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Email and password are required"})
	}
	if err := config.DB.Where("lower(email) = ? AND is_active = true", email).First(&user).Error; err != nil ||
		user.PasswordHash == "" || !common.CheckPassword(user.PasswordHash, input.Password) {
		return c.JSON(http.StatusUnauthorized, echo.Map{"success": false, "error": "Wrong email or password"})
	}
	if !auth.CanSignIn(user.Role) {
		return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": "This account cannot sign in"})
	}
	token, err := auth.GenerateToken(user)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not sign you in, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{
		"success": true,
		"message": "Signed in successfully",
		"data":    echo.Map{"token": token, "user": sessionUser(user)},
	})
}

// GetSession returns the signed-in user with their current permissions, so an open session picks up a change in what
// the role may do without signing in again.
func GetSession(c echo.Context) error {
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": sessionUser(auth.CurrentUser(c))})
}

// ChangePassword changes the signed-in user's own password (admin or staff).
// Other sessions are signed out; this device gets a fresh token in the response so it stays signed in.
func ChangePassword(c echo.Context) error {
	var input PasswordInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	user := auth.CurrentUser(c)
	if user.ID == 0 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if !common.CheckPassword(user.PasswordHash, input.CurrentPassword) {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Current password is incorrect"})
	}
	// confirm_password is optional for older clients; when sent it must match.
	if input.ConfirmPassword != "" && input.ConfirmPassword != input.NewPassword {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The two new passwords do not match"})
	}
	if message := common.PasswordError(input.NewPassword, user.Email); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if input.NewPassword == input.CurrentPassword {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The new password must be different from the current one"})
	}
	hash, err := common.HashPassword(input.NewPassword)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not update the password, please try again"})
	}
	if err := config.DB.Model(&user).Updates(map[string]interface{}{"password_hash": hash, "password_changed_at": gorm.Expr("NOW()")}).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not update the password, please try again"})
	}
	var fresh models.User
	if err := config.DB.First(&fresh, user.ID).Error; err != nil {
		return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password updated. Please sign in again"})
	}
	token, err := auth.GenerateToken(fresh)
	if err != nil {
		return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password updated. Please sign in again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password updated successfully", "data": echo.Map{"token": token}})
}
