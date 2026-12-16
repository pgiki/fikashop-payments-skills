#!/usr/bin/env node
// Validate relative markdown links and in-page anchors across the pack.
// Usage: node scripts/check-links.mjs [root]

import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const root = path.resolve(process.argv[2] ?? ".");
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "out"]);

async function walk(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".github") continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else out.push(full);
  }
  return out;
}

// GitHub-style heading slug: lowercase, strip punctuation, spaces -> hyphens.
export function slugify(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/[ \t]/g, "-");
}

function stripFences(markdown) {
  return markdown.replace(/```[\s\S]*?```/g, "").replace(/~~~[\s\S]*?~~~/g, "");
}

export function headingsOf(markdown) {
  const seen = new Map();
  const slugs = new Set();
  for (const line of stripFences(markdown).split(/\r?\n/)) {
    const match = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const base = slugify(match[2]);
    if (!base) continue;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    slugs.add(count === 0 ? base : `${base}-${count}`);
  }
  return slugs;
}

function extractTargets(markdown) {
  const targets = [];
  const body = stripFences(markdown).replace(/`[^`\n]*`/g, "");
  for (const match of body.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    targets.push(match[1]);
  }
  for (const match of body.matchAll(/^\s{0,3}\[[^\]]+\]:\s*(\S+)/gm)) {
    targets.push(match[1]);
  }
  return targets;
}

const files = (await walk(root)).filter((file) => file.endsWith(".md"));
const headingCache = new Map();
const problems = [];

async function headingsFor(file) {
  if (!headingCache.has(file)) {
    headingCache.set(file, headingsOf(await readFile(file, "utf8")));
  }
  return headingCache.get(file);
}

for (const file of files) {
  const markdown = await readFile(file, "utf8");
  for (const raw of extractTargets(markdown)) {
    if (/^(https?:|mailto:|tel:|data:)/i.test(raw)) continue;
    if (raw.startsWith("//")) continue;
    const [targetPath, fragment] = raw.split("#");
    const rel = path.relative(root, file);

    if (targetPath === "") {
      if (fragment && !(await headingsFor(file)).has(decodeURIComponent(fragment))) {
        problems.push(`${rel}: missing anchor #${fragment}`);
      }
      continue;
    }

    const resolved = path.resolve(path.dirname(file), decodeURI(targetPath));
    if (!existsSync(resolved)) {
      problems.push(`${rel}: missing file ${targetPath}`);
      continue;
    }

    if (fragment && resolved.endsWith(".md")) {
      const slugs = await headingsFor(resolved);
      if (!slugs.has(decodeURIComponent(fragment))) {
        problems.push(`${rel}: missing anchor ${targetPath}#${fragment}`);
      }
    }
  }
}

if (problems.length) {
  console.error(`Broken links/anchors (${problems.length}):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Links OK (${files.length} markdown files).`);
