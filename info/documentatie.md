# Diensten

## Traefik

### algemeen doel

Traefik is een reverse proxy. Al het verkeer van het internet komt binnen op poort 80 en 443. Traefik kiest op basis van de hostnaam (bijvoorbeeld `tasks.devopsgurkan.online`) naar welke container het verkeer gaat en regelt de HTTPS-certificaten. Zijn routes leest hij uit labels op de Docker-containers.

### motivatie

Traefik kreeg ik aangereikt in de les over reverse proxies, en het past goed bij Docker: elke dienst beschrijft zijn eigen route met labels in zijn eigen `docker-compose.yml`. Er is dus geen centraal proxybestand dat ik bij elke nieuwe dienst moet aanpassen; een nieuwe dienst toevoegen is één blok labels. Caddy of Nginx Proxy Manager zijn ook goede keuzes, maar ik wilde de aanpak uit de les verder uitwerken, inclusief de middleware waarmee Authelia elk verzoek controleert.

### technische opmerkingen

- Enkel Traefik publiceert poorten (80 en 443). Poort 80 stuurt altijd door naar HTTPS; dat is ingesteld op het entrypoint, zodat het voor elke dienst geldt.
- `exposedbydefault=false`: een container is alleen bereikbaar als hij expliciet `traefik.enable=true` heeft. Er komt dus niets per ongeluk online.
- Traefik maakt het Docker-netwerk `proxy` aan. De andere stacks gebruiken het als extern netwerk, en Traefik kiest dat netwerk ook expliciet om naar de containers te praten.
- Het Docker-socket is read-only gemount (`:ro`). Dat beperkt de bestandsrechten, maar niet wat Traefik via de Docker-API kan doen. Een socket-proxy zou dat verder beperken; dat is een bekend verbeterpunt.
- In productie vraagt Traefik de certificaten zelf aan bij Let's Encrypt via een certificaatresolver en vernieuwt hij ze automatisch. De certificaatopslag staat buiten Git.
- Lokaal draait dezelfde stack met een zelfgemaakt wildcard-certificaat voor `*.docker.localhost`, geladen via de file provider. Het domein komt uit de variabele `BASE_DOMAIN` (standaard `docker.localhost`), zodat dezelfde bestanden lokaal en op de server werken.
- Het dashboard staat in productie achter Authelia. Lokaal is het beveiligd met basic auth; de hash daarvan staat in een `.env` en niet in Git.
- De image-versie is vastgepind.

## Authelia

### algemeen doel

Authelia is een loginportaal met single sign-on en tweestapsverificatie. Traefik vraagt bij elk verzoek via een forward-auth-middleware aan Authelia of de gebruiker is ingelogd. Zo niet, dan wordt de bezoeker naar de loginpagina gestuurd.

### motivatie

Alles in mijn setup staat op een publiek adres, dus ik wil dat niemand erbij kan zonder login. Ik wil ook niet bij elke dienst een apart account en wachtwoord. Met Authelia log ik één keer in, met mijn wachtwoord en een code uit een authenticator-app, en werken daarna alle diensten. Authelia is lichter dan Authentik of Keycloak en zijn configuratie is één YAML-bestand, wat goed in Git past.

### technische opmerkingen

- De middleware `authelia@docker` wordt als label op elke beveiligde dienst gezet. Authelia zelf draait op `auth.<domein>`.
- De sessiecookie geldt voor het hele basisdomein. Daardoor volstaat één login voor alle diensten (SSO).
- De toegangsregels staan standaard op `deny`. Enkel een expliciete regel voor `*.<domein>` laat verkeer toe, met het beleid `two_factor` (wachtwoord plus TOTP). Alleen de beoordelaar heeft een uitzondering (zie hieronder).
- De configuratie bevat geen domeinnaam: Authelia leest `BASE_DOMAIN` uit zijn omgeving via zijn template-functie (`X_AUTHELIA_CONFIG_FILTERS=template`). Zo is dezelfde config geschikt voor lokaal en productie.
- Geheimen (JWT-secret, sessiesleutel, encryptiesleutel voor de opslag) staan in een `.env`. Het gebruikersbestand met de argon2id-wachtwoordhash staat niet in Git; de repo bevat enkel een voorbeeldbestand.
- Ik heb geen mailserver. Authelia schrijft zijn berichten daarom naar een bestand op de server (`/data/notification.txt`). De eenmalige code om een authenticator-app te koppelen haal ik daar op. Een wachtwoord herstellen per mail kan dus niet; dat is een bewuste afweging voor een systeem met één gebruiker.
- Voor de beoordeling bestaat er een aparte gebruiker `docent`. Voor die gebruiker staat het beleid op `one_factor` (enkel wachtwoord), omdat een beoordelaar de code uit `notification.txt` niet kan ophalen. Een eerdere regel weigert die gebruiker op het Traefik-dashboard. Mijn eigen account blijft op `two_factor`. De gebruiker zit ook in de groep `admins`, zodat de beoordelaar in het voorspellingsspel wedstrijden kan toevoegen; die groep geeft geen extra toegang tot de andere diensten, want de toegangsregels zijn niet groepsgebonden.
- Authelia geeft geen reservecodes. Raak ik mijn telefoon kwijt, dan reset ik de 2FA handmatig op de server.
- Authelia stuurt de gebruikersnaam en groepen door als headers (`Remote-User`, `Remote-Groups`). Het voorspellingsspel gebruikt die als login.
- De sessies en de TOTP-registratie staan in een SQLite-bestand in een volume (`authelia-data`), dat in de backup zit.
- De configuratie komt via `git pull` op de server. De map `authelia/config` was eigendom van root geworden, omdat de container er als root in schrijft, waardoor een pull mislukte met `Permission denied`. Na een `chown` naar de gebruiker `deploy` werkte het weer. Een `sudo git pull` is geen oplossing: dan worden ook bestanden in `.git` eigendom van root.
- Vaultwarden staat bewust buiten Authelia (zie daar).
- De image-versie is vastgepind.

## Infopagina

### algemeen doel

Deze pagina. Een statische pagina die de setup uitlegt, geserveerd door nginx.

### motivatie

De documentatie is een onderdeel van de opdracht, en voor een statische pagina volstaat nginx: er is geen applicatie of database nodig. Ik schrijf de tekst in Markdown, zodat ze leesbaar blijft in Git, en zet ze om naar HTML.

### technische opmerkingen

- De bron is `info/documentatie.md`. Het script `info/build.js` rendert die met de bibliotheek `marked` naar `info/html/index.html`. Het diagram staat in `info/diagram.svg` en wordt daarbij ingevoegd.
- Het gegenereerde HTML-bestand staat ook in Git. De server hoeft dus niets te bouwen: na een `git pull` serveert nginx meteen de nieuwe versie.
- De map `info/html` is read-only in de container gemount. Een wijziging aan de pagina vraagt dus geen nieuwe image.
- De standaardconfiguratie van nginx volstaat voor statische bestanden. De image-versie is vastgepind.
- De pagina staat achter Authelia, net als de andere diensten.

## Vaultwarden

### algemeen doel

Vaultwarden is een lichte, zelf te hosten server die compatibel is met Bitwarden. Je gebruikt de gewone Bitwarden-apps en browserextensies om wachtwoorden op te slaan en automatisch in te vullen.

### motivatie

Ik ben vergeetachtig. Met een wachtwoordmanager kan ik voor elke dienst een lang, uniek wachtwoord gebruiken zonder ze te moeten onthouden. Door Vaultwarden zelf te hosten blijft die kluis op mijn eigen server staan. Vaultwarden is veel lichter dan de officiële Bitwarden-server, en ik kan er de gewone Bitwarden-clients voor gebruiken.

### technische opmerkingen

- **Bewust buiten Authelia.** De browserextensie en de mobiele app praten rechtstreeks met de server en kunnen niet langs een loginpagina van Authelia. Vaultwarden gebruikt daarom zijn eigen login met een hoofdwachtwoord en zijn eigen tweestapsverificatie (TOTP).
- De kluis wordt aan de clientzijde versleuteld. De server bewaart enkel versleutelde gegevens, en de backup versleutelt die nog eens.
- De omgevingsvariabele `DOMAIN` staat op de publieke URL (`https://vault.<domein>`). Dat verwacht Vaultwarden voor links en clients, en de webkluis werkt enkel over HTTPS.
- Of nieuwe accounts zich mogen registreren is instelbaar via `SIGNUPS_ALLOWED`, zodat ik registratie kan sluiten zodra mijn account bestaat.
- Alle gegevens staan in één volume (`/data`, SQLite), dat in de backup zit.
- De image-versie is vastgepind.

## Vikunja

### algemeen doel

Vikunja is een takenbeheerder met projecten, lijsten, deadlines en een kanbanweergave.

### motivatie

In mijn opleiding krijg ik veel opdrachten met deadlines, en ik wil die op één plek bijhouden. Vikunja is open source, lichter dan een volledig platform zoals Nextcloud en doet precies wat ik ervoor nodig heb.

### technische opmerkingen

- Vikunja gebruikt SQLite in een volume. Dat vraagt geen aparte databasecontainer en past bij een dienst voor één gebruiker.
- De container draait niet als root. Een korte init-container (`busybox`) zet bij het opstarten de juiste rechten op de volumes (`chown 1000:1000`), zodat Vikunja als gebruiker 1000 kan schrijven. De hoofdcontainer start pas als die klaar is (`service_completed_successfully`).
- Het JWT-secret staat in een `.env`. De publieke URL wordt afgeleid van `BASE_DOMAIN`.
- Registratie is net als bij Vaultwarden instelbaar via een omgevingsvariabele, zodat ik ze kan sluiten zodra mijn account bestaat.
- De dienst zit achter Authelia. De volumes zitten in de backup.
- De image-versie is vastgepind.

## Uptime Kuma

### algemeen doel

Uptime Kuma controleert op regelmatige tijdstippen of diensten bereikbaar zijn en toont dat in een dashboard met geschiedenis.

### motivatie

Ik wil in één oogopslag zien of mijn diensten draaien, en het merken als er iets uitvalt, voordat een vriend het me vertelt. Kuma heeft een webinterface, vraagt bijna geen configuratie en is licht genoeg voor een kleine server.

### technische opmerkingen

- Kuma zit op het netwerk `proxy` en controleert de containers via hun interne naam, bijvoorbeeld `http://info:80`. Dat test of elke container draait en antwoordt, los van DNS en certificaten. Voor Traefik zelf gebruik ik een TCP-controle op poort 443.
- Een controle op een publiek adres test de volledige route: DNS, Traefik en het certificaat.
- De monitors staan in het datavolume van Kuma, niet in Git. Ze zijn dus niet reproduceerbaar uit de repository, maar ze zitten wel in de backup. Dat is een bekende beperking.
- Het dashboard zit achter Authelia. De image-versie is vastgepind.

## Voorspellingsspel

### algemeen doel

Een zelf geschreven webapp (Node.js met Express en PostgreSQL) waarin spelers de uitslag van Premier League-wedstrijden voorspellen. Een exacte uitslag levert 3 punten op, de juiste winnaar of een gelijkspel 1 punt, en er is een klassement. Een admin voegt wedstrijden toe en vult de uitslagen in.

### motivatie

Ik ben een grote voetbalfan en kijk vaak naar de Premier League. Met vrienden voorspellen we al vaak voor de grap de uitslagen, en nu doen we dat in een app die ik zelf gebouwd heb. Het is ook mijn eigen applicatie met een database, zodat ik de hele keten kan bouwen en uitrollen.

### technische opmerkingen

- **Netwerken:** de app zit op `proxy` en `internal`, Postgres enkel op `internal`. Dat is een Docker-netwerk met `internal: true` en zonder gepubliceerde poorten. De database is dus geen publieke dienst.
- **Authenticatie:** de app heeft geen eigen accounts. Ze vertrouwt de headers `Remote-User`, `Remote-Name` en `Remote-Groups` van Authelia. Wie in de groep `admins` zit, is admin. Nieuwe spelers voeg ik toe in het gebruikersbestand van Authelia.
- **Aandachtspunt:** die headers zijn alleen betrouwbaar zolang de app enkel via Traefik en Authelia bereikbaar is. Een andere container op het netwerk `proxy` zou ze kunnen vervalsen.
- **Regels op de server:** voorspellen na de aftrap wordt aan de serverkant geweigerd, niet alleen in de interface. Scores worden gevalideerd en alle queries zijn geparametriseerd. In de pagina komt alle tekst via `textContent` binnen, zodat namen geen code kunnen injecteren.
- De punten worden in SQL berekend. Het schema wordt bij het opstarten aangemaakt (`CREATE TABLE IF NOT EXISTS`).
- De Dockerfile gebruikt `node:22-alpine`, installeert enkel de productie-dependencies met `npm ci` en draait als gebruiker `node`.
- Postgres 16 heeft een healthcheck en de app start pas als de database klaar is. Het wachtwoord staat in een `.env`.
- GitHub Actions bouwt bij elke push naar `main` de image en zet hem in het GitHub Container Registry. De server haalt die op in plaats van zelf te bouwen.
- Een `pg_dump` van de database zit in de nachtelijke backup.

# Deployment

## Overzicht

Alles draait als Docker Compose-stack op één Hetzner Cloud-VPS in Helsinki, die ik zelf beheer (besturingssysteem, Docker, gebruikers en backups). Het domein `devopsgurkan.online` heb ik bij Namecheap gekocht. DNS-records laten de subdomeinen naar het IP-adres van de server wijzen. Van alle containers publiceert enkel Traefik poorten (80 en 443); elke andere dienst is alleen via Traefik te bereiken en de database zelfs enkel via een intern netwerk. Op de server log ik in met een SSH-sleutel, via een gewone gebruiker `deploy` in plaats van root.

[[diagram]]

## Opbouw van de repository

Alles staat in één Git-repository, met een eigen map en `docker-compose.yml` per dienst:

```
traefik/       reverse proxy, certificaten en dashboard
authelia/      SSO en configuratie
info/          deze documentatie (bron, buildscript en gegenereerde HTML)
uptime-kuma/   statuspagina
vaultwarden/   wachtwoordmanager
vikunja/       taken
predictor/     voorspellingsspel (Node.js) en Postgres
backup/        Restic-backup, lokaal en extern
.github/       GitHub Actions-workflow
stack.sh       alle diensten in de juiste volgorde starten of stoppen
```

Secrets staan in `.env`-bestanden die niet in Git komen. Per map staat een `.env.example` met de benodigde variabelen. Het domein staat in één variabele, `BASE_DOMAIN`, in een `.env` in de root. Image-versies zijn vastgepind, en geen enkele database publiceert een poort.

## Zelf uitrollen

1. **Server:** een Ubuntu-VPS met SSH-sleutel, een gebruiker `deploy` met toegang tot Docker, en Docker Engine met de compose-plugin.
2. **DNS:** bij de registrar de subdomeinen (`info`, `auth`, `status`, `tasks`, `vault`, `predictor`, `dashboard`) naar het IP-adres van de server laten wijzen.
3. **Code:** de repository op de server klonen.
4. **Configuratie:** in de root een `.env` met `BASE_DOMAIN=<domein>` maken. In `traefik/`, `authelia/`, `vikunja/`, `predictor/` en `backup/` een `.env` maken op basis van de `.env.example`. Geheimen genereer je met `openssl rand -hex 32`.
5. **Gebruiker voor Authelia:** een argon2id-hash maken met `docker run --rm authelia/authelia:4.39.4 authelia crypto hash generate argon2 --password '...'` en die in `authelia/config/users.yml` zetten (zie het voorbeeldbestand). De uitvoer begint met `Digest: `; dat deel laat je weg.
6. **Starten:** `./stack.sh up`. De volgorde is vast: eerst Traefik (maakt het netwerk `proxy`), dan Authelia (levert de middleware), daarna de overige diensten.
7. **2FA koppelen:** inloggen op een dienst, in Authelia een authenticator-app registreren en de bevestigingscode ophalen met `docker exec authelia-authelia-1 cat /data/notification.txt`.
8. **Backups:** de cronjob uit het hoofdstuk Backups installeren.
9. **CI/CD:** de secrets en variabele uit het hoofdstuk CI/CD in GitHub zetten.

## CI/CD

Een GitHub Actions-workflow (`.github/workflows/deploy.yml`) start bij elke push naar `main`.

- **build:** bouwt de image van het voorspellingsspel en zet hem in het GitHub Container Registry, getagd met `latest` en de commit-hash.
- **deploy:** logt in op de server via SSH en voert `git pull --ff-only`, `./stack.sh pull` en `./stack.sh up` uit. Deze job draait enkel als de variabele `DEPLOY_ENABLED` op `true` staat.

De pipeline gebruikt een eigen SSH-sleutel (aparte van mijn persoonlijke) die enkel voor deze deploy dient. In GitHub staan vier secrets: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` en `VPS_KNOWN_HOSTS`. De host key van de server zit vast in `VPS_KNOWN_HOSTS`, zodat de pipeline nooit blind een onbekende server vertrouwt. Een `concurrency`-regel zorgt dat er nooit twee deployments tegelijk lopen.

Het sleutelpaar en de waarde voor `VPS_KNOWN_HOSTS` maak ik zo. Het sleutelpaar heeft geen wachtwoordzin, want GitHub Actions kan er geen intikken; daarom geldt de sleutel enkel voor deze ene gebruiker op deze ene server.

```
ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/gha_deploy -N ""
# inhoud van gha_deploy.pub toevoegen aan ~/.ssh/authorized_keys van de gebruiker deploy op de server
# inhoud van gha_deploy (privésleutel) wordt het secret VPS_SSH_KEY
ssh-keyscan -t ed25519 <ip-van-de-server>    # uitvoer wordt het secret VPS_KNOWN_HOSTS
```

Een push naar `main` is dus de enige handeling die nodig is om een wijziging live te zetten, of dat nu een configuratiebestand, deze documentatie of het voorspellingsspel is.

## Backups

Een Restic-container maakt elke nacht een versleutelde snapshot van drie dingen: een `pg_dump` van de database, de volumes van de diensten (Vaultwarden, Vikunja, Uptime Kuma en Authelia) en de repository-map met alle `.env`-bestanden. Die bevat de geheimen die niet in Git staan; zonder die kopie kan ik de server niet opnieuw opbouwen.

- **Twee kopieën:** één lokaal op de server en één extern bij Backblaze B2, een andere aanbieder dan de server zelf. De sleutel voor Backblaze heeft alleen toegang tot die ene bucket.
- **Opbouw:** beide kopieën zijn twee services in dezelfde `docker-compose.yml` met hetzelfde script; enkel de bestemming verschilt. De externe service zit ook op het netwerk `proxy`, omdat het interne databasenetwerk bewust geen internettoegang heeft.
- **Planning:** een cronjob op de server draait elke nacht om 03:00 (UTC) beide backups en schrijft het resultaat naar `~/backup.log`.
- **Bewaartermijn:** 7 dagelijkse, 4 wekelijkse en 6 maandelijkse snapshots. Na elke run controleert `restic check` de repository.
- **Wachtwoord:** het Restic-wachtwoord staat in `backup/.env` op de server en is ook bewaard buiten de server. Zonder dat wachtwoord is geen enkele backup te lezen.
- **Restore getest:** op 29 november 2026 herstelde ik een snapshot naar een lege map en laadde ik de `pg_dump` in een lege, tijdelijke Postgres-container. Daarin stonden dezelfde rijen als in de originele database.
- **Beperking:** SQLite-bestanden (Vaultwarden, Vikunja, Kuma) worden gekopieerd terwijl de dienst draait. Dat gaat meestal goed, maar is niet gegarandeerd consistent.

Een backup handmatig starten kan met `docker compose run --rm backup` (lokaal) of `docker compose run --rm backup-offsite` (extern), in de map `backup`.

De externe kopie vraagt een Backblaze-bucket (privé) en een applicatiesleutel met alleen toegang tot die bucket. In `backup/.env` komen dan `OFFSITE_REPOSITORY=b2:<bucketnaam>:restic`, `B2_ACCOUNT_ID` en `B2_ACCOUNT_KEY`. De cronjob installeer ik met:

```
( crontab -l 2>/dev/null | grep -v "devopsProject/backup"; echo '0 3 * * * cd /home/deploy/devopsProject/backup && { echo "== $(date -u)"; docker compose run --rm -T backup && docker compose run --rm -T backup-offsite; } >> /home/deploy/backup.log 2>&1' ) | crontab -
```

## Bereikbaarheid en beveiliging

De server is publiek bereikbaar via HTTPS op `devopsgurkan.online`, met Let's Encrypt-certificaten die Traefik automatisch aanvraagt en vernieuwt. Alles staat achter Authelia met wachtwoord en TOTP, behalve Vaultwarden, dat zijn eigen login en 2FA gebruikt. Enkel Traefik publiceert poorten, databases zitten op een intern netwerk, secrets staan buiten Git en de image-versies zijn vastgepind.
