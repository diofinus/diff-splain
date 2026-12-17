# Schema and validator rules

Contents: files in the working folder, `review-map.json` schema, validator rules, how
`change` is derived, `hunks.json`, unusual diffs, what the page shows.

## Files in the working folder

| File | Written by | Purpose |
|---|---|---|
| `pr.json` | `collect.ts` | PR number, title, URL, head SHA, branches |
| `diff.patch` | `collect.ts` | The raw unified diff |
| `hunks.json` | `collect.ts` | Parsed diff: files, statuses, hunks with ids and lines |
| `pr-body.md` | `collect.ts` | PR description, when there is one |
| `review-map.json` | you, then `validate.ts` | The feature tree |
| `index.html` | `build.ts` | The page |

## `review-map.json`

The types live in `scripts/lib.ts`. In short:

```ts
type ChangeKind = "new" | "modified" | "reused" | "removed";
type NodeKind =
  | "feature" | "page" | "component" | "hook" | "store" | "api"
  | "util" | "type" | "style" | "config" | "test" | "other";

interface CodeRef {
  path: string;                 // repo-relative, as it appears in the diff
  lines?: [number, number];     // 1-based, inclusive, head side; for reused code: the definition
  hunkIds?: string[];           // hunks this node owns; absent for reused code
}

type ChildLink =
  | { type: "own"; id: string }                   // rendered in full here
  | { type: "xref"; id: string; note?: string };  // a stub that jumps to the owner

interface ReviewNode {
  id: string;                   // kebab-case, equal to its key in "nodes"
  title: string;                // under 80 characters
  summary: string;              // under 400 characters
  kind: NodeKind;
  change: ChangeKind;
  refs: CodeRef[];              // empty for a pure group node
  children: ChildLink[];        // array order is reading order
}

interface ReviewMap {
  version: 1;                           // added by validate.ts
  pr: PrMeta;                           // added by validate.ts, copied from pr.json
  roots: string[];                      // one per feature, in reading order
  nodes: Record<string, ReviewNode>;    // every node exactly once
  unmapped: string[];                   // added by validate.ts: hunk ids with no owner
}
```

Shorthands accepted when you write the file:

- A child may be a bare string: `"children": ["a", "b"]` means two "own" links.
- `"id"` inside a node may be left out; the key is used.
- `"hunkIds": ["src/x.ts#*"]` claims every hunk of that file.
- `version`, `pr` and `unmapped` may be left out.

## Validator rules

Errors stop the write. Fixes are applied and reported. Warnings are reported only.

| Rule | Result |
|---|---|
| `roots` and `nodes` missing or wrong type | error |
| Node id not kebab-case, or `id` differs from its key | error |
| Missing `title`; `kind` or `change` outside the lists | error |
| Child or root id that is not in `nodes` | error |
| Unknown hunk id, or wildcard for a file not in the diff | error (the message lists the valid ids for that file) |
| Hunk id listed under a ref with a different `path` | error |
| One hunk claimed by two nodes | error |
| Child link to the node itself or to one of its ancestors | error |
| Node that no "own" link reaches from a root | error |
| Root that another node also owns | error |
| Node with no refs and no children | error |
| Node declared new, modified or removed that claims no hunks while its file is in the diff | error (add `hunkIds`, or declare it reused) |
| Two "own" links to the same node | fix: the first in reading order stays, later ones become xref |
| Duplicate child or duplicate root | fix: removed |
| `change` that disagrees with the diff | fix: replaced by the derived value |
| xref that points to a node later in reading order | warning (fine when the later feature really owns it) |
| Hunks that no node owns | warning; the ids go into `unmapped` and show on the page |
| Reused ref without `lines` | warning |
| Empty summary; title over 80 or summary over 400 characters; depth over 6; root that is not a feature | warning |

## How `change` is derived

For a node that owns at least one hunk:

1. every owned hunk is in a deleted file: `removed`
2. every owned hunk is in an added file: `new`
3. you declared `new` and none of its hunks delete a line: `new` (a new function inside an
   existing file)
4. you declared `removed` and none of its hunks add a line: `removed`
5. otherwise `modified`

For a node with refs that owns no hunk: `reused`. Its file may still be in the diff when
other symbols in it changed.

For a node with no refs (a group): your declared value stands. If you left it out or wrote
`reused`, it is derived from its own children: all new gives `new`, all removed gives
`removed`, anything else `modified`.

## `hunks.json`

```ts
interface DiffFile {
  path: string;
  oldPath?: string;             // for renames
  status: "added" | "modified" | "deleted" | "renamed";
  binary: boolean;
  anchor: string;               // sha256(path); GitHub's diff anchor is #diff-<anchor>
  additions: number;
  deletions: number;
  hunks: Hunk[];
}
interface Hunk {
  id: string;                   // "<path>#<n>", n counts from 1 within the file
  header: string;               // the "@@ -a,b +c,d @@ ..." line
  oldStart: number; oldLines: number;
  newStart: number; newLines: number;
  additions: number; deletions: number;
  lines: string[];              // each starts with " ", "+", "-" or "\"
  truncated?: number;           // lines dropped beyond --max-hunk-lines (default 400)
  synthetic?: boolean;          // file-level change without text
}
```

Hunk ids are stable for a given diff. When the PR gets new commits, collect again and remap:
ids can shift.

## Unusual diffs

- **Binary files, pure renames, mode changes** have no text hunk. They get one synthetic hunk
  with id `<path>#0` so they still need an owner. Claim it like any other hunk.
- **Generated and lock files** can be huge. Their hunks are cut at `--max-hunk-lines`. Put
  them under the "Supporting changes" root in one node; the page links to GitHub for the rest.
- **One hunk that serves two ideas.** Git merges changes that sit within a few lines of each
  other. Give the hunk to the node it is mostly about and name the other change in that
  node's summary. If it serves two features, xref the owner from the second feature.
- **Local mode** (`--local <base>`) compares the merge base with `HEAD`. Uncommitted changes
  are not included. There is no PR URL, so the page shows no GitHub links.
- **A new PR head** after you built: collect, validate and build again. Review ticks are
  keyed by head SHA, so the page starts fresh, which is the honest behaviour.

## What the page shows

- **Line map.** One numbered line per feature, each in its own hue. Every node is a station;
  the fill says what happened to it: solid for new, half for modified, hollow for existing
  code, struck through for removed. Rows read top to bottom, high level first.
- **xref stubs** are interchanges: a dashed branch ending in a ringed dot, with the name of
  the feature the node lives in. Selecting one jumps to the owner. The owner lists "also
  used by" with each xref's note.
- **Detail panel.** The path from the feature down, the node's title under a band in the
  line's hue, state, summary, children, then the code: diff hunks for changed code, the
  existing definition for reused code. A file that is entirely new is shown as plain code
  with a green edge instead of a wall of green rows. Code gets light syntax colouring for
  common languages; it is a per-line tokenizer, so multi-line strings and comments can be
  coloured imperfectly. In PR mode each file links to its place in GitHub's "Files changed",
  and reused code links to the file at the head SHA.
- **Themes.** Light and dark, each with its own palette. The page follows the system by
  default; the switch in the top bar overrides it and is remembered in the browser.
- **Unmapped.** A warning-coloured entry at the end of the diagram listing every hunk no
  node owns.
- **Progress.** Marking a node reviewed counts its hunks. The total is all hunks in the
  diff, so 100% means the whole diff was walked. The bar has one segment per feature, sized
  by its hunk count.
- **Keys.** `j` and `k` move through nodes in reading order, `r` marks reviewed and
  continues, `/` focuses search. Arrow keys work inside the diagram.
