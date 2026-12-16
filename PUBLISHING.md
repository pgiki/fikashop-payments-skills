# Publishing packages

Production dependency management for `@fikashop/payment-gateway-client` and `fikashop_gateway`.

## TypeScript (`@fikashop/payment-gateway-client`)

```bash
cd packages/ts
npm run build
npm test
npm publish --access public   # after npm login + org setup
```

Before publishing:

1. Bump version in `packages/ts/package.json` (semver)
2. Ensure `dist/` matches `src/` (`npm test` enforces this in CI)
3. Add CHANGELOG entry for the release
4. Run `npm run check:contract-drift` and `npm run check:links` from the repo root, plus `pytest tests/python`

Consumers can also pin this repository by git URL/submodule and link `packages/ts` directly without an npm publish.

## Python (`fikashop_gateway`)

```bash
cd packages/python
python -m build
twine upload dist/*
```

Requires PyPI credentials and version bump in `pyproject.toml`.

## Per-customer delegation (not shipped)

The dashboard admin token (`FIKASHOP_ADMIN_ACCESS_TOKEN`) identifies the **business admin**, not arbitrary end-customers. Acting on a customer wallet without their OIDC session requires your backend holding/proxying the user's refresh token (host responsibility). There is no service-account/delegation API in this contract.

Do not use the admin token in mobile or web client bundles.
