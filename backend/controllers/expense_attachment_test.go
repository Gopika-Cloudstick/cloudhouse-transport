package controllers

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
)

var (
	testPDF = []byte("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF")
	testPNG = append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, 32)...)
)

type testPart struct {
	name string
	data []byte
}

// multipartRequest builds an expense request with a JSON payload and files, as the browser sends it.
func multipartRequest(t *testing.T, payload string, files ...testPart) *http.Request {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	if payload != "" {
		_ = writer.WriteField("payload", payload)
	}
	for _, file := range files {
		part, err := writer.CreateFormFile("files", file.name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = part.Write(file.data)
	}
	_ = writer.Close()
	req := httptest.NewRequest(http.MethodPost, "/", &body)
	req.Header.Set(echo.HeaderContentType, writer.FormDataContentType())
	return req
}

func bindTest(t *testing.T, req *http.Request) (ExpenseInput, []uploadedFile, string) {
	t.Helper()
	var input ExpenseInput
	c := echo.New().NewContext(req, httptest.NewRecorder())
	files, message := bindExpenseRequest(c, &input)
	return input, files, message
}

func TestAttachmentFileName(t *testing.T) {
	cases := map[string]string{
		"receipt.pdf":                  "receipt.pdf",
		`C:\Users\me\Desktop\bill.png`: "bill.png",
		"../../etc/passwd":             "passwd",
		"  fuel \n bill\x00.jpg ":      "fuel bill.jpg",
		`"quoted".pdf`:                 "quoted.pdf",
		"":                             "attachment.pdf",
	}
	for in, want := range cases {
		if got := attachmentFileName(in, "application/pdf"); got != want {
			t.Errorf("attachmentFileName(%q)=%q, want %q", in, got, want)
		}
	}
	long := attachmentFileName(strings.Repeat("a", 300)+".pdf", "application/pdf")
	if len([]rune(long)) != maxAttachmentNameRunes || !strings.HasSuffix(long, ".pdf") {
		t.Errorf("long name not shortened keeping the extension: %d %q", len(long), long[len(long)-8:])
	}
}

func TestBindExpenseRequestMultipart(t *testing.T) {
	payload := `{"expense_date":"2026-12-01","category_id":3,"description":"Diesel","amount":"10.50","mode":"Cash","remove_attachment_ids":[7]}`
	input, files, message := bindTest(t, multipartRequest(t, payload, testPart{"bill.pdf", testPDF}, testPart{"photo.png", testPNG}))
	if message != "" {
		t.Fatalf("valid upload rejected: %s", message)
	}
	if input.CategoryID != 3 || input.Amount.String() != "10.5" || len(input.RemoveAttachmentIDs) != 1 || input.RemoveAttachmentIDs[0] != 7 {
		t.Errorf("payload not read: %+v", input)
	}
	if len(files) != 2 || files[0].ContentType != "application/pdf" || files[1].ContentType != "image/png" || files[1].Name != "photo.png" {
		t.Errorf("files not read: %+v", files)
	}
}

func TestBindExpenseRequestRejectsBadFiles(t *testing.T) {
	payload := `{"description":"x"}`
	tooMany := make([]testPart, MaxExpenseAttachments+1)
	for i := range tooMany {
		tooMany[i] = testPart{"bill.pdf", testPDF}
	}
	big := append(append([]byte{}, testPDF...), make([]byte, MaxExpenseAttachmentBytes)...)
	cases := map[string]*http.Request{
		"html file":       multipartRequest(t, payload, testPart{"bill.pdf", []byte("<html><script>alert(1)</script></html>")}),
		"exe renamed":     multipartRequest(t, payload, testPart{"bill.png", []byte("MZ\x90\x00\x03\x00\x00\x00")}),
		"empty file":      multipartRequest(t, payload, testPart{"bill.pdf", nil}),
		"over 5 MB":       multipartRequest(t, payload, testPart{"bill.pdf", big}),
		"too many files":  multipartRequest(t, payload, tooMany...),
		"missing payload": multipartRequest(t, "", testPart{"bill.pdf", testPDF}),
		"broken payload":  multipartRequest(t, "{", testPart{"bill.pdf", testPDF}),
	}
	for name, req := range cases {
		if _, _, message := bindTest(t, req); message == "" {
			t.Errorf("%s should be rejected", name)
		}
	}
}

func TestBindExpenseRequestJSONStillWorks(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"description":"Diesel","category_id":2}`))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	input, files, message := bindTest(t, req)
	if message != "" || files != nil || input.Description != "Diesel" || input.CategoryID != 2 {
		t.Errorf("JSON request: %q %+v %v", message, input, files)
	}
}
