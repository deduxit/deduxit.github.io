// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

/**
 * A formula field's symbols: the spellings it turns into symbols as they are typed, Backspace
 * right after a change giving back what was typed less its last character, and the palette that
 * inserts a suite's symbols at the caret. The field stays a plain <input>, so editing,
 * selection, paste, IME composition and screen readers are the browser's own; its text is in
 * the math font (`.m-in`).
 */

import { createSignal, For, onCleanup, Show } from "solid-js";
import type { Calculus } from "../lib/suites";
import {
  type Form,
  paletteOf,
  quotable,
  type Replacement,
  replacement,
  spellingsOf,
} from "../lib/symbols";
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

/** A key that changes nothing by itself: a modifier, or one a phone's keyboard does not name. */
const QUIET = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "Unidentified"]);

/**
 * Makes a field write its calculus's symbols as their spellings are typed (a `ref`): after each
 * character typed, outside an IME's composition, the spelling it completes is replaced. A
 * Backspace right after a replacement gives back what was typed less its last character, as if
 * nothing had been replaced (`-o` gives `-`, `alpha` and a space `alpha`); any other key, a
 * press in the field or leaving it ends that. Paste and the browser's own undo are left alone.
 */
export function symbolField(field: HTMLInputElement, calculus: () => Calculus | undefined) {
  /** The last replacement and the field's text after it, while Backspace can still give it back. */
  let last: (Replacement & { value: string }) | null = null;
  /** True while the field writes, so that its own input events are not read as typing. */
  let writing = false;

  const replace = () => {
    const c = calculus();
    const caret = field.selectionStart;
    if (!c || caret === null || caret !== field.selectionEnd) return;
    const found = replacement(field.value, caret, c);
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
    if (typed.inputType === "insertText" && !typed.isComposing) replace();
  };
  // A composition's text is the IME's until it ends; then it is read as typed.
  const composed = () => queueMicrotask(replace);
  const before = (event: InputEvent) => {
    const undo = last;
    if (event.inputType !== "deleteContentBackward" || !undo) return;
    last = null;
    const end = undo.start + undo.text.length;
    if (field.value !== undo.value || field.selectionStart !== end || field.selectionEnd !== end)
      return;
    const back = undo.typed.slice(0, -1);
    // Where the browser's own Backspace gives the same text, it is left to do so.
    if (back === undo.text.slice(0, -1)) return;
    event.preventDefault();
    writing = true;
    try {
      write(field, undo.start, end, back);
    } finally {
      writing = false;
    }
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== "Backspace" && !QUIET.has(event.key)) last = null;
  };
  const leave = () => {
    last = null;
  };
  field.addEventListener("input", input);
  field.addEventListener("compositionend", composed);
  field.addEventListener("beforeinput", before);
  field.addEventListener("keydown", key);
  field.addEventListener("pointerdown", leave);
  field.addEventListener("blur", leave);
  onCleanup(() => {
    field.removeEventListener("input", input);
    field.removeEventListener("compositionend", composed);
    field.removeEventListener("beforeinput", before);
    field.removeEventListener("keydown", key);
    field.removeEventListener("pointerdown", leave);
    field.removeEventListener("blur", leave);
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

/**
 * A palette button's tip: what the symbol is, every way to type it, and how quotes keep its name
 * a word where one turns into it (`"and"`).
 */
const tipOf = (f: Form, c: Calculus) => {
  const ways = spellingsOf(f);
  if (ways.length === 0) return f.name;
  const word = quotable(f, c);
  const kept = word ? `; "${word}" stays a word` : "";
  return `${f.name}: type ${ways.join(" or ")}${kept}`;
};

/** The tip of a field's symbols button: what it opens, and how to keep a name a word. */
export const SYMBOLS_TIP = 'Symbols; "alpha" in quotes stays a word';

/** Whether the browser places an element by its anchor (CSS anchor positioning). */
const anchored = () =>
  typeof CSS !== "undefined" && CSS.supports("position-area", "block-end") === true;

/**
 * Places the card by its anchor where the browser cannot: under it, or over it where there is
 * more room there (`above` the other way round), its start at the anchor's start (`above`: its
 * end at the anchor's end), kept in the window. It looks again at every frame while open, as an
 * anchor moves without an event of its own (a popover placed after the window resized). Hidden
 * until first placed; returns what stops it.
 */
function follow(card: HTMLElement, anchor: HTMLElement, above: boolean): () => void {
  const gap = 4;
  let frame = 0;
  const place = () => {
    const a = anchor.getBoundingClientRect();
    const height = card.offsetHeight;
    const width = card.offsetWidth;
    const fitsBelow = window.innerHeight - a.bottom >= height + gap;
    const fitsAbove = a.top >= height + gap;
    const up = above ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove;
    // Its start at the anchor's start, or its end at the anchor's end where the window ends
    // first (`above` the other way round), as `flip-inline` does; then kept in the window.
    const atStart = a.left + width <= innerWidth - gap;
    const atEnd = a.right - width >= gap;
    const toEnd = above ? atEnd || !atStart : !atStart && atEnd;
    const left = Math.max(
      gap,
      Math.min(toEnd ? a.right - width : a.left, innerWidth - width - gap),
    );
    const top = `${up ? a.top - height - gap : a.bottom + gap}px`;
    if (card.style.top !== top) card.style.top = top;
    if (card.style.left !== `${left}px`) card.style.left = `${left}px`;
    card.style.visibility = "";
    frame = requestAnimationFrame(place);
  };
  card.style.margin = "0";
  card.style.visibility = "hidden";
  frame = requestAnimationFrame(place);
  return () => cancelAnimationFrame(frame);
}

/**
 * The symbols of a field's calculus, open under their disclosure button: a toolbar (one stop of
 * Tab, the arrow keys move) whose buttons insert each connective and quantifier at the field's
 * caret, in the math font. Each button is named by what its symbol is, and its tip lists the
 * ways to type it. The card lies over the page by its anchor (the bottom box: over it; another
 * field's button: under it, over it where there is no room), moving nothing. Escape (on the
 * card, in the field or on the button) closes it (`close`), the focus going back to the field;
 * so does a press outside, the focus back in the field unless the press took it. A press on a
 * symbol with the pointer leaves the focus in the field.
 */
export function SymbolBar(props: {
  id: string;
  calculus: Calculus;
  field: () => HTMLInputElement | undefined;
  anchor: () => HTMLElement | undefined;
  above?: boolean;
  close: () => void;
}) {
  const name = `--${props.id}`;
  const shut = () => {
    props.close();
    props.field()?.focus({ preventScroll: true });
  };
  const opened = (card: HTMLDivElement) => {
    const anchor = props.anchor();
    if (anchor && anchored()) {
      anchor.style.setProperty("anchor-name", name);
      card.style.setProperty("position-anchor", name);
      onCleanup(() => anchor.style.removeProperty("anchor-name"));
    } else if (anchor) onCleanup(follow(card, anchor, !!props.above));
    /** Whether a node is the card's own: the card, its field (as it is now) or its button. */
    const own = (node: Node | null) => {
      const toggle = document.querySelector(`[aria-controls="${props.id}"]`);
      return (
        !!node &&
        (card.contains(node) || !!props.field()?.contains(node) || !!toggle?.contains(node))
      );
    };
    // A press outside closes it. Where the press leaves the focus on nothing (a blank spot) and
    // it was in the card or the field, it goes back to the field; a press on a control keeps it.
    const pressed = (event: PointerEvent) => {
      if (own(event.target as Node)) return;
      const field = props.field();
      const had = card.contains(document.activeElement) || document.activeElement === field;
      props.close();
      if (had)
        setTimeout(() => {
          const now = document.activeElement;
          if (!now || now === document.body) field?.focus({ preventScroll: true });
        });
    };
    // Escape on the card, in its field or on its button closes it first, before their own.
    const escaped = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !own(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      shut();
    };
    document.addEventListener("pointerdown", pressed, true);
    document.addEventListener("keydown", escaped, true);
    onCleanup(() => {
      document.removeEventListener("pointerdown", pressed, true);
      document.removeEventListener("keydown", escaped, true);
    });
  };
  return (
    <div
      class="symbols"
      id={props.id}
      ref={opened}
      data-place={props.above ? "above" : "below"}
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
            aria-label={f.name}
            data-tip={tipOf(f, props.calculus)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insert(props.field(), f.symbol)}
          >
            <span class="m">{f.symbol}</span>
          </button>
        )}
      </For>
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
  /** Its sign alone, the size of the box's: beside the field, where a row more would be in the way. */
  icon?: boolean;
}) {
  const [open, setOpen] = createSignal(false);
  let button: HTMLButtonElement | undefined;
  return (
    <>
      <button
        ref={button}
        type="button"
        class={props.icon ? "box-symbols" : "btn symbols-toggle"}
        aria-label={props.icon ? "Symbols" : undefined}
        data-tip={SYMBOLS_TIP}
        aria-expanded={open() ? "true" : "false"}
        aria-controls={open() ? props.id : undefined}
        onClick={() => setOpen(!open())}
      >
        <Sign name="symbols" />
        <Show when={!props.icon}>
          <span>Symbols</span>
        </Show>
      </button>
      <Show when={open()}>
        <SymbolBar
          id={props.id}
          calculus={props.calculus}
          field={props.field}
          anchor={() => button}
          close={() => setOpen(false)}
        />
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
