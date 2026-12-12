#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu 24.04 LTS VM that will run the dashboard.
# Run it ON THE VM, from your normal login (not as root):
#   sudo bash scripts/vm-setup.sh                      # Docker, firewall, updates, swap
#   sudo bash scripts/vm-setup.sh --with-cloudflared   # the same, plus the cloudflared package
# Safe to run again. Steps follow the official Docker and Cloudflare Linux install pages.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
    echo "Run it with sudo: sudo bash $0 [--with-cloudflared]" >&2
    exit 1
fi
USER_NAME="${SUDO_USER:-}"
if [ -z "$USER_NAME" ] || [ "$USER_NAME" = root ]; then
    echo "Run it with sudo from your normal login, not as root, so that user can use Docker." >&2
    exit 1
fi
. /etc/os-release
if [ "${ID}" != ubuntu ] || [ "${VERSION_ID}" != "24.04" ]; then
    echo "Written for Ubuntu 24.04 LTS. This machine is: ${PRETTY_NAME}" >&2
    exit 1
fi
WITH_CF=0
[ "${1:-}" = "--with-cloudflared" ] && WITH_CF=1
export DEBIAN_FRONTEND=noninteractive

echo "== 1/6 system updates"
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl ufw unattended-upgrades

echo "== 2/6 automatic security updates, with a reboot at 20:00 server time when one is needed"
# Server time is UTC unless you changed it: 20:00 UTC is 03:00 in Bangkok. Docker starts at boot
# and the containers have restart: unless-stopped, so the site comes back by itself.
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
cat > /etc/apt/apt.conf.d/52cpe-reboot <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "20:00";
EOF

echo "== 3/6 2 GB swap file (1 GB of RAM is tight while building the images)"
if [ -z "$(swapon --show --noheadings)" ]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
else
    echo "swap already present, left alone"
fi

echo "== 4/6 firewall: deny all incoming except SSH (rate limited)"
# The cloud network rules (Azure NSG) are the main wall. This is a second one.
# Docker bypasses ufw for ports it publishes, so compose.yaml publishes only on 127.0.0.1.
ufw default deny incoming
ufw default allow outgoing
ufw limit 22/tcp
ufw --force enable

echo "== 5/6 Docker Engine from Docker's apt repository"
# Official instructions: docs.docker.com/engine/install/ubuntu (apt repository method).
apt-get remove -y $(dpkg --get-selections docker.io docker-compose docker-compose-v2 docker-doc docker-buildx podman-docker containerd runc 2>/dev/null | cut -f1) || true
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker.service containerd.service
# The docker group is root-equivalent (Docker's own warning). Fine for the one admin of this VM.
usermod -aG docker "$USER_NAME"

if [ "$WITH_CF" = 1 ]; then
    echo "== 6/6 cloudflared package (Cloudflare's apt repository, Ubuntu 24.04 noble)"
    mkdir -p --mode=0755 /usr/share/keyrings
    curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
    echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared noble main' > /etc/apt/sources.list.d/cloudflared.list
    apt-get update -y
    apt-get install -y cloudflared
else
    echo "== 6/6 cloudflared skipped (add --with-cloudflared to install it)"
fi

echo
echo "== checks"
docker --version
docker compose version
systemctl is-enabled docker.service
ufw status | head -5
swapon --show
if sshd -T 2>/dev/null | grep -qi '^passwordauthentication yes'; then
    echo "WARNING: SSH still accepts passwords. Turn it off: set 'PasswordAuthentication no' in /etc/ssh/sshd_config.d/ and run: sudo systemctl reload ssh. Test a second login before you close this one."
else
    echo "SSH password login: off (keys only)"
fi
echo
echo "Done. Log out and log in again so '$USER_NAME' can run docker without sudo, then check:  docker run hello-world"
