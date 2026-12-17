#!/usr/bin/env node
// Step 4: turn pr.json + hunks.json + review-map.json into one self-contained index.html.
//
//   node build.ts <out-dir> [--repo-dir .] [--lang id|en] [--theme light|dark] [--title text]
//                           [--label text] [--serve] [--port 4178] [--open]
//
// The page works from file:// with no server. --serve is there for people who prefer a
// localhost URL; it serves that one file and nothing else.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { die, parseArgs, readJson, sh, validateReviewMap, type HunksFile, type PrMeta } from "./lib.ts";

const args = parseArgs(process.argv.slice(2), ["serve", "open"]);
if (!args._[0]) die("Usage: node build.ts <out-dir> [--repo-dir .] [--lang id|en] [--theme light|dark] [--title text] [--label text] [--serve] [--port 4178] [--open]");

const dir = resolve(args._[0]);
const repoDir = resolve(String(args.flags["repo-dir"] ?? "."));
const lang = args.flags.lang === "en" ? "en" : "id";
const theme = args.flags.theme === "light" || args.flags.theme === "dark" ? args.flags.theme : "";
for (const name of ["pr.json", "hunks.json", "review-map.json"]) {
  if (!existsSync(join(dir, name))) die(`Missing ${join(dir, name)}.`);
}

const pr = readJson<PrMeta>(join(dir, "pr.json"));
const hunksFile = readJson<HunksFile>(join(dir, "hunks.json"));
const checked = validateReviewMap(readJson<unknown>(join(dir, "review-map.json")), hunksFile, pr);
if (!checked.map) {
  for (const message of checked.errors) console.error(`ERROR  ${message}`);
  die("review-map.json has errors. Run validate.ts, fix them, then build again.");
}
const map = checked.map;

// Reused code has no diff, so embed the existing definition for the reviewer to glance at.
const MAX_SNIPPET = 80;
const readAtHead = (path: string): string | null => {
  try {
    return sh("git", ["show", `${pr.headSha}:${path}`], repoDir);
  } catch {
    const full = resolve(repoDir, path);
    if (!full.startsWith(repoDir + sep) || !existsSync(full)) return null;
    try {
      return readFileSync(full, "utf8");
    } catch {
      return null;
    }
  }
};
const snippets: Record<string, Record<number, { start: number; lines: string[]; more: number }>> = {};
let missing = 0;
for (const node of Object.values(map.nodes)) {
  if (node.change !== "reused") continue;
  node.refs.forEach((ref, index) => {
    if (!ref.lines) return;
    const text = readAtHead(ref.path);
    if (text === null) {
      missing++;
      return;
    }
    const all = text.split("\n");
    const [start, end] = ref.lines;
    const wanted = all.slice(start - 1, end);
    (snippets[node.id] ??= {})[index] = {
      start,
      lines: wanted.slice(0, MAX_SNIPPET),
      more: Math.max(0, wanted.length - MAX_SNIPPET),
    };
  });
}

const files: Record<string, { status: string; anchor: string; additions: number; deletions: number; oldPath?: string }> = {};
const hunks: Record<string, unknown> = {};
for (const file of hunksFile.files) {
  files[file.path] = { status: file.status, anchor: file.anchor, additions: file.additions, deletions: file.deletions, oldPath: file.oldPath };
  for (const hunk of file.hunks) hunks[hunk.id] = { path: file.path, ...hunk };
}

const data = {
  lang,
  label: typeof args.flags.label === "string" ? args.flags.label : null,
  generatedAt: new Date().toISOString(),
  pr,
  map: { roots: map.roots, nodes: map.nodes, unmapped: map.unmapped },
  files,
  hunks,
  snippets,
};

const DESCRIPTIONS = {
  id: "Peta review pull request: pohon fitur dari level tinggi turun ke kode. Pilih satu bagian di peta untuk membaca ringkasan, poin fokus review, dan diff-nya, lalu tandai yang sudah direview. Warna halaman menunjukkan mana yang baru, diubah, dihapus, atau kode lama yang dipakai ulang. Peta berupa daftar isi bernomor di kiri, kode di kanan. Nama lain: PR review map, walkthrough PR, guided code review.",
  en: "Pull request review map: a feature tree that goes from high level down to the code. Pick a part on the map to read its summary, what to focus on and its diff, then mark it reviewed. The page colour shows what is new, modified, removed, or existing code that is reused. The map is a numbered table of contents on the left, the code is on the right. Also known as a PR walkthrough or guided code review.",
};
const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// "<" would let "</script>" inside a diff close the data block; U+2028/9 break older parsers.
const LINE_SEPARATORS = new RegExp("[" + String.fromCharCode(0x2028, 0x2029) + "]", "g");
const json = JSON.stringify(data)
  .replace(/</g, "\\u003c")
  .replace(LINE_SEPARATORS, (ch) => "\\u" + ch.charCodeAt(0).toString(16));

const templatePath = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "viewer.html");
const title = typeof args.flags.title === "string" ? args.flags.title : `${lang === "id" ? "Peta review" : "Review map"} ${pr.number !== null ? `PR #${pr.number}` : pr.headRef}`;
const html = readFileSync(templatePath, "utf8")
  .replace("__PRM_LANG__", () => lang)
  .replace("__PRM_THEME__", () => theme)
  .replace("__PRM_TITLE__", () => escapeHtml(title))
  .replace("__PRM_DESC__", () => escapeHtml(DESCRIPTIONS[lang]))
  .replace("/*__PRM_DATA__*/null", () => json);

const outPath = join(dir, "index.html");
writeFileSync(outPath, html);
const fileUrl = pathToFileURL(outPath).href;
console.log(`Built ${outPath} (${Math.round(html.length / 1024)} KB)`);
if (missing > 0) console.log(`Note: ${missing} reused ref(s) could not be read at ${pr.headSha.slice(0, 10)}; pass --repo-dir or run "git fetch" for that commit to embed their code.`);
if (map.unmapped.length > 0) console.log(`Note: ${map.unmapped.length} unmapped hunk(s) are listed at the end of the map.`);

const open = (target: string): void => {
  const [cmd, argv] =
    process.platform === "darwin" ? ["open", [target]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", target]] : ["xdg-open", [target]];
  spawn(cmd as string, argv as string[], { stdio: "ignore", detached: true }).on("error", () => console.log(`Could not open a browser. Open ${target} yourself.`)).unref();
};

if (args.flags.serve) {
  const port = Number(args.flags.port ?? 4178);
  createServer((request, response) => {
    if (request.url === "/" || request.url === "/index.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      response.end(readFileSync(outPath));
    } else {
      response.writeHead(404).end("Not found");
    }
  }).listen(port, "127.0.0.1", () => {
    const url = `http://localhost:${port}/`;
    console.log(`Serving ${url}  (Ctrl+C to stop)`);
    if (args.flags.open) open(url);
  });
} else {
  console.log(`Open: ${fileUrl}`);
  if (args.flags.open) open(outPath);
}
