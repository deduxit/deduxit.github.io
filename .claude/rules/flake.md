---
paths:
  - "flake.nix"
  - "flake.lock"
  - "modules/**"
  - "package.json"
  - ".npmrc"
  - ".envrc"
---

# The flake and the npm dependencies

Dendritic flake-parts: `flake.nix` holds the inputs plus
`mkFlake { inherit inputs; } (inputs.import-tree ./modules)`. Every `.nix` file under
`modules/` is one concern and is found automatically, so never add an imports list. Each
module opens with a comment saying what it does and why; keep it true when editing.
Modules share values through options (`nodejs`, `npmTask`, `fileSets` in
`node-modules.nix`; `deduxitWeb`, `deduxitFonts` in `deduxit.nix`; `playwrightBrowsers`),
never through `specialArgs`. The scheme is the author's learning sites'
(`~/Projects/own/website-learn/modules/`); take a fix from there rather than reinventing it.

- **deduxit is an input, never built here.** `deduxit.nix` takes the package `deduxit-web`
  and every file of `cli/fonts/` (the four math fonts and their licences) from it. nixpkgs follows
  deduxit's (`nixpkgs.follows = "deduxit/nixpkgs"`): one package set for the bindings and the
  site, so an update of deduxit moves both, and Node.js and playwright-driver are whatever
  deduxit's nixpkgs has. While a change of deduxit is under way, build against the workspace
  with `--override-input deduxit path:/home/tux/Projects/own/linlog-…`; the committed lock
  only ever names a commit on deduxit's `main`.
- **The bindings and fonts reach the site through `.cache/`**: the dev shell links
  `.cache/deduxit-web` and `.cache/deduxit-fonts` (each a garbage collector's root), and
  `.cache/deduxit-logo` (the logo's rasters, `logo.nix`'s `logoFiles`), and `npmTask` links
  the same in the sandbox; `astro.config.ts`, `vitest.config.ts` and
  `tsconfig.json` alias `deduxit-web` and `deduxit-fonts` to them.
- **Every derivation reads only its files** (`lib.fileset`): `fileSets.site` is what
  `astro build` reads; a check adds its own. A new file that the build or a check reads
  must be in one, or the sandbox does not see it while the dev shell still works.
- **Biome is `pkgs.biome`, fetched from cache.nixos.org**, for the formatter, `lint` and
  the dev shell. Built here, its tests' fat-LTO links (8 to 10 GB each) got CI's check job
  killed (exit 143, runs 34 to 36 and 38, with nixpkgs `4fe25e12`, which had no cached
  Biome), so until nixpkgs `619c39f6` (Biome 2.6.8, cached) it was overridden without its
  tests. Before a `flake.lock` update is committed, check that the new nixpkgs has Biome
  cached: `nix path-info --store https://cache.nixos.org $(nix eval --raw --inputs-from .
  nixpkgs#biome.outPath)` prints the store path, or fails where it is not cached (asked
  with `nixpkgs#biome` itself, it tries to copy the derivation and fails with 404 either
  way). Where it is not, override it again without its tests (`overrideAttrs { doCheck =
  false; }`) until one is.
- **The age gate's temporary exception, until 2027-01-15** (the author, 2026-12-03): any
  version released before 2027-01-01 may be taken at once, with no agreement per package;
  versions released in 2027 stay under the regular gate. `.npmrc` holds it as
  `before=2027-01-01T00:00:00Z` beside `min-release-age=14` (in one file `before` wins),
  and the dev shell warns from 2027-01-15 while that line is there. The same holds for the
  flake inputs and the actions. Everything else stays: exact pins, no install scripts, no
  git dependencies, the lock files changed only through their tools, the deliberate pins
  below, and reading the changelogs and upgrade guides before a major. On or after
  2027-01-15, delete the `before=` line, the dev shell's warning, this bullet and the note
  in `CLAUDE.md`, and commit that as restoring the regular gate.
- **The age gate** (`min-release-age=14` in `.npmrc`) holds for security fixes too, and is
  bypassed only with the author's agreement. `solid-js` 1.9.17 was taken past the gate for
  its seroval fix; 1.9.18, taken on 2026-11-14, passed it normally. `@playwright/test` 1.64.1 was taken
  past it on 2026-10-22, at eight days, with the author's agreement: deduxit's nixpkgs
  moved `playwright-driver` to it, and the two must be equal. The port to Solid 2.0
  (2026-12-03, the author's agreement) took past it `astro` 7.4.14, `@astrojs/solid-js` 8.0.0,
  `solid-js` 2.0.4, `@solidjs/web` 2.0.4 (the integration's second peer) and `vite` 8.4.1 (the
  integration wants ^8.4.0), with what their ranges require and nothing more. Install such a
  version with `npm install --package-lock-only --min-release-age=0 PACKAGE@VERSION`, one package
  alone where npm allows it.
  - `--min-release-age=0` lifts the gate for every package the install resolves, so a transitive
    package any range still allows older comes in younger than the gate. Compare the lock
    before and after, and take each such one back to its newest gated version: install it by
    name at that version (`npm install --package-lock-only seroval@1.8.2`), then uninstall it
    by name, which leaves the version in place for the packages that need it.
  - Packages that are each other's peers (a framework and its integration) cannot move one at a
    time: npm refuses the first. Uninstall the old ones by name, then install the new ones in
    one command.
- **Pins that are not "latest" on purpose**: `typescript` stays on 6 (until 7.1 ships an
  API `astro check` can use);
  `@types/node` stays on the major of the Node.js it runs on (24, `engines.node`);
  `@playwright/test` equals nixpkgs' `playwright-driver` (the `playwright-version` check
  fails, naming the fix, when a bump moves one).
- **`astro` moves with `vite`'s `rolldown`**: astro pins a `rolldown` range of its own beside
  vite's (astro 7.4.14 and vite 8.4.1 both take ~1.3); where they differ, npm nests a second
  bundler under astro. Look in the lock for a `node_modules/astro/node_modules/rolldown` entry
  after any astro or vite bump, and move the two together.
- **`npm update` without names is not safe here**: on 2026-12-03 it hoisted
  `playwright-core` 1.65.1 beside `@playwright/test`'s own 1.64.1 and split
  `vscode-languageserver` into two copies. Update the transitive packages by name
  (`npm update --package-lock-only NAME…`), leaving out those that would split.
