package controllers

import (
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/modules"
)

// ModuleState is a module and whether a business has it on, for the console.
type ModuleState struct {
	modules.Module
	Enabled bool `json:"enabled"`
}

// moduleStates lists every module with its state from the on map.
func moduleStates(on map[string]bool) []ModuleState {
	states := []ModuleState{}
	for _, m := range modules.All() {
		if m.DependsOn == nil {
			m.DependsOn = []string{}
		}
		states = append(states, ModuleState{Module: m, Enabled: on[m.Key]})
	}
	return states
}

// businessModuleStates is the business's modules for the console.
func businessModuleStates(businessID uint) []ModuleState {
	return moduleStates(auth.LoadModules(businessID))
}

// checkModuleSelection checks the modules chosen for a business ("" when fine; nothing chosen means the defaults).
func checkModuleSelection(requested []string) string {
	if len(requested) == 0 {
		return ""
	}
	_, message := modules.Normalize(requested)
	return message
}

// saveModules stores the business's choice for every module (one row each), in the caller's transaction.
func saveModules(tx *gorm.DB, businessID uint, choice map[string]bool, adminID *uint) error {
	if businessID == 0 {
		return errNoBusiness
	}
	now := time.Now().UTC()
	for _, m := range modules.All() {
		row := map[string]interface{}{"business_id": businessID, "module_key": m.Key, "enabled": choice[m.Key], "updated_at": now, "updated_by_admin": adminID}
		err := tx.Table("business_modules").Clauses(clause.OnConflict{ // scope: business_id is part of the row and the key
			Columns:   []clause.Column{{Name: "business_id"}, {Name: "module_key"}},
			DoUpdates: clause.AssignmentColumns([]string{"enabled", "updated_at", "updated_by_admin"}),
		}).Create(row).Error
		if err != nil {
			return err
		}
	}
	return nil
}

var errModuleChoice = errors.New("module choice")

// provisionModules turns on the new business's modules: the requested ones, or the defaults.
func provisionModules(tx *gorm.DB, businessID uint, requested []string) error {
	choice := modules.Defaults()
	if len(requested) > 0 {
		normalized, message := modules.Normalize(requested)
		if message != "" {
			return errModuleChoice
		}
		choice = normalized
	}
	return saveModules(tx, businessID, choice, nil)
}
