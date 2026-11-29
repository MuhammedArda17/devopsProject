# Self-hosted infra

DevOps-project (AP Hogeschool): een self-hosted omgeving met reverse proxy,
SSO, een eigen applicatie en meerdere diensten, volledig als code.

## Diensten

| Dienst | Adres (lokaal) | Doel | Authenticatie |
|---|---|---|---|
| Traefik | dashboard.docker.localhost | Reverse proxy en TLS | Basic auth |
| Authelia | auth.docker.localhost | Login (SSO) voor alle diensten | n.v.t. |
| Infopagina (nginx) | info.docker.localhost | Uitleg over de setup | Authelia |
| Uptime Kuma | status.docker.localhost | Status van de diensten | Authelia |
| Voorspellingsspel (eigen app) | predictor.docker.localhost | Premier League-spel met vrienden | Authelia |
| Vikunja | tasks.docker.localhost | Taken en deadlines voor school | Authelia |
| Vaultwarden | vault.docker.localhost | Wachtwoordmanager | Eigen login (zie hieronder) |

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
    stack.sh        alles in de juiste volgorde starten of stoppen

## Opstarten (lokaal)

1. Certificaat, wachtwoordhash en `.env` in `traefik/` aanmaken
   (zie `traefik/.env.example`).
2. `.env` aanmaken in `authelia/`, `vikunja/` en `predictor/`
   op basis van de `.env.example` in dezelfde map.
3. Gebruiker voor Authelia aanmaken in `authelia/config/users.yml`
   (zie `users.yml.example`, wachtwoord als argon2-hash).
4. Alles starten: `./stack.sh up`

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
(inclusief `.env`-bestanden). Starten: `cd backup && docker compose run --rm backup`.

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
