package config

import (
	"fmt"
	"log"
	"os"
	"strings"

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
	admin := models.User{Name: name, Email: email, PasswordHash: hash, Role: "admin", IsActive: &isActive}
	if err := DB.Create(&admin).Error; err != nil {
		log.Fatalf("❌ Could not create the admin user: %s", err.Error())
	}
	fmt.Println("✅ Created the first admin user:", email)
}
