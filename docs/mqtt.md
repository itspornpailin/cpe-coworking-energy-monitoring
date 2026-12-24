# MQTT Documentation

MQTT contract for communication between CPE Co-Working Space hardware nodes and the Go backend.

This document must be followed by both the hardware firmware and backend MQTT implementation.

## Responsibilities

Hardware nodes are responsible for:

```text
reading physical sensors
creating valid measurements
assigning the correct sensor ID
creating a timestamp
publishing MQTT messages
performing local people-counting inference
```

The Go backend is responsible for:

```text
subscribing to MQTT
validating messages
matching sensor IDs with PostgreSQL records
storing readings
updating occupancy
calculating area averages
evaluating warning rules
serving data to the frontend
```

---

# Broker

Development broker configuration will be supplied through environment variables.

Example:

```text
Host: localhost
Port: 1883
```

Broker usernames, passwords, Wi-Fi credentials, and production addresses must NOT be committed to Git.

---

# Sensor Identifiers

Every logical sensor must have a permanent ID.

Recommended format:

```text
TEMP-01
TEMP-02

HUM-01
HUM-02

LUX-01
LUX-02

DOOR-01
```

Do not use temporary identifiers such as:

```text
sensor1
testSensor
newBoard
finalSensor
sensorCopy
```

The sensor ID published by the hardware must match the sensor code registered in PostgreSQL.

---

# Environmental Sensor Topic

Format:

```text
cpe/coworking/sensors/{sensorId}/readings
```

Examples:

```text
cpe/coworking/sensors/TEMP-01/readings
cpe/coworking/sensors/HUM-01/readings
cpe/coworking/sensors/LUX-01/readings
```

The Go backend subscribes to:

```text
cpe/coworking/sensors/+/readings
```

---

# Environmental Sensor Payload

All numerical environmental measurements use the following format:

```json
{
  "sensorId": "TEMP-01",
  "sensorType": "temperature",
  "value": 25.4,
  "unit": "celsius",
  "timestamp": "2026-09-25T13:00:00+07:00"
}
```

Required fields:

| Field | Type | Description |
|---|---|---|
| `sensorId` | string | Permanent logical sensor identifier |
| `sensorType` | string | Measurement type |
| `value` | number | Sensor measurement |
| `unit` | string | Measurement unit |
| `timestamp` | string | ISO 8601 measurement timestamp |

---

# Temperature

Topic example:

```text
cpe/coworking/sensors/TEMP-01/readings
```

Payload:

```json
{
  "sensorId": "TEMP-01",
  "sensorType": "temperature",
  "value": 25.4,
  "unit": "celsius",
  "timestamp": "2026-09-25T13:00:00+07:00"
}
```

---

# Relative Humidity

The SHT31 measures both temperature and relative humidity.

Temperature and humidity are represented as separate logical sensors even when they originate from the same physical SHT31.

Example physical node:

```text
Environment Node ENV-01

SHT31
├── TEMP-01
└── HUM-01

BH1750
└── LUX-01
```

Topic:

```text
cpe/coworking/sensors/HUM-01/readings
```

Payload:

```json
{
  "sensorId": "HUM-01",
  "sensorType": "humidity",
  "value": 58.2,
  "unit": "percent_rh",
  "timestamp": "2026-09-25T13:00:00+07:00"
}
```

---

# Illuminance

Topic:

```text
cpe/coworking/sensors/LUX-01/readings
```

Payload:

```json
{
  "sensorId": "LUX-01",
  "sensorType": "illuminance",
  "value": 487,
  "unit": "lux",
  "timestamp": "2026-09-25T13:00:00+07:00"
}
```

---

# People Counting

Raw VL53L5CX 8x8 depth frames should normally remain on the doorway device.

The edge device should perform people-counting classification locally and publish only the resulting event.

Topic:

```text
cpe/coworking/occupancy/DOOR-01/events
```

Payload:

```json
{
  "sensorId": "DOOR-01",
  "eventType": "one_in",
  "delta": 1,
  "confidence": 0.96,
  "timestamp": "2026-09-25T13:00:00+07:00"
}
```

Supported events:

| Event Type | Occupancy Change |
|---|---:|
| `one_in` | +1 |
| `one_out` | -1 |
| `two_in` | +2 |
| `two_out` | -2 |
| `crossing` | 0 |

`confidence` is optional.

Example without confidence:

```json
{
  "sensorId": "DOOR-01",
  "eventType": "two_out",
  "delta": -2,
  "timestamp": "2026-09-25T13:00:00+07:00"
}
```

The Go backend will update the current room occupancy after validating the event.

---

# Timestamp Format

All hardware timestamps should use ISO 8601.

The server uses a message's `timestamp` only if it is within 5 minutes of the server clock. Otherwise, or when there is none, it uses its own time.

Preferred example:

```text
2026-09-25T13:00:00+07:00
```

UTC is also valid:

```text
2026-09-25T06:00:00Z
```

---

# Canonical Values

Temperature:

```text
sensorType = temperature
unit       = celsius
```

Humidity:

```text
sensorType = humidity
unit       = percent_rh
```

Illuminance:

```text
sensorType = illuminance
unit       = lux
```

People counter:

```text
sensorType = people_counter
unit       = people
```

Do not invent alternative spellings such as:

```text
temp
temperatureC
celcius
light
brightness
LUX
```

---

# Publishing Rules

Environmental nodes should publish measurements only after a successful sensor read.

Invalid, unavailable, or failed measurements should not be replaced with fake values such as:

```text
0
-1
9999
```

Hardware firmware should report errors separately rather than treating them as real measurements.

---

# QoS

Recommended initial value:

```text
QoS 1
```

This provides at-least-once delivery.

Because QoS 1 may deliver the same MQTT message more than once, the backend must be designed to tolerate duplicate delivery where necessary.

---

# Retained Messages

Normal historical sensor readings:

```text
retain = false
```

People-counting events:

```text
retain = false
```

A future device-status topic may use retained messages.

---

# Reserved Topics

AC vibration/status monitoring is not finalized yet.

Do not define a permanent AC-status MQTT contract until the hardware team confirms the final sensing method.

Potential future topics should be documented here before firmware implementation.