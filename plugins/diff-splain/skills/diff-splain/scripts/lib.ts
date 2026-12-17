// Shared types, diff parser and validator for diff-splain.
// Erasable TypeScript only, so Node >= 22.18 runs these files directly (no build step).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

export const CHANGE_KINDS = ["new", "modified", "reused", "removed"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export const NODE_KINDS = [
  "feature", "page", "component", "hook", "store", "api",
  "util", "type", "style", "config", "test", "other",
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export interface CodeRef {
  path: string;
  /** 1-based inclusive range on the head side. For reused code: where it is defined. */
  lines?: [number, number];
  /** Hunks this node owns. Absent for reused code. */
  hunkIds?: string[];
}

export type ChildLink =
  | { type: "own"; id: string }
  | { type: "xref"; id: string; note?: string };

export interface ReviewNode {
  id: string;
  title: string;
  summary: string;
  /** What to focus on while reviewing this part, one point per string. Absent when there is none. */
  takeaways?: string[];
  kind: NodeKind;
  change: ChangeKind;
  refs: CodeRef[];
  /** Array order is reading order: high level first, details after. */
  children: ChildLink[];
}

export interface PrMeta {
  number: number | null;
  title: string;
  url: string | null;
  repoUrl: string | null;
  headSha: string;
  baseRef: string;
  headRef: string;
  author?: string;
}

export interface ReviewMap {
  version: 1;
  pr: PrMeta;
  roots: string[];
  nodes: Record<string, ReviewNode>;
  unmapped: string[];
}

export type FileStatus = "added" | "modified" | "deleted" | "renamed";

export interface Hunk {
  id: string;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  additions: number;
  deletions: number;
  lines: string[];
  /** Number of lines dropped because the hunk exceeded --max-hunk-lines. */
  truncated?: number;
  /** File-level change with no text hunk (binary, pure rename, mode change). */
  synthetic?: boolean;
}

export interface DiffFile {
  path: string;
  oldPath?: string;
  status: FileStatus;
  binary: boolean;
  /** sha256(path): GitHub's "Files changed" anchor is #diff-<anchor>. */
  anchor: string;
  additions: number;
  deletions: number;
  hunks: Hunk[];
}

export interface HunksFile {
  files: DiffFile[];
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export interface Args {
  _: string[];
  flags: Record<string, string | true>;
}

export function parseArgs(argv: string[], booleans: string[] = []): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      out._.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    if (eq > 2) {
      out.flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const name = arg.slice(2);
    const next = argv[i + 1];
    if (booleans.includes(name) || next === undefined || next.startsWith("--")) {
      out.flags[name] = true;
    } else {
      out.flags[name] = next;
      i++;
    }
  }
  return out;
}

export function sh(cmd: string, args: string[], cwd?: string): string {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
}

export function die(message: string): never {
  console.error(message);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Unified diff parser
// ---------------------------------------------------------------------------

const ESCAPES: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, "\\": 92 };

/** Git quotes paths with special characters: "a/caf\303\251.ts". */
function unquote(path: string): string {
  if (!(path.startsWith('"') && path.endsWith('"') && path.length >= 2)) return path;
  const inner = path.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== "\\") {
      for (const b of Buffer.from(ch, "utf8")) bytes.push(b);
      continue;
    }
    const next = inner[++i] ?? "";
    if (/[0-7]/.test(next)) {
      bytes.push(parseInt(inner.slice(i, i + 3), 8));
      i += 2;
    } else {
      bytes.push(ESCAPES[next] ?? next.charCodeAt(0));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

const cleanPath = (raw: string): string => unquote(raw.replace(/\t.*$/, "")).replace(/^[ab]\//, "");

function pathFromGitLine(rest: string): string {
  // "a/X b/X": both halves are equal for everything except renames and copies.
  const mid = (rest.length - 1) / 2;
  if (Number.isInteger(mid) && rest[mid] === " " && rest.slice(2, mid) === rest.slice(mid + 3)) {
    return rest.slice(mid + 3);
  }
  const quoted = rest.match(/ ("b\/.*")$/);
  if (quoted) return cleanPath(quoted[1]);
  const plain = rest.match(/ b\/(.*)$/);
  return plain ? plain[1] : rest;
}

export function parseDiff(patch: string, maxHunkLines = 400): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: Hunk | null = null;
  let oldLeft = 0;
  let newLeft = 0;

  const push = (line: string): void => {
    if (!hunk) return;
    if (hunk.lines.length < maxHunkLines) hunk.lines.push(line);
    else hunk.truncated = (hunk.truncated ?? 0) + 1;
  };

  for (const line of patch.split("\n")) {
    // Inside a hunk the counters decide, so a removed line that starts with "-- " is not
    // mistaken for a "--- a/file" header.
    if (hunk && (oldLeft > 0 || newLeft > 0)) {
      const mark = line[0];
      if (mark === "\\") {
        push(line);
        continue;
      }
      if (mark === "+") {
        newLeft--;
        hunk.additions++;
      } else if (mark === "-") {
        oldLeft--;
        hunk.deletions++;
      } else {
        oldLeft--;
        newLeft--;
      }
      push(line === "" ? " " : line);
      continue;
    }

    if (line.startsWith("diff --git ")) {
      file = {
        path: pathFromGitLine(line.slice("diff --git ".length)),
        status: "modified",
        binary: false,
        anchor: "",
        additions: 0,
        deletions: 0,
        hunks: [],
      };
      files.push(file);
      hunk = null;
      continue;
    }
    if (!file) continue;

    if (line.startsWith("\\") && hunk) push(line);
    else if (line.startsWith("new file mode")) file.status = "added";
    else if (line.startsWith("deleted file mode")) file.status = "deleted";
    else if (line.startsWith("rename from ")) {
      file.status = "renamed";
      file.oldPath = unquote(line.slice("rename from ".length));
    } else if (line.startsWith("rename to ")) file.path = unquote(line.slice("rename to ".length));
    else if (line.startsWith("copy to ")) {
      file.status = "added";
      file.path = unquote(line.slice("copy to ".length));
    } else if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) file.binary = true;
    else if (line.startsWith("--- ")) {
      const raw = line.slice(4);
      if (raw !== "/dev/null" && file.status === "deleted") file.path = cleanPath(raw);
    } else if (line.startsWith("+++ ")) {
      const raw = line.slice(4);
      if (raw !== "/dev/null") file.path = cleanPath(raw);
    } else {
      const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (!m) continue;
      hunk = {
        id: "",
        header: line,
        oldStart: Number(m[1]),
        oldLines: m[2] === undefined ? 1 : Number(m[2]),
        newStart: Number(m[3]),
        newLines: m[4] === undefined ? 1 : Number(m[4]),
        additions: 0,
        deletions: 0,
        lines: [],
      };
      oldLeft = hunk.oldLines;
      newLeft = hunk.newLines;
      file.hunks.push(hunk);
    }
  }

  for (const f of files) {
    f.anchor = createHash("sha256").update(f.path).digest("hex");
    if (f.hunks.length === 0) {
      // Keep file-level changes visible to the coverage check: they need an owner too.
      const what = f.binary ? "binary file" : f.status === "renamed" ? `renamed from ${f.oldPath}` : "mode change";
      f.hunks.push({
        id: "", header: `(${what})`, oldStart: 0, oldLines: 0, newStart: 0, newLines: 0,
        additions: 0, deletions: 0, lines: [], synthetic: true,
      });
      f.hunks[0].id = `${f.path}#0`;
    } else {
      f.hunks.forEach((h, i) => (h.id = `${f.path}#${i + 1}`));
    }
    f.additions = f.hunks.reduce((sum, h) => sum + h.additions, 0);
    f.deletions = f.hunks.reduce((sum, h) => sum + h.deletions, 0);
  }
  return files;
}

// ---------------------------------------------------------------------------
// Validation and normalisation of review-map.json
// ---------------------------------------------------------------------------

export interface ValidationStats {
  nodes: number;
  byChange: Record<ChangeKind, number>;
  hunksTotal: number;
  hunksMapped: number;
}

export interface ValidationResult {
  map: ReviewMap | null;
  errors: string[];
  warnings: string[];
  fixes: string[];
  stats: ValidationStats | null;
}

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isLineRange = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && x >= 1) && v[0] <= v[1];

export function validateReviewMap(raw: unknown, hunksFile: HunksFile, pr: PrMeta): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fixes: string[] = [];
  const failed = (): ValidationResult => ({ map: null, errors, warnings, fixes, stats: null });

  if (!isObj(raw) || !Array.isArray(raw.roots) || !isObj(raw.nodes)) {
    errors.push('review-map.json must be an object with "roots" (array of node ids) and "nodes" (object keyed by node id).');
    return failed();
  }

  const fileByPath = new Map(hunksFile.files.map((f) => [f.path, f]));
  const hunkById = new Map<string, { file: DiffFile; hunk: Hunk }>();
  for (const file of hunksFile.files) for (const hunk of file.hunks) hunkById.set(hunk.id, { file, hunk });

  // --- 1. Shape ------------------------------------------------------------
  const nodes: Record<string, ReviewNode> = {};
  const declared = new Map<string, ChangeKind | undefined>();

  for (const [key, value] of Object.entries(raw.nodes)) {
    const at = `node "${key}"`;
    if (!isObj(value)) {
      errors.push(`${at}: must be an object.`);
      continue;
    }
    if (!ID_RE.test(key)) errors.push(`${at}: id must be kebab-case (a-z, 0-9, hyphen).`);
    if (value.id !== undefined && value.id !== key) errors.push(`${at}: "id" must equal its key in "nodes".`);

    const title = typeof value.title === "string" ? value.title.trim() : "";
    if (!title) errors.push(`${at}: "title" is required.`);
    else if (title.length > 80) warnings.push(`${at}: title is ${title.length} characters; keep it under 80.`);

    const summary = typeof value.summary === "string" ? value.summary.trim() : "";
    if (!summary) warnings.push(`${at}: empty "summary"; say what this part does and why it exists.`);
    else if (summary.length > 400) warnings.push(`${at}: summary is ${summary.length} characters; keep it under 400.`);

    let takeaways: string[] = [];
    if (Array.isArray(value.takeaways) && value.takeaways.every((t) => typeof t === "string")) {
      takeaways = value.takeaways.map((t: string) => t.trim()).filter(Boolean);
    } else if (value.takeaways !== undefined) errors.push(`${at}: "takeaways" must be an array of strings.`);
    if (takeaways.length > 4) warnings.push(`${at}: ${takeaways.length} takeaways; keep the 4 that matter most.`);
    const longest = Math.max(0, ...takeaways.map((t) => t.length));
    if (longest > 140) warnings.push(`${at}: a takeaway is ${longest} characters; keep each under 140.`);

    let kind: NodeKind = "other";
    if (NODE_KINDS.includes(value.kind as NodeKind)) kind = value.kind as NodeKind;
    else errors.push(`${at}: "kind" must be one of ${NODE_KINDS.join(", ")}.`);

    let change: ChangeKind | undefined;
    if (CHANGE_KINDS.includes(value.change as ChangeKind)) change = value.change as ChangeKind;
    else if (value.change !== undefined) errors.push(`${at}: "change" must be one of ${CHANGE_KINDS.join(", ")}.`);
    declared.set(key, change);

    const refs: CodeRef[] = [];
    for (const r of Array.isArray(value.refs) ? value.refs : []) {
      if (!isObj(r) || typeof r.path !== "string" || !r.path) {
        errors.push(`${at}: every ref needs a "path".`);
        continue;
      }
      const ref: CodeRef = { path: r.path.replace(/^\.\//, "") };
      if (r.lines !== undefined) {
        if (isLineRange(r.lines)) ref.lines = [r.lines[0], r.lines[1]];
        else errors.push(`${at}: ref "${ref.path}" has invalid "lines"; use [start, end], 1-based and inclusive.`);
      }
      if (r.hunkIds !== undefined) {
        if (Array.isArray(r.hunkIds) && r.hunkIds.every((h) => typeof h === "string")) ref.hunkIds = r.hunkIds as string[];
        else errors.push(`${at}: ref "${ref.path}" has invalid "hunkIds"; use an array of hunk ids.`);
      }
      refs.push(ref);
    }

    const children: ChildLink[] = [];
    for (const c of Array.isArray(value.children) ? value.children : []) {
      // Shorthand: a bare string is an "own" link.
      const link = typeof c === "string" ? { type: "own", id: c } : c;
      if (!isObj(link) || typeof link.id !== "string") {
        errors.push(`${at}: every child needs an "id".`);
        continue;
      }
      if (link.type === "xref") {
        const note = typeof link.note === "string" && link.note.trim() ? link.note.trim() : undefined;
        children.push(note ? { type: "xref", id: link.id, note } : { type: "xref", id: link.id });
      } else if (link.type === "own" || link.type === undefined) {
        children.push({ type: "own", id: link.id });
      } else {
        errors.push(`${at}: child "${link.id}" has type ${JSON.stringify(link.type)}; use "own" or "xref".`);
      }
    }

    nodes[key] = { id: key, title, summary, ...(takeaways.length ? { takeaways } : {}), kind, change: change ?? "modified", refs, children };
  }

  const roots: string[] = [];
  for (const r of raw.roots) {
    if (typeof r !== "string" || !nodes[r]) errors.push(`roots: ${JSON.stringify(r)} is not a node id.`);
    else if (roots.includes(r)) fixes.push(`roots: duplicate "${r}" removed.`);
    else roots.push(r);
  }
  if (roots.length === 0) errors.push("roots: list at least one feature node.");

  for (const node of Object.values(nodes)) {
    node.children = node.children.filter((link, i, all) => {
      if (!nodes[link.id]) {
        errors.push(`node "${node.id}": child "${link.id}" does not exist in "nodes".`);
        return false;
      }
      if (all.findIndex((other) => other.id === link.id) !== i) {
        fixes.push(`node "${node.id}": duplicate child "${link.id}" removed.`);
        return false;
      }
      return true;
    });
  }

  // --- 2. Hunk ownership ---------------------------------------------------
  const owner = new Map<string, string>();
  for (const node of Object.values(nodes)) {
    for (const ref of node.refs) {
      if (!ref.hunkIds) continue;
      const expanded: string[] = [];
      for (const hid of ref.hunkIds) {
        if (hid.endsWith("#*")) {
          const file = fileByPath.get(hid.slice(0, -2));
          if (file) expanded.push(...file.hunks.map((h) => h.id));
          else errors.push(`node "${node.id}": "${hid}" names a file that is not in the diff.`);
          continue;
        }
        if (hunkById.has(hid)) {
          expanded.push(hid);
          continue;
        }
        const file = fileByPath.get(hid.replace(/#[^#]*$/, ""));
        errors.push(
          `node "${node.id}": unknown hunk "${hid}". ` +
            (file
              ? `Hunks in that file: ${file.hunks.map((h) => h.id).join(", ")}.`
              : 'That file is not in the diff; for unchanged code drop "hunkIds" and point "lines" at the definition.'),
        );
      }
      const unique = [...new Set(expanded)];
      for (const hid of unique) {
        if (hunkById.get(hid)!.file.path !== ref.path) {
          errors.push(`node "${node.id}": hunk "${hid}" does not belong to ref path "${ref.path}".`);
        }
        const previous = owner.get(hid);
        if (previous && previous !== node.id) {
          errors.push(`hunk "${hid}" is claimed by both "${previous}" and "${node.id}"; a hunk has exactly one owner.`);
        } else {
          owner.set(hid, node.id);
        }
      }
      if (unique.length > 0) ref.hunkIds = unique;
      else delete ref.hunkIds;
    }
  }

  // --- 3. Links: one owner per node, owner = first user in reading order ---
  const order: string[] = [];
  const depthOf = new Map<string, number>();
  const visit = (id: string, ancestors: string[]): void => {
    order.push(id);
    depthOf.set(id, ancestors.length);
    const node = nodes[id];
    node.children = node.children.filter((link) => {
      if (link.id === id || ancestors.includes(link.id)) {
        errors.push(`node "${id}": child "${link.id}" is the node itself or one of its ancestors; remove the link.`);
        return false;
      }
      return true;
    });
    for (let i = 0; i < node.children.length; i++) {
      const link = node.children[i];
      if (link.type !== "own") continue;
      if (depthOf.has(link.id)) {
        node.children[i] = { type: "xref", id: link.id };
        fixes.push(`node "${id}": second "own" link to "${link.id}" turned into "xref" (the first user in reading order owns it).`);
      } else {
        visit(link.id, [...ancestors, id]);
      }
    }
  };
  for (const root of roots) {
    if (depthOf.has(root)) {
      errors.push(`roots: "${root}" is already owned by another node; remove it from "roots" or link to it with "xref".`);
      continue;
    }
    visit(root, []);
  }
  for (const id of Object.keys(nodes)) {
    if (!depthOf.has(id)) {
      errors.push(`node "${id}" has no owner: no "own" link reaches it from any root. Link it from its parent or delete it.`);
    }
  }
  const position = new Map(order.map((id, i) => [id, i]));
  for (const id of order) {
    for (const link of nodes[id].children) {
      if (link.type === "xref" && (position.get(link.id) ?? -1) > position.get(id)!) {
        warnings.push(
          `node "${id}": "xref" to "${link.id}" points forward in reading order. ` +
            "Fine if the later feature really owns it; otherwise move ownership to this first use.",
        );
      }
    }
    if (depthOf.get(id)! > 6) warnings.push(`node "${id}" is ${depthOf.get(id)} levels deep; flatten the tree if you can.`);
  }
  for (const root of roots) {
    if (nodes[root].kind !== "feature") warnings.push(`root "${root}" has kind "${nodes[root].kind}"; roots are normally "feature".`);
  }

  // --- 4. Derive "change" from the diff -------------------------------------
  // Reverse pre-order visits every descendant before its ancestor.
  for (const id of [...order].reverse()) {
    const node = nodes[id];
    const want = declared.get(id);
    const owned = node.refs.flatMap((ref) => ref.hunkIds ?? []).map((hid) => hunkById.get(hid)!).filter(Boolean);
    let change: ChangeKind;

    if (owned.length > 0) {
      if (owned.every((o) => o.file.status === "deleted")) change = "removed";
      else if (owned.every((o) => o.file.status === "added")) change = "new";
      else if (want === "new" && owned.every((o) => o.hunk.deletions === 0)) change = "new";
      else if (want === "removed" && owned.every((o) => o.hunk.additions === 0)) change = "removed";
      else change = "modified";
    } else if (node.refs.length > 0) {
      change = "reused";
      const touched = node.refs.filter((ref) => fileByPath.has(ref.path)).map((ref) => ref.path);
      if (want && want !== "reused" && touched.length > 0) {
        errors.push(
          `node "${id}" is declared "${want}" but claims no hunks, although ${touched.join(", ")} changed in this diff. ` +
            'Add "hunkIds", or declare it "reused" if this symbol itself is untouched.',
        );
      }
      for (const ref of node.refs) {
        if (!ref.lines) warnings.push(`node "${id}": reused ref "${ref.path}" has no "lines"; add the definition's range so the viewer can show it.`);
      }
    } else {
      // Pure grouping node: what it means is a judgement call, so the declared value stands.
      const kids = node.children.filter((link) => link.type === "own").map((link) => nodes[link.id].change);
      if (node.children.length === 0) errors.push(`node "${id}" has no refs and no children; give it code refs or remove it.`);
      if (want && want !== "reused") change = want;
      else {
        const real = kids.filter((k) => k !== "reused");
        change = real.length === 0 ? "reused" : real.every((k) => k === "new") ? "new" : real.every((k) => k === "removed") ? "removed" : "modified";
      }
    }
    if (want && want !== change) fixes.push(`node "${id}": change "${want}" corrected to "${change}" (derived from the diff).`);
    node.change = change;
  }

  // --- 5. Coverage ----------------------------------------------------------
  const unmapped = [...hunkById.keys()].filter((hid) => !owner.has(hid));
  if (unmapped.length > 0) {
    warnings.push(`${unmapped.length} hunk(s) belong to no node and will show under "unmapped": ${unmapped.join(", ")}`);
  }

  if (errors.length > 0) return failed();

  const ordered: Record<string, ReviewNode> = {};
  const byChange: Record<ChangeKind, number> = { new: 0, modified: 0, reused: 0, removed: 0 };
  for (const id of order) {
    ordered[id] = nodes[id];
    byChange[nodes[id].change]++;
  }
  return {
    map: { version: 1, pr, roots, nodes: ordered, unmapped },
    errors,
    warnings,
    fixes,
    stats: { nodes: order.length, byChange, hunksTotal: hunkById.size, hunksMapped: hunkById.size - unmapped.length },
  };
}
