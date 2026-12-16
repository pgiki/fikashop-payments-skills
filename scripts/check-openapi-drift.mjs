import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const allowlistPath = resolve(root, 'contracts/payments-allowlist.json');
const snapshotPath = resolve(root, 'contracts/openapi-payments.yaml');
const endpointsPath = resolve(root, 'contracts/ENDPOINTS.md');
const defaultSource = resolve(root, '../fikashop-api/openapi.yaml');
const sourcePath = process.env.FIKASHOP_OPENAPI
  ? resolve(process.env.FIKASHOP_OPENAPI)
  : defaultSource;
const writeMode = process.argv.includes('--write');

const allowlist = JSON.parse(await readFile(allowlistPath, 'utf8'));
const endpointsMarkdown = await readFile(endpointsPath, 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizePath(path) {
  return path
    .split('?')[0]
    .replace(/\{[^}]+\}/g, '{}')
    .replace(/\/+/g, '/');
}

function parseYaml(text, label) {
  try {
    return YAML.parse(text);
  } catch (error) {
    throw new Error(`Could not parse ${label}: ${error.message}`);
  }
}

function resolveRef(spec, ref) {
  if (!ref?.startsWith('#/')) return undefined;
  return ref.slice(2).split('/').reduce((value, rawPart) => {
    const part = rawPart.replace(/~1/g, '/').replace(/~0/g, '~');
    return value?.[part];
  }, spec);
}

function collectRefs(value, refs = []) {
  if (!value || typeof value !== 'object') return refs;
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, refs);
    return refs;
  }
  if (typeof value.$ref === 'string') refs.push(value.$ref);
  for (const child of Object.values(value)) collectRefs(child, refs);
  return refs;
}

function buildSubset(spec) {
  const paths = {};
  const selectedTags = new Set();
  for (const entry of allowlist.paths) {
    const sourcePathItem = spec.paths?.[entry.path];
    assert(sourcePathItem, `OpenAPI is missing allowlisted path ${entry.path}`);
    const pathItem = {};
    for (const [key, value] of Object.entries(sourcePathItem)) {
      if (key === 'parameters' || key === 'summary' || key === 'description') {
        pathItem[key] = value;
      }
    }
    for (const method of entry.methods) {
      const operation = sourcePathItem[method.toLowerCase()];
      assert(operation, `OpenAPI is missing ${method.toUpperCase()} ${entry.path}`);
      pathItem[method.toLowerCase()] = operation;
      for (const tag of operation.tags ?? []) selectedTags.add(tag);
    }
    paths[entry.path] = pathItem;
  }

  const output = {
    openapi: spec.openapi,
    info: spec.info,
    ...(spec.servers ? { servers: spec.servers } : {}),
    paths,
    components: {},
  };
  const groups = Object.keys(spec.components ?? {});
  const used = new Map(groups.map((group) => [group, new Set()]));
  const pending = [];

  function addRef(ref) {
    const match = ref.match(/^#\/components\/([^/]+)\/(.+)$/);
    if (!match) return;
    const [, group, rawName] = match;
    const name = rawName.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!used.has(group) || used.get(group).has(name)) return;
    used.get(group).add(name);
    pending.push([group, name]);
  }

  for (const ref of collectRefs(paths)) addRef(ref);
  for (const pathItem of Object.values(paths)) {
    for (const operation of Object.values(pathItem)) {
      if (!operation || typeof operation !== 'object' || Array.isArray(operation)) continue;
      for (const security of operation.security ?? []) {
        for (const scheme of Object.keys(security)) addRef(`#/components/securitySchemes/${scheme}`);
      }
    }
  }

  while (pending.length) {
    const [group, name] = pending.shift();
    const component = spec.components?.[group]?.[name];
    assert(component, `OpenAPI reference points to missing component ${group}.${name}`);
    for (const ref of collectRefs(component)) addRef(ref);
  }

  for (const [group, names] of used) {
    if (!names.size) continue;
    output.components[group] = {};
    for (const name of [...names].sort()) {
      output.components[group][name] = spec.components[group][name];
    }
  }
  if (selectedTags.size) {
    output.tags = (spec.tags ?? []).filter((tag) => selectedTags.has(tag.name));
  }
  return output;
}

function checkDocumentedEndpoints() {
  const documented = new Set();
  const row = /^\|\s*(GET|POST|PATCH|PUT|DELETE)\s*\|\s*`([^`]+)`/gm;
  for (const match of endpointsMarkdown.matchAll(row)) {
    documented.add(`${match[1]} ${normalizePath(match[2])}`);
  }
  const missing = [];
  for (const entry of allowlist.paths) {
    for (const method of entry.methods) {
      const signature = `${method.toUpperCase()} ${normalizePath(entry.path)}`;
      if (!documented.has(signature)) missing.push(signature);
    }
  }
  assert(
    missing.length === 0,
    `Allowlisted OpenAPI operations missing from contracts/ENDPOINTS.md:\n${missing.join('\n')}`,
  );
}

function checkScopeCoverage(spec, checkExclusions) {
  const allowed = new Set(
    allowlist.paths.flatMap((entry) =>
      entry.methods.map((method) => `${entry.path} ${method.toLowerCase()}`),
    ),
  );
  const excluded = new Set(
    (allowlist.excluded ?? []).flatMap((entry) =>
      entry.methods.map((method) => `${entry.path} ${method.toLowerCase()}`),
    ),
  );
  const overlap = [...allowed].filter((operation) => excluded.has(operation));
  assert(overlap.length === 0, `Operations cannot be both allowed and excluded:\n${overlap.join('\n')}`);

  const unknown = [];
  for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
    const inScope =
      path.startsWith('/subscriptions/api/subscriptions/') ||
      path.startsWith('/invoices/api/public/') ||
      path.startsWith('/payments/process/') ||
      path.startsWith('/payments/webhook/') ||
      path.startsWith('/shop/api/admin/partners/') ||
      path.startsWith('/shop/api/admin/webhooks/') ||
      path.startsWith('/shop/api/admin/subscription-plans') ||
      path.startsWith('/shop/api/admin/plan-costs') ||
      path.startsWith('/shop/api/admin/plan-features') ||
      path.startsWith('/shop/api/checkout/payment-methods/');
    if (!inScope) continue;
    for (const method of Object.keys(pathItem)) {
      if (!['get', 'post', 'patch', 'put', 'delete'].includes(method)) continue;
      const signature = `${path} ${method}`;
      if (!allowed.has(signature) && !excluded.has(signature)) unknown.push(signature);
    }
  }
  assert(
    unknown.length === 0,
    `New payments-area OpenAPI operations need an allowlist decision:\n${unknown.join('\n')}`,
  );

  if (checkExclusions) {
    const staleExclusions = [...excluded].filter((signature) => {
      const splitAt = signature.lastIndexOf(' ');
      const path = signature.slice(0, splitAt);
      const method = signature.slice(splitAt + 1);
      return !spec.paths?.[path]?.[method];
    });
    assert(
      staleExclusions.length === 0,
      `Excluded OpenAPI operations no longer exist; review and remove them:\n${staleExclusions.join('\n')}`,
    );
  }
}

function findOperationParameter(spec, path, method, wantedName) {
  const operation = spec.paths?.[path]?.[method.toLowerCase()];
  for (const parameter of operation?.parameters ?? []) {
    const resolved = parameter.$ref ? resolveRef(spec, parameter.$ref) : parameter;
    if (resolved?.in === 'header' && resolved.name?.toLowerCase() === wantedName.toLowerCase()) {
      return resolved;
    }
  }
  return undefined;
}

function findOperationQueryParameter(spec, path, method, wantedName) {
  const operation = spec.paths?.[path]?.[method.toLowerCase()];
  for (const parameter of operation?.parameters ?? []) {
    const resolved = parameter.$ref ? resolveRef(spec, parameter.$ref) : parameter;
    if (resolved?.in === 'query' && resolved.name?.toLowerCase() === wantedName.toLowerCase()) {
      return resolved;
    }
  }
  return undefined;
}

function checkSharedContract(spec) {
  const subscriptions = '/subscriptions/api/subscriptions/';
  assert(
    findOperationParameter(spec, `${subscriptions}balance/`, 'get', 'X-Partner-Id'),
    'Balance must document X-Partner-Id',
  );
  assert(
    findOperationParameter(spec, `${subscriptions}user-balance/`, 'get', 'X-Partner-Id'),
    'User balance must document X-Partner-Id',
  );
  for (const [path, method] of [
    [subscriptions, 'post'],
    [`${subscriptions}wallet-deposit/`, 'post'],
    [`${subscriptions}features/{feature_code}/bill/`, 'post'],
  ]) {
    assert(
      findOperationParameter(spec, path, method, 'Idempotency-Key'),
      `${method.toUpperCase()} ${path} must document Idempotency-Key`,
    );
  }
  for (const query of ['tags', 'point', 'includes']) {
    assert(
      findOperationQueryParameter(spec, `${subscriptions}plans/`, 'get', query),
      `Plans must document ?${query}=`,
    );
  }
  assert(
    findOperationQueryParameter(spec, `${subscriptions}balance/`, 'get', 'country'),
    'Balance must document ?country=',
  );
  assert(
    !spec.components?.securitySchemes?.oauth2,
    'Do not publish the placeholder OAuth2 client-credentials security scheme',
  );

  for (const entry of allowlist.paths) {
    if (!entry.path.startsWith('/subscriptions/api/subscriptions/')) continue;
    // The single-subscription retrieve route does not document X-Partner-Id in OpenAPI.
    if (entry.path === '/subscriptions/api/subscriptions/{id}/') continue;
    for (const method of entry.methods) {
      assert(
        findOperationParameter(spec, entry.path, method, 'X-Partner-Id'),
        `${method.toUpperCase()} ${entry.path} must document X-Partner-Id`,
      );
    }
  }
}

checkDocumentedEndpoints();
const useSource = existsSync(sourcePath);
const source = useSource
  ? parseYaml(await readFile(sourcePath, 'utf8'), sourcePath)
  : parseYaml(await readFile(snapshotPath, 'utf8'), snapshotPath);
checkScopeCoverage(source, useSource);
const subset = buildSubset(source);
checkSharedContract(subset);
const serialized = YAML.stringify(subset, { lineWidth: 0 });

if (writeMode) {
  assert(useSource, `Source OpenAPI not found at ${sourcePath}; set FIKASHOP_OPENAPI`);
  await writeFile(snapshotPath, serialized);
  console.log(`Updated ${snapshotPath} from ${sourcePath}`);
} else if (useSource) {
  const existing = await readFile(snapshotPath, 'utf8');
  assert(
    existing === serialized,
    `Payments OpenAPI snapshot is stale. Run: npm run sync:openapi (source: ${sourcePath})`,
  );
  console.log(`OpenAPI snapshot matches ${sourcePath}`);
} else {
  console.log('OpenAPI snapshot validated. Live API comparison skipped (no source spec checkout).');
}
