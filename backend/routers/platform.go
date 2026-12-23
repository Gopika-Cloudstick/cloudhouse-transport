package routers

import (
	"github.com/labstack/echo/v4"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/controllers"
)

// PlatformPath is the platform console API. Every route except sign-in needs a platform token (auth.PlatformAuth);
// business tokens are refused here and platform tokens are refused on business routes.
const PlatformPath = "/api/v1/platform"

func PlatformRoutes(e *echo.Echo) {
	e.POST(PlatformPath+"/login", controllers.PlatformLogin, auth.PlatformLoginRateLimit())
	// public, as in POS: the Transport app checks the DevTools PIN before its Developer tools open
	e.POST("/api/v1/devtools/verify-pin", controllers.VerifyDevtoolsPin, controllers.DevtoolsPinRateLimit())

	g := e.Group(PlatformPath, auth.PlatformAuth)
	g.GET("/session", controllers.PlatformSession)
	g.PATCH("/password", controllers.PlatformChangePassword)
	g.GET("/dashboard", controllers.PlatformDashboard)
	g.GET("/audit-log", controllers.ListAudit)
	g.GET("/audit-log/actions", controllers.ListAuditActions)

	g.GET("/businesses", controllers.ListBusinesses)
	g.POST("/businesses", controllers.CreateBusiness)
	g.GET("/businesses/:id", controllers.GetBusiness)
	g.PATCH("/businesses/:id/update", controllers.UpdateBusiness)
	g.POST("/businesses/:id/suspend", controllers.SuspendBusiness)
	g.POST("/businesses/:id/reactivate", controllers.ReactivateBusiness)
	g.POST("/businesses/:id/archive", controllers.ArchiveBusiness)
	g.POST("/businesses/:id/restore", controllers.RestoreBusiness)
	g.POST("/businesses/:id/demo", controllers.DemoAction)
	g.GET("/demo-settings", controllers.GetDemoSettings)
	g.PUT("/demo-settings", controllers.UpdateDemoSettings)
	g.GET("/rebuild-targets", controllers.ListRebuildTargets)
	g.POST("/businesses/:id/rebuild", controllers.RebuildBusiness)
	g.GET("/devtools-pin", controllers.GetDevtoolsPin)
	g.PUT("/devtools-pin", controllers.UpdateDevtoolsPin)

	g.GET("/businesses/:id/users", controllers.ListBusinessUsers)
	g.POST("/businesses/:id/users", controllers.CreateBusinessUser)
	g.PATCH("/businesses/:id/users/:uid/status", controllers.SetBusinessUserStatus)
	g.POST("/businesses/:id/users/:uid/reset-password", controllers.ResetBusinessUserPassword)

	// export and permanent deletion: the data itself is removed only by the background worker
	g.POST("/businesses/:id/export", controllers.RequestExport)
	g.GET("/businesses/:id/exports", controllers.ListExports)
	g.GET("/exports/:id/download", controllers.DownloadExport)
	g.GET("/businesses/:id/deletions", controllers.ListBusinessDeletions)
	g.POST("/businesses/:id/deletion", controllers.RequestDeletion)
	g.POST("/businesses/:id/deletion/cancel", controllers.CancelDeletion)
	g.POST("/businesses/:id/deletion/confirm", controllers.ConfirmDeletion)
	g.GET("/deletions", controllers.ListDeletions)

	// optional billing pack: 404 unless SAAS_BILLING_ENABLED=true
	billing := g.Group("", controllers.RequireBilling)
	billing.GET("/plans", controllers.ListPlans)
	billing.POST("/plans", controllers.CreatePlan)
	billing.PATCH("/plans/:pid", controllers.UpdatePlan)
	billing.DELETE("/plans/:pid", controllers.DeletePlan)
	billing.GET("/businesses/:id/billing", controllers.GetBusinessBilling)
	billing.PUT("/businesses/:id/subscription", controllers.AssignSubscription)
	billing.POST("/businesses/:id/subscription/status", controllers.SetSubscriptionStatus)
	billing.POST("/businesses/:id/charges", controllers.CreateCharge)
	billing.POST("/businesses/:id/charges/:cid/cancel", controllers.CancelCharge)
	billing.POST("/businesses/:id/charges/:cid/payments", controllers.RecordPayment)

	g.POST("/businesses/:id/login-as", controllers.StartLoginAs)
	g.GET("/impersonations", controllers.ListImpersonations)
	g.POST("/impersonations/:id/end", controllers.EndImpersonation)

	g.GET("/modules", controllers.ModuleCatalog)
	g.GET("/businesses/:id/modules", controllers.GetBusinessModules)
	g.PUT("/businesses/:id/modules", controllers.UpdateBusinessModules)
	g.GET("/businesses/:id/settings", controllers.GetBusinessSettings)
	g.PATCH("/businesses/:id/settings", controllers.UpdateBusinessSettings)
	g.PATCH("/businesses/:id/locale", controllers.UpdateBusinessLocale)
	g.GET("/businesses/:id/logo", controllers.GetPlatformBusinessLogo)
	g.PUT("/businesses/:id/logo", controllers.UploadBusinessLogo, BodyLimit(controllers.MaxLogoRequestBytes))
	g.DELETE("/businesses/:id/logo", controllers.RemoveBusinessLogo)
}
