#!/usr/bin/env node
// Step 3: check review-map.json against the diff and rewrite it in normalised form.
//
//   node validate.ts <out-dir> [--check]
//
// On success the file is rewritten with: version, pr, wildcard hunk ids expanded, "change"
// derived from the diff, duplicate owners turned into xrefs, and "unmapped" filled in.
// With --check nothing is written. Exit code 1 means there are errors to fix.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { die, parseArgs, readJson, validateReviewMap, writeJson, type HunksFile, type PrMeta } from "./lib.ts";

const args = parseArgs(process.argv.slice(2), ["check"]);
if (!args._[0]) die("Usage: node validate.ts <out-dir> [--check]");
const dir = resolve(args._[0]);
const mapPath = join(dir, "review-map.json");
for (const name of ["pr.json", "hunks.json", "review-map.json"]) {
  if (!existsSync(join(dir, name))) die(`Missing ${join(dir, name)}. Run collect.ts first, then write review-map.json.`);
}

let raw: unknown;
try {
  raw = readJson<unknown>(mapPath);
} catch (cause) {
  die(`review-map.json is not valid JSON: ${(cause as Error).message}`);
}

const result = validateReviewMap(raw, readJson<HunksFile>(join(dir, "hunks.json")), readJson<PrMeta>(join(dir, "pr.json")));
for (const message of result.errors) console.log(`ERROR  ${message}`);
for (const message of result.fixes) console.log(`FIXED  ${message}`);
for (const message of result.warnings) console.log(`WARN   ${message}`);

if (!result.map || !result.stats) {
  console.log(`\n${result.errors.length} error(s). Nothing was written; fix review-map.json and run again.`);
  process.exit(1);
}

const s = result.stats;
if (!args.flags.check) writeJson(mapPath, result.map);
console.log(
  `\nOK  ${s.nodes} nodes (new ${s.byChange.new}, modified ${s.byChange.modified}, reused ${s.byChange.reused}, removed ${s.byChange.removed}); ` +
    `${s.hunksMapped}/${s.hunksTotal} hunks mapped, ${s.hunksTotal - s.hunksMapped} unmapped.`,
);
if (!args.flags.check) console.log(`Normalised file written: ${mapPath}\nNext: node build.ts ${dir}`);
