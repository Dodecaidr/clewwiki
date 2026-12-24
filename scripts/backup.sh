#!/usr/bin/env bash
# Backs up a clewwiki that runs with docker compose: the database, then the
# attached files, in that order (docs/deploy.md, "Backups", says why).
#
#   scripts/backup.sh <directory of docker-compose.yml> <directory for backups>
#
# KEEP_DAYS   delete this script's backups older than that many days; 14 when
#             not set, 0 to keep them all.
#
# A backup appears under its final name only once it has been read back. When a
# step fails the script stops with an error and deletes nothing.
set -euo pipefail
umask 077

if [ $# -ne 2 ]; then
  echo "Usage: $0 <directory of docker-compose.yml> <directory for backups>" >&2
  exit 2
fi
keep_days="${KEEP_DAYS:-14}"
case "$keep_days" in
  '' | *[!0-9]*) echo "KEEP_DAYS must be a number of days" >&2; exit 2 ;;
esac

mkdir -p "$2"
target="$(cd "$2" && pwd)"
cd "$1"
stamp="$(date +%Y-%m-%dT%H%M%S)"
dump="$target/clewwiki-$stamp.dump"
files="$target/clewwiki-$stamp.files.tar.gz"
trap 'rm -f "$dump.part" "$files.part"' EXIT

docker compose exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > "$dump.part"
# Reading the whole dump back, not only its table of contents.
docker compose exec -T postgres pg_restore --file=/dev/null < "$dump.part"

# No answer is an error: a container that is restarting is not an instance
# without files.
driver="$(docker compose exec -T web sh -c 'printf %s "${FILES_DRIVER:-off}"')" || {
  echo "The web container did not answer, so the files cannot be backed up. Nothing was kept or deleted." >&2
  exit 1
}
if [ "$driver" = local ]; then
  docker compose exec -T web sh -c 'mkdir -p /data/files/blobs && tar czf - -C /data/files blobs' > "$files.part"
  tar tzf "$files.part" > /dev/null
  mv "$files.part" "$files"
else
  echo "The files are not on this server (FILES_DRIVER=$driver); back up their store separately."
fi
mv "$dump.part" "$dump"

if [ "$keep_days" -gt 0 ]; then
  find "$target" -maxdepth 1 -type f \
    \( -name 'clewwiki-????-??-??T??????.dump' -o -name 'clewwiki-????-??-??T??????.files.tar.gz' \) \
    -mtime +"$keep_days" -print -delete
fi
echo "Backup finished: $dump"
echo "Not in it: .env. Keep a copy of that file elsewhere, above all of BETTER_AUTH_SECRET."
