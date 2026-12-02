// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

/**
 * The symbols a formula field writes as they are typed: each suite's connectives and
 * quantifiers, and Greek and Hebrew letters. A symbol has its ways of being typed (its
 * spellings): deduxit's own ASCII form where it has one (`->` for →), a name as a whole word, as
 * Typst's math mode writes it (`par` for ⅋, `alpha` for α), and LaTeX's name after a backslash
 * (`\alpha`). A spelling turns into its symbol on Lean's rule (`replacement`): at once where no
 * longer spelling could still follow, otherwise at the next character that continues none; a
 * name waits for the character after it, so that `alphabet` or `topic` is typed as it is.
 * Plain data and text, no Solid; `symbols.test.ts` reads every replacement through deduxit's
 * module.
 */

import { typingOf, useOf } from "./lambda";
import type { Calculus } from "./suites";

/** A symbol and the ways it is typed. */
export interface Form {
  /** What the field writes, as deduxit prints it. */
  readonly symbol: string;
  /** What it is, in a word or two: the palette button's accessible name. */
  readonly name: string;
  /** deduxit's own ASCII spelling, which it reads as it reads the symbol; none for a letter. */
  readonly ascii?: string;
  /** Other spellings: a name as a whole word (`par`), LaTeX's name after a backslash. */
  readonly names?: readonly string[];
  /** A space typed right after a name is taken in with it (`forall x` gives `∀x`). */
  readonly absorbs?: boolean;
  /**
   * Where the form stands: `prefix` where a term starts (after `(`, `.`, a space after an
   * operator), `infix` right after an operand; anywhere when left out. Lambda-terms' `/\` is
   * a type abstraction Λ before a term and the conjunction ∧ between two types.
   */
  readonly at?: "prefix" | "infix";
  /** Typed only: the palette leaves it out (a letter, or a sign as easily typed as shown). */
  readonly hidden?: boolean;
  /** A Greek or Hebrew letter: an atom's name. */
  readonly letter?: boolean;
}

const NOT: Form = { symbol: "¬", name: "not", ascii: "~", names: ["not", "\\neg", "\\lnot"] };
const AND: Form = { symbol: "∧", name: "and", ascii: "/\\", names: ["and", "\\land", "\\wedge"] };
const OR: Form = { symbol: "∨", name: "or", ascii: "\\/", names: ["or", "\\lor", "\\vee"] };
const IMPLIES: Form = { symbol: "→", name: "implies", ascii: "->", names: ["\\to"] };
const IFF: Form = {
  symbol: "↔",
  name: "if and only if",
  ascii: "<->",
  names: ["\\leftrightarrow"],
};
const TRUE: Form = { symbol: "⊤", name: "true", ascii: "true", names: ["top", "\\top"] };
const FALSE: Form = { symbol: "⊥", name: "false", ascii: "false", names: ["bot", "\\bot"] };
const FORALL: Form = {
  symbol: "∀",
  name: "for all",
  ascii: "forall",
  names: ["\\forall"],
  absorbs: true,
};
const EXISTS: Form = {
  symbol: "∃",
  name: "there is",
  ascii: "exists",
  names: ["\\exists"],
  absorbs: true,
};
const TURNSTILE: Form = { symbol: "⊢", name: "entails", ascii: "|-", names: ["\\vdash"] };

const TENSOR: Form = { symbol: "⊗", name: "tensor", ascii: "*", names: ["\\otimes"] };
const PAR: Form = { symbol: "⅋", name: "par", ascii: "|", names: ["par", "\\parr"] };
const WITH: Form = { symbol: "&", name: "with", ascii: "&" };
const PLUS: Form = { symbol: "⊕", name: "plus", ascii: "+", names: ["\\oplus"] };
const LOLLIPOP: Form = {
  symbol: "⊸",
  name: "linear implication",
  ascii: "-o",
  names: ["multimap", "\\multimap"],
};
const OF_COURSE: Form = { symbol: "!", name: "of course", ascii: "!", hidden: true };
const WHY_NOT: Form = { symbol: "?", name: "why not", ascii: "?", hidden: true };
const ONE: Form = { symbol: "1", name: "one", ascii: "1", hidden: true };
const BOTTOM: Form = { symbol: "⊥", name: "bottom", ascii: "bot", names: ["\\bot"] };
const TOP: Form = { symbol: "⊤", name: "top", ascii: "top", names: ["\\top"] };
const ZERO: Form = { symbol: "0", name: "zero", ascii: "0", hidden: true };
const DUAL: Form = { symbol: "~", name: "negation", ascii: "~" };

const BOX: Form = { symbol: "□", name: "necessarily", ascii: "[]", names: ["\\Box"] };
const DIAMOND: Form = { symbol: "◇", name: "possibly", ascii: "<>", names: ["\\Diamond"] };

const LAMBDA: Form = { symbol: "λ", name: "lambda", ascii: "\\", names: ["lambda", "\\lambda"] };
const TYPE_LAMBDA: Form = {
  symbol: "Λ",
  name: "type abstraction",
  ascii: "/\\",
  names: ["Lambda", "\\Lambda"],
  at: "prefix",
};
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

/** A letter typed by its name, as a word or after a backslash. */
const letter = (name: string, symbol: string, said = name): Form => ({
  symbol,
  name: said,
  names: [name, `\\${name}`],
  hidden: true,
  letter: true,
});

/** Every letter by its name: `alpha` or `\alpha` α, `Alpha` Α, `aleph` ℵ. */
export const LETTERS: readonly Form[] = [
  ...GREEK.flatMap(([name, small, capital]) => {
    const Name = `${name[0]?.toUpperCase()}${name.slice(1)}`;
    return [letter(name, small), letter(Name, capital, `capital ${name}`)];
  }),
  ...HEBREW.map(([name, symbol]) => letter(name, symbol)),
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
    ];
  }
  return [];
}

/**
 * The letters a calculus reads as atoms. In lambda-terms λ is the binder, and in System F Λ the
 * type abstraction: their names are those forms' names there.
 */
export function lettersOf(c: Calculus): readonly Form[] {
  if (c.suite !== "lambda") return LETTERS;
  const taken = new Set(formsOf(c).map((f) => f.symbol));
  return LETTERS.filter((f) => !taken.has(f.symbol));
}

/** What a calculus's palette shows: its forms the palette offers. */
export const paletteOf = (c: Calculus): readonly Form[] => formsOf(c).filter((f) => !f.hidden);

/** Every way a form is typed but its symbol itself: its ASCII form, then its names. */
export const spellingsOf = (f: Form): readonly string[] =>
  [...new Set([f.ascii, ...(f.names ?? [])])].filter(
    (s): s is string => s !== undefined && s !== f.symbol,
  );

/** A way of typing a symbol that the field replaces. */
interface Spelling {
  readonly text: string;
  readonly form: Form;
  /** A name of letters: replaced only as a whole word, at the character after it. */
  readonly word: boolean;
}

/** A name of letters alone, which turns into its symbol only as a whole word. */
const WORD = /^\p{L}+$/u;

/** The words a suite holds as its own, which it refuses quoted too (`"par"` in linear logic). */
function keywordsOf(c: Calculus): ReadonlySet<string> {
  if (c.suite === "linear") return new Set(["par", "top", "bot", "forall", "exists"]);
  if (c.suite === "lambda") return new Set(["forall"]);
  return new Set(["true", "false", "top", "bot", "forall", "exists"]);
}

/**
 * The name of a form that quotes keep as a word (`"and"` stays the atom `and`): its first name
 * of letters that the suite does not hold as a keyword, if any.
 */
export const quotable = (f: Form, c: Calculus): string | undefined =>
  spellingsOf(f).find((s) => WORD.test(s) && !keywordsOf(c).has(s));

/** The spellings the field replaces in a calculus: its forms' and its letters'. */
function spellings(c: Calculus): readonly Spelling[] {
  return [...formsOf(c), ...lettersOf(c)].flatMap((form) =>
    spellingsOf(form).map((text) => ({ text, form, word: WORD.test(text) })),
  );
}

/** Whether lambda-terms read a backslash as λ, which then ends where its name does. */
const binds = (c: Calculus) => c.suite === "lambda";

/**
 * Whether a name takes sub- and superscripts as typed (`p_1` gives `p₁`). Not in lambda-terms:
 * there deduxit reads `x₁` as the variable `x1`, so `x_1` would turn into another name than the
 * one typed.
 */
export const scripted = (c: Calculus) => c.suite !== "lambda";

/** The subscript digits, `₀` to `₉`. */
const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";
/** The superscript digits, `⁰` to `⁹`. */
const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
/**
 * The index letters a subscript takes, each as Unicode writes it below the line: `p_i` gives
 * `pᵢ`. Only these, so that a name such as `is_a` or `has_x` stays as typed.
 */
const INDICES: Readonly<Record<string, string>> = { i: "ᵢ", j: "ⱼ", k: "ₖ", m: "ₘ", n: "ₙ" };

/**
 * A name typed with a script at its end (`p_1`, `A^2`, `alpha_i`), the name a whole word: its
 * name, `_` or `^`, and the digits or the index letter. A superscript takes digits alone, since
 * linear logic's `A^` is a negation.
 */
const SCRIPTED = /(?<![\p{L}\p{N}_'\\])(\p{L}[\p{L}\p{N}_']*?)(?:_([0-9]+|[ijkmn])|\^([0-9]+))$/u;

/** The name a script ends written with it: `_12` as `₁₂`, `_i` as `ᵢ`, `^2` as `²`. */
function scriptOf(sub: string | undefined, sup: string | undefined): string {
  if (sup) return [...sup].map((d) => SUPERSCRIPT[Number(d)]).join("");
  if (sub && INDICES[sub]) return INDICES[sub];
  return [...(sub ?? "")].map((d) => SUBSCRIPT[Number(d)]).join("");
}

/** A character that continues a name: a letter, a digit, `_` or `'`. */
const NAMED = /[\p{L}\p{N}_']/u;

/** A replacement the field makes: the text from `start` to `end` as typed becomes `text`. */
export interface Replacement {
  readonly start: number;
  readonly end: number;
  /** What stood there as typed; Backspace right after gives it back less its last character. */
  readonly typed: string;
  readonly text: string;
}

/** Whether a spelling stands where its form may: as a whole word, before or after an operand. */
function fits(s: Spelling, text: string, start: number): boolean {
  const before = text.slice(0, start);
  // A word stands alone: no name and no backslash before it (`\mu` is LaTeX's, not `mu`).
  if (s.word && /[\p{L}\p{N}_'\\]/u.test(before.at(-1) ?? "")) return false;
  if (!s.form.at) return true;
  const last = before.trimEnd().at(-1) ?? "";
  const infix = /[\p{L}\p{N}_')\]]/u.test(last);
  return s.form.at === (infix ? "infix" : "prefix");
}

/**
 * What the field replaces after a character was typed at `caret - 1`: the longest spelling that
 * ends at the caret and that no longer one could extend; else the spelling typed just before
 * the new character, where the character continues none (`|` then a space gives `⅋ `), a name
 * once a character that continues no name follows it (`alpha` then a space gives `α `), or, in
 * lambda-terms, a backslash whose name the character ended (`\x.` gives `λx.`, `\pi.` `λπ.`).
 * In lambda-terms every name after a backslash waits as a word does, since `\to.` binds a
 * variable `to`. A name's script turns with it at that character (`p_1` then a space gives
 * `p₁ `, `alpha_1` `α₁`). Between a quote and its closing quote nothing turns, and the closing
 * quote is no trigger: `"alpha"` stays the word deduxit reads as the atom `alpha`. Null where
 * nothing is replaced.
 */
export function replacement(text: string, caret: number, c: Calculus): Replacement | null {
  const all = spellings(c);
  const typed = text.slice(0, caret);
  // Inside quotes, or at the quote that closes them; the quote that opens them is a trigger.
  const open = (typed.match(/"/g) ?? []).length % 2 === 1;
  if (open !== typed.endsWith('"')) return null;
  const longer = (prefix: string) =>
    all.some((s) => s.text.length > prefix.length && s.text.startsWith(prefix));
  const prefixOfAny = (prefix: string) => all.some((s) => s.text.startsWith(prefix));
  /** A spelling replaced only at the character after it: a name (in lambda-terms `\to` too). */
  const waits = (s: Spelling) => s.word || (binds(c) && /^\\\p{L}+$/u.test(s.text));

  // A spelling complete at the caret, which no longer one could extend.
  const complete = all
    .filter(
      (s) =>
        !waits(s) &&
        typed.endsWith(s.text) &&
        !longer(s.text) &&
        fits(s, text, caret - s.text.length),
    )
    .sort((a, b) => b.text.length - a.text.length)[0];
  if (complete)
    return {
      start: caret - complete.text.length,
      end: caret,
      typed: complete.text,
      text: complete.form.symbol,
    };

  // A spelling that waited before the character just typed.
  const next = typed.at(-1) ?? "";
  const before = typed.slice(0, -1);
  const end = caret - 1;
  if (!NAMED.test(next)) {
    // A binder's name ends at its `.` or `:`; a letter's name there is the letter.
    const bound = /\\[\p{L}_][\p{L}\p{N}_']*$/u.exec(before);
    if (binds(c) && bound && (next === "." || next === ":")) {
      const name = bound[0].slice(1);
      const named = all.find((s) => s.word && s.form.letter && s.text === name);
      return {
        start: end - bound[0].length,
        end: caret,
        typed: bound[0] + next,
        text: `λ${named?.form.symbol ?? name}${next}`,
      };
    }
    const script = scripted(c) ? SCRIPTED.exec(before) : null;
    if (script) {
      const [whole, base = "", sub, sup] = script;
      const letter = all.find((s) => s.word && s.form.letter && s.text === base);
      return {
        start: end - whole.length,
        end: caret,
        typed: whole + next,
        text: (letter?.form.symbol ?? base) + scriptOf(sub, sup) + next,
      };
    }
    const name = all
      .filter((s) => waits(s) && before.endsWith(s.text) && fits(s, text, end - s.text.length))
      .sort((a, b) => b.text.length - a.text.length)[0];
    if (name) {
      const taken = name.form.absorbs && next === " ";
      return {
        start: end - name.text.length,
        end: caret,
        typed: name.text + next,
        text: name.form.symbol + (taken ? "" : next),
      };
    }
  }
  const most = Math.max(...all.map((s) => s.text.length));
  for (let length = Math.min(before.length, most); length >= 1; length--) {
    const pending = before.slice(before.length - length);
    if (!longer(pending) || prefixOfAny(pending + next)) continue;
    const start = end - length;
    const form = all.find((s) => !waits(s) && s.text === pending && fits(s, text, start));
    if (form)
      return {
        start,
        end: caret,
        typed: pending + next,
        text: form.form.symbol + next,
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
