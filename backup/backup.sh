#!/bin/sh
set -eu

# Repository aanmaken bij de eerste keer
restic cat config > /dev/null 2>&1 || restic init

# Consistente dump van de database van het voorspellingsspel
mkdir -p /tmp/dumps
PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -Fc -f /tmp/dumps/predictor.dump

# Snapshot: dump, volumes en de repo (met .env-bestanden en certificaten)
restic backup --host devops /tmp/dumps /data /repo \
  --exclude /repo/.git \
  --exclude /repo/backup/local-repo \
  --exclude /repo/backup/restore-test \
  --exclude node_modules \
  --tag nightly

# Oude snapshots opruimen en de repository controleren
restic forget --group-by tags,paths --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
restic check
