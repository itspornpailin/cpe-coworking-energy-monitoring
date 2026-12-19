# API Documentation

API contract for the CPE Co-Working Space Energy and Environment Monitoring System.

This document defines communication between the web frontend and the Go backend.

## Base URL

Local development:

```text
http://localhost:8080/api/v1
```

## Authentication

The website supports two roles:

- `guest` — no login required
- `admin` — authenticated account

Guests can view monitoring information.

Admins can additionally modify areas, assign sensors, and configure warning rules.

Authentication will use an HttpOnly session cookie.

---

# Endpoint Status

| Method | Endpoint | Authentication | Status |
|---|---|---|---|
| GET | `/health` | None | Implemented |
| GET | `/rooms/{roomCode}/snapshot` | None | Planned |
| GET | `/auth/me` | None | Planned |
| POST | `/auth/login` | None | Planned |
| POST | `/auth/logout` | Admin session | Planned |
| GET | `/admin/areas` | Admin | Planned |
| PATCH | `/admin/areas/{areaId}` | Admin | Planned |
| PUT | `/admin/areas/{areaId}/sensors` | Admin | Planned |
| PUT | `/admin/areas/{areaId}/rules/{sensorType}` | Admin | Planned |

---

# Health Check

## GET `/health`

Checks whether the backend and PostgreSQL database are available.

### Request

```http
GET /api/v1/health
```

### Successful Response

```json
{
  "status": "ok",
  "service": "cpe-coworking-backend",
  "timestamp": "2026-09-25T13:00:00+07:00",
  "uptime": "2m14s",
  "database": {
    "status": "connected"
  }
}
```

---

# Room Snapshot

## GET `/rooms/{roomCode}/snapshot`

Returns all current information required by the monitoring homepage.

For this project:

```text
roomCode = cpe-coworking
```

No authentication is required.

### Planned Response

```json
{
  "room": {
    "code": "cpe-coworking",
    "name": "CPE Co-Working Space",
    "widthMeters": null,
    "heightMeters": null
  },

  "occupancy": {
    "currentCount": 12,
    "updatedAt": "2026-09-25T13:00:00+07:00"
  },

  "areas": [
    {
      "id": 1,
      "code": "area-a",
      "name": "Area A",

      "metrics": {
        "illuminance": {
          "average": 493.3,
          "unit": "lux"
        },

        "temperature": {
          "average": 25.2,
          "unit": "celsius"
        }
      },

      "warnings": [
        {
          "code": "illuminance_below_min",
          "message": "Area A is too dark."
        }
      ]
    }
  ],

  "sensors": [
    {
      "code": "LUX-11",
      "name": "Light Sensor 11",
      "type": "illuminance",
      "unit": "lux",
      "areaId": 1,
      "xMeters": null,
      "yMeters": null,

      "latestReading": {
        "value": 480,
        "measuredAt": "2026-09-25T12:59:50+07:00"
      }
    }
  ]
}
```

Sensor coordinates may be `null` until installation positions are finalized.

---

# Authentication

## GET `/auth/me`

Returns the authentication state of the current browser session.

### Guest Response

```json
{
  "authenticated": false,
  "role": "guest"
}
```

### Admin Response

```json
{
  "authenticated": true,
  "user": {
    "id": 1,
    "username": "professor",
    "role": "admin"
  }
}
```

---

## POST `/auth/login`

Authenticates an administrator.

### Request

```json
{
  "username": "professor",
  "password": "example-password"
}
```

### Successful Response

```json
{
  "authenticated": true,
  "user": {
    "id": 1,
    "username": "professor",
    "role": "admin"
  }
}
```

The backend creates an HttpOnly session cookie.

Passwords are never returned by the API.

---

## POST `/auth/logout`

Ends the current administrator session.

### Successful Response

```json
{
  "success": true
}
```

---

# Admin Area Management

All `/admin/*` endpoints require an authenticated admin session.

## GET `/admin/areas`

Returns all configurable monitoring areas.

---

## PATCH `/admin/areas/{areaId}`

Updates area metadata.

### Example Request

```json
{
  "name": "Reading Area"
}
```

---

# Sensor Assignment

## PUT `/admin/areas/{areaId}/sensors`

Assigns registered sensors to an area.

### Example Request

```json
{
  "sensorIds": [
    11,
    12,
    13
  ]
}
```

A sensor may be reassigned later if its physical installation changes.

---

# Warning Rules

## PUT `/admin/areas/{areaId}/rules/{sensorType}`

Creates or updates a warning rule.

Supported environmental sensor types:

```text
temperature
illuminance
humidity
```

### Bright Area Example

Warn when average illuminance falls below 500 Lux.

```json
{
  "minValue": 500,
  "maxValue": null,
  "notifyBelow": true,
  "notifyAbove": false,
  "isEnabled": true
}
```

### Dark Area Example

Warn when average illuminance rises above 200 Lux.

```json
{
  "minValue": null,
  "maxValue": 200,
  "notifyBelow": false,
  "notifyAbove": true,
  "isEnabled": true
}
```

### Disable Warning Example

```json
{
  "minValue": null,
  "maxValue": null,
  "notifyBelow": false,
  "notifyAbove": false,
  "isEnabled": false
}
```

---

# Canonical Sensor Types and Units

| Measurement | Sensor Type | Unit |
|---|---|---|
| Temperature | `temperature` | `celsius` |
| Illuminance | `illuminance` | `lux` |
| Relative humidity | `humidity` | `percent_rh` |
| People counter | `people_counter` | `people` |

Frontend code must use these exact values when interpreting API responses.

---

# General Error Format

Planned API errors will use:

```json
{
  "error": {
    "code": "example_error",
    "message": "Human-readable explanation."
  }
}
```

Example HTTP status codes:

```text
400 Bad Request
401 Unauthorized
403 Forbidden
404 Not Found
409 Conflict
500 Internal Server Error
503 Service Unavailable
```