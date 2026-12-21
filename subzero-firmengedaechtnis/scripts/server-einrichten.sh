#!/usr/bin/env bash
# SUB ZERO Firmengedächtnis – Einrichtung auf einem frischen Linux-Server (Ubuntu 22.04/24.04, z. B. IONOS VPS)
#
# Aufruf (als root, im entpackten Projektordner):
#   bash scripts/server-einrichten.sh                         -> Adresse automatisch: <IP>.sslip.io (sofort HTTPS, ohne DNS)
#   bash scripts/server-einrichten.sh wissen.subzero-kaelte.de -> eigene Adresse (DNS-A-Eintrag muss auf den Server zeigen)
#
# Das Skript kann gefahrlos mehrfach laufen (z. B. nach einem Update oder um die Adresse zu ändern).
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "Bitte als root ausführen (sudo bash scripts/server-einrichten.sh)"; exit 1; fi
cd "$(dirname "$0")/.."
# Falls die Dateien mit Windows-Zeilenenden angekommen sind (CRLF), bereinigen
if grep -q $'\r' Caddyfile .env.example 2>/dev/null; then sed -i 's/\r$//' Caddyfile .env.example; fi
ORDNER="$(pwd)"

echo "==> 1/6 Pakete installieren (Docker, Firewall)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ufw curl openssl >/dev/null
if docker compose version >/dev/null 2>&1; then
  echo "    Docker ist bereits installiert – wird weiterverwendet"
else
  apt-get install -y -qq docker.io docker-compose-v2 >/dev/null
fi
systemctl enable --now docker >/dev/null

echo "==> 2/6 Adresse bestimmen"
IP="$(curl -4 -fsS --max-time 10 https://api.ipify.org || hostname -I | awk '{print $1}')"
DOMAIN="${1:-${IP//./-}.sslip.io}"
echo "    Server-IP: $IP"
echo "    Adresse:   https://$DOMAIN"

echo "==> 3/6 Einstellungen (.env)"
[ -f .env ] || cp .env.example .env
setze() { # setze NAME WERT – ersetzt oder ergänzt eine Zeile in .env
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi
}
setze DOMAIN "$DOMAIN"
setze APP_URL "https://$DOMAIN"
setze COOKIE_SECURE 1
grep -q "^API_SCHLUESSEL=." .env || setze API_SCHLUESSEL "$(openssl rand -hex 24)"
chmod 600 .env

echo "==> 4/6 Datenordner"
mkdir -p data
chown -R 1000:1000 data   # der Container läuft als Benutzer "node" (1000)

echo "==> 5/6 Firewall (nur SSH, HTTP, HTTPS)"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo "==> 6/6 Firmengedächtnis bauen und starten (dauert beim ersten Mal 2–3 Minuten)"
docker compose up -d --build

echo -n "    Warte auf Start "
GESTARTET=0
for i in $(seq 1 60); do
  if docker compose exec -T app wget -qO- http://127.0.0.1:3000/api/status >/dev/null 2>&1; then echo " ok"; GESTARTET=1; break; fi
  echo -n "."; sleep 2
done
if [ "$GESTARTET" -ne 1 ]; then
  echo " FEHLER: Das Firmengedächtnis antwortet nicht. Letzte Meldungen:"
  docker compose logs --tail 40 app
  exit 1
fi

# Tägliche Sicherung zusätzlich als Archiv außerhalb des Containers (03:30 Uhr, 30 Tage)
cat > /etc/cron.d/firmengedaechtnis <<EOF
30 3 * * * root tar czf /root/sicherung-firmengedaechtnis-\$(date +\%F).tgz -C "$ORDNER" data .env && find /root -name 'sicherung-firmengedaechtnis-*.tgz' -mtime +30 -delete
EOF

echo
echo "=================================================================="
echo " Fertig. Firmengedächtnis:  https://$DOMAIN"
echo " (Das HTTPS-Zertifikat kommt beim ersten Aufruf, ggf. 1 Minute warten.)"
echo
if [ -f data/ERSTZUGANG.txt ]; then cat data/ERSTZUGANG.txt; fi
echo
echo " Schlüssel für n8n/Taifun-Schnittstelle (Header X-Api-Schluessel):"
echo "   steht in $ORDNER/.env unter API_SCHLUESSEL"
echo "=================================================================="
