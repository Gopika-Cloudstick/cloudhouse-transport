package controllers

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"unicode"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

const (
	MaxExpenseAttachments     = 5
	MaxExpenseAttachmentBytes = 5 << 20 // 5 MB per file
	maxAttachmentNameRunes    = 150
	// the whole multipart request: every file at full size plus room for the form fields
	maxExpenseRequestBytes = MaxExpenseAttachments*MaxExpenseAttachmentBytes + 1<<20
	// MaxRequestBytes is the largest request body the API accepts at all (the expense upload above)
	MaxRequestBytes = maxExpenseRequestBytes
	// MaxLogoRequestBytes is the logo upload: the 1 MB file plus the multipart framing
	MaxLogoRequestBytes = maxLogoBytes + 64<<10
)

// attachmentTypes are the file types accepted, detected from the file's contents (not its name), with their extension.
var attachmentTypes = map[string]string{
	"application/pdf": ".pdf",
	"image/jpeg":      ".jpg",
	"image/png":       ".png",
	"image/webp":      ".webp",
}

// uploadedFile is a checked file waiting to be saved.
type uploadedFile struct {
	Name        string
	ContentType string
	Data        []byte
}

// attachmentFileName keeps only the file's own name, without folders or control characters, at most 150 characters.
func attachmentFileName(name, contentType string) string {
	name = filepath.Base(strings.ReplaceAll(name, "\\", "/"))
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == '"' || r == '/' {
			return -1
		}
		return r
	}, name)
	name = strings.Join(strings.Fields(name), " ")
	if name == "" || name == "." || name == ".." {
		name = "attachment" + attachmentTypes[contentType]
	}
	if runes := []rune(name); len(runes) > maxAttachmentNameRunes {
		ext := []rune(filepath.Ext(name))
		if len(ext) > 10 {
			ext = nil
		}
		name = string(runes[:maxAttachmentNameRunes-len(ext)]) + string(ext)
	}
	return name
}

// checkAttachment reads one uploaded file and accepts it only if it is a PDF, JPG, PNG or WEBP of at most 5 MB.
func checkAttachment(header *multipart.FileHeader) (uploadedFile, string) {
	display := attachmentFileName(header.Filename, "")
	if header.Size > MaxExpenseAttachmentBytes {
		return uploadedFile{}, fmt.Sprintf("%s is larger than 5 MB", display)
	}
	file, err := header.Open()
	if err != nil {
		return uploadedFile{}, fmt.Sprintf("Couldn't read %s, please try again", display)
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, MaxExpenseAttachmentBytes+1))
	if err != nil {
		return uploadedFile{}, fmt.Sprintf("Couldn't read %s, please try again", display)
	}
	if len(data) == 0 {
		return uploadedFile{}, fmt.Sprintf("%s is empty", display)
	}
	if len(data) > MaxExpenseAttachmentBytes {
		return uploadedFile{}, fmt.Sprintf("%s is larger than 5 MB", display)
	}
	contentType := http.DetectContentType(data)
	if i := strings.IndexByte(contentType, ';'); i >= 0 {
		contentType = contentType[:i]
	}
	if _, ok := attachmentTypes[contentType]; !ok {
		return uploadedFile{}, fmt.Sprintf("%s is not a PDF, JPG, PNG or WEBP file", display)
	}
	return uploadedFile{Name: attachmentFileName(header.Filename, contentType), ContentType: contentType, Data: data}, ""
}

// bindExpenseRequest reads an expense from a JSON body, or from a multipart form whose "payload" field holds the
// same JSON and whose "files" fields hold the attachments to add.
func bindExpenseRequest(c echo.Context, input *ExpenseInput) ([]uploadedFile, string) {
	req := c.Request()
	mediaType, _, _ := mime.ParseMediaType(req.Header.Get(echo.HeaderContentType))
	if mediaType != echo.MIMEMultipartForm {
		if err := c.Bind(input); err != nil {
			return nil, "Invalid input"
		}
		return nil, ""
	}
	req.Body = http.MaxBytesReader(c.Response(), req.Body, maxExpenseRequestBytes)
	if err := req.ParseMultipartForm(8 << 20); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return nil, fmt.Sprintf("The files are too large. Attach up to %d files of at most 5 MB each", MaxExpenseAttachments)
		}
		return nil, "Invalid input"
	}
	defer req.MultipartForm.RemoveAll()
	payload := req.MultipartForm.Value["payload"]
	if len(payload) != 1 || json.Unmarshal([]byte(payload[0]), input) != nil {
		return nil, "Invalid input"
	}
	headers := req.MultipartForm.File["files"]
	if len(headers) > MaxExpenseAttachments {
		return nil, fmt.Sprintf("You can attach up to %d files to an expense", MaxExpenseAttachments)
	}
	files := make([]uploadedFile, 0, len(headers))
	for _, header := range headers {
		file, message := checkAttachment(header)
		if message != "" {
			return nil, message
		}
		files = append(files, file)
	}
	return files, ""
}

// saveExpenseAttachments removes the attachments the user took off and adds the new ones, keeping at most 5 in all.
// It runs inside the transaction that saves the expense, so the expense and its files are saved together or not at all.
func saveExpenseAttachments(tx *gorm.DB, businessID, expenseID, userID uint, remove []uint, files []uploadedFile) (string, error) {
	if len(remove) > 0 {
		if err := tx.Scopes(ForBusiness(businessID, "expense_attachments")).Where("expense_id = ? AND id IN ?", expenseID, remove).Delete(&models.ExpenseAttachment{}).Error; err != nil {
			return "", err
		}
	}
	if len(files) == 0 {
		return "", nil
	}
	var count int64
	if err := tx.Scopes(ForBusiness(businessID, "expense_attachments")).Model(&models.ExpenseAttachment{}).Where("expense_id = ?", expenseID).Count(&count).Error; err != nil {
		return "", err
	}
	if int(count)+len(files) > MaxExpenseAttachments {
		return fmt.Sprintf("You can attach up to %d files to an expense. Remove a file first", MaxExpenseAttachments), nil
	}
	for _, file := range files {
		attachment := models.ExpenseAttachment{
			BusinessID: businessID, ExpenseID: expenseID, FileName: file.Name, ContentType: file.ContentType,
			SizeBytes: int64(len(file.Data)), Data: file.Data, UploadedBy: userID,
		}
		if err := tx.Create(&attachment).Error; err != nil { // scope: attachment.BusinessID set above
			return "", err
		}
	}
	return "", nil
}

// expenseAttachments lists an expense's attachments without their contents.
func expenseAttachments(businessID, expenseID uint) []models.ExpenseAttachment {
	attachments := []models.ExpenseAttachment{}
	config.DB.Scopes(ForBusiness(businessID, "expense_attachments")).Omit("data").Where("expense_id = ?", expenseID).Order("id").Find(&attachments)
	return attachments
}

// GetExpenseAttachment sends one attachment's file, to anyone who may open the expense.
func GetExpenseAttachment(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseViewAll) && !auth.Can(c, auth.PermExpenseViewOwn) {
		return auth.Forbidden(c)
	}
	expense, status, message := findExpenseRow(c)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	attachmentID, err := strconv.Atoi(c.Param("attachment_id"))
	if err != nil || attachmentID <= 0 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid attachment"})
	}
	var attachment models.ExpenseAttachment
	if err := config.DB.Scopes(ForBusiness(businessOf(c), "expense_attachments")).Where("id = ? AND expense_id = ?", attachmentID, expense.ID).First(&attachment).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Attachment not found"})
	}
	disposition := "inline"
	if c.QueryParam("download") == "1" {
		disposition = "attachment"
	}
	header := c.Response().Header()
	header.Set(echo.HeaderContentDisposition, mime.FormatMediaType(disposition, map[string]string{"filename": attachment.FileName}))
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set(echo.HeaderCacheControl, "private, no-store")
	header.Set(echo.HeaderAccessControlExposeHeaders, echo.HeaderContentDisposition)
	return c.Blob(http.StatusOK, attachment.ContentType, attachment.Data)
}
