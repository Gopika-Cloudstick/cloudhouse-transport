package config

import (
	"fmt"
	"log"
	"os"
	"time"

	"github.com/joho/godotenv"
	migrate "github.com/rubenv/sql-migrate"
	"github.com/shopspring/decimal"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

var (
	DB     *gorm.DB
	ApiURL string
)

// InitDB connects, applies pending migrations (unless AUTO_MIGRATE=false) and creates the first staff account.
func InitDB() {
	if err := godotenv.Load(".env"); err != nil {
		fmt.Println("Error loading .env:", err)
	}
	Connect()
	if os.Getenv("AUTO_MIGRATE") == "false" {
		fmt.Println("AUTO_MIGRATE=false: migrations were not applied (run the backend with -migrate-only to apply them)")
	} else {
		RunMigrations()
	}
	SeedAdmin()
	SeedPlatformAdmin()
}

// Connect opens the database named by the DB_* variables. It does not change anything in it.
func Connect() {
	dbHost := os.Getenv("DB_HOST")
	dbPort := os.Getenv("DB_PORT")
	dbUser := os.Getenv("DB_USER")
	dbPassword := os.Getenv("DB_PASSWORD")
	dbName := os.Getenv("DB_NAME")
	sslMode := os.Getenv("SSL_MODE")
	ApiURL = os.Getenv("FRONTEND_URL")
	if dbHost == "" || dbPort == "" || dbUser == "" || dbPassword == "" || dbName == "" || sslMode == "" {
		log.Fatal("Missing required environment variables for database connection")
	}
	// The TIMESTAMP columns have no time zone and are read back as UTC, so both the database (NOW()) and GORM
	// (created_at) must write UTC, whatever the time zone of the machine.
	dsn := fmt.Sprintf("host=%s port=%s user=%s password=%s dbname=%s sslmode=%s TimeZone=UTC",
		dbHost, dbPort, dbUser, dbPassword, dbName, sslMode)
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{NowFunc: func() time.Time { return time.Now().UTC() }})
	if err != nil {
		log.Fatalf("❌ Unable to connect to the database: %s", err.Error())
	}
	fmt.Println("✅ Successfully connected to the database")
	DB = db
	decimal.MarshalJSONWithoutQuotes = true
}

func RunMigrations() {
	sqlDB, err := DB.DB()
	if err != nil {
		log.Fatalf("❌ Failed to get raw database connection: %s", err.Error())
	}
	dir := os.Getenv("MIGRATIONS_DIR")
	if dir == "" {
		dir = "./migrations"
	}
	migrations := &migrate.FileMigrationSource{Dir: dir}
	n, err := migrate.Exec(sqlDB, "postgres", migrations, migrate.Up)
	if err != nil {
		log.Fatalf("❌ Migration failed: %s", err.Error())
	}
	fmt.Printf("✅ Applied %d migrations\n", n)
}
