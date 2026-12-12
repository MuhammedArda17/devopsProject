# Self-hosted infra

DevOps-project (AP Hogeschool): een self-hosted omgeving met reverse proxy,
SSO, een eigen applicatie en meerdere diensten, volledig als code.

## Diensten

Het domein komt uit `BASE_DOMAIN`: lokaal `docker.localhost`, in productie `devopsgurkan.online`.

| Dienst | Subdomein | Doel | Authenticatie |
|---|---|---|---|
| Traefik | dashboard | Reverse proxy en TLS | Authelia (lokaal: basic auth) |
| Authelia | auth | Login (SSO, 2FA) voor alle diensten | n.v.t. |
| Infopagina (nginx) | info | Uitleg over de setup | Authelia |
| Uptime Kuma | status | Status van de diensten | Authelia |
| Voorspellingsspel (eigen app) | predictor | Premier League-spel met vrienden | Authelia |
| Vikunja | tasks | Taken en deadlines voor school | Authelia |
| Vaultwarden | vault | Wachtwoordmanager | Eigen login en 2FA (zie hieronder) |

## Structuur

Elke dienst heeft een eigen map met een eigen `docker-compose.yml`.
Alle publieke diensten hangen aan het Docker-netwerk `proxy`. De database van
het voorspellingsspel zit enkel op een intern netwerk en is niet publiek.

    traefik/        reverse proxy, certificaten, dashboard
    authelia/       SSO (forward-auth middleware)
    info/           statische infopagina
    uptime-kuma/    statuspagina
    vaultwarden/    wachtwoordmanager
    vikunja/        taken
    predictor/      eigen app (Node.js) + Postgres
    backup/         Restic-backups (lokaal en Backblaze B2)
    .github/        CI/CD-pipeline (build en deploy)
    stack.sh        alles in de juiste volgorde starten of stoppen

## Opstarten (lokaal)

1. Certificaat, wachtwoordhash en `.env` in `traefik/` aanmaken
   (zie `traefik/.env.example`).
2. `.env` aanmaken in `authelia/`, `vikunja/` en `predictor/`
   op basis van de `.env.example` in dezelfde map.
3. Gebruiker voor Authelia aanmaken in `authelia/config/users.yml`
   (zie `users.yml.example`, wachtwoord als argon2-hash).
4. Alles starten: `./stack.sh up`

## Productie

De stack draait op één Hetzner-VPS (Ubuntu, gebruiker `deploy`) onder `devopsgurkan.online`.
Traefik vraagt de certificaten zelf aan bij Let's Encrypt. Enkel poort 80 en 443 zijn open.

1. DNS: de subdomeinen uit de tabel wijzen naar het IP van de server.
2. Repo klonen op de server en in de root een `.env` met `BASE_DOMAIN=devopsgurkan.online` maken.
3. Per dienst een `.env` maken op basis van `.env.example` (geheimen met `openssl rand -hex 32`).
4. `./stack.sh up` start alles in de juiste volgorde.
5. Authelia-2FA koppelen: de bevestigingscode staat in `/data/notification.txt` van de Authelia-container.

De volledige uitleg staat op de infopagina (`info/documentatie.md`, gerenderd naar `info/html/index.html`
via `cd info && npm run build`).

## CI/CD

`.github/workflows/deploy.yml` start bij een push naar `main`:

- **build:** bouwt de image van het voorspellingsspel en zet hem in GHCR.
- **deploy:** logt via SSH in op de server en voert `git pull --ff-only`, `./stack.sh pull` en `./stack.sh up` uit.
  Draait enkel als de GitHub-variabele `DEPLOY_ENABLED` op `true` staat.

Secrets in GitHub: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS` (aparte deploy-sleutel, niet mijn persoonlijke).

## Hygiëne

- Secrets staan in `.env`-bestanden die niet in Git komen; `.env.example` toont wat er in moet.
- Image-versies zijn vastgepind.
- Databases zitten op een intern netwerk zonder gepubliceerde poorten.
- Enkel Traefik publiceert poorten (80 en 443).

## Beslissingen

- **Vaultwarden staat buiten Authelia.** De browserextensie en mobiele app praten
  rechtstreeks met de server en kunnen niet langs een loginpagina van Authelia.
  Vaultwarden gebruikt daarom zijn eigen login.

## Backups

Restic maakt een versleutelde snapshot van de database-dump, de volumes en de repo
(inclusief `.env`-bestanden), op twee plaatsen: lokaal op de server (`backup`) en bij Backblaze B2 (`backup-offsite`).
Een cronjob draait beide elke nacht om 03:00 UTC en logt naar `~/backup.log`. Bewaartermijn: 7 dagelijks, 4 wekelijks, 6 maandelijks.

Handmatig starten: `cd backup && docker compose run --rm -T backup && docker compose run --rm -T backup-offsite`.
Snapshots bekijken: `docker compose run --rm -T --entrypoint restic backup snapshots` (of `backup-offsite`).

Restore testen:

    cd backup
    MSYS_NO_PATHCONV=1 docker compose run --rm -v "$PWD/restore-test:/restore" \
      --entrypoint restic backup restore latest --target /restore
    MSYS_NO_PATHCONV=1 docker compose run --rm -v "$PWD/restore-test:/restore" \
      --entrypoint pg_restore backup -l /restore/tmp/dumps/predictor.dump

Het Restic-wachtwoord (`backup/.env`) staat in de wachtwoordmanager en niet in Git.

### Database herstellen (getest)

    docker run -d --name pg-restore-test -e POSTGRES_USER=predictor \
      -e POSTGRES_DB=predictor -e POSTGRES_PASSWORD=test postgres:16-alpine
    docker cp backup/restore-test/tmp/dumps/predictor.dump pg-restore-test:/tmp/predictor.dump
    docker exec pg-restore-test pg_restore -U predictor -d predictor /tmp/predictor.dump
    docker exec pg-restore-test psql -U predictor -d predictor -c "SELECT * FROM matches;"
    docker rm -f pg-restore-test

Voor een echte herstelactie gebruik je de gewone Postgres-container van `predictor/` in plaats van een tijdelijke.
