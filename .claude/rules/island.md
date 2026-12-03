---
paths:
  - "src/**/*.tsx"
---

# The island: Solid 2.0

The prover is one Solid island (`solid-js` and `@solidjs/web` 2.0.4, `@astrojs/solid-js` 8.0.0,
which compiles it with `@solidjs/vite-plugin` and its Oxc compiler), the only JSX framework.
It is placed with `client:only="solid-js"`: it renders nothing without its worker, and the page
has no other content to hydrate, so it reads the browser's storage and the URL without a
hydration mismatch to fear. This rule was written from Solid's 2.0 migration guide
(`documentation/solid-2.0/MIGRATION.md` in `solidjs/solid`), its primer and cheatsheet for
agents (`node_modules/solid-js/skills/solid-2.0/SKILL.md`, `node_modules/solid-js/CHEATSHEET.md`)
and Astro's notes on the integration, checked 2026-12-03. Read the primer before writing Solid
code here, and check a name or a signature in `node_modules/solid-js/types/` and
`node_modules/@solidjs/signals/dist/types/` before using it from memory: 1.x code, and React
code, look plausible and are wrong. The dev server prints each diagnostic as `[CODE] message`;
`node_modules/solid-js/skills/reactivity-diagnostics/SKILL.md` has a section per code. Fix the
cause; never silence one.

**No React, ever.**

## The model

- **A component runs once**, to set up. After that only reactive reads re-run: JSX
  expressions, memos and effects' computes, each when a value it read changes.
- **A read counts only inside a tracking scope:** JSX, a memo, an effect's compute. A read in a
  component body, in an effect's apply or at the top of a `<For>`/`<Show>` callback is read
  once (dev warns `STRICT_READ_UNTRACKED`).
- **A write is seen after the microtask.** `setX(1); x()` still gives the old value; every
  write of one synchronous frame lands together, effects after. A store setter's draft and a
  signal's updater (`setX((x) => …)`) see the writes not landed yet; a read does not.
- **No write in an owned scope:** a component body, a memo or an effect's compute throws in
  dev (`REACTIVE_WRITE_IN_OWNED_SCOPE`). Write in handlers, effects' applies and `onSettled`.

## Reads, and the dev diagnostics

The whole Playwright suite on the dev server prints no Solid diagnostic. Keep it so.

- **Run it:** `E2E_DEV=1 e2e` (with `E2E_PORT` to move it) runs the suite against `astro dev
  --ignore-lock`. Run by an AI agent, `astro dev` would start in the background and Playwright
  would see it exit. `tests/fixtures.ts` then writes every `[CODE]` report to
  `test-results/solid-diagnostics.jsonl`: the test, the message and the stack's `/src/` frames.
  - The report names no owner and no source line here, hence the stack.
  - Its lines are the dev server's transformed modules': map them through the module's inline
    source map (the dev server serves `/src/…` with it), or go by the functions' names.
  - About eleven tests fail there by design: the service worker, the built files, the policy's
    hashes.
- **Where a read goes:**
  - **A component body reads nothing bare.**
    - A value shown goes in JSX; a derived one in a function or a memo.
    - Local state seeded from a prop is a writable derived signal, which starts again when its
      source changes: Settings' logic, `createSignal(() => searchLogic(…))`.
    - A writable derived signal follows everything its compute reads: `settings()` is a new
      object at every change of a setting, so a seed read from it would reset the visitor's
      value at any setting (the search's budget at a choice of engine).
  - **A `<For>` or `<Show>` callback's top** is no tracking scope: make the value a function
    and read it in JSX (`Words`, the λ-term's verdict).
  - **An effect's apply** gets what it works on from its compute (the marking's goals and their
    keys, as plain values).
  - **What `asked` asks** runs in an async computation, which follows nothing read after an
    `await`. Read everything first, as plain copies (`snapshot`): `apartFor`, `engines`, the
    settings `rootOf` is given. `asked` itself reads the synchronous part untracked.
- **`untrack` is a decision that a value never follows its source**, never a way to quiet a
  warning, and says why in a comment where it stands:
  - the fonts' files, named at build;
  - the world the Kripke editor opens on;
  - the budget the search's settings start from;
  - the model view's model, kept by its seed's identity;
  - the marks the marking writes itself.
  A value that may come from async data is never fixed this way: it can still be pending.

## 1.x and React habits that break it

Each habit → the 2.0 way.

- **Destructured props** (`function C({ x })`, `const x = props.x`) → read `props.x` where it
  is used. Pass values, not accessors: `<C value={count()} />`. Defaults → `merge`; groups to
  pass on → `omit`.
- **An early return** → `<Show>` / `<Switch>`; the body ran once.
- **`.map` in JSX, `key`, `<Index>`** → `<For each={…}>` (the item a value, the index an
  accessor), or `<For keyed={false}>` (the item an accessor, the index a number).
- **One-function effects** (`createEffect(() => { … })`, `on(…)`) → `createEffect(compute,
  apply)`: the compute reads what the effect depends on and returns it; the apply does the work
  untracked and may return a cleanup. **An apply returns nothing or a function**: an arrow
  that returns a setter's value (`(v) => setX(v)`) halts the page (`REACTIVITY_HALTED`), so
  give applies a block body. `{ defer: true }` skips the first run. Effects never compare: the
  apply runs whenever the compute does, so read a memo in the compute to skip equal values.
- **An effect that copies one value into another** → `createMemo`, or a writable derived
  signal `createSignal(() => props.initial)`. Both get their last value as an argument: a
  memo that keeps it while its source is out of date (the λ-term view), a signal that resets
  to a start when a source changes and keeps what was set otherwise (the interpolant's
  partition, the Kripke editor's places).
- **`onMount` and `onCleanup` in it** → `onSettled(() => { setup; return cleanup; })`.
  `onCleanup` stays for a computation's own cleanup and a component body; inside `onSettled`
  or a ref callback it throws (`CLEANUP_IN_FORBIDDEN_SCOPE`).
- **Reading right after writing** → compute the value first, or do the whole change in one
  draft (`setStore((s) => { s.list.push(p); s.active = p.id; })`); work that needs the DOM or
  the store as changed goes in `onFlush` (from a handler or an effect's apply) or an unowned
  `onSettled` (from a handler). Never `queueMicrotask` or `setTimeout(0)` to wait for the
  render: the flush is a microtask too, and theirs may run first. Two writes of one field in a
  frame land as the last: where the value between matters (the tour closed, then started
  afresh), put the second in `onFlush`.
- **`batch`** → nothing: a frame's writes land together. `flush()` applies them now. It is for
  imperative code that must read what it, or its caller, just wrote: the prover's guarded
  actions (`guard` in `state.tsx`), the workspace's queued calls (`work`), a pack's arrival.
  Never in an effect's apply or a computation, where it does nothing, nor in Solid's
  `action()`.
- **Store path setters** (`setStore("a", k, v)`, `produce`, `setStore({ … })`) → a draft:
  `setStore((s) => { s.a[k] = v; })`. 1.x merged an object set at a path; a draft assignment
  replaces it, so keep a field by `{ ...s.x, y }` or `Object.assign` (`setWork`,
  `Natural.tsx`). A new object is also a new identity, which an effect keyed on the old one
  reads as a change (the model view's seed: `addView` assigns into it). 1.x deleted a key set to
  `undefined`; 2.0 keeps it: `delete s.a[k]`. `unwrap` → `snapshot`, a plain copy of what was
  changed in place; a part left as it was is the very object, so never change a snapshot.
- **`createResource`** → `asked(source, ask)` (`asked.tsx`): a `createDeferred` with
  `loadingValue: undefined`, asked again when `source` changes. Undefined until the first
  answer, the last one kept while the next is asked, and no answer holds the rest of the page.
  `.loading` → `waiting(answer)`. An async `createMemo` read outside `<Loading on={…}>` holds
  every write of its frame until it lands: the stage would wait on the worker, so the island
  has none.
- **`Ctx.Provider`** → `<Ctx value={…}>`; `createContext<T>()` throws without one.
- **`use:` directives, `ref` callbacks with cleanup** → a ref runs unowned, before the element
  is in the document. Set an element up in `onSettled` in the component body (`let el!` and
  `ref={el}`), returning its cleanup; or a factory whose setup half runs owned. An element
  placed by what is around it (an overlay by its anchor) is placed in an effect's apply, whose
  compute reads what decides the place.
- **Attributes** → HTML's lowercase names (`tabindex`, `maxlength`); `class`, which takes a
  string, an object or an array (no `classList`); `onClick` and the other camelCase handlers
  (no `on:`, `oncapture:`, `attr:`, `bool:`). A boolean is an attribute present or absent, so
  an `aria-*` state goes through `aria()` (`ui.tsx`): `aria-pressed={aria(on())}` writes
  "true" or "false". So does every attribute whose value is the text "true" or "false":
  `spellcheck="false"`, never `{false}`, which takes the attribute away.
- **Handlers bind once**: decide inside the handler (`onClick={() => (a() ? f : g)()}`).
- **Imports** → `solid-js` for the reactive core and the store (`createStore`, `snapshot`);
  `@solidjs/web` for `Portal`, `render` and the `JSX` type (`import type { JSX }`).

## Inside the island

- **It renders in the browser alone** (`client:only`): no server render, no hydration.
  Storage, the URL and the worker are touched in `onSettled` and effects.
- **No `style` prop.** The `no-style-attributes` check fails the build on a `style`
  attribute. Live values go through the CSSOM in an effect's apply or a handler
  (`el.style.setProperty(...)`); state goes into `data-*` and `aria-*` attributes.
- **deduxit's SVG goes in with `innerHTML`** into a host element (`role="img"`); the clickable
  formulas are HTML buttons over it.
- **Animation** is `element.animate()` or a CSS transition, after checking
  `prefers-reduced-motion`; never Motion.
- **Every interaction gets a Playwright test that drives it**; the production build drops the
  dev diagnostics, so a change is also tried on the dev server: `E2E_DEV=1 e2e` (above), and
  `dev` with the console open.

## Types

- `Component<P>`, `ParentComponent<P>`, `VoidComponent<P>`; `JSX.Element` from
  `@solidjs/web`.
- `Accessor<T>`, `Setter<T>`; a store's draft is its own type, so a field the setter writes is
  not `readonly`.
- `<Show when={user()}>{(u) => u().name}</Show>` narrows a nullable value; inside a draft
  callback a narrowing made outside is lost, so take the value into a `const` first.

## What Biome catches, and what it misses

- **It fails a `.tsx` on:** a destructured props parameter; a bare `.map` in JSX children;
  `className` and `htmlFor`; the same identifier spread twice.
- **It misses:** reads in the wrong place, writes read back at once, one-function effects and
  applies that return a value. `astro check` catches the 1.x names and setter forms, the dev
  server the rest.
- **`.ts` and `.astro` files may not import `solid-js` or `@solidjs/*`:** Solid code lives in
  `.tsx`, where this rule loads.
