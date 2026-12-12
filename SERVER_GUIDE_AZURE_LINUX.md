# Running the dashboard on an Azure for Students Linux VM

This guide puts the database, API and website on one Ubuntu 24.04 VM in Azure, using the free student offer. It extends [DEPLOY.md](DEPLOY.md) and [SECURITY.md](SECURITY.md). The same steps work on any other Ubuntu 24.04 VM (for example Hetzner) from section 4 onward.

Everything below was written from the official pages named in each section. None of it has been run on a real Azure VM. Section 13 lists what is unchecked.

## 0. Decisions made

| Question | Decision |
|---|---|
| Where | One Ubuntu 24.04 LTS VM at Azure, paid by the Azure for Students credit. |
| Database | PostgreSQL 17 **inside Docker on the VM**, not Azure's managed database. This keeps the move to the university server a plain dump and restore. |
| Local database | Start empty. The local one (checked read-only on 2026-12-12) holds only demo data: every environment reading belongs to `demo_env_01` to `demo_env_07`, and the people events are mock. Create a new admin. |
| HTTPS | Cloudflare Tunnel. No web port is opened on the VM. Needs a domain on Cloudflare. |
| MQTT | `broker.hivemq.com:1883` as now. It is public and shared (section 8). |
| Student status | The offer needs a full-time student with a school email. You graduate in March 2027. See section 11. |

## 1. What you need (one list)

Accounts and money:

1. A **school email address** that still works today. Azure for Students: "$100 credit to use on Azure services within 12 months", no credit card, one account per person, renewed yearly while you are a student ([Azure for Students](https://azure.microsoft.com/en-us/free/students/)). The page says "full-time university students" and the footnote with the exact rule was not captured. Country rules were not found.
2. A GitHub login that can clone the repository.
3. A **domain name** on Cloudflare plus a free Cloudflare account, for HTTPS (Cloudflare's setup page lists a domain as required). Domain price: not checked. Whether the tunnel itself is free: not confirmed.

On your laptop:

4. An SSH client. Windows 10/11 PowerShell has `ssh` and `scp`. Mac and Linux have both.

On the VM (installed by `scripts/vm-setup.sh`, all from official sources):

5. Docker Engine and the Compose plugin, from Docker's apt repository.
6. `ufw`, `unattended-upgrades`, a 2 GB swap file.
7. `cloudflared`, from Cloudflare's apt repository.

Nothing else is needed. No Docker Desktop, no WSL.

## 2. Sign up for Azure for Students (you do this)

1. Open <https://azure.microsoft.com/en-us/free/students/> and follow "Start free". Use your **school email**.
2. Write down the subscription name. Do not enter a card if it does not ask for one.
3. In the portal search for **Cost Management > Budgets > Add**: amount 20 USD, alert at 80% to your email. Cost Management is listed as always free on the offer page. Check **Cost analysis** again after two days to see how fast the credit is used.

## 3. Create the VM (you do this in the portal)

Source: [Azure Linux VM quickstart](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/quick-create-portal) (updated 2026-11-20).

1. Portal > Virtual machines > Create > Virtual machine.
2. Resource group: Create new, name `cpe-dashboard`. VM name: `cpe-dashboard-vm`.
3. Region: **East Asia (Hong Kong)**. Found by running it: a policy on the student subscription allows only five regions, and B2ats v2 is available only in East Asia. Southeast Asia has no B-series size. The real VM was created with the `az` CLI; see SERVER_REPORT.md.
4. Image: **Ubuntu Server 24.04 LTS - x64 Gen2**. (The quickstart screenshots show 22.04. `vm-setup.sh` stops on anything but 24.04. If 24.04 is not in the short list, use "See all images".)
5. Size: choose one of the sizes the student page lists for 12 months free: **B2ats v2** (AMD, x86). The other listed sizes are B2pts v2 (Arm: avoid, to keep the images the same as on your laptop) and B1s. B1s sits on Azure's Bv1 page, which says that family is at end of life, so it may not be offered. Check the size list shows about 1 GiB of RAM and that the price shown is free or covered. I did not confirm B2ats v2's CPU and RAM or the 750-hour figure on a page (the offer page said it, the pricing page did not).
6. Authentication: **SSH public key**, username `azureuser`, **Generate new key pair**.
7. Inbound ports: "Allow selected ports", tick **SSH (22) only**. **Do not tick HTTP (80)**: the quickstart ticks it, this app does not need it because the tunnel connects outward.
8. Disks: the default OS disk is enough. Review + create > Create > **Download private key** (`.pem`). This file is the only way in. Keep it private and backed up somewhere safe.
9. After it deploys: VM > Operations > **Auto-shutdown** must be **off**. Note the public IP address. Azure may change a dynamic public IP when the VM is stopped and started: do not stop the VM.
10. Optional: VM > Networking > edit the SSH rule's source to your own IP. Skip it if your IP changes (home or university Wi-Fi): you could lock yourself out. Keys only plus the script's `ufw limit` is the default protection.

## 4. First login and VM setup

1. On your laptop, in PowerShell (Windows) or a terminal:

   ```powershell
   ssh -i <path-to-your-key.pem> azureuser@<public-ip>
   ```

   On Mac/Linux first run `chmod 400 <key.pem>`. On Windows, if ssh says the key file is "UNPROTECTED", remove other users' access:

   ```powershell
   icacls <key.pem> /inheritance:r
   icacls <key.pem> /grant:r "$($env:USERNAME):(R)"
   ```

2. On the VM, get the project. Use `main` after your pull request is merged. If the repository is private, use a read-only access token or deploy key, and do not paste it anywhere else.

   ```bash
   git clone https://github.com/itspornpailin/cpe-coworking-energy-monitoring.git
   cd cpe-coworking-energy-monitoring
   git checkout main
   ```

   If `git` is missing: `sudo apt-get update && sudo apt-get install -y git`.
3. Run the setup script. It installs updates, automatic security updates (with a reboot at 20:00 server time when needed), the 2 GB swap file, the firewall (SSH only, rate limited), Docker and `cloudflared`:

   ```bash
   sudo bash scripts/vm-setup.sh --with-cloudflared
   ```

4. Log out (`exit`) and log in again, then check:

   ```bash
   docker run hello-world
   ```

5. Check SSH passwords are off (Azure key-only VMs normally have this; the script prints a warning if not):

   ```bash
   sudo sshd -T | grep -i passwordauthentication
   ```

## 5. Secrets and `.env`

1. Copy the template and make a strong database password (hex, so it is safe inside a URL):

   ```bash
   cp .env.deploy.example .env
   chmod 600 .env
   openssl rand -hex 24
   ```

2. Edit it with `nano .env`:

   | Key | Value |
   |---|---|
   | `POSTGRES_PASSWORD` | the hex password from above |
   | `APP_ENV` | `production` |
   | `FRONTEND_ORIGIN` | `https://dashboard.<your-domain>`, no path, no trailing slash |
   | `WEB_BIND` | `127.0.0.1` (keep) |
   | `WEB_PORT` | `8088` |
   | `MQTT_ENABLED` | `true` |
   | `MQTT_BROKER_URL` | `tcp://broker.hivemq.com:1883` |
   | `MQTT_USERNAME`, `MQTT_PASSWORD` | empty |
   | topics | empty (defaults `greenoffice/sensor/env/+`, `.../vibration/+`, `.../door/+`) |

3. Do not copy `backend/.env` from your laptop (`MOCK_SENSORS`, a local database address). `.env` never goes to Git.

## 6. Start it

1. Build and start. The first build downloads images and compiles the Go and web code. On a 1 GiB VM it is slow (the swap file helps). Build time was not measured.

   ```bash
   docker compose up -d --build
   ```

   If the build ends with `Killed` or exit code 137, the VM ran out of memory: check `free -h` and tell me before changing anything.
2. Check:

   ```bash
   docker compose ps
   docker compose logs api --tail 50
   curl -s http://localhost:8088/api/v1/health
   ```

   All three services running; the API applies the migrations itself on start.
3. Create the admin (once). Use a username that is not `admin` and a long password:

   ```bash
   docker compose exec -e ADMIN_USERNAME=<name> -e ADMIN_PASSWORD=<long-password> api create-admin
   ```

4. Check nothing is exposed except SSH and the local site port:

   ```bash
   ss -tlnp
   ```

   Port `8088` must show `127.0.0.1:8088`. There must be no `0.0.0.0:5432`, `:80` or `:8080`.

## 7. HTTPS with a Cloudflare Tunnel

Official page: <https://developers.cloudflare.com/tunnel/setup/>. The VM makes an outgoing connection, so no inbound port is opened.

1. Add your domain to Cloudflare (follow Cloudflare's steps; you change name servers at the registrar).
2. Dashboard > Networking > Tunnels > Create Tunnel. Name it. Choose **Debian**, 64-bit.
3. Cloudflare shows an install command with a token. The package is already installed by the script, so copy only the command that installs the service (the dashboard shows it; Cloudflare's downloads page says to copy the command shown there). Run it on the VM. Treat the token as a password.
4. Check:

   ```bash
   systemctl status cloudflared
   systemctl is-enabled cloudflared
   ```

   The tunnel shows **Healthy** in the dashboard.
5. Tunnel > Routes > Add route > Published application: hostname `dashboard`, your domain, service URL `http://localhost:8088`.
6. Set `FRONTEND_ORIGIN` in `.env` to that hostname, then `docker compose up -d`.
7. Open `https://dashboard.<your-domain>` on your phone over mobile data. It loads, and admin login works.

### Real visitor address check (must do before sharing the address)

`frontend/nginx.conf` now reads Cloudflare's `CF-Connecting-IP` header, but only from private addresses (the VM's Docker side). Cloudflare's header page says visitor IP headers "are not authentication credentials" and does **not** say that Cloudflare replaces a header a visitor sends. Test it:

```bash
curl -s -o /dev/null https://dashboard.<your-domain>/api/v1/health -H 'CF-Connecting-IP: 203.0.113.9'
docker compose logs web --tail 3
```

- If the log line starts with `203.0.113.9`, the header is **spoofable**. Stop: anyone could dodge the per-address login lock. Tell me and I will change the approach.
- If it starts with your own public address, Cloudflare overwrote it and the setup is sound.
- Also check without the header from the VM: `curl -s -o /dev/null http://localhost:8088/` then the log line shows a private address (the nginx fallback).

## 8. Sensors and the public MQTT broker

1. Hardware nodes keep publishing to `broker.hivemq.com:1883`. The VM subscribes. **Only one backend may save readings.** Stop the API on your laptop.
2. Risk, unchanged: the broker is shared and public. [HiveMQ](https://www.hivemq.com/public-mqtt-broker/) says it is "not intended for private or production data". Anyone who learns the topics can read them and can publish fake readings or door counts, and the app cannot tell (SECURITY.md section 3). Whether anonymous users can read and publish every topic is not stated on HiveMQ's page.
3. Cheap step: ask the hardware team to add a long random segment to the topic names, then set `MQTT_ENV_TOPIC`, `MQTT_AC_TOPIC` and `MQTT_DOOR_TOPIC` to match (defaults are in `backend/internal/ingest/mqtt.go`, lines 87 to 97). It only hides the topic.
4. Real fix later: your own broker (for example Mosquitto) with passwords, topic rules and TLS. The app connects with `tcp://` only, so that also needs a code change.

## 9. Taking care of the server

Linux brings the server back by itself: Docker starts at boot, the containers restart (`restart: unless-stopped`), and `cloudflared` is a system service. Nobody has to sign in.

### Daily (30 seconds)

Open the public address. Temperatures and the people count must change. Flat numbers with old times mean the sensors, the broker or the VM are down.

### Weekly

1. `docker compose ps`: three running services.
2. `docker compose logs api --tail 100`: no repeating errors.
3. `df -h /` keeps more than 5 GB free. `free -h` shows swap not full.
4. Azure portal: VM is **Running**; Cost analysis shows the credit is not running out faster than planned.
5. **Copy a backup off the VM** (section below).

### Backups

The VM disk holds the only copy. If the VM or the subscription goes away, so do the readings.

1. Test it once by hand:

   ```bash
   bash scripts/backup-db.sh
   ls -l ~/cpe-backups
   ```

   It writes `backup-YYYY-MM-DD-HHmm.sql` (mode 600) and keeps the last 14. It refuses to keep a cut-off dump.
2. Schedule it daily at 19:30 server time (02:30 in Bangkok, before the 20:00 update reboot):

   ```bash
   mkdir -p ~/cpe-backups
   crontab -e
   ```

   add this line:

   ```
   30 19 * * * $HOME/cpe-coworking-energy-monitoring/scripts/backup-db.sh >> $HOME/cpe-backups/backup.log 2>&1
   ```

3. Weekly, from your laptop, copy them off the VM:

   ```powershell
   scp -i <key.pem> "azureuser@<public-ip>:cpe-backups/backup-*.sql" .\vm-backups\
   ```

4. Restore: the three commands in `DEPLOY.md`, "Moving to the university server", step 3.

**Never run `docker compose down -v`.** It deletes the database volume.

### Updating the code

```bash
bash scripts/backup-db.sh
git pull
docker compose up -d --build
docker compose ps
```

Migrations run on start, so back up first.

### Updating the VM

Security updates install automatically and the VM reboots at 20:00 server time only when an update needs it. Once a month: `sudo apt-get update && sudo apt-get upgrade`, then `docker compose ps`. Update `cloudflared` the same way (`sudo apt-get install --only-upgrade cloudflared`). Docker updates come with `apt-get upgrade`: back up first.

### If the VM is stopped or deleted

Do not stop it from the portal (that can release a dynamic IP and, if the compute is deallocated, stop all saving). If it did stop: portal > Start, wait two minutes, run the weekly checks.

## 10. Precautions

1. **Passwords and keys.** New database password, new admin password, key-only SSH. The `.pem` file, `.env`, the tunnel token and backups are secrets: not in Git, chat or screenshots.
2. **Rotate your laptop's Postgres password.** The `postgres` password was typed into a chat and Postgres on that laptop listens on all interfaces (`0.0.0.0:5432`). Change the password and set `listen_addresses = 'localhost'` in `postgresql.conf`.
3. **Network wall.** The Azure rules allow only SSH. `ufw` is the second wall. Docker bypasses `ufw` for published ports (Docker's firewall page), so the compose file publishes only on `127.0.0.1` and never publishes the database. Do not add `ports:` to `db` and do not change `WEB_BIND`.
4. **HTTPS only.** Production mode refuses a non-`https://` `FRONTEND_ORIGIN`.
5. **Docker group.** `azureuser` is in the `docker` group, which Docker says "grants root-level privileges". Only you log in.
6. **Admin login lock.** 5 bad tries per username and 20 per address in 15 minutes give `429`. Someone who knows the username can lock that login for 15 minutes. Use an unusual admin username.
7. **Cloudflare and Azure accounts.** Turn on two-step login for both. Whoever controls them controls the site.
8. **Guests and admins.** AC energy numbers, node-move tools and technical wording are admin-only.
9. **Public MQTT.** Fake data is possible until you move to a private broker (section 8).
10. **Not done, from SECURITY.md:** `govulncheck` not run; some Go dependencies behind; dev-tool `npm audit` issues (not shipped).

## 11. Student status, graduation and the later move

**Your question: will your university email still work until March 2027?** I cannot know. It depends on your university. You are a current student today, so signing up now should pass; whether the email keeps working after you graduate, and what Azure does when you are no longer a student, are **not** on Azure's page (it says only that the account renews yearly while you remain a student). Ask your university IT how long student email lasts after graduation, in writing.

Plan around it:

1. Sign up now. The $100 credit is valid 12 months from sign-up, not until graduation.
2. Keep the weekly off-VM backup. It is what makes every other option possible.
3. By **February 2027** choose one of:
   - **University server.** Ask IT for the list in `DEPLOY.md` ("Moving to the university server"). Then: back up; on the new host `git clone`, create `.env`, `docker compose up -d db`, restore the dump, `docker compose up -d --build`, create or keep the admin; set `FRONTEND_ORIGIN` to their https address; stop the cloud VM so only one server saves readings.
   - **Pay a small VPS.** The Hetzner Singapore plan with 1 GB was EUR 7.99 a month before VAT (EUR 5.49 in Helsinki), from [Hetzner's page](https://www.hetzner.com/cloud/). Same steps from section 4.
4. When moving behind the university proxy, replace the five Cloudflare lines near the top of `frontend/nginx.conf` with the university's `set_real_ip_from <their proxy address>;` and `real_ip_header X-Forwarded-For;` (`DEPLOY.md` line 60), then rebuild.
5. Tell your advisor and teammates the server runs under your student account, so someone else can take it over.

The move is a dump and restore because the database is a plain PostgreSQL 17 container. Keep the same major version on the new host.

## 12. Troubleshooting

| Symptom | Check |
|---|---|
| Cannot SSH in | Right IP and `.pem`; Azure rule allows 22; `icacls` step on Windows; VM Running. |
| Build ends with `Killed` | Out of memory. `free -h`. Swap present? |
| API keeps restarting | `docker compose logs api`. A line about `FRONTEND_ORIGIN` or `APP_ENV` means `.env` is wrong. |
| Login works on localhost but not on the public address | `FRONTEND_ORIGIN` must equal the address in the browser exactly, over HTTPS. |
| `429` on login | Too many failed tries. Wait 15 minutes. |
| Numbers never change | `docker compose logs api` for MQTT errors. The public broker may be down or limiting. Check the nodes publish. |
| Cloudflare error page | Tunnel Healthy? `systemctl status cloudflared`; `docker compose ps`. |
| Disk nearly full | `df -h /`; delete old backups after copying them off; never delete the Docker volume. |
| Credit running out | Cost analysis; consider a smaller plan or the VPS option. |

## 13. What has not been checked

- That your university email qualifies and keeps working (section 11), and Azure's country and footnote rules.
- That B2ats v2 (or any size) is free, and its CPU and RAM, in your region. The 750-hour wording came from the offer page only.
- (Resolved) Southeast Asia does not offer B2ats v2 to this subscription; East Asia does and is in use.
- That Ubuntu 24.04 is in the portal image list (the quickstart shows 22.04).
- `scripts/vm-setup.sh`: syntax checked and its refusal when not root tested. It was **not run** on a real Ubuntu 24.04 machine.
- `scripts/backup-db.sh`: tested with a stub `docker` (success, keep-last-3 pruning, cut-off dump refused). Not run against a real database. File mode 600 not verified on Linux.
- Build time and memory use on a 1 GiB VM.
- `cloudflared` service install command and outbound ports for the tunnel (not on the pages read).
- Whether Cloudflare replaces a visitor-supplied `CF-Connecting-IP` (test in section 7).
- Whether the tunnel is free, and the domain price.
- A full cold start from a fresh clone on a clean VM.
