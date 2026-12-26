package config

import (
	"fmt"
	"log"
	"os"
	"strings"

	"gorm.io/gorm"

	"cloudhouse-transport/common"
	"cloudhouse-transport/models"
)

func SeedAdmin() {
	var count int64
	DB.Model(&models.User{}).Count(&count)
	if count > 0 {
		return
	}
	name := os.Getenv("ADMIN_NAME")
	email := strings.ToLower(strings.TrimSpace(os.Getenv("ADMIN_EMAIL")))
	password := os.Getenv("ADMIN_PASSWORD")
	if email == "" || password == "" {
		log.Fatal("No admin exists: set ADMIN_EMAIL and ADMIN_PASSWORD in .env for the first start")
	}
	hash, err := common.HashPassword(password)
	if err != nil {
		log.Fatalf("❌ Could not hash the admin password: %s", err.Error())
	}
	isActive := true
	// The first account is Staff, the only business role (ADMIN_* keep their names so existing .env files still work).
	// It works in business #1, which migration 0022 created from the existing settings.
	admin := models.User{Name: name, Email: email, PasswordHash: hash, Role: "mechanic", IsActive: &isActive}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&admin).Error; err != nil {
			return err
		}
		return tx.Create(&models.BusinessMembership{UserID: admin.ID, BusinessID: 1, Role: "mechanic", IsActive: true}).Error
	})
	if err != nil {
		log.Fatalf("❌ Could not create the first staff account: %s", err.Error())
	}
	fmt.Println("✅ Created the first staff account:", email)
}

// SeedPlatformAdmin creates the first platform console admin from PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD
// (and PLATFORM_ADMIN_NAME) when no platform admin exists yet. Without them the console has no account, which is
// reported but does not stop the business app.
func SeedPlatformAdmin() {
	var count int64
	if err := DB.Model(&models.PlatformAdmin{}).Count(&count).Error; err != nil || count > 0 {
		return
	}
	email := strings.ToLower(strings.TrimSpace(os.Getenv("PLATFORM_ADMIN_EMAIL")))
	password := os.Getenv("PLATFORM_ADMIN_PASSWORD")
	if email == "" || password == "" {
		fmt.Println("ℹ️  No platform admin yet: set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD in .env to create one")
		return
	}
	if message := common.PlatformPasswordError(password, email); message != "" {
		log.Fatalf("❌ PLATFORM_ADMIN_PASSWORD is not strong enough: %s", message)
	}
	hash, err := common.HashPassword(password)
	if err != nil {
		log.Fatalf("❌ Could not hash the platform admin password: %s", err.Error())
	}
	admin := models.PlatformAdmin{Name: strings.TrimSpace(os.Getenv("PLATFORM_ADMIN_NAME")), Email: email, PasswordHash: hash, IsActive: true}
	if err := DB.Create(&admin).Error; err != nil {
		log.Fatalf("❌ Could not create the platform admin: %s", err.Error())
	}
	fmt.Println("✅ Created the first platform admin:", email)
}
