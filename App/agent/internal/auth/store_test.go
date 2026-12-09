package auth

import "testing"

func TestProtectedTokenRoundTrip(t *testing.T) {
	dir := t.TempDir()
	want := "tzp_ag_0123456789abcdef0123456789abcdef"

	if err := SaveProtectedToken(dir, want); err != nil {
		t.Fatalf("SaveProtectedToken failed: %v", err)
	}
	got, err := LoadProtectedToken(dir)
	if err != nil {
		t.Fatalf("LoadProtectedToken failed: %v", err)
	}
	if got != want {
		t.Fatalf("token mismatch: got %q, want %q", got, want)
	}
	if err := ClearProtectedToken(dir); err != nil {
		t.Fatalf("ClearProtectedToken failed: %v", err)
	}
}
