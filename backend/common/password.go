package common

import (
	"crypto/rand"
	"math/big"
	"strings"
	"unicode"
)

const (
	MinPasswordLength = 8
	// bcrypt only uses the first 72 bytes and Go's bcrypt rejects longer input.
	MaxPasswordBytes = 72
)

// PasswordError returns why a new password is not acceptable, or "" when it is. Keep in step with
// passwordRuleError in frontend/src/common/utils/validation.ts.
func PasswordError(password, email string) string {
	if len([]rune(password)) < MinPasswordLength {
		return "Password must be at least 8 characters"
	}
	if len(password) > MaxPasswordBytes {
		return "Password is too long (up to 72 characters)"
	}
	hasLetter, hasDigit := false, false
	for _, r := range password {
		if unicode.IsLetter(r) {
			hasLetter = true
		}
		if unicode.IsDigit(r) {
			hasDigit = true
		}
	}
	if !hasLetter || !hasDigit {
		return "Password must contain at least one letter and one number"
	}
	if email != "" && strings.EqualFold(strings.TrimSpace(password), strings.TrimSpace(email)) {
		return "Password cannot be the same as the email address"
	}
	return ""
}

// Generated passwords avoid characters that are easy to misread (0/O, 1/l/I) because the admin reads them out or
// writes them down for the staff member.
const (
	GeneratedPasswordLength = 12
	passwordUpper           = "ABCDEFGHJKLMNPQRSTUVWXYZ"
	passwordLower           = "abcdefghijkmnpqrstuvwxyz"
	passwordDigits          = "23456789"
)

// GeneratePassword returns a random password (crypto/rand) with at least one upper-case letter, one lower-case
// letter and one digit, so it always passes PasswordError.
func GeneratePassword() (string, error) {
	all := passwordUpper + passwordLower + passwordDigits
	out := make([]byte, GeneratedPasswordLength)
	for i, set := range []string{passwordUpper, passwordLower, passwordDigits} {
		c, err := randomChar(set)
		if err != nil {
			return "", err
		}
		out[i] = c
	}
	for i := 3; i < len(out); i++ {
		c, err := randomChar(all)
		if err != nil {
			return "", err
		}
		out[i] = c
	}
	// shuffle so the guaranteed characters are not always first
	for i := len(out) - 1; i > 0; i-- {
		j, err := rand.Int(rand.Reader, big.NewInt(int64(i+1)))
		if err != nil {
			return "", err
		}
		out[i], out[j.Int64()] = out[j.Int64()], out[i]
	}
	return string(out), nil
}

func randomChar(set string) (byte, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(int64(len(set))))
	if err != nil {
		return 0, err
	}
	return set[n.Int64()], nil
}

// MinPlatformPasswordLength is longer than for app users: a platform admin can reach every business.
const MinPlatformPasswordLength = 12

// PlatformPasswordError is PasswordError with the longer minimum for platform console admins.
func PlatformPasswordError(password, email string) string {
	if len([]rune(password)) < MinPlatformPasswordLength {
		return "Password must be at least 12 characters"
	}
	return PasswordError(password, email)
}
