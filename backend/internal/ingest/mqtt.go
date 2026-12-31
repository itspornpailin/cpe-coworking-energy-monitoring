package ingest

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"math/rand/v2"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	mqtt "github.com/eclipse/paho.mqtt.golang"

	"github.com/itspornpailin/cpe-coworking-energy-monitoring/backend/internal/telemetry"
)

type Subscriber struct {
	store *telemetry.Store

	client mqtt.Client

	envTopic  string
	acTopic   string
	doorTopic string
}

type doorPayload struct {
	// The board's MAC, which tells a replaced board from a restarted one.
	NodeID string `json:"node_id"`

	// People counted since the board started. The board also sends event and occupancy:
	// event misses some crossings, and occupancy only knows its own door.
	InCount  *int `json:"in_count"`
	OutCount *int `json:"out_count"`
}

// Which door each counter hangs on, seen with the 2D map in front of you.
var doorNodes = map[string]string{
	"node_16": "door_left",
	"node_17": "door_right",
}

// Node names from the hardware team's mapping sheet. The last topic segment names
// the place; the payload's node_id is the board's MAC, which changes when a board
// is swapped. Anything else on the public broker is ignored.
var (
	envNodeName = regexp.MustCompile(`^desk_\d{2}$`)
	acNodeName  = regexp.MustCompile(`^ac\d{1,2}$`)

	// The last two topic parts of every sensor whose raw messages are kept.
	loggedSensor = regexp.MustCompile(`^(env/desk_\d{2}|vibration/ac\d{1,2}|vl53l5cx/node_\d{1,2})$`)
)

// Real messages are about 120 bytes; the broker is public.
const maxLoggedBytes = 500

type envPayload struct {
	TemperatureC *float64 `json:"temperature_c"`
	LightLux     *float64 `json:"light_lux"`

	// The current hardware payload contains humidity,
	// but it is not saved as a reading because it is outside the
	// confirmed dashboard requirements. Only the raw message log keeps it.
	HumidityPercent *float64 `json:"humidity_percent"`

	Timestamp *time.Time `json:"timestamp"`
}

type acPayload struct {
	// Digital vibration sensor, 0 or 1. Only stored: it flips while the air conditioner runs
	// and while it is off.
	Vibration *int `json:"vibration"`

	// Vibration pulses the board counted, sent about once a minute. This decides ON/OFF.
	PulseCount *int `json:"pulse_count"`

	Timestamp *time.Time `json:"timestamp"`
}

func StartFromEnv(
	store *telemetry.Store,
) (*Subscriber, error) {
	enabled, err := envBool(
		"MQTT_ENABLED",
		false,
	)

	if err != nil {
		return nil, err
	}

	if !enabled {
		log.Println("MQTT ingestion disabled")
		return nil, nil
	}

	subscriber := &Subscriber{
		store: store,

		envTopic: envOr(
			"MQTT_ENV_TOPIC",
			"greenoffice/sensor/env/+",
		),

		acTopic: envOr(
			"MQTT_AC_TOPIC",
			"greenoffice/sensor/vibration/+",
		),

		doorTopic: envOr(
			"MQTT_DOOR_TOPIC",
			"greenoffice/sensor/vl53l5cx/+",
		),
	}

	brokerURL := envOr(
		"MQTT_BROKER_URL",
		"tcp://localhost:1883",
	)

	options := mqtt.NewClientOptions().
		AddBroker(brokerURL).
		SetClientID(
			uniqueClientID(
				envOr(
					"MQTT_CLIENT_ID",
					"cpe-web-backend",
				),
			),
		).
		SetAutoReconnect(true).
		SetConnectRetry(true).
		SetConnectRetryInterval(5 * time.Second).
		SetMaxReconnectInterval(time.Minute) // the default of 10 minutes would silence every node

	if username := strings.TrimSpace(
		os.Getenv("MQTT_USERNAME"),
	); username != "" {

		options.SetUsername(username)
		options.SetPassword(
			os.Getenv("MQTT_PASSWORD"),
		)
	}

	options.SetConnectionLostHandler(
		func(_ mqtt.Client, err error) {
			log.Printf(
				"MQTT connection lost: %v",
				err,
			)
		},
	)

	options.SetOnConnectHandler(
		func(client mqtt.Client) {
			log.Printf(
				"MQTT connected to %s",
				brokerURL,
			)

			go subscriber.subscribe(
				client,
				subscriber.envTopic,
				subscriber.handleEnvironment,
			)

			go subscriber.subscribe(
				client,
				subscriber.acTopic,
				subscriber.handleAC,
			)

			go subscriber.subscribe(
				client,
				subscriber.doorTopic,
				subscriber.handleDoor,
			)
		},
	)

	subscriber.client =
		mqtt.NewClient(options)

	token := subscriber.client.Connect()

	if !token.WaitTimeout(5 * time.Second) {
		log.Println(
			"MQTT is not available yet; retrying in background",
		)

		return subscriber, nil
	}

	if err := token.Error(); err != nil {
		log.Printf(
			"initial MQTT connection failed: %v; retrying in background",
			err,
		)
	}

	return subscriber, nil
}

func (s *Subscriber) Close() {
	if s == nil || s.client == nil {
		return
	}

	s.client.Disconnect(250)
}

// How long to wait before asking for a topic again.
var subscribeRetry = 5 * time.Second

// subscribe tries until it works or the connection drops: the server hears nothing from a topic
// it failed to subscribe to, and every node on it would look silent.
func (s *Subscriber) subscribe(
	client mqtt.Client,
	topic string,
	handler mqtt.MessageHandler,
) {
	for {
		token := client.Subscribe(topic, 1, handler)
		token.Wait()

		err := token.Error()

		// The library does not report a refusal (0x80) as an error.
		if result, ok := token.(*mqtt.SubscribeToken); ok && err == nil && result.Result()[topic] == 0x80 {
			err = errors.New("refused by the broker")
		}

		if err == nil {
			log.Printf("MQTT subscribed: %s", topic)
			return
		}

		log.Printf("MQTT subscribe failed for %s: %v", topic, err)
		time.Sleep(subscribeRetry)

		if !client.IsConnectionOpen() {
			return // subscribes again when it reconnects
		}
	}
}

// logMessage keeps a live message exactly as sent, for the Sensor live section.
// A retained message is an old one the broker sends again after each reconnect.
func (s *Subscriber) logMessage(ctx context.Context, message mqtt.Message) {
	parts := strings.Split(message.Topic(), "/")
	sensor := strings.Join(parts[max(0, len(parts)-2):], "/")
	body := message.Payload()

	var object map[string]json.RawMessage

	if message.Retained() ||
		!loggedSensor.MatchString(sensor) ||
		len(body) > maxLoggedBytes ||
		!utf8.Valid(body) ||
		json.Unmarshal(body, &object) != nil ||
		object == nil {

		return
	}

	if err := s.store.SaveMessage(ctx, sensor, string(body), time.Now()); err != nil {
		log.Printf("message log failed: %v", err)
	}
}

func (s *Subscriber) handleEnvironment(
	_ mqtt.Client,
	message mqtt.Message,
) {
	ctx, cancel := context.WithTimeout(
		context.Background(),
		5*time.Second,
	)
	defer cancel()

	log.Printf("MQTT message on %s", message.Topic())

	s.logMessage(ctx, message)

	var payload envPayload

	if err := json.Unmarshal(
		message.Payload(),
		&payload,
	); err != nil {

		log.Printf(
			"invalid environment payload: %v",
			err,
		)

		return
	}

	nodeID := topicSuffix(message.Topic())

	if !envNodeName.MatchString(nodeID) {
		log.Printf("ignored environment message on %s", message.Topic())
		return
	}

	if payload.TemperatureC != nil &&
		(!finite(*payload.TemperatureC) ||
			*payload.TemperatureC < -50 ||
			*payload.TemperatureC > 150) {

		log.Printf(
			"invalid temperature from %s",
			nodeID,
		)

		return
	}

	if payload.LightLux != nil &&
		(!finite(*payload.LightLux) ||
			*payload.LightLux < 0) {

		log.Printf(
			"invalid Lux from %s",
			nodeID,
		)

		return
	}

	if err := s.store.UpdateEnvironment(
		ctx,
		nodeID,
		payload.TemperatureC,
		payload.LightLux,
		chooseTimestamp(
			payload.Timestamp,
		),
	); err != nil {

		log.Printf(
			"environment ingest failed: %v",
			err,
		)
	}
}

func (s *Subscriber) handleAC(
	_ mqtt.Client,
	message mqtt.Message,
) {
	ctx, cancel := context.WithTimeout(
		context.Background(),
		5*time.Second,
	)
	defer cancel()

	log.Printf("MQTT message on %s", message.Topic())

	s.logMessage(ctx, message)

	var payload acPayload

	if err := json.Unmarshal(
		message.Payload(),
		&payload,
	); err != nil {

		log.Printf(
			"invalid AC payload: %v",
			err,
		)

		return
	}

	nodeID := topicSuffix(message.Topic())

	if !acNodeName.MatchString(nodeID) {
		log.Printf("ignored AC message on %s", message.Topic())
		return
	}

	if payload.Vibration == nil && payload.PulseCount == nil ||
		payload.Vibration != nil && *payload.Vibration != 0 && *payload.Vibration != 1 ||
		payload.PulseCount != nil && *payload.PulseCount < 0 {
		log.Printf("invalid vibration or pulse_count from %s", nodeID)
		return
	}

	measuredAt := chooseTimestamp(payload.Timestamp)

	if err := s.store.UpdateAC(
		ctx,
		nodeID,
		payload.Vibration,
		payload.PulseCount,
		measuredAt,
	); err != nil {

		log.Printf(
			"AC ingest failed: %v",
			err,
		)
		return
	}

	// A retained message is an old one the broker sends again after each reconnect.
	if message.Retained() || payload.Vibration == nil {
		return
	}

	if err := s.store.SaveACReading(ctx, nodeID, *payload.Vibration, measuredAt); err != nil {
		log.Printf("AC ingest failed: %v", err)
	}
}

func (s *Subscriber) handleDoor(
	_ mqtt.Client,
	message mqtt.Message,
) {
	ctx, cancel := context.WithTimeout(
		context.Background(),
		5*time.Second,
	)
	defer cancel()

	s.logMessage(ctx, message)

	nodeID, known := doorNodes[topicSuffix(message.Topic())]

	// A retained message is an old one the broker sends again after each reconnect.
	if !known || message.Retained() {
		return
	}

	var payload doorPayload

	if err := json.Unmarshal(
		message.Payload(),
		&payload,
	); err != nil {

		log.Printf(
			"invalid door payload: %v",
			err,
		)

		return
	}

	if payload.InCount == nil || *payload.InCount < 0 ||
		payload.OutCount == nil || *payload.OutCount < 0 {

		log.Printf("invalid in_count or out_count from %s", nodeID)
		return
	}

	if err := s.store.CountDoor(
		ctx,
		nodeID,
		payload.NodeID,
		*payload.InCount,
		*payload.OutCount,
		time.Now(),
	); err != nil {

		log.Printf(
			"door ingest failed: %v",
			err,
		)
	}
}

// maxClockSkew is how far a message's own timestamp may be from the server
// clock. The broker is public, so a sender must not choose which hour to write.
const maxClockSkew = 5 * time.Minute

func chooseTimestamp(
	value *time.Time,
) time.Time {
	now := time.Now().UTC()

	if value == nil ||
		value.Sub(now).Abs() > maxClockSkew {

		return now
	}

	return value.UTC()
}

// uniqueClientID keeps a second API (or a stranger on a public broker) from
// taking over this connection by using the same ID.
func uniqueClientID(base string) string {
	return fmt.Sprintf("%s-%06x", base, rand.Uint32()&0xffffff)
}

func topicSuffix(
	topic string,
) string {
	parts := strings.Split(
		strings.Trim(topic, "/"),
		"/",
	)

	if len(parts) == 0 {
		return ""
	}

	return parts[len(parts)-1]
}

func finite(value float64) bool {
	return !math.IsNaN(value) &&
		!math.IsInf(value, 0)
}

func envOr(
	key string,
	fallback string,
) string {
	value :=
		strings.TrimSpace(
			os.Getenv(key),
		)

	if value == "" {
		return fallback
	}

	return value
}

func envBool(
	key string,
	fallback bool,
) (bool, error) {
	value :=
		strings.TrimSpace(
			os.Getenv(key),
		)

	if value == "" {
		return fallback, nil
	}

	result, err :=
		strconv.ParseBool(value)

	if err != nil {
		return false,
			fmt.Errorf(
				"invalid %s: %w",
				key,
				err,
			)
	}

	return result, nil
}
