package httpserver

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/auth"
	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/config"
	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/http/handler"
	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/telemetry"

	appmiddleware "github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/http/middleware"
)

func NewRouter(
	cfg config.Config,
	startedAt time.Time,
	db *pgxpool.Pool,
	live *telemetry.Store,
) http.Handler {
	router := chi.NewRouter()

	router.Use(
		middleware.RequestID,
	)

	// Without a trusted proxy, X-Forwarded-For is client-controlled and must be ignored.
	if cfg.TrustProxy {
		router.Use(
			middleware.RealIP,
		)
	}

	router.Use(
		appmiddleware.SecurityHeaders(
			cfg.CookieSecure,
		),
	)

	router.Use(
		middleware.Logger,
	)

	router.Use(
		middleware.Recoverer,
	)

	router.Use(
		cors.Handler(
			cors.Options{
				AllowedOrigins: []string{
					cfg.FrontendOrigin,
				},

				AllowedMethods: []string{
					http.MethodGet,
					http.MethodPost,
					http.MethodPatch,
					http.MethodPut,
					http.MethodDelete,
					http.MethodOptions,
				},

				AllowedHeaders: []string{
					"Accept",
					"Authorization",
					"Content-Type",
				},

				AllowCredentials: true,

				MaxAge: 300,
			},
		),
	)

	router.Use(
		appmiddleware.RequireSameOrigin(
			cfg.FrontendOrigin,
		),
	)

	healthHandler :=
		handler.NewHealthHandler(
			startedAt,
			db,
		)

	authService :=
		auth.NewService(
			db,
			cfg.SessionTTL,
		)

	authHandler :=
		handler.NewAuthHandler(
			authService,
			cfg.CookieSecure,
		)

	lightingHandler :=
		handler.NewLightingHandler(
			db,
			live,
		)

	environmentHandler :=
		handler.NewEnvironmentHandler(
			db,
			live,
		)

	nodeHandler :=
		handler.NewNodeHandler(
			db,
			live,
		)

	historyHandler :=
		handler.NewHistoryHandler(
			db,
		)

	acEnergyHandler :=
		handler.NewACEnergyHandler(
			db,
			live,
		)

	occupancyHandler :=
		handler.NewOccupancyHandler(
			db,
		)

	sensorLogHandler :=
		handler.NewSensorLogHandler(
			db,
		)

	router.Route(
		"/api/v1",
		func(r chi.Router) {
			r.Get(
				"/health",
				healthHandler.Health,
			)

			r.Get(
				"/lighting-zones",
				lightingHandler.List,
			)

			r.Get(
				"/environment-zones",
				environmentHandler.List,
			)

			r.Get(
				"/environment-nodes",
				nodeHandler.List,
			)

			// ON/OFF only; the energy estimate stays admin-only.
			r.Get(
				"/ac-units",
				nodeHandler.ACUnits,
			)

			r.Get(
				"/occupancy",
				occupancyHandler.Current,
			)

			r.Get(
				"/occupancy-history",
				occupancyHandler.History,
			)

			r.Get(
				"/environment-history",
				historyHandler.List,
			)

			r.Route(
				"/auth",
				func(r chi.Router) {
					r.Post(
						"/login",
						authHandler.Login,
					)

					r.Post(
						"/logout",
						authHandler.Logout,
					)

					r.Get(
						"/me",
						authHandler.Me,
					)
				},
			)

			r.Group(
				func(admin chi.Router) {
					admin.Use(
						appmiddleware.RequireAdmin(
							authService,
						),
					)

					admin.Patch(
						"/admin/lighting-zones/{areaID}",
						lightingHandler.UpdateRule,
					)

					// The electricity estimate is for admins only.
					admin.Get(
						"/ac-energy",
						acEnergyHandler.Energy,
					)

					admin.Get(
						"/ac-energy-history",
						acEnergyHandler.History,
					)

					admin.Put(
						"/admin/ac-units/{nodeID}",
						acEnergyHandler.SetSpecs,
					)

					admin.Post(
						"/admin/zones",
						environmentHandler.Create,
					)

					admin.Patch(
						"/admin/zones/{zoneID}",
						environmentHandler.Rename,
					)

					admin.Delete(
						"/admin/zones/{zoneID}",
						environmentHandler.Delete,
					)

					admin.Put(
						"/admin/zones/{zoneID}/color",
						environmentHandler.SetColor,
					)

					admin.Get(
						"/admin/node-times",
						nodeHandler.Times,
					)

					admin.Put(
						"/admin/nodes/{nodeID}/zone",
						nodeHandler.SetZone,
					)

					admin.Get(
						"/admin/sensor-log",
						sensorLogHandler.Summary,
					)

					admin.Get(
						"/admin/sensor-log/{day}",
						sensorLogHandler.Day,
					)

					admin.Get(
						"/admin/sensor-log.csv",
						sensorLogHandler.CSV,
					)

					admin.Get(
						"/admin/node-labels",
						nodeHandler.Labels,
					)

					admin.Patch(
						"/admin/nodes/{nodeID}",
						nodeHandler.SetName,
					)

					admin.Put(
						"/admin/nodes/{nodeID}/position",
						nodeHandler.SetPosition,
					)
				},
			)
		},
	)

	return router
}
