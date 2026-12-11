# Running with Docker

Docker runs three parts together: the database, the API (which saves the sensor readings) and the website. The settings are in `.env` next to `compose.yaml`.

## Where the readings are kept

- In a Docker **volume** on the computer that runs Docker. It survives restarts and `docker compose down`.
- `docker compose down -v` **deletes it**, with every reading. Don't use `-v`.
- The volume is **not** in Git. A teammate who clones the project and runs it gets a new, empty database on their own computer. Run one copy only (your laptop now, the server later) and have everyone use that one.
- Readings are only saved while that computer is on and Docker is running.

## On your laptop (now)

1. Open Docker Desktop.
2. In the project folder:

   ```
   docker compose up -d --build
   ```

3. Create the admin login (only once):

   ```
   docker compose exec -e ADMIN_USERNAME=admin -e ADMIN_PASSWORD=your-password api create-admin
   ```

4. Open <http://localhost:8088>.

After a restart, opening Docker Desktop starts everything again by itself.

## Everyday commands

| To | Run |
|---|---|
| Stop (readings are kept) | `docker compose down` |
| Start again | `docker compose up -d` |
| Use new code after `git pull` | `docker compose up -d --build` |
| See the API log | `docker compose logs -f api` |
| Open a SQL prompt | `docker compose exec db psql -U cpe -d cpe_coworking` |
| Back up all readings to `backup.sql` | `docker compose exec db pg_dump -U cpe -d cpe_coworking -f /tmp/backup.sql` then `docker compose cp db:/tmp/backup.sql backup.sql` |

## Moving to the university server (later)

1. Ask IT for: a Linux server that stays on with **Docker** installed, a **https address** that forwards to port `8088` on it, outgoing access to the MQTT broker, and SSH access for you.
2. On the server: get the project, then `cp .env.deploy.example .env` and fill in `POSTGRES_PASSWORD`, `FRONTEND_ORIGIN` (the https address) and the `MQTT_` lines.
3. To bring the laptop's readings along, make `backup.sql` on the laptop (table above) and copy it to the server. Then on the server:

   ```
   docker compose up -d db
   docker compose cp backup.sql db:/tmp/backup.sql
   docker compose exec db psql -U cpe -d cpe_coworking -f /tmp/backup.sql
   ```

4. Start everything: `docker compose up -d --build`. Create the admin as above, unless the backup already has it.
5. Turn off Docker on the laptop, so only the server saves readings.

## For the university IT

- The site answers on `127.0.0.1:8088` (`WEB_BIND`, `WEB_PORT` in `.env`). If their proxy runs on another machine, set `WEB_BIND=0.0.0.0` and let only the proxy reach that port.
- Behind their proxy, every visitor looks like the proxy's address. Add their proxy's address to `frontend/nginx.conf` (`set_real_ip_from <address>;` and `real_ip_header X-Forwarded-For;`) and rebuild.
- The rest of the security checklist is in [SECURITY.md](SECURITY.md) section 2.
