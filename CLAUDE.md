# CLAUDE.md

<!--
Maintainer notes (stripped before Claude sees this file).
- Loaded in full every session: only what a session needs before it opens any file.
- What goes where (this file, path-scoped rules, hooks) is .claude/rules/claude-infra.md.
-->

deduxit's web front end, to be served at https://deduxit.github.io/: a student enters a
sequent of ordinary, linear or modal logic, or a lambda-term, and proves it by clicking, or lets
the search close a goal, and sees the derivation and, for MLL, the net drawn as the command draws
them; every sequent is a chip at the top and its views (the proof, the net, a table, a tableau, a
model) cells of the rail beside the stage, as the design guide `design/redesign.md` lays them out. Nothing is installed and nothing is sent to a server: the prover runs in the
page, as deduxit's WebAssembly module in a module worker.

The prover itself is the repository `deduxit/deduxit` (locally
`~/Projects/own/linlog`): its crate `deduxit-web` is the module and its JavaScript glue,
built by deduxit's flake as the package `deduxit-web`, which this flake takes through its
pinned input `deduxit` and builds no Rust itself. A change the page needs from the library
or the bindings is a change of deduxit, made there (in a jj workspace of its own), and
reaches this repository by moving the input. deduxit's `plan/web/README.md` is the front
end's plan and `plan/web/design.md` its design (D1 to D60, fixed with the author); the
visual reference is deduxit's `plan/web/mockup/`. Its stack is the author's stack spec
(`~/Projects/own/website-stack/stack-spec.md`), with this site's own decisions as §5 in
`docs/stack-spec.md` (hosting on GitHub Pages); its flake, its tooling and its Claude Code
setup follow the author's site `~/Projects/own/website-learn`.

## Hard rules

1. **Jujutsu, never git.** The repo is colocated with git only so that nix and GitHub work.
   Every git command, reading ones included, is refused: writes by the machine's
   `claude-jj-guard`, reads too by the `Bash(git *)` deny rule. An isolated agent or
   session gets a jj workspace, `../deduxit.github.io-wt-NAME`, in place of a git
   worktree (the machine's `claude-jj-worktree`, registered in `.claude/settings.json`);
   `claude-jj-worktree prune` removes the empty ones.
   jj writes commits unsigned (the machine's jj config): a global hook signs a session's
   new commits right after the jj command that made them and reports their new commit ids,
   and a push signs any still unsigned. A lapsed passphrase cache stops no commit, only the
   push: the hook says which commits wait, and the first jj command after the author
   unlocks signs them. Cite change ids, or the commit ids the hook reported; never pass
   `--config signing.behavior=…`. The global CLAUDE.md says what to do when gpg's lock is
   stale.
2. **Commit thematically, without being asked**: one logical unit per change, committed as
   soon as it is done with `jj commit -m`; never `jj new -m` (a hook blocks it). Run
   `jj st` right before every commit: another session may have committed meanwhile.
   Subjects are short, imperative and capitalised.
3. **Never push, never add a remote, never move a bookmark** unless the author asks in this
   session. Every `gh` command asks first.
4. **Every tool comes from the flake.** The dev shell (direnv, or `nix develop`) has them
   all. npm only resolves `package-lock.json` (`.npmrc`: `package-lock-only`,
   `min-release-age=14`, `ignore-scripts`) and nix builds `node_modules` from it; `npm ci`,
   `npx` and `npm exec` are denied. Until 2027-01-15 a temporary `before=2027-01-01` beside
   the gate lets in any release of 2026 at once (the author, 2026-12-03;
   `.claude/rules/flake.md` says how it ends).
5. **Lock files change only through their tools**: `npm install --package-lock-only …` for
   `package-lock.json`, `nix flake lock`/`update` for `flake.lock`; never by hand, never
   `--commit-lock-file` (a raw git commit).
6. **Nix sees only what jj has snapshotted**: run `jj st` after creating a file, before a
   nix command that must see it.
7. **No test, check or tolerance is weakened to make it pass**; a failing check is fixed at
   its cause.

## Commands

- `menu`: the dev shell's commands.
- `dev`: `astro dev` on http://localhost:4321.
- `tests`: Vitest. `lint`: `biome lint`, then `astro check`.
- `e2e`: Playwright against a fresh `astro build`, served as Pages serves it; with
  `E2E_DEV=1` against `astro dev`, writing Solid's dev diagnostics (`island.md`).
- `check`: snapshot, then `nix flake check`: every check CI runs (the header of
  `modules/checks.nix` lists them).
- `nix build`: the site into `result/`. `nix fmt`: treefmt (nixfmt, Biome, shfmt, ruff); a
  hook formats each file written with Write or Edit, a file changed from the shell needs it
  by hand.
- `up`: update the flake inputs and commit `flake.lock` with jj. An update moves every
  ecosystem (npm, the flake inputs, the actions) to its latest release at least fourteen
  days old, verified by `nix flake check` before it is committed, each lock a commit of its
  own.
- On this machine, builds, tests and Playwright run in a capped scope
  (`systemd-run --user --scope -p MemoryMax=8G -p MemorySwapMax=0 taskset -c … `) on the
  cores the session is given, and `nix flake check` or `nix build` under
  `flock /tmp/linlog-machine.lock`.

## Layout

`flake.nix` declares the inputs; its outputs are one `import-tree` call over `modules/`
(dendritic flake-parts: one concern per file, never an imports list). `astro.config.ts`
and `src/` are the site:
- `src/pages/index.astro`: the one page, the island placed `client:only`, the written
  content rendered into templates; `404.astro` the page Pages serves for a missing path;
  `privacy.astro` the privacy notice, every statement citing its source; `llms.txt.ts`
  the site's `/llms.txt` for AI models (llmstxt.org), its text `src/content/llms.txt`: what
  the page is and the links to deduxit's guide for models, which deduxit's rustdoc site
  serves at `/deduxit/llms.txt` and `/deduxit/llms-full.txt`.
- `src/content/`: the written content (CC BY 4.0), Markdown in content collections
  (`src/content.config.ts`): the store of problems with their sessions, Learn's lessons and
  the rules' schemas, the tour, and the texts (About, Practice's and Learn's openings).
- `src/integrations/licences.ts`: the licences written into the build.
- `src/islands/`: the prover, one Solid island (`App.tsx` and its parts).
- `src/worker/deduxit.worker.ts`: the module worker that loads deduxit's module and answers
  the page's requests.
- `src/lib/`: the client's logic in plain TypeScript, each with its Vitest tests beside it:
  the worker protocol, the step tree and its replay, the link's codec, the stored proofs,
  the theme.
- `src/styles/tokens.css`: every colour, font and size (`@theme static`); `app.css` the
  page's rules.
- `src/logo/`: deduxit's mark (CC BY 4.0), the SVGs every raster is drawn from by the
  flake (`modules/logo.nix`); served at `/logo/`.
- `tests/`: Playwright, one test per interaction of the island; `tests/serve.ts` the static
  server; `tests/fixtures.ts` the `test` every spec imports, failing on a CSP violation.
- `modules/_checks/`: the checks written in Python (`csp.py`, `licences.py`), and
  `modules/_logo/derive.py` the logo's rasters, which import-tree skips.

Each area's conventions are a rule in `.claude/rules/`, which loads when a matching file
is opened with Read, Edit or Write.

## Licences

The code is EUPL-1.2 (`LICENSE`), every source file starting with the licence header in
its comment syntax:

```
// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL
```

(`#` in Nix, shell, Python and YAML; `/* … */` in CSS; inside an Astro component's
frontmatter). The written content (explanations, tutorials, worked examples, exercises) is
CC BY 4.0, as README says, and so is the mark (`src/logo/LICENSE.txt`). One third-party
file is committed, Rocq's logo (`src/third-party/rocq/`, the Unlicense, served with its notice
under `/licenses/rocq/`), because no package carries it; every other one comes from npm
through the lock or from deduxit's input, never copied in.

## Writing

Every text a person reads (the page's labels, messages and hints, the written content,
README, comments) follows `.claude/rules/writing.md`, the author's standing instruction of
2026-11-09, a copy of deduxit's: concise, plain language; self-contained; written for the
student, teacher or logician using the page; free of the patterns that make text hard to
read. It has no `paths:`, so it loads in every session.

## When compacting

Keep: what `@` holds and whether it is described; the brief the session works from and
where in it the work stands; every instruction from the author or a supervising session
that is not yet in a file; what was verified and by what (a killed or partial run is not
a result).
