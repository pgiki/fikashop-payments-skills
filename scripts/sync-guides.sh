#!/usr/bin/env bash
# Sync vendored canonical guides from fikashop-api.
# Usage:
#   ./scripts/sync-guides.sh
#   FIKASHOP_API_DOCS=/path/to/fikashop-api/docs ./scripts/sync-guides.sh
#   FIKASHOP_SKILL_DEST=/tmp/out ./scripts/sync-guides.sh   (used by check-guide-sync.sh)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEFAULT_SOURCE_DIR="$ROOT/../fikashop-api/docs"
SOURCE_DIR="${FIKASHOP_API_DOCS:-$DEFAULT_SOURCE_DIR}"
DEST_DIR="${FIKASHOP_SKILL_DEST:-$ROOT/docs}"

if [[ ! -d "$SOURCE_DIR" ]]; then
  echo "Source docs directory not found: $SOURCE_DIR" >&2
  echo "Set FIKASHOP_API_DOCS to fikashop-api/docs (sibling checkout)" >&2
  exit 1
fi

mkdir -p "$DEST_DIR"
for name in README-subscriptions-api-integration.md README-webhooks.md; do
  SOURCE="$SOURCE_DIR/$name"
  if [[ ! -f "$SOURCE" ]]; then
    echo "Source guide not found: $SOURCE" >&2
    exit 1
  fi

  API_ROOT="$(git -C "$(dirname "$SOURCE")/.." rev-parse --show-toplevel 2>/dev/null || true)"
  COMMIT="unknown"
  if [[ -n "$API_ROOT" ]]; then
    COMMIT="$(git -C "$API_ROOT" rev-parse HEAD 2>/dev/null || echo unknown)"
    SOURCE_REL="${SOURCE#"$API_ROOT"/}"
    if [[ -n "$(git -C "$API_ROOT" status --porcelain -- "$SOURCE_REL" 2>/dev/null)" ]]; then
      COMMIT="${COMMIT}+dirty"
    fi
  fi

  cp "$SOURCE" "$DEST_DIR/$name"

  python3 - "$DEST_DIR/$name" "$name" "$COMMIT" << 'PY'
import re
import sys
from pathlib import Path

path = Path(sys.argv[1])
name = sys.argv[2]
commit = sys.argv[3]
text = path.read_text()

# Monorepo links back into this skills pack -> skills-local paths (docs/ is one level below root)
text = text.replace("../../fikashop-payments-skills/contracts/", "../contracts/")
text = text.replace("`fikashop-payments-skills/contracts/", "`contracts/")
text = re.sub(
    r"\[`([^`]+)`\]\(\.\./\.\./fikashop-payments-skills/([^)]+)\)",
    r"[`\1`](../\2)",
    text,
)
text = re.sub(
    r"\[([^\]]+)\]\(\.\./\.\./fikashop-payments-skills/([^)]+)\)",
    r"[\1](../\2)",
    text,
)

# Sibling docs outside this pack -> plain code text, no link
text = re.sub(r"\[`([^`]+)`\]\(\.\./[^)]+\)", r"`\1`", text)

# Same-directory guide links that are not vendored -> plain text, no link
vendored = {"README-subscriptions-api-integration.md", "README-webhooks.md"}
def _unlink_unvendored(match):
    label, target = match.group(1), match.group(2)
    if target in vendored:
        return match.group(0)
    return label

text = re.sub(r"\[([^\]]+)\]\(([A-Za-z0-9_.-]+\.md)(#[^)]*)?\)", _unlink_unvendored, text)

# Block private monorepo GitHub URLs if they appear in source
text = re.sub(r"https://github\.com/fikachu/fikashop[^\s)>\"]*", "", text)
text = re.sub(r"https://github\.com/pgiki/fikashop(?!-payments-skills)[^\s)>\"]*", "", text)

header = (
    f"<!-- synced from fikashop-api/docs/{name} @ {commit} "
    f"— run scripts/sync-guides.sh to refresh -->\n\n"
)
if text.startswith("<!-- synced"):
    text = re.sub(r"^<!-- synced.*?-->\n\n", header, text, count=1)
else:
    text = header + text

path.write_text(text)

forbidden = [
    "github.com/fikachu/fikashop",
    "github.com/pgiki/fikashop ",
    "../../fikashop-payments-skills",
    "../../fikashop-api",
]
for needle in forbidden:
    if needle in path.read_text():
        print(f"Sync produced forbidden reference: {needle}", file=sys.stderr)
        sys.exit(1)

print(f"Synced {path} @ {commit}")
PY
done
