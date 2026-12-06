#!/usr/bin/env bash
set -euo pipefail

: "${BACKUP_FILE:?BACKUP_FILE is required}"
: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"
: "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE is required}"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "BACKUP_FILE does not exist: $BACKUP_FILE" >&2
  exit 1
fi

existing_tables="$(psql "$RESTORE_DATABASE_URL" --no-psqlrc --tuples-only --no-align \
  --command="SELECT COUNT(*) FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')")"
if [[ "$existing_tables" != "0" ]]; then
  echo "Restore target is not clean; refusing to overwrite $existing_tables existing table(s)" >&2
  exit 1
fi

manifest_file="$BACKUP_FILE.manifest.json"
if [[ -f "$manifest_file" ]]; then
  expected_checksum="$(sed -n 's/.*"sha256": "\([a-f0-9]*\)".*/\1/p' "$manifest_file")"
  actual_checksum="$(sha256sum "$BACKUP_FILE" | awk '{print $1}')"
  if [[ -z "$expected_checksum" || "$expected_checksum" != "$actual_checksum" ]]; then
    echo "Encrypted backup checksum does not match its manifest" >&2
    exit 1
  fi
fi

temporary_directory="$(mktemp -d)"
trap 'rm -rf "$temporary_directory"' EXIT
dump_file="$temporary_directory/stelloc-restore.dump"

gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 \
  --decrypt --output "$dump_file" "$BACKUP_FILE" \
  3<<<"$BACKUP_ENCRYPTION_PASSPHRASE"
pg_restore --exit-on-error --no-owner --no-acl \
  --dbname="$RESTORE_DATABASE_URL" "$dump_file"

restored_tables="$(psql "$RESTORE_DATABASE_URL" --no-psqlrc --tuples-only --no-align \
  --command="SELECT COUNT(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public'")"
restored_migrations="$(psql "$RESTORE_DATABASE_URL" --no-psqlrc --tuples-only --no-align \
  --command="SELECT COUNT(*) FROM schema_migrations")"
echo "Restore verified: $restored_tables public tables, $restored_migrations migrations"
