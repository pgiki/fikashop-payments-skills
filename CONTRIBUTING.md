# Contributing

## TypeScript client (`packages/ts`)

1. Edit files under `packages/ts/src/`
2. Run `npm run build` in `packages/ts/` to regenerate `dist/`
3. Run `npm test` — CI fails if `dist/` does not match `src/`
4. Keep status sets in sync with [contracts/status-map.json](contracts/status-map.json)

## Python webhook handler (`packages/python`)

1. Edit files under `packages/python/fikashop_gateway/`
2. Keep `FIKASHOP_STATUS_MAP` in sync with [contracts/status-map.json](contracts/status-map.json)
3. Run `pytest tests/python`

## Contracts and docs

When fikashop-api payments/subscriptions behavior changes:

1. Update the source guides in the sibling API checkout (plain paths, not links — this pack must stay self-contained):
   - `fikashop-api/docs/README-subscriptions-api-integration.md`
   - `fikashop-api/docs/README-webhooks.md`
2. Run `scripts/sync-guides.sh` to refresh the vendored copies under `docs/`
3. Update distilled contracts if the fast path changed:
   - [contracts/REFERENCE.md](contracts/REFERENCE.md)
   - [contracts/SUBSCRIPTIONS.md](contracts/SUBSCRIPTIONS.md)
   - [contracts/ADMIN-SUBSCRIPTIONS.md](contracts/ADMIN-SUBSCRIPTIONS.md)
   - [contracts/PRODUCTION.md](contracts/PRODUCTION.md)
   - [contracts/ENDPOINTS.md](contracts/ENDPOINTS.md)
   - [contracts/GLOSSARY.md](contracts/GLOSSARY.md)
   - [contracts/payments-allowlist.json](contracts/payments-allowlist.json)
   - [contracts/status-map.json](contracts/status-map.json)
4. With the sibling API checkout available, run `npm run sync:openapi` to refresh the allowlisted OpenAPI snapshot.
5. Add or update fixtures in [contracts/fixtures/](contracts/fixtures/) — keep fixture tests green
6. Update [SKILL.md](SKILL.md) and [CHANGELOG.md](CHANGELOG.md)
7. Run `npm run check:contract-drift`, `npm test` (in `packages/ts/`), `pytest tests/python`, and `npm run check:links`.

## Link policy

This skill pack must not link to private monorepo repositories. Relative links must stay inside this repo; live API schemas are referenced as `{API_BASE}/docs/`. Run `npm run check:links` before publishing — it validates relative links/anchors and forbids private-repo URLs.

## Agent skill install (local development)

After changing `SKILL.md` or contracts, ensure symlinks point at this repo (not a stale clone). User-level paths shown; swap in `~/.cursor/skills/` for Cursor or `~/.agents/skills/` for Codex/Gemini CLI/OpenCode:

```bash
ln -sf "$(pwd)" ~/.claude/skills/fikashop-payments-skills
ln -sf "$(pwd)" .claude/skills/fikashop-payments-skills   # optional, per-project
```

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs TS build + dist check, TS tests, Python tests, the pinned payments OpenAPI contract check, the vendored-guide marker check, and documentation link checks on push/PR to `main`. For a live source comparison, run `npm run check:contract-drift` with `fikashop-api` checked out beside this repo or set `FIKASHOP_API_DOC` / `FIKASHOP_OPENAPI`.
