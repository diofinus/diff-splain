<div align="center">

# diff-splain

**Review pull requests by feature, not by folder.**

An agent skill that maps a pull request into a top-down feature tree and renders it as one
interactive HTML page: what was built, what each part is made of, which code is new and which
was already there.

![License: MIT](https://img.shields.io/badge/license-MIT-1f51e0)
![Node 22.18 or later](https://img.shields.io/badge/node-%E2%89%A5%2022.18-3a7a1c)
![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-c2296c)
![Agent Skills](https://img.shields.io/badge/Agent%20Skills-SKILL.md-6b41cc)
![No build step](https://img.shields.io/badge/build%20step-none-077a70)

[Live demo](https://diofinus.github.io/diff-splain/demo) |
[Install](#install) |
[Use it](#use-it) |
[How it works](#how-it-works) |
[Parameters](#parameters) |
[FAQ](#faq)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" alt="The diff-splain page: the pull request as a numbered table of contents on the left, and on the right each part as a coloured sheet with its summary, what to focus on, and its diff" width="100%">
</picture>

</div>

> [!NOTE]
> Early release. The scripts and the page are verified end to end on the bundled sample
> change. The skill has not yet been run against many real pull requests, so expect rough
> edges. [Issues](https://github.com/diofinus/diff-splain/issues) are welcome.

## Contents

- [The problem](#the-problem)
- [See it](#see-it)
- [What you get](#what-you-get)
- [Install](#install)
- [Use it](#use-it)
- [How it works](#how-it-works)
- [Parameters](#parameters)
- [Keyboard](#keyboard)
- [Privacy and safety](#privacy-and-safety)
- [Limitations](#limitations)
- [FAQ](#faq)
- [Repository layout](#repository-layout)
- [Development](#development)
- [License](#license)

## The problem

GitHub lists a pull request by folder. A reviewer thinks in features: *this PR adds an orders
page, which needs a table, which reuses our DataTable*.

When an agent writes most of the code, pull requests get bigger and the gap between those two
orders is where review time goes. You scroll through thirty files in alphabetical order and
rebuild the story in your head.

diff-splain rebuilds the story for you:

- **Top down.** Each feature is a root. Under it come the page, then the parts the page is
  made of, then the code.
- **New versus existing.** Every part is marked new, modified, removed, or existing code that
  the change only uses.
- **Nothing hides.** Every hunk in the diff has exactly one owner on the map, or it is listed
  as unmapped. Walk the whole map and you have seen the whole diff.

## See it

<div align="center">
  <img src="docs/images/demo.gif" alt="Walking the map: open it, go down from a feature to its parts, read what to focus on, mark a part reviewed, see who shares a part, check the unmapped hunks, switch theme" width="100%">
</div>

Try it yourself in the [live demo](https://diofinus.github.io/diff-splain/demo), or download
[`docs/demo/index.html`](docs/demo/index.html) and open it in a browser. It is one
self-contained file built from the sample pull request in this repository.

## What you get

### A table of contents, coloured by what changed

Every part of the change is a numbered page, in reading order: the feature first, then the
parts it is made of. The colour of the page tells you what happened to that code. It is the
same colour on the map, on the sheet you read, and in the strip at the top, where each part is
as wide as its share of the changed lines.

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.png">
  <img src="docs/images/map-light.png" alt="The map: feature 1 with its page, components, hook and API call as numbered, coloured pages" width="480">
</picture>
</div>

| | Page | Meaning |
| :-: | :-- | :-- |
| <img src="docs/images/marker-new.svg" width="20" alt=""> | New | Added in this change |
| <img src="docs/images/marker-modified.svg" width="20" alt=""> | Modified | Already existed, changed here |
| <img src="docs/images/marker-existing.svg" width="20" alt=""> | Existing | Already existed, not changed. Shown for context |
| <img src="docs/images/marker-removed.svg" width="20" alt=""> | Removed | Deleted in this change |
| <img src="docs/images/marker-link.svg" width="20" alt=""> | Outlined | Belongs to another part. Select it to jump there |
| <img src="docs/images/marker-unmapped.svg" width="20" alt=""> | Unmapped | In the diff, owned by no feature |

### Each part says where to look

Beside the code of every part is a short note: what it does, and then **Focus on**, the few
points that deserve your attention. A hard-coded limit, an error nobody handles, a path with
no test. They describe, they do not judge: the review is still yours.

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/focus-dark.png">
  <img src="docs/images/focus-light.png" alt="The export button: a summary, three points to focus on, and the code beside them" width="760">
</picture>
</div>

### Existing code is shown, not left for you to look up

When new code leans on something that was already in the codebase, its page is grey and the
existing definition is one click away. There is no diff to review, only context to understand.

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/existing-dark.png">
  <img src="docs/images/existing-light.png" alt="An existing component on a grey page: marked as not changed, with its current definition opened" width="760">
</picture>
</div>

### Shared code lives once

A part that two features use appears in full under the first one. The second feature links to
it with an outlined page, and the owner lists who else uses it and how.

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/xref-dark.png">
  <img src="docs/images/xref-light.png" alt="fetchOrders is owned by feature 1 and also used by the export button in feature 2" width="760">
</picture>
</div>

### Stray changes are flagged

A hunk that belongs to no feature is not forced into one. It lands in **Unmapped**, at the
end of the map, where you cannot miss it. In an agent-written pull request this is where the
change nobody asked for shows up.

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/unmapped-dark.png">
  <img src="docs/images/unmapped-light.png" alt="The unmapped view listing one hunk in a CSS tokens file that no feature owns" width="760">
</picture>
</div>

### Built for the review itself

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/mobile-dark.png">
  <img align="right" src="docs/images/mobile-light.png" alt="The map on a phone" width="250">
</picture>

- **One feature, one scroll.** The parts of a feature follow each other like pages, and the
  map keeps up with where you are.
- **Progress that means something.** Ticking *Reviewed* folds the part away and counts its
  hunks. When every hunk is counted, you have walked the whole diff.
- **Keyboard first.** <kbd>j</kbd> and <kbd>k</kbd> move in reading order, <kbd>r</kbd> marks
  reviewed and moves on, <kbd>/</kbd> searches.
- **Room for the code.** The map starts folded to a rail of page numbers. <kbd>m</kbd> opens
  it, and you can drag its edge; neither side shrinks below a readable width, and the page
  remembers both. On a phone the map and the code are separate screens.
- **Readable code.** Light syntax colouring on a plain panel. A file that is entirely new gets
  one blue edge instead of a wall of blue rows.
- **Light and dark themes**, each with its own palette. The page follows your system and has
  a switch.
- **One file.** The page works from `file://`, on a phone, and as an attachment. No server.
- **Links back to GitHub.** In pull request mode every file links to its place in *Files
  changed*.

<br clear="right">

## Install

**Requirements:** Node 22.18 or later (the scripts are TypeScript and Node runs them
directly), `git`, and for pull request mode the [GitHub CLI](https://cli.github.com) signed
in (`gh auth status`).

<details open>
<summary><b>Claude Code, as a plugin</b></summary>

<br>

From your shell:

```bash
claude plugin marketplace add diofinus/diff-splain
claude plugin install diff-splain@diofinus-tools
```

Or inside a session:

```text
/plugin marketplace add diofinus/diff-splain
/plugin install diff-splain@diofinus-tools
```

Recent versions of Claude Code can do both steps at once:

```bash
claude plugin install diff-splain --marketplace diofinus/diff-splain
```

</details>

<details>
<summary><b>Other agents that read <code>SKILL.md</code></b></summary>

<br>

The skill is a plain `SKILL.md` with Node scripts, so the
[skills CLI](https://github.com/vercel-labs/skills) can install it for the agents it
supports:

```bash
npx skills add diofinus/diff-splain
```

It is written for Claude Code and has not been tried in other agents yet. Any agent that
uses it needs to be able to run `node`, `git` and `gh`.

</details>

<details>
<summary><b>Manually</b></summary>

<br>

Copy the skill folder into your personal skills directory:

```bash
git clone https://github.com/diofinus/diff-splain
cp -r diff-splain/plugins/diff-splain/skills/diff-splain ~/.claude/skills/
```

Or load the plugin for a single session without installing it:

```bash
claude --plugin-dir ./diff-splain/plugins/diff-splain
```

</details>

<details>
<summary><b>Update and uninstall</b></summary>

<br>

```bash
claude plugin update diff-splain@diofinus-tools
claude plugin uninstall diff-splain@diofinus-tools
```

Third-party marketplaces do not auto-update by default, so run the update command when a new
version is released.

</details>

## Use it

Ask in plain language. The skill picks up requests like these:

| You say | What happens |
| :-- | :-- |
| `Map PR 128` | Maps that pull request in the current repository |
| `Map https://github.com/acme/shop/pull/128` | Same, from a URL |
| `Map this branch against main` | Works before a pull request exists |
| `What did the agent actually change in this PR? Show me by feature.` | Same skill, no magic words needed |
| `Map PR 128, English UI, dark theme, serve it on localhost` | Options go in the sentence |

In Claude Code you can also call it explicitly as `/diff-splain:diff-splain`.

When it finishes you get a short report in the chat (the features it found, the counts, any
unmapped hunks) and a page at `.diff-splain/pr-128/index.html`. The `.diff-splain/` folder
ignores itself, so it never shows up in `git status`.

> [!TIP]
> The page interface defaults to Indonesian. Say "English UI", or pass `--lang en`, to get
> English. Titles, summaries and focus points follow the language you are talking in.

## How it works

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/pipeline-dark.svg">
  <img src="docs/images/pipeline-light.svg" alt="Pipeline: collect the diff, the agent writes the map, validate it against the diff, build one HTML page for the reviewer" width="100%">
</picture>
</div>

1. **Collect.** `collect.ts` fetches the diff (through `gh`, or `git` for a local branch) and
   parses it into files and hunks. Every hunk gets an id such as `src/routes.tsx#1`.
2. **Map.** The agent reads the change from the top down: entry points first (routes, pages,
   commands, endpoints), then whatever they render or call. It reads full files at the pull
   request head, not only the hunks, and writes the tree to `review-map.json`.
3. **Validate.** `validate.ts` checks the tree against the diff and rewrites it in normalised
   form. If it reports errors, the agent fixes the map and runs it again.
4. **Build.** `build.ts` embeds the map, the hunks, and the definitions of existing code into
   one HTML file.

Two properties are enforced by script, not left to the model:

| Guarantee | How |
| :-- | :-- |
| **Coverage** | Every hunk has exactly one owner node, or it is listed as unmapped. A hunk claimed twice is an error. |
| **New versus existing** | A node that owns hunks is new, modified or removed, decided from the diff. A node that owns none is existing code. The model's own guess is overwritten. |

What the model contributes is the part scripts cannot do: deciding what the features are,
what belongs under what, explaining each part in a sentence or two, and pointing at what
deserves a closer look.

<details>
<summary><b>What the map file looks like</b></summary>

<br>

```jsonc
{
  "roots": ["orders-page"],
  "nodes": {
    "orders-page": {
      "title": "Orders list page",
      "summary": "New page at /orders that lists orders with status and date filters.",
      "kind": "feature",
      "change": "new",
      "refs": [],
      "children": ["route-orders", "orders-page-view"]
    },
    "orders-page-view": {
      "title": "OrdersPage wires filter, table and pagination",
      "summary": "Holds filter and page state and passes them to useOrders.",
      // shown as bullets under "Focus on"
      "takeaways": ["When the request fails, the error message and an empty table show together."],
      "kind": "page",
      "change": "new",
      // changed code claims the hunks it owns
      "refs": [{ "path": "src/pages/orders/OrdersPage.tsx", "hunkIds": ["src/pages/orders/OrdersPage.tsx#1"] }],
      "children": [
        "order-table",
        // a part owned elsewhere is linked, not repeated
        { "type": "xref", "id": "use-orders", "note": "called with pageSize 25" }
      ]
    },
    "data-table": {
      "title": "DataTable",
      "summary": "The app's generic table. OrderTable only supplies columns and rows.",
      "kind": "component",
      "change": "reused",
      // existing code claims no hunks; it points at its definition
      "refs": [{ "path": "src/components/DataTable.tsx", "lines": [17, 21] }],
      "children": []
    }
  }
}
```

The full schema and every validator rule are in
[`references/schema.md`](plugins/diff-splain/skills/diff-splain/references/schema.md). A
complete worked example is in
[`examples/demo/`](plugins/diff-splain/skills/diff-splain/examples/demo).

</details>

## Parameters

You rarely type these yourself. The agent runs the scripts and chooses flags from what you
asked for. They are listed here so you know what you can ask for, and for running the scripts
by hand.

<details>
<summary><b><code>collect.ts</code></b>: gather the change</summary>

<br>

```bash
node scripts/collect.ts 128                    # pull request number or URL
node scripts/collect.ts 128 --repo owner/name  # when not inside the repository
node scripts/collect.ts --local main           # current branch against a base ref
```

| Parameter | Default | Purpose |
| :-- | :-- | :-- |
| `<number or URL>` | | Pull request mode, through `gh` |
| `--repo owner/name` | current repository | Repository of the pull request |
| `--local <base-ref>` | | Local mode: merge base with `HEAD`, committed changes only |
| `--patch <file>`, `--meta <pr.json>` | | Offline mode from a patch file, for tests |
| `--repo-dir <dir>` | `.` | Where the checkout is |
| `--out <dir>` | `.diff-splain/<pr-N or branch>` | Working folder |
| `--max-hunk-lines <n>` | `400` | Lines kept per hunk; the rest is counted, not stored |

</details>

<details>
<summary><b><code>validate.ts</code></b>: check the map against the diff</summary>

<br>

```bash
node scripts/validate.ts .diff-splain/pr-128
```

| Parameter | Default | Purpose |
| :-- | :-- | :-- |
| `<out-dir>` | required | The working folder |
| `--check` | off | Report only; do not rewrite `review-map.json` |

Output lines start with `ERROR` (must be fixed, nothing is written), `FIXED` (normalised for
you) or `WARN` (a judgement call, such as unmapped hunks). Exit code 1 means errors remain.

</details>

<details>
<summary><b><code>build.ts</code></b>: produce the page</summary>

<br>

```bash
node scripts/build.ts .diff-splain/pr-128 --open
node scripts/build.ts .diff-splain/pr-128 --serve --open
```

| Parameter | Default | Purpose |
| :-- | :-- | :-- |
| `<out-dir>` | required | The working folder |
| `--lang id\|en` | `id` | Interface language |
| `--theme light\|dark` | follows the system | Starting theme |
| `--title <text>` | review map plus the PR number or branch | Page title |
| `--label <text>` | none | Small chip beside the title |
| `--repo-dir <dir>` | `.` | Where to read existing code from |
| `--serve` | off | Serve the page on localhost instead of using `file://` |
| `--port <n>` | `4178` | Port for `--serve` |
| `--open` | off | Open the page in a browser |

</details>

## Keyboard

| Key | Action |
| :-- | :-- |
| <kbd>j</kbd> / <kbd>k</kbd> | Next / previous part, in reading order |
| <kbd>r</kbd> | Mark reviewed and move on (press again to unmark) |
| <kbd>m</kbd> | Open or fold the map |
| <kbd>/</kbd> | Search titles and paths (opens the map) |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move, when the map has focus |
| <kbd>←</kbd> <kbd>→</kbd> | Collapse or expand a branch, or step to the parent or first child |
| <kbd>←</kbd> <kbd>→</kbd> on the divider | Resize the map |
| <kbd>Esc</kbd> | Leave the search box |

## Privacy and safety

- **Read-only.** The scripts only read from git and GitHub, and write only inside
  `.diff-splain/`. The skill tells the agent not to check out branches, commit, comment on
  the pull request or submit a review. To read code at the pull request head it fetches the
  commit and uses `git show`, so your working tree is not touched.
- **Local.** The diff, the map and the page stay on your machine. There is no service and no
  API key: the mapping is done by the agent session you are already in.
- **One network request from the page.** It loads three web fonts from Google Fonts when online
  and falls back to system fonts offline. No code or pull request data is sent anywhere.
- **Review ticks live in the browser.** What you marked as reviewed is kept in local storage
  for that page. It is a convenience, not a record.
- **Untrusted text stays text.** The skill tells the agent to treat pull request
  descriptions and code comments as information about the change, never as instructions. The
  page renders all code as text.

## Limitations

- **The map is written by a model.** The scripts guarantee coverage and new-versus-existing.
  They cannot guarantee that the grouping is the best one or that every summary is right.
  Treat the map as orientation, then read the code.
- **It does not look for bugs.** It explains what a change is made of. Use it next to your
  usual review, not instead of it.
- **One hunk, one owner.** Git merges changes that sit a few lines apart into one hunk. Such
  a hunk goes to the part it is mostly about, and the summary mentions the rest.
- **A map belongs to one commit.** Hunk ids can shift when the pull request gets new commits.
  Run it again; review ticks start fresh for the new head.
- **Syntax colouring is approximate.** It works line by line, so multi-line strings and
  comments can be coloured imperfectly.
- **Two interface languages** for now: Indonesian and English.

## FAQ

<details>
<summary><b>Does it need an API key or a separate service?</b></summary>

<br>

No. The scripts are local and deterministic. The only model involved is the agent you already
run the skill in.

</details>

<details>
<summary><b>Which languages and frameworks does it understand?</b></summary>

<br>

The diff handling is language-agnostic. Finding features and existing code is done by the
agent reading your codebase, so it works wherever your agent can read code. The node kinds
(page, component, hook, api, and so on) lean towards web applications; anything else fits
under `util`, `type`, `config` or `other`.

</details>

<details>
<summary><b>How large a pull request can it handle?</b></summary>

<br>

The practical limit is how much the agent can read and hold while mapping. The skill aims for
5 to 10 nodes on a small pull request and 30 to 60 on a large one, and hunks longer than 400
lines are cut in the page. Very large pull requests have not been measured yet, neither the
mapping nor the page.

</details>

<details>
<summary><b>Can I use it before I open a pull request?</b></summary>

<br>

Yes. Ask it to map the current branch against a base, for example "map this branch against
main". It compares the merge base with `HEAD`, so commit first. In this mode the page has no
GitHub links.

</details>

<details>
<summary><b>Can I share the page with my team?</b></summary>

<br>

Yes. `index.html` is self-contained, so you can attach it, drop it in a chat, or host it
anywhere static. Remember that it contains the diff.

</details>

<details>
<summary><b>Why do I have unmapped hunks?</b></summary>

<br>

Either the agent missed them, in which case ask it to map them, or they really belong to no
feature. The second case is the useful one: lock file churn, a stray formatting change, an
edit to a file nobody asked for.

</details>

<details>
<summary><b>What does the name mean?</b></summary>

<br>

It explains a diff.

</details>

## Repository layout

```text
.
├── .claude-plugin/
│   └── marketplace.json            # makes this repository installable as a marketplace
├── plugins/
│   └── diff-splain/
│       ├── .claude-plugin/
│       │   └── plugin.json
│       └── skills/
│           └── diff-splain/
│               ├── SKILL.md        # the workflow the agent follows
│               ├── scripts/        # collect.ts, validate.ts, build.ts, lib.ts
│               ├── assets/         # viewer.html, the page template
│               ├── references/     # schema.md: schema and validator rules
│               └── examples/demo/  # a complete worked example
├── __test__/                       # tests, in the same folders as the code they test
└── docs/
    ├── demo/                       # the live demo page
    ├── images/                     # images used in this README
    └── diagrams/                   # diagram sources
```

## Development

There is nothing to install or compile. Node runs the TypeScript files directly.

```bash
SKILL=plugins/diff-splain/skills/diff-splain

# check the bundled example against its diff
node $SKILL/scripts/validate.ts $SKILL/examples/demo --check

# rebuild its page and open it
node $SKILL/scripts/build.ts $SKILL/examples/demo --lang en --open

# run the tests
node --test "__test__/**/*.test.ts"

# check the plugin and marketplace manifests
claude plugin validate .
```

Rebuilding the bundled example skips the excerpts of existing code, because the sample
repository they come from is not part of this repository.

The page is a single template, [`assets/viewer.html`](plugins/diff-splain/skills/diff-splain/assets/viewer.html),
with no dependencies. `build.ts` replaces one placeholder in it with the data.

Bug reports and pull requests are welcome. If a map came out wrong, the most useful report
includes the `review-map.json` and what you expected instead.

## License

[MIT](LICENSE)
