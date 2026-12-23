#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const manifestPath = path.join(root, 'contracts/webhook-event-matrix.json');
const outPath = path.join(root, 'contracts/WEBHOOK-EVENTS.md');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const rows = manifest.events.map((e) => {
  const fixturePath = path.join(root, 'contracts', e.fixture);
  if (!fs.existsSync(fixturePath)) {
    throw new Error(`Missing fixture for ${e.type}: ${e.fixture}`);
  }
  const fields = (e.object_fields || []).map((f) => `\`${f}\``).join(', ');
  const status = e.status === 'fixture' ? 'fixture' : 'example-shape';
  return `| \`${e.type}\` | ${status} | [${path.basename(e.fixture)}](${e.fixture}) | ${fields} |`;
});

const md = `# Webhook event matrix

Generated from \`contracts/webhook-event-matrix.json\` by \`scripts/generate-webhook-matrix.mjs\`.

> ${manifest.note}
> Status \`fixture\` = dedicated fixture exists. \`example-shape\` = fields are documented but fixture is shared/representative; confirm against live payloads before strict typing.

| Event type | Coverage | Fixture | Key \`data.object\` fields |
|---|---|---|---|
${rows.join('\n')}

## Compatibility rules

- Treat unknown event types and unknown fields as additive.
- Dedupe by \`event.id\`.
- Verify \`Fikashop-Signature\` against raw request body bytes.
`;

fs.writeFileSync(outPath, md);
console.log(`wrote ${path.relative(root, outPath)} (${rows.length} events)`);
