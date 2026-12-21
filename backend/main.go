package main

import (
	"fmt"
	"log"
	"net"
	"os"

	"github.com/labstack/echo/v4"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/routers"
)

func main() {
	config.InitDB()
	if len(os.Getenv("JWT_SECRET")) < 32 {
		log.Fatal("❌ JWT_SECRET must be set to at least 32 characters in .env")
	}
	auth.LoadSecret(os.Getenv("JWT_SECRET"))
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
	fmt.Println("Server is running on port " + port)
	e.Logger.Fatal(e.Start(""))
}
