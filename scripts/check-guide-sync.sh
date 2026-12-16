#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE_DIR="${FIKASHOP_API_DOCS:-$ROOT/../fikashop-api/docs}"
fail=0

check_marker() {
  local name="$1"
  grep -q "^<!-- synced from fikashop-api/docs/$name @ " "$ROOT/docs/$name" || {
    echo "Vendored guide $name is missing its source marker." >&2
    fail=1
  }
}

if [[ ! -f "$SOURCE_DIR/README-subscriptions-api-integration.md" ]]; then
  echo "Skipped guide-source comparison: set FIKASHOP_API_DOCS or check out fikashop-api beside this repo."
  check_marker README-subscriptions-api-integration.md
  check_marker README-webhooks.md
  exit "$fail"
fi

TMPDIR_SYNC="$(mktemp -d "${TMPDIR:-/tmp}/fikashop-guide-sync.XXXXXX")"
trap 'rm -rf "$TMPDIR_SYNC"' EXIT
FIKASHOP_API_DOCS="$SOURCE_DIR" FIKASHOP_SKILL_DEST="$TMPDIR_SYNC" \
  "$ROOT/scripts/sync-guides.sh" >/dev/null

for name in README-subscriptions-api-integration.md README-webhooks.md; do
  if ! cmp -s "$TMPDIR_SYNC/$name" "$ROOT/docs/$name"; then
    diff -u "$ROOT/docs/$name" "$TMPDIR_SYNC/$name" || true
    echo "Vendored guide $name is stale; run scripts/sync-guides.sh from this repo." >&2
    fail=1
  else
    echo "Vendored guide $name matches $SOURCE_DIR/$name"
  fi
done

exit "$fail"
