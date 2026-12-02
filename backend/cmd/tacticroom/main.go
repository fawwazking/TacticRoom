package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"tacticroom/backend/internal/app"
)

func run() error {
	if err := app.LoadEnv(".env"); err != nil {
		return err
	}
	config, err := app.ConfigFromEnv()
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	db, err := app.OpenDB(ctx, config.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Pool.Close()
	command := "serve"
	if len(os.Args) > 1 {
		command = os.Args[1]
	}
	switch command {
	case "migrate":
		if err = app.Migrate(ctx, db); err != nil {
			return err
		}
		log.Print("migrations applied")
		return nil
	case "seed":
		if config.Environment != "development" {
			return errors.New("demo seeding requires APP_ENV=development")
		}
		if err = app.SeedDemo(ctx, db, os.Getenv("DEMO_OWNER_PASSWORD"), os.Getenv("DEMO_PLAYER_PASSWORD")); err != nil {
			return err
		}
		log.Print("demo ready: owner@example.test and player@example.test (passwords from environment)")
		return nil
	case "serve":
	default:
		return errors.New("usage: tacticroom [serve|migrate|seed]")
	}
	if err = app.CheckMigrations(ctx, db); err != nil {
		return err
	}
	service, err := app.New(db, config, log.Default())
	if err != nil {
		return err
	}
	server := &http.Server{Addr: config.ListenAddr, Handler: service.Handler(), BaseContext: func(net.Listener) context.Context { return ctx }, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16 * 1024}
	go func() {
		<-ctx.Done()
		shutdown, c := context.WithTimeout(context.Background(), 10*time.Second)
		defer c()
		_ = server.Shutdown(shutdown)
	}()
	log.Printf("TacticRoom backend listening on %s", config.ListenAddr)
	err = server.ListenAndServe()
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
func main() {
	if err := run(); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}
