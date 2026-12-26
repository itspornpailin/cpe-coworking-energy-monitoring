# 261449 Software Testing 2/2569

# Assignment 1 (A1): Test plan

**For CPE Co-working Space Environment Monitoring**

Marks: 8\
Due date: Sun 27 December, 2026\
People: Group project with each member submits his/her SUT's test plan.\
Submit: **one PDF per group member** on the LMS\
Latest revision: Mon 21 Dec, 2026. 9:57am

| Student names from the same group project | Student code | SUT name |
| :--- | :--- | :--- |
| Oakkharaphong Garpanya | 660610806 | MOOTFIT |
| Panat Kaewlangka | 660610776 | CPE Co-working Space Environment Monitoring |

---

## 1. Context and scope

CPE Co-working Space Environment Monitoring is an IoT-enabled web monitoring system built for the 4th-floor CPE Co-working Space at the Department of Computer Engineering, Chiang Mai University. It collects illuminance (Lux), temperature, air-conditioner status, and doorway occupancy events via MQTT, processes and stores them in PostgreSQL through a Go backend, and displays near real-time zone conditions and low-light warnings on a 2D Digital Floorplan React dashboard for Guest users and Admins.

**Version under test:** Prototype Release v1.0 (Semester 1 software baseline), repository [itspornpailin/cpe-coworking-energy-monitoring](https://github.com/itspornpailin/cpe-coworking-energy-monitoring), branch `main` (Go Backend & React Frontend).

**Table 1: Test items and scope**

| ID | User story or feature | In or out of scope | Reason or note |
| :--- | :--- | :--- | :--- |
| F1 | As a Co-working Space user, I view near real-time average illuminance (Lux) and temperature (°C) for each monitoring zone (Zone A, Zone B, Zone C) on the 2D Digital Floorplan | In | Core monitoring promise; the user story mapped in AT1 |
| F2 | As a Co-working Space user, I see a low-light Warning ("Too dark") when a Threshold-Enabled zone's average illuminance falls below its configured Lux threshold | In | Core alerting feature mapped in AT1 |
| F3 | As an Admin, I log in with username and password and configure each zone's brightness policy (Threshold-Enabled vs. Threshold-Exempt) and minimum Lux threshold | In | Protects system settings; directly affects F2 warning evaluation |
| F4 | As a Guest, I view zone conditions without logging in and am blocked from modifying threshold settings | In | Role-based access boundary between Guest and Admin |
| F5 | As the Backend service, I subscribe to MQTT sensor topics (`greenoffice/sensor/env/+`, `ac/+`, `door/+`), validate JSON payloads, and reject malformed or negative sensor readings | In | Primary data ingestion pipeline from IoT nodes |
| F6 | As the Backend service, I aggregate environmental readings into 5-minute summaries (`avg_lux`, `avg_temperature`, `avg_humidity`, `sample_count`) in PostgreSQL | In | Historical time-series persistence for trend analysis |
| F7 | As the Backend service, I record AC status change events (`ON`/`OFF` with timestamps) and door occupancy events (`IN`/`OUT` with `event_id` deduplication) | In | Event persistence and duplicate prevention for QoS 1 messages |
| F8 | Electrical energy consumption estimation (`E = P × t`) for lighting circuits (LP-1 to LP-9) and AC units | Out | Calculation logic is still under development and deferred to Semester 2 after physical calibration |
| F9 | Physical ESP32/ESP32-C3 sensor accuracy calibration and live installation in the CPE Co-working Space | Out | Hardware field deployment is scheduled for Semester 2; software is tested using a Mock MQTT Publisher |
| F10 | Automated actuation/switching of lights or air conditioners and direct power meter measurement | Out | Explicitly outside project scope; system is read-only monitoring without electrical circuit modifications |
| F11 | Indoor air quality monitoring (dust/PM2.5, CO2/gases) and humidity-based zone alerting | Out | Explicitly outside project scope; SHT31 humidity is recorded only as background summary data |
| F12 | Self-managed Mosquitto MQTT broker with TLS encryption and client authentication | Out | Development and test environments run on an unencrypted local/test broker (port 1883); TLS hardening is deferred to final deployment |

**Assumptions and constraints:**

* All automated and manual tests run against local Docker/PostgreSQL instances and a test MQTT broker, never against departmental production servers.
* Physical sensor nodes (BH1750, SHT31, SW-18010P, VL53L5CX) are replaced by a Mock MQTT Publisher emitting JSON payloads that conform to the defined MQTT topic and payload contract.
* Default zone groupings (`Zone A`, `Zone B`, `Zone C`), node IDs (`desk_01`–`desk_07`, `unit_01`–`unit_07`, `door/left`, `door/right`), and the default `500 Lux` threshold from the Senior Project 1 report serve as the test baseline.
* Electrical energy estimation (`E = P × t`) and physical sensor calibration are excluded from this test cycle because they remain incomplete until Semester 2 data collection.
* The group consists of two members testing separate SUTs, with Panat Kaewlangka (660610776) leading test design, automation, and execution for CPE Co-working Space Environment Monitoring.

---

## 2. Product risks

The highest risks are inaccurate zone illuminance/warning calculations (R1, level 9) and unauthenticated Guest users modifying Admin threshold settings (R2, level 9), as either failure directly misleads room occupants or compromises system configuration. Likelihood and impact are scored from 1 (low) to 3 (high), where `level = likelihood × impact`. Non-functional risks cover security (R2), performance (R6), and usability/accessibility (R9).

**Table 2: Risk register**

| ID | Risk (as a failure) | Linked items | Likelihood (1–3) | Impact (1–3) | Level | Mitigation: test level, type and technique |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| R1 | Zone average illuminance is miscalculated, or a false low-light Warning is shown on a Threshold-Exempt zone (or missed when average Lux < 500 on a Threshold-Enabled zone) | F1, F2 | 3 | 3 | 9 | Unit + API; functional; EP, BVA (499 / 500 / 501 Lux, 0 Lux, single-node), and decision table (policy × threshold) |
| R2 | An unauthenticated Guest user bypasses authentication and modifies zone Monitoring Threshold settings via the REST API or UI (Security) | F3, F4 | 3 | 3 | 9 | API + System; security; negative authorization testing (unauthenticated requests, expired and forged session tokens returning 401/403) |
| R3 | Malformed MQTT JSON payloads, missing required fields, or negative Lux readings crash the Go Backend subscriber or corrupt live zone averages | F5, F1 | 2 | 3 | 6 | Unit + Integration; functional & fault injection; EP and BVA (negative Lux = -5, missing keys, invalid JSON) via Mock MQTT Publisher |
| R4 | Duplicate MQTT QoS 1 messages on `greenoffice/sensor/door/+` are inserted multiple times, inflating room occupancy counts | F7 | 2 | 3 | 6 | Integration; functional; state transition and idempotency testing using duplicate `event_id` payloads |
| R5 | 5-minute summary aggregation (`environment_5min_summaries`) miscalculates `avg_lux`, `avg_temperature`, or `sample_count`, or drops samples across window boundaries | F6 | 2 | 3 | 6 | Unit + Integration; functional; BVA on 5-minute time window boundaries (`04:59` vs `05:00`) and zero-sample windows |
| R6 | Go Backend REST API or PostgreSQL summary queries exceed 2 seconds response time during burst MQTT traffic from 16 sensor nodes and 50 concurrent dashboard clients (Performance) | F1, F5, F6 | 3 | 2 | 6 | System & API; performance; `k6` load test simulating 50 concurrent dashboard pollers alongside continuous MQTT publishing |
| R7 | AC status change events (`ON`/`OFF`) or timestamps are recorded out of order or duplicated when rapid vibration oscillations occur on `greenoffice/sensor/ac/+` | F7 | 2 | 2 | 4 | Unit + Integration; functional; state transition testing (`OFF -> ON -> OFF`, repeated `ON -> ON` filtering) |
| R8 | Admin Threshold Settings accept invalid values (negative Lux, non-numeric text, or extreme numbers) or fail to persist updates to `area_rules` in PostgreSQL | F3 | 2 | 2 | 4 | Unit + API + System; functional; BVA (`-1`, `0`, `500`, `100000` Lux) and database round-trip verification |
| R9 | Users cannot distinguish Warning vs. Normal zones on the 2D Digital Floorplan, or Thai/English labels clip on smaller viewports (Usability / Accessibility) | F1, F2, F4 | 2 | 2 | 4 | System / UI; usability & accessibility; task-based usability checklist (Senior Project 1 Report Table 4.3), TH/EN toggle check, and WCAG contrast inspection |
| R10 | Stale Lux readings from an offline environmental node remain in the in-memory zone average indefinitely without expiring | F1, F5 | 1 | 3 | 3 | Unit + Integration; functional & reliability; time-controlled simulation of node silence beyond polling interval |

---

## 3. Test strategy

Testing is risk-based: high-severity risks (`R1` to `R6`, level 6 or higher) are designed first in A2, automated first in A3, and executed first in A4. Following a base-heavy **Test Pyramid**, approximately **55%** of automated tests sit at the **Unit** level to verify pure calculation and validation logic in Go (zone average Lux/temperature, threshold evaluation, payload parsing, and 5-minute aggregation), **30%** sit at the **API / Integration** level with Mosquitto MQTT and PostgreSQL, and **15%** sit at the **System / UI (E2E)** level covering critical React dashboard workflows. Non-functional load and security tests are automated, while usability and exploratory sessions remain manual.

**Table 3: Approach by test level**

| Test level | What is tested | Techniques | Automated or manual | Tools | Risks covered |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Unit | Zone average Lux & temperature formulas, Monitoring Threshold evaluation, negative/invalid payload validation, 5-minute summary math, and AC state filtering | EP, BVA, decision table, state transition, branch coverage (≥80%) | Automated in CI | Go `testing`, `testify`, `go test -coverprofile` | R1, R3, R5, R7, R8, R10 |
| API / integration | MQTT Broker-to-Go Backend subscription (`env/+`, `ac/+`, `door/+`), PostgreSQL persistence, `event_id` deduplication, REST API zone endpoints, and Admin login/threshold APIs | EP, BVA, state transition, negative security testing, fault injection | Automated in CI | Go `httptest`, Paho MQTT client, Docker PostgreSQL & Mosquitto | R1, R2, R3, R4, R5, R7, R8 |
| System / UI (E2E) | 2D Digital Floorplan rendering, near real-time Lux/Temp updates, "Too dark" Warning display, Guest restriction, and Admin login + Threshold Settings flow | Scenario-based from AT1 Gherkin scenarios, state transition | Automated (headless browser) + Manual smoke check | Playwright | R1, R2, R8, R9 |
| Non-functional | REST API response time under concurrent polling + MQTT burst, unauthorized API access control, and 2D Floorplan TH/EN readability & colour contrast | Load test, negative auth boundary test, task-based usability & WCAG 2.1 AA contrast check | Load & security automated; usability/a11y manual | `k6`, custom HTTP auth scripts, browser Lighthouse / axe DevTools | R2, R6, R9 |
| Exploratory | Rapid Admin threshold toggles, burst duplicate MQTT messages, offline node silence, and browser refresh/locale switching | 45-minute session charters, error guessing | Manual | Session notes, browser DevTools, GitHub Issues | R3, R4, R9, R10 |

**Use of AI tools in testing:**\
We use Gemini to brainstorm failure-mode risks, generate synthetic MQTT JSON payload fixtures, and draft initial Go unit test and Playwright E2E skeletons. Every AI-generated test case, assertion, and fixture is manually verified against the Go Backend/React source code and Senior Project 1 report specifications, executed in CI to confirm real defect detection, and corrected or discarded if any mismatch is found.

---

## 4. Entry and exit criteria

Testing is complete when branch coverage reaches at least 80% on the selected Go backend modules, 100% of test cases for level 6+ risks pass, and zero Critical or High defects remain open. All criteria below are measurable and verified in A2–A4.

**Table 4: Criteria**

| Type | Criterion | How it is measured | Checked in |
| :--- | :--- | :--- | :--- |
| Entry | Go Backend, React Frontend, Mosquitto MQTT Broker, and PostgreSQL start cleanly and the smoke test suite passes 100% | GitHub Actions CI workflow is green; health-check & smoke log | A3, A4 |
| Entry | Synthetic zone, rule, and MQTT payload fixtures are seeded into the test database without errors | Seed script exit code 0 and row count check | A2, A3, A4 |
| Entry | Every planned test case is mapped to an in-scope item (`F1`–`F7`) and risk (`R1`–`R10`) in `docs/rtm.csv` | `docs/rtm.csv` contains no blank risk or technique cells | A2 |
| Exit | Branch/statement coverage ≥ 80% on selected core Go backend packages (zone calculation, threshold evaluation, MQTT ingestion, and 5-minute aggregation) | `go test -coverprofile=coverage.out` report in CI | A2, A4 |
| Exit | 100% of planned test cases executed; 100% pass rate for risks of level 6 or higher; ≥ 95% pass rate overall | CI test execution summary (`passed / executed`) | A4 |
| Exit | Every risk `R1` to `R10` has at least one executed test, and every risk of level 6 or higher has at least three | `Status` column in `docs/rtm.csv` | A4 |
| Exit | Zero open Critical or High defects; at most 3 open Medium defects, each with a documented workaround | GitHub Issues filtered by `severity:critical` and `severity:high` labels | A4 |
| Exit | Performance: p95 response time ≤ 2 s on zone status API at 50 concurrent dashboard users under MQTT load, with < 1% error rate | `k6` load test summary report | A4 |
| Exit | Security: 0 unauthorized threshold updates by unauthenticated Guest requests; all invalid/missing session tokens rejected with HTTP 401/403 | Automated API security test log | A4 |
| Suspend / resume | Suspend testing if Docker test containers fail to start, MQTT Broker is unreachable, or >30% of smoke tests fail; resume once a fix commit passes the smoke suite | CI container health check and smoke test report | A3, A4 |

---

## 5. Test environment and test data

We test across three environments using synthetic data only. Local testing is active today; CI and Staging Docker environments are configured in A3.

**Table 5: Environments**

| Environment | Purpose | Who sets it up | Test data and how it is reset |
| :--- | :--- | :--- | :--- |
| Local (Go SDK, Node.js/React, local PostgreSQL, local Mosquitto on port 1883) | Unit tests, coverage checks, and exploratory testing during development | Panat Kaewlangka | JSON payload fixtures and Go table-driven test structs in `tests/`; rebuilt fresh on every `go test` run |
| CI (GitHub Actions) | Automated unit tests, MQTT/PostgreSQL integration tests, coverage gates (≥80%), and Playwright smoke tests on every push/PR | Panat Kaewlangka (A3) | Ephemeral PostgreSQL and Mosquitto service containers seeded per workflow run and destroyed automatically upon job completion |
| Staging (Docker Compose stack: Mosquitto + Go Backend + PostgreSQL + React Frontend) | Full E2E dashboard tests, `k6` load tests, security tests, and usability walkthroughs | Panat Kaewlangka & Oakkharaphong Garpanya (A3) | Synthetic zones (`Zone A`–`C`), synthetic nodes (`desk_01`–`desk_07`, `unit_01`–`unit_07`, `door/left`, `door/right`), and Mock MQTT Publisher scripts; reset via SQL truncate + seed script before each full run |

**Test data, PDPA compliance, and secrets management:**

* **Synthetic data only:** All sensor readings (e.g., 0 Lux, 420 Lux, 499 Lux, 500 Lux, 650 Lux, −5 Lux), node IDs (`desk_01`–`desk_07`), occupancy events (`event_id` UUIDs), and test Admin accounts (`test_admin`) are 100% synthetic.
* **PDPA compliance:** Real student names, student IDs, real Admin credentials, and actual occupancy logs from the CPE Co-working Space are strictly excluded from all test environments and repositories.
* **Secret handling:** Database passwords, JWT signing keys, and test Admin credentials are never hardcoded in source files, test plans, or AI prompts; all secrets are injected via **GitHub Actions Secrets** in CI and local `.env` files (ignored via `.gitignore`) in Local/Staging.

---

## 6. Schedule, roles and defect management

Total testing effort for A2 to A4 is estimated at **42.0 ± 3.8 person-hours** (upper bound `E + 2·SD = 49.6 person-hours`), executed primarily by Panat Kaewlangka as the dedicated tester for this SUT, with repository and environment support from Oakkharaphong Garpanya.

**Table 6: Schedule**

| Milestone | Estimation (3-point method) | Main testing work | Lead |
| :--- | :--- | :--- | :--- |
| A2 Test design | 14.0 ± 2.0 person-hours (`a=9, m=13.5, b=21`) | Black-box (EP, BVA, decision table, state transition) & white-box test design, Go unit tests, ≥80% coverage, complete `docs/rtm.csv` | Panat Kaewlangka |
| A3 Automation and CI | 16.0 ± 2.5 person-hours (`a=10, m=15.5, b=25`) | MQTT/PostgreSQL integration tests, Playwright E2E automation, GitHub Actions CI pipeline & Docker staging seed | Panat Kaewlangka (with Oakkharaphong Garpanya for repo/CI support) |
| A4 Execution and completion report | 12.0 ± 2.0 person-hours (`a=7, m=11.5, b=19`) | Full test execution, `k6` load & API security tests, usability/exploratory sessions, defect verification, A4 completion report | Panat Kaewlangka |

**Defect management:**

* **Logging tool:** All defects are logged and tracked in **GitHub Issues** in the project repository.
* **Labels:** Every issue is tagged with a **Severity** label (`severity:critical`, `severity:high`, `severity:medium`, `severity:low`) and a **Type** label (`type:functional`, `type:mqtt-data`, `type:security`, `type:performance`, `type:ui-ux`).
* **Required fields:** Issue title, linked Feature/Risk ID (`F#` / `R#`), environment and commit hash, preconditions, step-by-step reproduction steps (including sample MQTT payload or API request), expected vs. actual result, and evidence (logs or screenshot).
* **Workflow:** New → Confirmed → In progress → Fixed → Verified → Closed. Critical and High defects are fixed before other work, and each fix adds a regression test.
* **Fix confirmation:** Once a fix PR is merged, Panat Kaewlangka re-runs the failing automated test case and regression suite on Staging before closing the GitHub Issue.

---

## 7. Traceability seed

Committed to the repository as `docs/rtm.csv`.

**Table 7: Traceability seed**

| Item | Risks | Planned technique | Test case IDs (filled in A2) | Status (filled in A4) |
| :--- | :--- | :--- | :--- | :--- |
| F1 | R1, R3, R6, R9, R10 | EP, BVA (0 / 401 / 440 Lux, single-node), Load test, Usability check |  |  |
| F2 | R1, R9 | Decision table (policy × threshold), BVA (499 / 500 / 501 Lux) |  |  |
| F3 | R2, R8 | BVA (`-1`, `0`, `500`, `100000` Lux), Negative auth testing, DB persistence check |  |  |
| F4 | R2, R9 | Negative authorization testing (401/403), Task-based usability check |  |  |
| F5 | R3, R6, R10 | EP, Fault injection (malformed JSON, negative Lux = -5), Load test |  |  |
| F6 | R5, R6 | BVA (5-minute window boundaries `04:59` vs `05:00`, zero samples), Load test |  |  |
| F7 | R4, R7 | State transition (`OFF -> ON -> OFF`), Idempotency (`event_id` deduplication) |  |  |

---

## 8. Peer review

The review takes place in class on Thu 24 Dec 2026. Each comment is recorded here with a decision, and a rejected comment always has a reason.

**Table 8: Peer review record**

| \# | Reviewer comment | Section | Accepted or rejected | Change made or reason |
| :--- | :--- | :--- | :--- | :--- |
| 1 |  |  |  |  |
| 2 |  |  |  |  |
| 3 |  |  |  |  |

**Reviewing group:** *(To be filled in after class peer review on Thu 24 Dec, 2026)*

---

## Appendix A: Links and change log

* **Repository:** <https://github.com/itspornpailin/cpe-coworking-energy-monitoring>, tag `a1`
* **SUT under test:** CPE Co-working Space Environment Monitoring (Go Backend & React Web Dashboard v1.0) — Staging URL: *(To be inserted)*
* **Files:** `docs/test-plan.md`, `docs/risks.md`, `docs/rtm.csv`

**Table A.1 Change log**

| Date | Tag | Section | What changed and why |
| :--- | :--- | :--- | :--- |
| 27 Dec 2026 | a1 | All | First baseline version of CPE Co-working Space Environment Monitoring test plan |

---

## Appendix B: AI use statement

*It is not scored, but it is required. AI use must be honest.*

**Table B.1 Student #1 — Panat Kaewlangka (660610776)**

| Which tools used | What for | What was checked or changed |
| :--- | :--- | :--- |
| Gemini | Drafted product risks (`R1`–`R10`), risk-based test pyramid strategy, measurable entry/exit criteria, Docker/MQTT environment plan, 3-point schedule estimates, and traceability seed (`F1`–`F7`) from the CPE Co-working Space Environment Monitoring report | Checked every risk, MQTT topic (`greenoffice/sensor/env/+`, `ac/+`, `door/+`), database table (`area_rules`, `environment_5min_summaries`), and threshold rule (`500 Lux`) against the Senior Project 1 report; excluded incomplete Semester 2 energy-estimation features (`F8`) and physical calibration (`F9`) so all tested scope is reachable in code |

---

## Appendix C: Contribution

**Table C.1 Tester's role(s) — Panat Kaewlangka (660610776) (Test & Automation Lead):**

| Section(s) | What I did | Evidence (commits, issues, review comments) |
| :--- | :--- | :--- |
| Sections 1–8, Appendices A–C | Defined SUT scope (`F1`–`F12`), risk register (`docs/risks.md`), test strategy, entry/exit criteria, Docker/MQTT environment & PDPA plan, 3-point schedule, traceability seed (`docs/rtm.csv`), and compiled `docs/test-plan.md` | *(Insert Git commit hash / PR link for `docs/test-plan.md`, `docs/risks.md`, `docs/rtm.csv` with tag `a1`)* |

**Table C.2 Another member's role(s) — Oakkharaphong Garpanya (660610806) (Group Peer Reviewer / CI & Environment Support):**

| Section(s) | What I did | Evidence (commits, issues, review comments) |
| :--- | :--- | :--- |
| Sections 3, 5, 6, 8 | Reviewed test plan structure, 3-point estimation assumptions, and Docker/GitHub Actions CI pipeline setup | *(Insert review comment or PR link)* |