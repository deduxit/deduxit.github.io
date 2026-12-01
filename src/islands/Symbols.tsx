// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

/**
 * A formula field's symbols: the ASCII forms it turns into symbols as they are typed, Backspace
 * right after a change bringing the typed text back, and the palette that inserts a suite's
 * symbols at the caret. The field stays a plain <input>, so editing, selection, paste, IME
 * composition and screen readers are the browser's own; the face of its text is
 * `--font-formula` (formula.css).
 */

import { createSignal, For, onCleanup, Show } from "solid-js";
import type { Calculus } from "../lib/suites";
import { type Form, paletteOf, type Replacement, replacement } from "../lib/symbols";
import { Sign } from "./Signs";
import { rove } from "./ui";

/**
 * Writes `text` over the field's `start` to `end` as typing would: through the editing
 * command, so that the browser's undo takes it back as one step, else by `setRangeText` and an
 * input event of its own where a browser refuses the command.
 */
function write(field: HTMLInputElement, start: number, end: number, text: string) {
  field.setSelectionRange(start, end);
  // The one call that keeps the browser's undo history; deprecated, with no successor.
  if (document.execCommand("insertText", false, text)) return;
  field.setRangeText(text, start, end, "end");
  field.dispatchEvent(
    new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: text }),
  );
}

/**
 * Makes a field write its calculus's symbols as their ASCII forms are typed (a `ref`): after
 * each character typed, outside an IME's composition, the form it completes is replaced; a
 * Backspace right after a replacement brings back what was typed, which the next character
 * then leaves as it is. Paste and the browser's own undo are left alone.
 */
export function symbolField(field: HTMLInputElement, calculus: () => Calculus | undefined) {
  /** The last replacement and the field's text after it, while Backspace can still undo it. */
  let last: (Replacement & { value: string }) | null = null;
  /** Where text given back by Backspace ends, and the field's text up to there then. */
  let floor = { at: 0, text: "" };
  /** True while the field writes, so that its own input events are not read as typing. */
  let writing = false;

  const replace = () => {
    const c = calculus();
    const caret = field.selectionStart;
    if (!c || caret === null || caret !== field.selectionEnd) return;
    const kept = field.value.slice(0, floor.at) === floor.text ? floor.at : 0;
    const found = replacement(field.value, caret, c, kept);
    if (!found) return;
    writing = true;
    try {
      write(field, found.start, found.end, found.text);
    } finally {
      writing = false;
    }
    last = { ...found, value: field.value };
  };

  const input = (event: Event) => {
    if (writing) return;
    last = null;
    const typed = event as InputEvent;
    if (typed.inputType !== "insertText") floor = { at: 0, text: "" };
    if (typed.inputType === "insertText" && !typed.isComposing) replace();
  };
  // A composition's text is the IME's until it ends; then it is read as typed.
  const composed = () => queueMicrotask(replace);
  const before = (event: InputEvent) => {
    const undo = last;
    if (event.inputType !== "deleteContentBackward" || !undo) return;
    const end = undo.start + undo.text.length;
    const at = field.selectionStart;
    if (field.value !== undo.value || at !== end || field.selectionEnd !== end) return;
    event.preventDefault();
    last = null;
    writing = true;
    try {
      write(field, undo.start, end, undo.typed);
    } finally {
      writing = false;
    }
    const back = undo.start + undo.typed.length;
    floor = { at: back, text: field.value.slice(0, back) };
  };
  field.addEventListener("input", input);
  field.addEventListener("compositionend", composed);
  field.addEventListener("beforeinput", before);
  onCleanup(() => {
    field.removeEventListener("input", input);
    field.removeEventListener("compositionend", composed);
    field.removeEventListener("beforeinput", before);
  });
}

/** Inserts a symbol at the field's caret, over its selection, and gives the field the focus. */
function insert(field: HTMLInputElement | undefined, text: string) {
  if (!field) return;
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  field.focus();
  write(field, start, end, text);
}

/** What a calculus's help shows as typed, and what the field turns it into. */
function example(c: Calculus): { typed: string; shown: string } {
  if (c.suite === "lambda") return { typed: "\\x.", shown: "λx." };
  if (c.suite === "modal") return { typed: "[]", shown: "□" };
  if (c.suite === "ordinary") return { typed: "->", shown: "→" };
  if (c.suite === "linear" && c.mode.startsWith("lambek")) return { typed: "*", shown: "⊗" };
  return { typed: "-o", shown: "⊸" };
}

/** A palette button's name: its symbol, its ASCII form where that differs, and what it is. */
const named = (f: Form) =>
  f.symbol === f.ascii ? `${f.symbol}, ${f.name}` : `${f.symbol} ${f.ascii}, ${f.name}`;

/**
 * The symbols of a field's calculus, shown under its disclosure button: a sentence on what to
 * type, and a toolbar (one stop of Tab, the arrow keys move) whose buttons insert each
 * connective and quantifier at the field's caret, its symbol in the math font (a connective is
 * math, `0` and `&` too) over its ASCII form in the field's face. A press with the pointer leaves
 * the focus in the field. Over the stage (`stage`), the card shortens it.
 */
export function SymbolBar(props: {
  id: string;
  calculus: Calculus;
  field: () => HTMLInputElement | undefined;
  stage?: boolean;
}) {
  const shown = () => example(props.calculus);
  // The stage ends above the card, as a panel narrows it: the drawing's buttons stay clear of it.
  const measured = (el: HTMLDivElement) => {
    if (!props.stage) return;
    // Found once the card is in the page, and kept for its removal, when it is no longer there.
    let area: HTMLElement | null = null;
    const said = new ResizeObserver(() => {
      area ??= el.closest<HTMLElement>(".stage-area");
      area?.style.setProperty("--size-symbols", `${el.offsetHeight}px`);
    });
    said.observe(el);
    onCleanup(() => {
      said.disconnect();
      area?.style.removeProperty("--size-symbols");
    });
  };
  return (
    <div class="symbols" id={props.id} ref={measured}>
      <p class="symbols-help">
        Type <code class="m-in">{shown().typed}</code> and it becomes{" "}
        <span class="m-in">{shown().shown}</span>, or press a symbol; Backspace right after undoes
        the change. A Greek letter is its name after a backslash: <code class="m-in">\alpha</code>{" "}
        gives <span class="m-in">α</span>.
      </p>
      <div
        class="symbols-bar"
        role="toolbar"
        aria-label="Symbols"
        onKeyDown={(event) => rove(event, false)}
        onFocusIn={(event) => {
          for (const b of event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-rove]"))
            b.tabIndex = b === event.target ? 0 : -1;
        }}
      >
        <For each={paletteOf(props.calculus)}>
          {(f, i) => (
            <button
              type="button"
              class="symbol"
              data-rove
              tabIndex={i() === 0 ? 0 : -1}
              aria-label={named(f)}
              data-tip={f.name}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insert(props.field(), f.symbol)}
            >
              <span class="symbol-sign m">{f.symbol}</span>
              <Show when={f.ascii !== f.symbol}>
                {" "}
                <span class="symbol-ascii m-in">{f.ascii}</span>
              </Show>
            </button>
          )}
        </For>
      </div>
    </div>
  );
}

/**
 * A field's symbols behind a disclosure button of their own, the card right after it: beside a
 * formula field other than the bottom box (the cut formula, natural deduction's values).
 */
export function SymbolsDisclosure(props: {
  id: string;
  calculus: Calculus;
  field: () => HTMLInputElement | undefined;
}) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <button
        type="button"
        class="btn symbols-toggle"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={open() ? props.id : undefined}
        onClick={() => setOpen(!open())}
      >
        <Sign name="symbols" />
        <span>Symbols</span>
      </button>
      <Show when={open()}>
        <SymbolBar id={props.id} calculus={props.calculus} field={props.field} />
      </Show>
    </>
  );
}

/** The formula field that last had the focus inside a group of fields, for its symbols. */
export function lastField() {
  let last: HTMLInputElement | undefined;
  return {
    /** The group's `focusin`: keeps a formula field that takes the focus. */
    seen: (event: FocusEvent) => {
      if (event.target instanceof HTMLInputElement && event.target.classList.contains("m-in"))
        last = event.target;
    },
    field: () => last,
  };
}
