package controllers

import (
	"context"
	"log"
	"sync"
	"time"
)

// Background maintenance: closing expired support sessions, building requested exports, removing expired export files
// and carrying out confirmed business deletions. Every task is safe to run again (claims are atomic and finished work
// is never repeated), so a restart or a second server instance does no harm.

var maintenanceMu sync.Mutex

// maintenanceTasks run in order on every tick. Phases add theirs in init functions.
var maintenanceTasks []struct {
	name string
	run  func(now time.Time) error
}

func addMaintenanceTask(name string, run func(now time.Time) error) {
	maintenanceTasks = append(maintenanceTasks, struct {
		name string
		run  func(now time.Time) error
	}{name, run})
}

func init() {
	addMaintenanceTask("expire support sessions", ExpireSupportSessions)
	addMaintenanceTask("build exports", RunExports)
	addMaintenanceTask("carry out deletions", RunDeletions)
	addMaintenanceTask("remove expired exports", ExpireExports)
}

// kick asks a running worker to run now instead of at its next tick (for example right after an export is requested).
var kick = make(chan struct{}, 1)

// KickMaintenance wakes the worker if it is running; otherwise it does nothing.
func KickMaintenance() {
	select {
	case kick <- struct{}{}:
	default:
	}
}

// RunMaintenance runs every task once. A failing task is logged and does not stop the others.
func RunMaintenance(now time.Time) []error {
	maintenanceMu.Lock()
	defer maintenanceMu.Unlock()
	var failures []error
	for _, task := range maintenanceTasks {
		if err := task.run(now); err != nil {
			log.Printf("maintenance: %s: %v", task.name, err)
			failures = append(failures, err)
		}
	}
	return failures
}

// StartMaintenance runs the tasks every interval until the context ends.
func StartMaintenance(ctx context.Context, interval time.Duration) {
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		RunMaintenance(time.Now().UTC())
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				RunMaintenance(time.Now().UTC())
			case <-kick:
				RunMaintenance(time.Now().UTC())
			}
		}
	}()
}
