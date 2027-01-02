package main

// The API executable is the entry point of the backend application.
//
// Its responsibility is application startup and shutdown:
//   - load configuration
//   - connect to PostgreSQL
//   - construct the HTTP router
//   - start the HTTP server
//   - gracefully shut down resources
//
// Business logic should not be implemented in this file.

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	// Time-zone data inside the binary, so TZ works in the slim Docker image:
	// the people count resets at 06:00 local time.
	_ "time/tzdata"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/config"
	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/database"
	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/ingest"
	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/mocksensors"
	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/telemetry"

	httpserver "github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/http"
)

func main() {
	startedAt := time.Now()

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf(
			"failed to load configuration: %v",
			err,
		)
	}

	appContext, cancelApp :=
		context.WithCancel(
			context.Background(),
		)
	defer cancelApp()

	db, err := database.Connect(
		appContext,
		cfg.DatabaseURL,
	)
	if err != nil {
		log.Fatalf(
			"failed to initialize database: %v",
			err,
		)
	}

	defer db.Close()

	log.Println(
		"successfully connected to PostgreSQL",
	)

	liveStore :=
		telemetry.NewStore(
			db,
			cfg.ReadingSaveInterval,
		)

	// Deferred before the MQTT close, so it runs after messages have stopped
	// and before the database closes.
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		if err := liveStore.FlushAll(ctx); err != nil {
			log.Printf("could not save the current hour: %v", err)
		}
	}()

	if err := liveStore.RestoreLive(appContext); err != nil {
		log.Printf("could not restore live readings: %v", err)
	}

	go liveStore.Run(
		appContext,
	)

	if os.Getenv("MOCK_SENSORS") == "true" {
		if cfg.AppEnv != "development" {
			log.Fatal(
				"MOCK_SENSORS=true is only allowed when APP_ENV=development",
			)
		}

		intervalText := os.Getenv("MOCK_SENSOR_INTERVAL")
		if intervalText == "" {
			intervalText = "10s"
		}

		interval, err := time.ParseDuration(intervalText)
		if err != nil || interval < time.Second {
			log.Fatal(
				"MOCK_SENSOR_INTERVAL must be a duration of at least 1s, for example 10s",
			)
		}

		go mocksensors.Run(
			appContext,
			db,
			liveStore,
			interval,
		)
	}

	mqttSubscriber, err :=
		ingest.StartFromEnv(
			liveStore,
		)

	if err != nil {
		log.Fatalf(
			"failed to initialize MQTT ingestion: %v",
			err,
		)
	}

	if mqttSubscriber != nil {
		defer mqttSubscriber.Close()

		log.Println(
			"MQTT sensor ingestion enabled",
		)
	}

	router := httpserver.NewRouter(
		cfg,
		startedAt,
		db,
		liveStore,
	)

	server := &http.Server{
		Addr:              cfg.ServerAddress(),
		Handler:           router,
		ReadTimeout:       cfg.ReadTimeout,
		ReadHeaderTimeout: cfg.ReadHeaderTimeout,
		WriteTimeout:      cfg.WriteTimeout,
		IdleTimeout:       cfg.IdleTimeout,
		MaxHeaderBytes:    16 << 10,
	}

	shutdownContext, stop := signal.NotifyContext(
		context.Background(),
		os.Interrupt,
		syscall.SIGTERM,
	)
	defer stop()

	serverErrors := make(chan error, 1)

	go func() {
		log.Printf(
			"CPE Co-Working Space backend running on http://localhost:%d",
			cfg.ServerPort,
		)

		err := server.ListenAndServe()

		if err != nil &&
			!errors.Is(err, http.ErrServerClosed) {

			serverErrors <- err
			return
		}

		serverErrors <- nil
	}()

	select {
	case err := <-serverErrors:
		if err != nil {
			log.Fatalf(
				"HTTP server failed: %v",
				err,
			)
		}

	case <-shutdownContext.Done():
		log.Println(
			"shutdown signal received",
		)
	}

	ctx, cancel := context.WithTimeout(
		context.Background(),
		cfg.ShutdownTimeout,
	)
	defer cancel()

	if err := server.Shutdown(ctx); err != nil {
		log.Printf(
			"graceful shutdown failed: %v",
			err,
		)

		if closeErr := server.Close(); closeErr != nil {
			log.Printf(
				"forced server shutdown failed: %v",
				closeErr,
			)
		}
	}

	log.Println(
		"closing PostgreSQL connection pool",
	)

	log.Println(
		"server stopped",
	)
}
