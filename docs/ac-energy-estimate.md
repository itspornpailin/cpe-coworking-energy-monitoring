# Air-conditioner electricity estimate: design notes

Written 2026-12-18. These are design notes, not a changelog. Where something was read
from the code it says so; where it is only a suggestion it says that too.

## TL;DR

- The dashboard already estimates energy as **ON time x rated power**. ON time comes
  from a vibration sensor near each AC (`1` = running). Rated power comes from the AC's
  capacity and efficiency (SEER), which an admin enters.
- **Temperature is not used yet.** The idea of using room temperature to check that the
  vibration sensor is telling the truth is not built.
- The panel text "No air conditioner sensor has reported yet." really means "no
  vibration sensor has sent data yet". The wording is misleading and is not changed yet.
- Vibration shows the unit is running, not how much power it draws. Show the result as
  an **estimate with a range**, and calibrate it once against a real power meter.

## What the code does today

Read from `backend/internal/energy/ac.go` and `backend/internal/ingest/mqtt.go`.

1. A vibration sensor publishes `pulse_count` on `greenoffice/sensor/vibration/<node>` about
   once a minute. `5` or more is ON; `0` five times in a row is OFF; `1` to `4` keeps the
   last state (ON was `1` or more until 2027-01-02).
2. Rated electrical power while running:
   `PowerW = cooling capacity (BTU/h) / SEER`.
3. Efficiency drops with age: `AgedSEER = SEER x (1 - M)^age`, with `M` = 1% per year if
   serviced yearly and 3% if rarely serviced, for at most 20 years (NREL Building America
   House Simulation Protocols, NREL/TP-550-49426).
4. Energy: `kWh = PowerW x ON minutes / 60 / 1000`.
5. The panel (`frontend/src/components/AcEnergyPanel.tsx`) says the number is estimated
   from the AC's rating and ON time, is not a meter reading, and counts up to the last
   full hour.

Not checked: how `ac_energy_handler.go` turns readings into ON minutes (for example,
how it treats a gap when a sensor goes silent).

## Weak spots and proposed fixes

**1. Vibration is not power.** An inverter AC draws much less when the room is already
at its set temperature, so rated power overstates real use.
- Show a range (for example 60-100% of rated power) instead of one number.
- Calibrate: put a smart plug or clamp meter on one AC for a day or two, compare its
  kWh with the estimate, and keep the ratio as a correction factor. This also gives you
  something solid to cite in the report.

**2. Sensor placement decides what "ON" means.** A sensor on the indoor unit may only
feel the fan, which runs even when the compressor is off. A sensor on the outdoor unit
feels the compressor. Pick one placement and use it for all 7 ACs.

**3. Raw digital sensors flicker and go offline.**
- Count ON only after several consecutive `1` readings.
- Count an interval as ON only if a report arrived inside it. A silent node is
  "unknown", not "still ON".

**4. Temperature can check vibration, but not with one absolute number.** 40 degrees
at 1 PM could be sun, an open door, or a broken AC. Use the trend:

| Vibration | Room temperature | Verdict |
|---|---|---|
| ON | falling, or steady and comfortably cool | confirmed |
| ON | rising or high for more than about 30 minutes | suspect: stuck sensor, broken AC, or door open |
| OFF | dropping fast with nobody inside | suspect: missed ON |
| ON all day, never changes | no cool-down pattern | suspect: stuck sensor |

The 30-minute figure is a starting guess to tune with real data, not a measured value.

**5. Flag suspect hours, do not delete them.** Report `confirmed` and `suspect` kWh
separately. Silent correction would hide sensor faults, which are useful to know about.

**6. Pair each AC with its nearest temperature node or zone.** There are 7 ACs and 7
desk nodes (lux + temperature). A room-wide average is too coarse.

## Suggested wording for the report

> AC runtime is detected by a vibration sensor and validated against the room
> temperature trend. Energy is runtime x (capacity / aged SEER), shown as a range and
> calibrated against one metered unit. Hours where the two signals disagree are flagged,
> not counted as confirmed.

## Open items

- Empty-state text in `AcEnergyPanel.tsx` now says "No vibration sensor has reported
  yet." (English) and the matching Thai text, on branch `feat/fixed-temperature-scale`.
  Not deployed: the VM web image must be rebuilt to show it.
- Decide the vibration-sensor placement (indoor or outdoor unit).
- Collect each AC's brand, model, capacity (BTU/h), SEER and age. Without these there is
  no energy figure, only ON hours.
- Borrow a power meter for one calibration run.
- Build the temperature cross-check as a flag once real vibration data exists.
