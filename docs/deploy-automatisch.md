# Automatisch aktualisieren nach jedem Merge

Nach jedem Merge in `main` prüft GitHub den Code (Typprüfung und alle Tests). Nur wenn alles grün
ist, verbindet sich GitHub mit dem Server und führt dort `deploy/update.sh` aus – dasselbe wie
`cd /opt/needl && bash deploy/update.sh` von Hand.

Der Schlüssel, den GitHub dafür bekommt, darf auf dem Server **nur dieses Update ausführen**:
keine Kommandozeile, keine Weiterleitungen. Selbst wenn er in falsche Hände geriete, könnte damit
niemand etwas anderes auf dem Server tun als das Update anstoßen.

## Einmalige Einrichtung (ca. 10 Minuten, am Computer)

### 1. Auf dem Server den Schlüssel erzeugen

Per SSH auf den Server, dann:

```bash
cd /opt/needl
bash deploy/update.sh                  # holt u. a. dieses Einrichtungsskript
bash deploy/setup-github-deploy.sh
```

Das Skript zeigt am Ende alle Werte an, die GitHub braucht (`DEPLOY_HOST`, `DEPLOY_USER`,
`DEPLOY_PORT`, `DEPLOY_KNOWN_HOSTS`, `DEPLOY_SSH_KEY`). Fenster offen lassen.

### 2. Werte in GitHub eintragen

GitHub → Repository **omnickron/TattAI** → **Settings** → **Secrets and variables** → **Actions**.

Reiter **Secrets** → jeweils **New repository secret**:

| Name | Wert |
|---|---|
| `DEPLOY_HOST` | IP-Adresse des Servers (aus dem Skript) |
| `DEPLOY_USER` | Benutzer (aus dem Skript, meist `root`) |
| `DEPLOY_PORT` | SSH-Port (aus dem Skript, meist `22`) |
| `DEPLOY_KNOWN_HOSTS` | alle Zeilen zwischen den Strichen |
| `DEPLOY_SSH_KEY` | der private Schlüssel, alle Zeilen inkl. `-----BEGIN …` und `-----END …` |

Reiter **Variables** → **New repository variable**: `DEPLOY_ENABLED` = `true`

Werte nur dort eintragen – nicht in Chats, E-Mails oder Notizen kopieren.

### 3. Privaten Schlüssel auf dem Server löschen

```bash
rm ~/.ssh/needl_github_deploy
```

GitHub hat dann die einzige Kopie. Der öffentliche Teil bleibt in `~/.ssh/authorized_keys`.

### 4. Testen

GitHub → **Actions** → **Test und Deploy** → **Run workflow** (Branch `main`). Nach ein paar
Minuten sind beide Schritte grün, und der Server ist aktuell.

## Im Alltag

- Nach jedem Merge läuft alles von selbst. Den Stand siehst du unter GitHub → **Actions**.
- Schlägt ein Test fehl, wird **nicht** aktualisiert. GitHub schickt dann eine E-Mail.
- Ein Update dauert ca. 3–6 Minuten (der Server baut die App neu).

## Ausschalten oder Zugang entziehen

- Vorübergehend aus: Variable `DEPLOY_ENABLED` auf `false` setzen. Dann wird nur noch getestet.
- Zugang ganz entziehen: auf dem Server in `~/.ssh/authorized_keys` die Zeile mit
  `needl-github-deploy` löschen und in GitHub das Secret `DEPLOY_SSH_KEY` entfernen.
