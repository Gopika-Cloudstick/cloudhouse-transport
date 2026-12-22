package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net"
	"os"
	"time"

	"github.com/joho/godotenv"
	"github.com/labstack/echo/v4"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/controllers"
	"cloudhouse-transport/routers"
)

func main() {
	migrateOnly := flag.Bool("migrate-only", false, "apply pending database migrations, then exit")
	flag.Parse()
	if *migrateOnly {
		if err := godotenv.Load(".env"); err != nil {
			fmt.Println("Error loading .env:", err)
		}
		config.Connect()
		config.RunMigrations()
		return
	}
	config.InitDB()
	if len(os.Getenv("JWT_SECRET")) < 32 {
		log.Fatal("❌ JWT_SECRET must be set to at least 32 characters in .env")
	}
	auth.LoadSecret(os.Getenv("JWT_SECRET"))
	// optional SaaS billing pack (off unless SAAS_BILLING_ENABLED=true)
	auth.LoadBillingFlag()
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	listener, err := net.Listen("tcp", ":"+port)
	if err != nil {
		log.Fatalf("❌ Port %s is already in use, so the backend is probably already running. Close the other backend window (or end cloudhouse-backend.exe in Task Manager) and try again, or change PORT in .env", port)
	}
	e := echo.New()
	e.HideBanner = true
	e.Listener = listener
	routers.InitRoutes(e)
	// expired support sessions, exports and confirmed deletions are handled in the background, never inside a request
	controllers.StartMaintenance(context.Background(), time.Minute)
	fmt.Println("Server is running on port " + port)
	e.Logger.Fatal(e.Start(""))
}
