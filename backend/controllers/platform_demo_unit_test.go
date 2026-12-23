package controllers

import (
	"testing"
	"time"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/models"
)

func TestExtendDemoCountsFromTheLaterDate(t *testing.T) {
	now := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)
	ahead := now.AddDate(0, 0, 3)
	past := now.AddDate(0, 0, -3)
	if got := extendDemo(now, &ahead, 5); !got.Equal(now.AddDate(0, 0, 8)) {
		t.Errorf("running demo: %v", got)
	}
	if got := extendDemo(now, &past, 5); !got.Equal(now.AddDate(0, 0, 5)) {
		t.Errorf("ended demo: %v", got)
	}
	if got := extendDemo(now, nil, 5); !got.Equal(now.AddDate(0, 0, 5)) {
		t.Errorf("no end date: %v", got)
	}
}

func TestDemoDaysAndExpiry(t *testing.T) {
	for days, ok := range map[int]bool{0: false, 1: true, 365: true, 366: false, -2: false} {
		if validDemoDays(days) != ok {
			t.Errorf("%d days: %v", days, !ok)
		}
	}
	now := time.Now()
	ended := now.Add(-time.Minute)
	running := now.Add(time.Hour)
	if !auth.DemoExpired(models.Business{AccessMode: models.AccessDemo, DemoExpiresAt: &ended}, now) {
		t.Error("an ended demo is not expired")
	}
	if auth.DemoExpired(models.Business{AccessMode: models.AccessDemo, DemoExpiresAt: &running}, now) {
		t.Error("a running demo is expired")
	}
	if auth.DemoExpired(models.Business{AccessMode: models.AccessProduction, DemoExpiresAt: &ended}, now) {
		t.Error("a production business expired")
	}
	if msg := auth.BusinessAccessError(models.Business{Status: models.BusinessActive, AccessMode: models.AccessDemo, DemoExpiresAt: &ended}); msg == "" {
		t.Error("an ended demo can be used")
	}
	if msg := auth.BusinessAccessError(models.Business{Status: models.BusinessSuspended, AccessMode: models.AccessDemo, DemoExpiresAt: &running}); msg == "" {
		t.Error("a suspended demo can be used")
	}
}
