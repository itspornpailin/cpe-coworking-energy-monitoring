# Security checklist for deployment

Scope agreed: deployed on a **university host** (the university controls the proxy, HTTPS and network). Items that only the host can do are listed separately so they can be handed over.

## 1. Done in code (each checked by running it)

| Safeguard | Where | How it was checked |
|---|---|---|
| Login lockout: 5 failed tries per username from one IP, 50 per username and 20 per IP in 15 minutes, then `429` with `Retry-After`; one password check at a time | `auth/limiter.go`, `handler/auth_handler.go` | Unit tests; curl against a throwaway server: 6th wrong try for one username gave 429, a different username still logged in, 20 failures from one IP blocked the real admin |
| `X-Forwarded-For` ignored unless `TRUST_PROXY=true` | `config`, `router.go` | curl with a faked `X-Forwarded-For` did not bypass the IP limit |
| CSRF defence: writes (POST/PUT/PATCH/DELETE) from any `Origin` other than `FRONTEND_ORIGIN` get `403` | `middleware/security.go` | Unit tests; curl with a valid admin cookie: evil origin and `null` gave 403, the dashboard origin and no `Origin` gave 201 |
| Security headers on every API response: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP `default-src 'none'`, HSTS in production only | `middleware/security.go` | Unit tests; curl in development and production mode |
| Production config is refused if unsafe: `APP_ENV` must be `development` or `production`; in production `FRONTEND_ORIGIN` must be an `https://` origin | `config/config.go` | Unit tests; the server exits with a clear message for `prod`, an http origin and a missing origin |
| Expired sessions deleted at each login | `auth/service.go` | Inserted an expired row in the throwaway database; it was gone after a login |
| Header size limit 16 KB | `cmd/api/main.go` | Built and ran. The limit itself was not load-tested |
| Frontend production build: refuses a plain `http://` API address that is not local; adds a Content-Security-Policy meta tag | `frontend/vite.config.ts` | Build failed with the expected message for `http://api.example.edu`; the built page loaded from `vite preview` with live data and no console errors |

Already in place before this work (read in code, plus the earlier guest-gets-401 test): session cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production; sessions stored as SHA-256 hashes; Argon2id password hashing; same error for wrong user and wrong password; admin routes behind `RequireAdmin`; JSON-only, size-limited, unknown-field-rejecting admin bodies; SQL uses `$1` parameters (grep found no string-built SQL); React escapes text and the code has no `dangerouslySetInnerHTML`; browser storage holds only theme, language and panel state; `MOCK_SENSORS` refused outside development.

## 2. Needed from the university host

1. **HTTPS** for the whole site, and a redirect from HTTP to HTTPS.
2. **Put the page and the API on one address** behind one proxy (page at `/`, API at `/api/`). The session cookie is `SameSite=Lax`: if the page and the API are on different registrable domains, the browser will not send the cookie and admin login will not work. Build the frontend with `VITE_API_BASE_URL=/api/v1`.
3. **`FRONTEND_ORIGIN` must equal the public address exactly** (for example `https://dashboard.example.ac.th`, no path). The CSRF check compares it with the browser's `Origin` header, so a wrong value blocks every admin change.
4. **Real HTTP headers at the proxy.** The meta CSP in the build cannot set `frame-ancestors`. Untested example for nginx:

```nginx
# http block
limit_req_zone $binary_remote_addr zone=api:10m rate=10r/s;

server {
    listen 443 ssl;
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;

    location /api/ {
        limit_req zone=api burst=40 nodelay;
        proxy_set_header X-Forwarded-For $remote_addr;   # overwrite, never append
        proxy_pass http://127.0.0.1:8080;
    }
    location / { root /var/www/dashboard; try_files $uri /index.html; }
}
```

   With a proxy like this, set `TRUST_PROXY=true` for the API. If the API is not behind a proxy you control, leave it `false`.
5. **Rate limiting on public routes** (the example above). The API limits only login.
6. **Firewall**: only the proxy port is open. PostgreSQL (5432) and the MQTT broker (1883/8883) must not be reachable from the internet.
7. **Run the API as a non-root user**; keep secrets (`DATABASE_URL`, MQTT password) in environment variables or a secret store, never in the repository.
8. **Database**: a dedicated PostgreSQL role for the app (not a superuser), `sslmode=require` or stricter in `DATABASE_URL` if the database is on another machine, regular backups.
9. **Run migrations** with goose, including `00016_create_admin_node_labels.sql`, before starting the new API.
10. **Production env**: `APP_ENV=production`, `MOCK_SENSORS` unset or false, a strong admin password created with `create-admin`.
11. Serve the built files (`npm run build`), never `vite dev` or `vite preview`.

## 3. For the hardware and MQTT teammates (separate branch)

From a read of `ingest/mqtt.go` on this branch, not re-checked on `feat/mqtt-hardware-mapping`:

- No TLS option on the broker connection (`tcp://` only) and credentials are optional, so the broker can be anonymous.
- No topic access control in the app: anyone who can publish to `greenoffice/sensor/...` can write readings and door counts. Fix on the broker (per-client users and topic ACLs) and keep the broker off the public network.
- Payload size, door `direction` and timestamps are not validated.
- The broker URL is logged, so do not put credentials inside it.

## 4. Not done or not checked

- `govulncheck` was **not run**. Installing it requires reading its docs first and your approval.
- `go list -m -u all` shows newer versions for chi, pgx, paho, x/crypto, x/net and others. Whether any of the current versions has a known vulnerability is unknown.
- `npm audit`: 0 vulnerabilities in the packages that ship (`--omit=dev`). 13 in dev tools (vite, zod and others, 1 critical): these affect only the development server, which must not be deployed. Not fixed; `npm audit fix` may change versions and needs a test run.
- Login lockout trade-off: someone who knows the admin username can block that login for 15 minutes by sending bad passwords. State is in memory (resets on restart, not shared between several API processes).
- Sessions last 8 hours with no renewal; several sessions per admin are allowed; no password-change path was reviewed.
- `/api/v1/health` is public and shows uptime and database status. Left as is.
- The login screen's display of the new 429 message was not checked in the browser.
- No penetration test beyond the curl checks above; the 429 and 403 tests ran against a throwaway database and server, not the real ones.
