package controllers

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

const dateLayout = "2006-01-02"

type TxError struct {
	Status  int
	Message string
}

func (e *TxError) Error() string {
	return e.Message
}

var PaymentModes = map[string]bool{
	"Cash": true, "UPI": true, "Card": true, "Bank Transfer": true,
}

// BankModes are the payment modes that can carry a bank (chosen from the saved banks). Keep in step with BANK_PAYMENT_MODES in the frontend.
var BankModes = map[string]bool{"UPI": true, "Card": true, "Bank Transfer": true}

func ParseDate(value string) (time.Time, error) {
	return time.Parse(dateLayout, strings.TrimSpace(value))
}

func PageParams(pageValue, limitValue string) (int, int) {
	page, _ := strconv.Atoi(pageValue)
	limit, _ := strconv.Atoi(limitValue)
	if page < 0 {
		page = 0
	}
	if limit < 0 {
		limit = 0
	}
	if limit > 100 {
		limit = 100
	}
	return page, limit
}

func TotalPages(total int64, limit int) int64 {
	if limit <= 0 {
		return 1
	}
	pages := total / int64(limit)
	if total%int64(limit) != 0 {
		pages++
	}
	if pages < 1 {
		pages = 1
	}
	return pages
}

// likePattern matches text anywhere in a column with ILIKE; % and _ typed by the user are plain characters.
func likePattern(text string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(text) + "%"
}

func InvoiceStatus(total, paid decimal.Decimal) string {
	if paid.GreaterThanOrEqual(total) {
		return "paid"
	}
	if paid.GreaterThan(decimal.Zero) {
		return "partial"
	}
	return "unpaid"
}

// MarkOverdue sets IsOverdue; today is the date in the business's time zone (todayOf). An invoice without a due date is never overdue.
func MarkOverdue(invoice *models.Invoice, today time.Time) {
	invoice.IsOverdue = invoice.Status != "paid" && invoice.Status != "cancelled" && invoice.Status != "closed" && invoice.DueDate != nil && invoice.DueDate.Before(today)
}

func FormatInvoiceNumber(prefix string, includeYear bool, padding int, number int64, year int) string {
	parts := []string{}
	if prefix != "" {
		parts = append(parts, prefix)
	}
	if includeYear {
		parts = append(parts, strconv.Itoa(year))
	}
	parts = append(parts, fmt.Sprintf("%0*d", padding, number))
	return strings.Join(parts, "-")
}

// ReleaseInvoiceNumber rolls the business's counter back while the most recently issued
// number no longer exists, so deleting the latest invoice(s) lets the next
// invoice reuse that number and the sequence stays gapless at the end.
// today is the date in the business's time zone (for the year in the number).
func ReleaseInvoiceNumber(tx *gorm.DB, businessID uint, today time.Time) error {
	var setting models.Setting
	if err := tx.Scopes(ForBusiness(businessID, "settings")).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&setting).Error; err != nil {
		return err
	}
	next := setting.NextInvoiceNumber
	for next > 1 {
		last := FormatInvoiceNumber(setting.InvoicePrefix, setting.InvoiceIncludeYear, setting.InvoicePadding, next-1, today.Year())
		var exists int64
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Model(&models.Invoice{}).Where("invoice_number = ?", last).Count(&exists).Error; err != nil {
			return err
		}
		if exists > 0 {
			break
		}
		next--
	}
	if next == setting.NextInvoiceNumber {
		return nil
	}
	return tx.Scopes(ForBusiness(businessID, "settings")).Model(&models.Setting{}).Updates(map[string]interface{}{"next_invoice_number": next, "updated_at": time.Now().UTC()}).Error
}

// NextInvoiceNumber takes the next free number from the business's own counter (locked by the UPDATE until the
// invoice transaction ends). today is the date in the business's time zone (for the year in the number).
func NextInvoiceNumber(tx *gorm.DB, businessID uint, today time.Time) (string, error) {
	if businessID == 0 {
		return "", errNoBusiness
	}
	for attempt := 0; attempt < 100; attempt++ {
		var setting models.Setting
		// scope: the business_id parameter limits the UPDATE to this business's settings row
		if err := tx.Raw("UPDATE settings SET next_invoice_number = next_invoice_number + 1, updated_at = NOW() WHERE business_id = ? RETURNING *", businessID).Scan(&setting).Error; err != nil {
			return "", err
		}
		if setting.BusinessID == 0 {
			return "", errors.New("settings row is missing")
		}
		number := FormatInvoiceNumber(setting.InvoicePrefix, setting.InvoiceIncludeYear, setting.InvoicePadding, setting.NextInvoiceNumber-1, today.Year())
		var taken int64
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Model(&models.Invoice{}).Where("invoice_number = ?", number).Count(&taken).Error; err != nil {
			return "", err
		}
		if taken == 0 {
			return number, nil
		}
	}
	return "", errors.New("no free invoice number found")
}

func cleanVehicleInput(input *VehicleInput) string {
	input.VehicleNumber = strings.ToUpper(strings.TrimSpace(input.VehicleNumber))
	input.VehicleType = strings.TrimSpace(input.VehicleType)
	input.Model = strings.TrimSpace(input.Model)
	if input.VehicleNumber == "" {
		return "Vehicle number is mandatory"
	}
	if len([]rune(input.VehicleNumber)) > 30 {
		return "Vehicle number can be up to 30 characters"
	}
	if len([]rune(input.VehicleType)) > 50 {
		return "Vehicle type can be up to 50 characters"
	}
	if len([]rune(input.Model)) > 100 {
		return "Vehicle model can be up to 100 characters"
	}
	return ""
}

// CheckVehicleList cleans the inputs in place and returns their vehicle numbers, or the status and message of the first problem.
func CheckVehicleList(inputs []VehicleInput) ([]string, int, string) {
	if len(inputs) > 50 {
		return nil, http.StatusBadRequest, "You can add up to 50 vehicles at a time"
	}
	numbers := make([]string, 0, len(inputs))
	seen := map[string]bool{}
	for i := range inputs {
		if message := cleanVehicleInput(&inputs[i]); message != "" {
			return nil, http.StatusBadRequest, message
		}
		number := inputs[i].VehicleNumber
		if seen[number] {
			return nil, http.StatusConflict, "Vehicle " + number + " is entered more than once"
		}
		seen[number] = true
		numbers = append(numbers, number)
	}
	return numbers, 0, ""
}

// VehicleOwner is the customer a vehicle number is already registered to.
type VehicleOwner struct {
	VehicleNumber string
	CustomerID    uint
	Name          string
	Company       string
}

// Label is the name shown for the owner: the company when there is one, otherwise the contact name.
func (o VehicleOwner) Label() string {
	if strings.TrimSpace(o.Company) != "" {
		return o.Company
	}
	return o.Name
}

// FindVehicleOwners returns every given vehicle number that is already registered to a customer of the business
// (ignoring case and surrounding spaces), except the vehicle excludeID (pass 0 to exclude none). Vehicle numbers are
// unique across the customers of one business; another business may register the same number.
func FindVehicleOwners(businessID uint, numbers []string, excludeID uint) []VehicleOwner {
	owners := []VehicleOwner{}
	keys := make([]string, 0, len(numbers))
	for _, number := range numbers {
		if key := strings.ToUpper(strings.TrimSpace(number)); key != "" {
			keys = append(keys, key)
		}
	}
	if len(keys) == 0 {
		return owners
	}
	query := config.DB.Scopes(ForBusiness(businessID, "v")).Table("vehicles AS v").
		Select("UPPER(TRIM(v.vehicle_number)) AS vehicle_number, v.customer_id AS customer_id, c.name AS name, c.company AS company").
		Joins("JOIN customers AS c ON c.business_id = v.business_id AND c.id = v.customer_id").
		Where("UPPER(TRIM(v.vehicle_number)) IN ?", keys)
	if excludeID > 0 {
		query = query.Where("v.id <> ?", excludeID)
	}
	query.Order("v.vehicle_number ASC").Scan(&owners)
	return owners
}

// VehicleOwnerMessage explains why a vehicle number cannot be used; customerID is the customer it is being added to (0 when the customer is new).
func VehicleOwnerMessage(owner VehicleOwner, customerID uint) string {
	if customerID != 0 && owner.CustomerID == customerID {
		return "This customer already has vehicle " + owner.VehicleNumber
	}
	return "Vehicle number " + owner.VehicleNumber + " is already registered to " + owner.Label()
}

func BuildVehicles(businessID, customerID uint, inputs []VehicleInput) []models.Vehicle {
	vehicles := make([]models.Vehicle, 0, len(inputs))
	for _, in := range inputs {
		vehicles = append(vehicles, models.Vehicle{BusinessID: businessID, CustomerID: customerID, VehicleNumber: in.VehicleNumber, VehicleType: in.VehicleType, Model: in.Model})
	}
	return vehicles
}
