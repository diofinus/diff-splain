#!/usr/bin/env node
// Step 1: gather a pull request (or a local branch) into pr.json, diff.patch and hunks.json.
//
//   node collect.ts <pr-number|pr-url> [--repo owner/name] [--repo-dir .] [--out dir]
//   node collect.ts --local <base-ref>  [--repo-dir .] [--out dir]
//   node collect.ts --patch <file> [--meta pr.json] [--out dir]      (offline / tests)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { die, parseArgs, parseDiff, readJson, sh, writeJson, type HunksFile, type PrMeta } from "./lib.ts";

const USAGE = `Usage:
  node collect.ts <pr-number|pr-url> [--repo owner/name] [--repo-dir .] [--out dir]
  node collect.ts --local <base-ref> [--repo-dir .] [--out dir]
  node collect.ts --patch <file> [--meta pr.json] [--out dir]
Options:
  --max-hunk-lines <n>   keep at most n lines per hunk (default 400)`;

const args = parseArgs(process.argv.slice(2));
const repoDir = resolve(String(args.flags["repo-dir"] ?? "."));
const maxHunkLines = Number(args.flags["max-hunk-lines"] ?? 400);

const tryRun = (cmd: string, argv: string[], hint: string): string => {
  try {
    return sh(cmd, argv, repoDir);
  } catch (cause) {
    const detail = (cause as { stderr?: string }).stderr?.trim() || (cause as Error).message;
    return die(`${cmd} ${argv.slice(0, 3).join(" ")} failed: ${detail}\n${hint}`);
  }
};

let pr: PrMeta;
let patch: string;
let body = "";
let slug: string;

if (typeof args.flags.patch === "string") {
  patch = readFileSync(resolve(args.flags.patch), "utf8");
  pr =
    typeof args.flags.meta === "string"
      ? readJson<PrMeta>(resolve(args.flags.meta))
      : { number: null, title: basename(args.flags.patch), url: null, repoUrl: null, headSha: "unknown", baseRef: "base", headRef: "head" };
  slug = pr.number !== null ? `pr-${pr.number}` : "patch";
} else if (typeof args.flags.local === "string") {
  const base = args.flags.local;
  const hint = "Run inside a git checkout, and make sure the base ref exists (git fetch).";
  const mergeBase = tryRun("git", ["merge-base", base, "HEAD"], hint).trim();
  patch = tryRun("git", ["diff", "--no-color", "--no-ext-diff", "-M", mergeBase, "HEAD"], hint);
  const headRef = tryRun("git", ["rev-parse", "--abbrev-ref", "HEAD"], hint).trim();
  pr = {
    number: null,
    title: tryRun("git", ["log", "-1", "--format=%s"], hint).trim() || headRef,
    url: null,
    repoUrl: null,
    headSha: tryRun("git", ["rev-parse", "HEAD"], hint).trim(),
    baseRef: base,
    headRef,
  };
  slug = headRef.replace(/[^A-Za-z0-9._-]+/g, "-");
} else if (args._[0]) {
  const selector = args._[0];
  const repoFlag = typeof args.flags.repo === "string" ? ["--repo", args.flags.repo] : [];
  const hint = "PR mode needs the GitHub CLI, signed in: gh auth status. Without it, use --local <base-ref>.";
  const fields = "number,title,url,body,headRefOid,headRefName,baseRefName,author";
  const view = JSON.parse(tryRun("gh", ["pr", "view", selector, "--json", fields, ...repoFlag], hint));
  patch = tryRun("gh", ["pr", "diff", selector, ...repoFlag], hint);
  body = typeof view.body === "string" ? view.body : "";
  pr = {
    number: view.number,
    title: view.title,
    url: view.url,
    repoUrl: String(view.url).replace(/\/pull\/\d+.*$/, ""),
    headSha: view.headRefOid,
    baseRef: view.baseRefName,
    headRef: view.headRefName,
    author: view.author?.login,
  };
  slug = `pr-${view.number}`;
} else {
  die(USAGE);
}

const outDir = resolve(typeof args.flags.out === "string" ? args.flags.out : join(repoDir, ".diff-splain", slug));
mkdirSync(outDir, { recursive: true });
// Keep the working folder out of git status without touching the user's .gitignore.
if (basename(dirname(outDir)) === ".diff-splain") {
  const ignore = join(dirname(outDir), ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
}

const hunks: HunksFile = { files: parseDiff(patch, maxHunkLines) };
writeJson(join(outDir, "pr.json"), pr);
writeJson(join(outDir, "hunks.json"), hunks);
writeFileSync(join(outDir, "diff.patch"), patch);
if (body) writeFileSync(join(outDir, "pr-body.md"), body);

const letter = { added: "A", modified: "M", deleted: "D", renamed: "R" } as const;
let total = 0;
console.log(`${pr.number !== null ? `PR #${pr.number}` : "Local diff"}: ${pr.title}`);
console.log(`${pr.headRef} -> ${pr.baseRef}  head ${pr.headSha.slice(0, 10)}\n`);
for (const file of hunks.files) {
  console.log(`${letter[file.status]} ${file.path}  (+${file.additions} -${file.deletions})${file.oldPath ? `  was ${file.oldPath}` : ""}`);
  for (const hunk of file.hunks) {
    total++;
    console.log(`    ${hunk.id}  ${hunk.header.slice(0, 90)}${hunk.truncated ? `  [${hunk.truncated} lines not kept]` : ""}`);
  }
}
console.log(`\n${hunks.files.length} files, ${total} hunks. Every hunk id above needs exactly one owner node.`);
console.log(`Output: ${outDir}`);
console.log(`Next: write ${join(outDir, "review-map.json")}, then run validate.ts on that folder.`);
