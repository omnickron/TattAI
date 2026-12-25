# Weitere NEEDL-Instanz auf demselben Server

Jede Instanz ist ein eigenes NEEDL mit eigener Adresse, eigener Datenbank, eigenen Dateien und
eigenen Zugängen. Die Studios sehen nichts voneinander. Der Code ist für alle gleich: Ein Merge
nach `main` aktualisiert alle Instanzen auf dem Server (`deploy/update.sh`).

- Haupt-Instanz: `/opt/needl/.env` (wie bisher, Daten unverändert)
- Weitere Instanzen: `/opt/needl-instances/<name>/.env`
- Ein gemeinsames Caddy verteilt nach Adresse und holt die HTTPS-Zertifikate.

## Einmalig nach dem Update auf diese Version

Die erste Aktualisierung baut das gemeinsame Caddy auf. Das alte Update-Skript kann das noch
nicht: Falls GitHub nach dem Merge „Server aktualisieren“ rot zeigt, einmal von Hand starten
(die App läuft in der Zwischenzeit unverändert weiter):

```bash
cd /opt/needl && bash deploy/update.sh
```

## Neue Instanz anlegen (Beispiel `me.needl-booker.de`)

### 1. Arbeitsspeicher prüfen

```bash
free -h
docker stats --no-stream
```

Eine Instanz braucht im Betrieb grob 0,6–1 GB. Bei 4 GB Arbeitsspeicher mit 2 GB Swap passen zwei
Instanzen. Ist „available“ schon unter 1,5 GB, lieber den Server vergrößern.

### 2. Adresse auf den Server zeigen lassen

Beim Domain-Anbieter einen **A-Eintrag** anlegen: `me` → IP des Servers (dieselbe wie bei `app`).

### 3. Google-Login (ohne Workspace, mit eigenem Google-Konto)

Ein „internes“ Google-Login gibt es nur mit Google Workspace. Für ein normales Google-Konto:

1. <https://console.cloud.google.com> → neues Projekt, z. B. „NEEDL me“
2. **APIs & Dienste → OAuth-Zustimmungsbildschirm**: Nutzertyp **Extern**, App-Name „NEEDL“,
   eigene E-Mail. Danach **App veröffentlichen** (Status „In Produktion“). Im Status „Test“
   laufen die Kalender-Verbindungen nach 7 Tagen ab.
3. **APIs & Dienste → Bibliothek**: „Google Calendar API“ aktivieren.
4. **APIs & Dienste → Anmeldedaten → OAuth-Client-ID** → Webanwendung, autorisierte
   Weiterleitungs-URIs:
   - `https://me.needl-booker.de/api/auth/callback/google`
   - `https://me.needl-booker.de/api/google/callback`
5. Client-ID und Clientschlüssel bereithalten (nur ins Skript tippen, nirgends sonst).

Beim Verbinden des Kalenders zeigt Google „Diese App wurde nicht überprüft“. Für dich selbst ist
das in Ordnung: **Erweitert → Weiter zu NEEDL**. Eine Prüfung durch Google braucht es erst, wenn
viele fremde Konten die App nutzen.

### 4. Instanz anlegen und starten

```bash
cd /opt/needl
bash deploy/new-instance.sh me
```

Das Skript fragt Adresse (`me.needl-booker.de`), Admin, Betreiber und die Google-Daten ab, legt
die `.env` mit neuen Geheimnissen an und startet alle Instanzen. Nach 1–2 Minuten ist
`https://me.needl-booker.de` erreichbar.

### 5. In der App

Anmelden, dann **Betreiber → Zugänge** (Meta, WhatsApp, TeamUp) und **Einstellungen**.

Bot und Push-Benachrichtigungen brauchen Schlüssel in der `.env` der Instanz
(`nano /opt/needl-instances/me/.env`): `ANTHROPIC_API_KEY` (darf derselbe sein wie bei der
Haupt-Instanz) sowie `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT` (eigene Schlüssel:
`docker compose -p needl-me -f deploy/docker-compose.prod.yml --env-file /opt/needl-instances/me/.env run --rm --no-deps worker npm run push:keys`).
Danach `bash deploy/update.sh`.

## Sicherung

`deploy/backup.sh` sichert jetzt alle Instanzen (Datenbank und Dateien) nach
`/var/backups/needl/`. Der bestehende Cron-Eintrag bleibt gleich.
