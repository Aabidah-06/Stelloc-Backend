#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE is required}"

if (( ${#BACKUP_ENCRYPTION_PASSPHRASE} < 32 )); then
  echo "BACKUP_ENCRYPTION_PASSPHRASE must contain at least 32 characters" >&2
  exit 1
fi

backup_directory="${BACKUP_DIRECTORY:-./backups}"
mkdir -p "$backup_directory"
temporary_directory="$(mktemp -d)"
trap 'rm -rf "$temporary_directory"' EXIT

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump_file="$temporary_directory/stelloc-$timestamp.dump"
encrypted_file="$backup_directory/stelloc-$timestamp.dump.gpg"
manifest_file="$encrypted_file.manifest.json"

pg_dump --format=custom --no-owner --no-acl --file="$dump_file" "$DATABASE_URL"
gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 \
  --symmetric --cipher-algo AES256 --output "$encrypted_file" "$dump_file" \
  3<<<"$BACKUP_ENCRYPTION_PASSPHRASE"

checksum="$(sha256sum "$encrypted_file" | awk '{print $1}')"
bytes="$(wc -c < "$encrypted_file" | tr -d ' ')"
migration_count="$(psql "$DATABASE_URL" --no-psqlrc --tuples-only --no-align \
  --command="SELECT COUNT(*) FROM schema_migrations" 2>/dev/null || printf '0')"

printf '{\n  "createdAt": "%s",\n  "file": "%s",\n  "sha256": "%s",\n  "bytes": %s,\n  "schemaMigrationCount": %s,\n  "encryption": "GPG AES-256 symmetric"\n}\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(basename "$encrypted_file")" \
  "$checksum" "$bytes" "$migration_count" > "$manifest_file"

echo "Encrypted backup: $encrypted_file"
echo "Manifest: $manifest_file"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "backup_file=$encrypted_file" >> "$GITHUB_OUTPUT"
  echo "manifest_file=$manifest_file" >> "$GITHUB_OUTPUT"
fi
