//go:build windows

package auth

import (
	"errors"
	"os"
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	crypt32              = windows.NewLazySystemDLL("crypt32.dll")
	procCryptProtectData = crypt32.NewProc("CryptProtectData")
	procCryptUnprotect   = crypt32.NewProc("CryptUnprotectData")
)

type dataBlob struct {
	cbData uint32
	pbData *byte
}

func newBlob(d []byte) *dataBlob {
	if len(d) == 0 {
		return &dataBlob{}
	}
	return &dataBlob{
		cbData: uint32(len(d)),
		pbData: &d[0],
	}
}

func (b *dataBlob) toBytes() []byte {
	if b.cbData == 0 || b.pbData == nil {
		return nil
	}
	out := make([]byte, b.cbData)
	copy(out, unsafe.Slice(b.pbData, b.cbData))
	return out
}

// ProtectBytes encrypts data using Windows DPAPI bound to the current Windows user account.
func ProtectBytes(plain []byte) ([]byte, error) {
	if len(plain) == 0 {
		return nil, errors.New("empty token")
	}
	var outBlob dataBlob
	r, _, err := procCryptProtectData.Call(
		uintptr(unsafe.Pointer(newBlob(plain))),
		0,
		0,
		0,
		0,
		0,
		uintptr(unsafe.Pointer(&outBlob)),
	)
	if r == 0 {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(outBlob.pbData)))
	return outBlob.toBytes(), nil
}

// UnprotectBytes decrypts data encrypted by Windows DPAPI for the current Windows user account.
func UnprotectBytes(cipher []byte) ([]byte, error) {
	if len(cipher) == 0 {
		return nil, errors.New("empty encrypted payload")
	}
	var outBlob dataBlob
	r, _, err := procCryptUnprotect.Call(
		uintptr(unsafe.Pointer(newBlob(cipher))),
		0,
		0,
		0,
		0,
		0,
		uintptr(unsafe.Pointer(&outBlob)),
	)
	if r == 0 {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(outBlob.pbData)))
	return outBlob.toBytes(), nil
}

func SaveProtectedToken(dir string, rawToken string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	enc, err := ProtectBytes([]byte(rawToken))
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "agent-token.dpapi"), enc, 0o600)
}

func LoadProtectedToken(dir string) (string, error) {
	enc, err := os.ReadFile(filepath.Join(dir, "agent-token.dpapi"))
	if err != nil {
		return "", err
	}
	plain, err := UnprotectBytes(enc)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

func ClearProtectedToken(dir string) error {
	err := os.Remove(filepath.Join(dir, "agent-token.dpapi"))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}
