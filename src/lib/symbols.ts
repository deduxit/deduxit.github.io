// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

/**
 * The symbols a formula field writes for its ASCII forms: each suite's connectives and
 * quantifiers, and Greek and Hebrew letters by their names after a backslash (`\alpha` for α).
 * A form turns into its symbol as it is typed (`replacement`), on Lean's rule: at once where no
 * longer form could still follow, otherwise at the next character that continues none. A word
 * (`forall`, `top`) waits for the character after it, so that an atom such as `topic` can be
 * typed. Plain data and text, no Solid; `symbols.test.ts` reads every replacement through
 * deduxit's module.
 */

import { typingOf, useOf } from "./lambda";
import type { Calculus } from "./suites";

/** An ASCII form and the symbol it becomes. */
export interface Form {
  /** What the student types. */
  readonly ascii: string;
  /** What the field writes in its place, as deduxit prints it. */
  readonly symbol: string;
  /** What it is, in a word or two: the palette button's name and tip. */
  readonly name: string;
  /** A keyword: turns into its symbol only as a whole word, at the character after it. */
  readonly word?: boolean;
  /** A space typed right after the word is taken in with it (`forall x` gives `∀x`). */
  readonly absorbs?: boolean;
  /**
   * Where the form stands: `prefix` where a term starts (after `(`, `.`, a space after an
   * operator), `infix` right after an operand; anywhere when left out. Lambda-terms' `/\` is
   * a type abstraction Λ before a term and the conjunction ∧ between two types.
   */
  readonly at?: "prefix" | "infix";
  /** Typed only: the palette leaves it out (a second spelling, or a letter). */
  readonly hidden?: boolean;
  /** A Greek or Hebrew letter by its name after a backslash. */
  readonly letter?: boolean;
}

const NOT: Form = { ascii: "~", symbol: "¬", name: "not" };
const AND: Form = { ascii: "/\\", symbol: "∧", name: "and" };
const OR: Form = { ascii: "\\/", symbol: "∨", name: "or" };
const IMPLIES: Form = { ascii: "->", symbol: "→", name: "implies" };
const IFF: Form = { ascii: "<->", symbol: "↔", name: "if and only if" };
const TRUE: Form = { ascii: "true", symbol: "⊤", name: "true", word: true };
const FALSE: Form = { ascii: "false", symbol: "⊥", name: "false", word: true };
const FORALL: Form = { ascii: "forall", symbol: "∀", name: "for all", word: true, absorbs: true };
const EXISTS: Form = { ascii: "exists", symbol: "∃", name: "there is", word: true, absorbs: true };
const TURNSTILE: Form = { ascii: "|-", symbol: "⊢", name: "entails" };

const TENSOR: Form = { ascii: "*", symbol: "⊗", name: "tensor" };
const PAR: Form = { ascii: "|", symbol: "⅋", name: "par" };
const PAR_WORD: Form = { ascii: "par", symbol: "⅋", name: "par", word: true, hidden: true };
const WITH: Form = { ascii: "&", symbol: "&", name: "with" };
const PLUS: Form = { ascii: "+", symbol: "⊕", name: "plus" };
const LOLLIPOP: Form = { ascii: "-o", symbol: "⊸", name: "linear implication" };
const OF_COURSE: Form = { ascii: "!", symbol: "!", name: "of course" };
const WHY_NOT: Form = { ascii: "?", symbol: "?", name: "why not" };
const ONE: Form = { ascii: "1", symbol: "1", name: "one" };
const BOTTOM: Form = { ascii: "bot", symbol: "⊥", name: "bottom", word: true };
const TOP: Form = { ascii: "top", symbol: "⊤", name: "top", word: true };
const ZERO: Form = { ascii: "0", symbol: "0", name: "zero" };
const DUAL: Form = { ascii: "~", symbol: "~", name: "negation" };

const BOX: Form = { ascii: "[]", symbol: "□", name: "necessarily" };
const DIAMOND: Form = { ascii: "<>", symbol: "◇", name: "possibly" };

const LAMBDA: Form = { ascii: "\\", symbol: "λ", name: "lambda" };
const TYPE_LAMBDA: Form = { ascii: "/\\", symbol: "Λ", name: "type abstraction", at: "prefix" };
const TYPE_AND: Form = { ...AND, at: "infix" };

/** The Greek letters by their names, lower case; each capitalised name gives the capital. */
const GREEK: readonly (readonly [string, string, string])[] = [
  ["alpha", "α", "Α"],
  ["beta", "β", "Β"],
  ["gamma", "γ", "Γ"],
  ["delta", "δ", "Δ"],
  ["epsilon", "ε", "Ε"],
  ["zeta", "ζ", "Ζ"],
  ["eta", "η", "Η"],
  ["theta", "θ", "Θ"],
  ["iota", "ι", "Ι"],
  ["kappa", "κ", "Κ"],
  ["lambda", "λ", "Λ"],
  ["mu", "μ", "Μ"],
  ["nu", "ν", "Ν"],
  ["xi", "ξ", "Ξ"],
  ["omicron", "ο", "Ο"],
  ["pi", "π", "Π"],
  ["rho", "ρ", "Ρ"],
  ["sigma", "σ", "Σ"],
  ["tau", "τ", "Τ"],
  ["upsilon", "υ", "Υ"],
  ["phi", "φ", "Φ"],
  ["chi", "χ", "Χ"],
  ["psi", "ψ", "Ψ"],
  ["omega", "ω", "Ω"],
];

/** The Hebrew letters mathematics uses, by their names in TeX; they have no case. */
const HEBREW: readonly (readonly [string, string])[] = [
  ["aleph", "ℵ"],
  ["beth", "ℶ"],
  ["gimel", "ℷ"],
  ["daleth", "ℸ"],
];

/** Every letter by its name after a backslash: `\alpha` α, `\Alpha` Α, `\aleph` ℵ. */
export const LETTERS: readonly Form[] = [
  ...GREEK.flatMap(([name, small, capital]) => [
    { ascii: `\\${name}`, symbol: small, name, hidden: true, letter: true },
    {
      ascii: `\\${name[0]?.toUpperCase()}${name.slice(1)}`,
      symbol: capital,
      name: `capital ${name}`,
      hidden: true,
      letter: true,
    },
  ]),
  ...HEBREW.map(([name, symbol]) => ({
    ascii: `\\${name}`,
    symbol,
    name,
    hidden: true,
    letter: true,
  })),
];

/** A calculus's forms: what its palette offers, in order, then what is typed only. */
export function formsOf(c: Calculus): readonly Form[] {
  if (c.suite === "ordinary")
    return [NOT, AND, OR, IMPLIES, IFF, TRUE, FALSE, FORALL, EXISTS, TURNSTILE];
  if (c.suite === "modal")
    return [BOX, DIAMOND, NOT, AND, OR, IMPLIES, IFF, TRUE, FALSE, TURNSTILE];
  if (c.suite === "lambda") {
    const typing = typingOf(c.calculus);
    if (typing === "untyped") return [LAMBDA, TURNSTILE];
    const types =
      useOf(c.calculus) === "simple"
        ? [IMPLIES, NOT, typing === "system_f" ? TYPE_AND : AND, OR, IFF]
        : [LOLLIPOP, TENSOR, WITH, PLUS, OF_COURSE];
    return typing === "system_f"
      ? [LAMBDA, TYPE_LAMBDA, FORALL, ...types, TURNSTILE]
      : [LAMBDA, ...types, TURNSTILE];
  }
  if (c.suite === "linear") {
    // The Lambek calculus is read from a session; its typed text has no division.
    if (c.mode === "lambek" || c.mode === "lambek-star") return [TENSOR, TURNSTILE];
    if (c.mode.startsWith("intuitionistic"))
      return [TENSOR, WITH, PLUS, LOLLIPOP, OF_COURSE, ONE, TOP, ZERO, FORALL, EXISTS, TURNSTILE];
    return [
      TENSOR,
      PAR,
      WITH,
      PLUS,
      LOLLIPOP,
      OF_COURSE,
      WHY_NOT,
      DUAL,
      ONE,
      BOTTOM,
      TOP,
      ZERO,
      FORALL,
      EXISTS,
      TURNSTILE,
      PAR_WORD,
    ];
  }
  return [];
}

/** What a calculus's palette shows: its forms the palette offers. */
export const paletteOf = (c: Calculus): readonly Form[] => formsOf(c).filter((f) => !f.hidden);

/** The forms the field replaces as typed: those whose symbol differs, and the letters. */
export function typedForms(c: Calculus): readonly Form[] {
  return [...formsOf(c), ...LETTERS].filter((f) => f.symbol !== f.ascii);
}

/** Whether lambda-terms read a backslash as λ, which then ends where its name does. */
const binds = (c: Calculus) => c.suite === "lambda";

/** A character that continues a name: a letter, a digit, `_` or `'`. */
const NAMED = /[\p{L}\p{N}_']/u;

/** A replacement the field makes: the text from `start` to `end` as typed becomes `text`. */
export interface Replacement {
  readonly start: number;
  readonly end: number;
  /** What stood there as typed, which Backspace right after brings back. */
  readonly typed: string;
  readonly text: string;
}

/** Whether `ascii` stands where `form` may: as a whole word, before or after an operand. */
function fits(form: Form, text: string, start: number): boolean {
  const before = text.slice(0, start);
  if (form.word && NAMED.test(before.at(-1) ?? "")) return false;
  if (!form.at) return true;
  const last = before.trimEnd().at(-1) ?? "";
  const infix = /[\p{L}\p{N}_')\]]/u.test(last);
  return form.at === (infix ? "infix" : "prefix");
}

/**
 * What the field replaces after a character was typed at `caret - 1`: the longest form that
 * ends at the caret and that no longer form could extend; else the form typed just before the
 * new character, where the character continues no form (`|` then a space gives `⅋ `), a word
 * once a character that continues no name follows it, or, in lambda-terms, a backslash whose
 * name the character ended (`\x.` gives `λx.`). In lambda-terms a letter's name waits as a
 * word does, since `\pi.` binds a variable `pi`: it is the letter unless `.` or `:` follows.
 * Text before `floor` was given back by Backspace and is left as it is. Null where nothing is
 * replaced.
 */
export function replacement(
  text: string,
  caret: number,
  c: Calculus,
  floor = 0,
): Replacement | null {
  const forms = typedForms(c);
  const from = floor <= caret - 1 ? floor : 0;
  const typed = text.slice(from, caret);
  const longer = (prefix: string) =>
    forms.some((f) => f.ascii.length > prefix.length && f.ascii.startsWith(prefix));
  const prefixOfAny = (prefix: string) => forms.some((f) => f.ascii.startsWith(prefix));
  /** A form replaced only at the character after it: a keyword, and in lambda-terms a letter. */
  const waits = (f: Form) => f.word || (binds(c) && f.letter);

  // A form complete at the caret, which no longer form could extend.
  const complete = forms
    .filter(
      (f) =>
        !waits(f) &&
        typed.endsWith(f.ascii) &&
        !longer(f.ascii) &&
        fits(f, text, caret - f.ascii.length),
    )
    .sort((a, b) => b.ascii.length - a.ascii.length)[0];
  if (complete)
    return {
      start: caret - complete.ascii.length,
      end: caret,
      typed: complete.ascii,
      text: complete.symbol,
    };

  // A form that waited before the character just typed.
  const next = typed.at(-1) ?? "";
  const before = typed.slice(0, -1);
  const end = caret - 1;
  if (!NAMED.test(next)) {
    // A binder's name ends at its `.` or `:`, a letter's name too.
    const bound = /\\[\p{L}_][\p{L}\p{N}_']*$/u.exec(before);
    if (binds(c) && bound && (next === "." || next === ":"))
      return {
        start: end - bound[0].length,
        end: caret,
        typed: bound[0] + next,
        text: `λ${bound[0].slice(1)}${next}`,
      };
    const word = forms
      .filter((f) => waits(f) && before.endsWith(f.ascii) && fits(f, text, end - f.ascii.length))
      .sort((a, b) => b.ascii.length - a.ascii.length)[0];
    if (word) {
      const taken = word.absorbs && next === " ";
      return {
        start: end - word.ascii.length,
        end: caret,
        typed: word.ascii + next,
        text: word.symbol + (taken ? "" : next),
      };
    }
  }
  for (let length = Math.min(before.length, 8); length >= 1; length--) {
    const pending = before.slice(before.length - length);
    if (!longer(pending) || prefixOfAny(pending + next)) continue;
    const start = end - length;
    const form = forms.find((f) => !waits(f) && f.ascii === pending && fits(f, text, start));
    if (form)
      return {
        start,
        end: caret,
        typed: pending + next,
        text: form.symbol + next,
      };
    if (binds(c) && pending.startsWith("\\") && /^\\[\p{L}]*$/u.test(pending))
      return {
        start,
        end: caret,
        typed: pending + next,
        text: `λ${pending.slice(1)}${next}`,
      };
    return null;
  }
  return null;
}
