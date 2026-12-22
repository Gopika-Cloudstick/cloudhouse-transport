package common

import "golang.org/x/crypto/bcrypt"

func HashPassword(password string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	return string(hash), err
}

func CheckPassword(hash, password string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

// dummyHash is compared when a sign-in names no account, so that answer takes as long as a wrong password and the
// response time does not tell which emails have an account.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("no account has this password"), bcrypt.DefaultCost)

// CheckSignInPassword is CheckPassword for sign-ins: found is false when no usable account matched the email; the
// work is the same either way and the result is then always false.
func CheckSignInPassword(found bool, hash, password string) bool {
	if !found || hash == "" {
		_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(password))
		return false
	}
	return CheckPassword(hash, password)
}
