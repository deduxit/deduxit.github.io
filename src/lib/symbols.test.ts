// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

import { describe, expect, it } from "vitest";
import { deduxitCalculus, type LambdaCalculus } from "./lambda";
import { type Calculus, lambda, linear, modal, ordinary } from "./suites";
import {
  type Form,
  formsOf,
  LETTERS,
  lettersOf,
  paletteOf,
  quotable,
  replacement,
  spellingsOf,
} from "./symbols";
import { deduxit } from "./testing";

/** The field's text after typing `keys` one by one, each replacement made as it comes. */
function typed(keys: string, c: Calculus): string {
  let text = "";
  for (const key of keys) {
    text += key;
    const r = replacement(text, text.length, c);
    if (r) text = text.slice(0, r.start) + r.text + text.slice(r.end);
  }
  return text;
}

const CLASSICAL = ordinary("classical");
const LINEAR = linear("classical");
const K = modal("K");

describe("typing turns each ASCII form into its symbol", () => {
  it.each([
    [CLASSICAL, "a -> b, b <-> a |- ~a /\\ b \\/ c", "a → b, b ↔ a ⊢ ¬a ∧ b ∨ c"],
    [CLASSICAL, "forall x. p(x) |- exists y. p(y)", "∀x. p(x) ⊢ ∃y. p(y)"],
    [CLASSICAL, "true, false |- trueish", "⊤, ⊥ ⊢ trueish"],
    [K, "[]p -> <>p, <>[]q", "□p → ◇p, ◇□q"],
    [K, "p <-> q", "p ↔ q"],
    [LINEAR, "a * b, c | d, e + f |- a -o b", "a ⊗ b, c ⅋ d, e ⊕ f ⊢ a ⊸ b"],
    [LINEAR, "a|b, top, bot, topic, bottom, a par b ", "a⅋b, ⊤, ⊥, topic, bottom, a ⅋ b "],
    [LINEAR, "!a & ?b, ~c^", "!a & ?b, ~c^"],
    [lambda("untyped"), "\\x. \\f. f x", "λx. λf. f x"],
    [lambda("simple"), "\\x:a /\\ b. \\y:~a. x", "λx:a ∧ b. λy:¬a. x"],
    [lambda("linear"), "\\x:a -o b * c. x", "λx:a ⊸ b ⊗ c. x"],
    [lambda("system_f"), "/\\X. \\x:X. x", "ΛX. λx:X. x"],
    [lambda("system_f"), "\\f:forall X. X -> X /\\ X. f", "λf:∀X. X → X ∧ X. f"],
  ])("%o: %s", (c, keys, shown) => {
    expect(typed(keys, c)).toBe(shown);
  });

  it("writes a letter by its name, as a whole word or after a backslash", () => {
    expect(typed("\\alpha, \\Omega |- \\aleph", CLASSICAL)).toBe("α, Ω ⊢ ℵ");
    expect(typed("\\pi \\Pi \\psi \\beth \\gimel \\daleth", LINEAR)).toBe("π Π ψ ℶ ℷ ℸ");
    expect(typed("alpha, Alpha |- pi ", CLASSICAL)).toBe("α, Α ⊢ π ");
    expect(typed("aleph beth gimel daleth ", LINEAR)).toBe("ℵ ℶ ℷ ℸ ");
    // Only a whole name: within a longer name, or before a digit, `_` or `'`, it is typed as is.
    expect(typed("alphabet, betas, p_x, pi1, pi' |- api ", CLASSICAL)).toBe(
      "alphabet, betas, p_x, pi1, pi' ⊢ api ",
    );
  });

  it("writes a connective by its name, as a whole word or after a backslash", () => {
    expect(typed("not a and b or c |- \\neg a \\land b \\lor c", CLASSICAL)).toBe(
      "¬ a ∧ b ∨ c ⊢ ¬ a ∧ b ∨ c",
    );
    expect(typed("top, bot, \\to |- a \\leftrightarrow b", CLASSICAL)).toBe("⊤, ⊥, → ⊢ a ↔ b");
    expect(typed("a multimap b, \\otimes, \\oplus, \\parr, par |- \\vdash ", LINEAR)).toBe(
      "a ⊸ b, ⊗, ⊕, ⅋, ⅋ ⊢ ⊢ ",
    );
    expect(typed("\\Box p, \\Diamond p", K)).toBe("□ p, ◇ p");
    expect(typed("\\mu, \\multimap", LINEAR)).toBe("μ, ⊸");
    // A name the suite does not read stays a name: linear logic has no `and`, ordinary no `par`.
    expect(typed("a and b, not c ", LINEAR)).toBe("a and b, not c ");
    expect(typed("a par b, a multimap b ", CLASSICAL)).toBe("a par b, a multimap b ");
    expect(typed("topic, nothing, order, android ", CLASSICAL)).toBe(
      "topic, nothing, order, android ",
    );
  });

  it("in lambda-terms reads a backslash as λ once its name ends, a letter's name where no binder ends", () => {
    const untyped = lambda("untyped");
    expect(typed("\\xi. \\x. x", untyped)).toBe("λξ. λx. x");
    expect(typed("\\alph. alph", untyped)).toBe("λalph. alph");
    // A binder named like a letter binds the letter, as the name is the letter elsewhere too.
    expect(typed("\\pi. pi ", untyped)).toBe("λπ. π ");
    expect(typed("\\lambdax. x", untyped)).toBe("λlambdax. x");
    expect(typed("\\lambda. lambda", untyped)).toBe("λlambda. lambda");
    expect(typed("\\to. to", lambda("simple"))).toBe("λto. to");
    expect(typed("\\f:\\alpha -> b. f", lambda("simple"))).toBe("λf:α → b. f");
    // `\/` is no name: it turns at once, a letter right after it too.
    expect(typed("\\x:a \\/b. x", lambda("simple"))).toBe("λx:a ∨b. x");
    expect(typed("lambda x. x ", untyped)).toBe("λ x. x ");
    expect(typed("Lambda X. \\x:X. x", lambda("system_f"))).toBe("Λ X. λx:X. x");
    // Elsewhere the name is the letter, once a character that ends it follows.
    expect(typed("\\x. \\pi x (\\alpha)", untyped)).toBe("λx. π x (α)");
    for (const [keys, ascii] of [
      ["\\pi. pi ", "\\π. π"],
      ["\\lambdax. x ", "\\lambdax. x"],
      ["lambda x. x ", "\\x. x"],
    ] as const) {
      expect(read(untyped, ascii)).not.toHaveProperty("refused");
      expect(read(untyped, typed(keys, untyped))).toEqual(read(untyped, ascii));
    }
  });

  it("leaves a quoted word as it is, its closing quote no trigger", () => {
    expect(typed('"alpha", "and" |- "pi" -> alpha ', CLASSICAL)).toBe('"alpha", "and" ⊢ "pi" → α ');
    expect(typed('"multimap" -o a ', LINEAR)).toBe('"multimap" ⊸ a ');
    // Nothing turns inside the quotes, `->` neither.
    expect(typed('"a->b', CLASSICAL)).toBe('"a->b');
    expect(replacement('"alpha"', 7, CLASSICAL)).toBeNull();
  });

  it("writes a name's sub- and superscript digits, and an index letter below the line", () => {
    expect(typed("p_1, q_12 |- A^2, alpha_1, p_i, x_n ", CLASSICAL)).toBe(
      "p₁, q₁₂ ⊢ A², α₁, pᵢ, xₙ ",
    );
    // Within a name, or with another letter, it stays as typed; linear logic's `A^` is a negation.
    expect(typed("p_1x, is_a, has_x, p_q, x^n ", CLASSICAL)).toBe("p_1x, is_a, has_x, p_q, x^n ");
    expect(typed("A^, B^2 ", LINEAR)).toBe("A^, B² ");
    // In lambda-terms `x₁` is the variable `x1`: `x_1` stays the name typed.
    expect(typed("\\x_1. x_1 ", lambda("untyped"))).toBe("λx_1. x_1 ");
    // Backspace right after gives back what was typed less its last character.
    expect(replacement("p_1 ", 4, CLASSICAL)).toEqual({
      start: 0,
      end: 4,
      typed: "p_1 ",
      text: "p₁ ",
    });
  });

  it("waits on a form a longer one may still become", () => {
    expect(replacement("a |", 3, LINEAR)).toBeNull();
    expect(replacement("a <-", 4, CLASSICAL)).toBeNull();
    expect(replacement("top", 3, LINEAR)).toBeNull();
    expect(replacement("alpha", 5, CLASSICAL)).toBeNull();
    expect(replacement("\\alp", 4, CLASSICAL)).toBeNull();
    expect(replacement("\\to", 3, CLASSICAL)).toBeNull();
    expect(typed("\\top, \\to ", CLASSICAL)).toBe("⊤, → ");
  });

  it("keeps what was typed, which Backspace gives back less its last character", () => {
    expect(replacement("a /\\", 4, CLASSICAL)).toEqual({
      start: 2,
      end: 4,
      typed: "/\\",
      text: "∧",
    });
    expect(replacement("a forall ", 9, CLASSICAL)).toEqual({
      start: 2,
      end: 9,
      typed: "forall ",
      text: "∀",
    });
    expect(replacement("alpha ", 6, CLASSICAL)).toEqual({
      start: 0,
      end: 6,
      typed: "alpha ",
      text: "α ",
    });
    // What Backspace leaves is as typed: the next character turns it as any typing would.
    expect(replacement("a -", 3, LINEAR)).toBeNull();
    expect(replacement("alpha", 5, CLASSICAL)).toBeNull();
  });
});

/**
 * A statement of a calculus that uses one form, written with `at` (its ASCII form, or another
 * spelling the test types): a connective between atoms, an operator before one, a constant, a
 * quantifier, a binder. A name before an atom takes a space, so that it stays a word of its own.
 */
function sampleOf(c: Calculus, f: Form, at: string): string {
  const kind = f.ascii ?? "";
  const unary = ["~", "[]", "<>", "!", "?"].includes(kind);
  const constant = ["true", "false", "top", "bot", "1", "0"].includes(kind);
  const quantifier = kind === "forall" || kind === "exists";
  const op = /\p{L}$/u.test(at) ? `${at} ` : at;
  if (c.suite === "lambda") {
    const untyped = c.calculus.startsWith("untyped");
    if (kind === "|-") return untyped ? `f, x ${at} f x` : `x : a ${at} x`;
    if (kind === "\\") return untyped ? `${op}x. x` : `${op}x:a. x`;
    if (kind === "/\\" && f.at === "prefix") return `${op}X. \\x:X. x`;
    if (quantifier) return `\\f:${op}X. X. f`;
    if (unary) return `\\x:${op}a. x`;
    return `\\x:a ${at} b. x`;
  }
  const side = unary ? `${op}a` : constant ? at : quantifier ? `${op}x. p(x)` : `a ${at} b`;
  // The turnstile as its symbol, so that a form within `|-` (linear logic's `|`) is the form's alone.
  return kind === "|-" ? `a ${at} a` : `${side} ⊢ ${side}`;
}

/** What deduxit reads a statement as, its echoed text left out, or its refusal. */
function read(c: Calculus, text: string): unknown {
  const call = () => {
    if (c.suite === "ordinary") return deduxit.ordinary_read(text, c.logic, "{}");
    if (c.suite === "modal") return deduxit.modal_read(text, c.system, "{}");
    if (c.suite === "lambda") return deduxit.lambda_read(text, deduxitCalculus(c.calculus), "{}");
    if (c.suite === "linear") return deduxit.read_as(text, c.mode, "{}");
    throw new Error(`no reader for ${c.suite}`);
  };
  const strip = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(strip)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([k]) => k !== "text")
              .map(([k, x]) => [k, strip(x)]),
          )
        : v;
  try {
    return strip(JSON.parse(call()));
  } catch (error) {
    return { refused: String(error) };
  }
}

const CALCULI: readonly Calculus[] = [
  ordinary("classical"),
  ordinary("intuitionistic"),
  modal("K"),
  linear("classical"),
  linear("affine"),
  linear("intuitionistic"),
  linear("cyclic"),
  linear("lambek"),
  ...(
    [
      "simple",
      "linear",
      "affine",
      "untyped",
      "system_f",
      "system_f_linear",
    ] satisfies LambdaCalculus[]
  ).map(lambda),
];

const label = (c: Calculus) => `${c.suite} ${Object.values(c)[2]}`;

describe("every spelling reads through deduxit as its form's ASCII form", () => {
  for (const c of CALCULI)
    describe(label(c), () => {
      const cases = formsOf(c).flatMap((f) =>
        [...new Set([f.ascii ?? "", ...spellingsOf(f)])].map((s) => [s, f] as const),
      );
      it.each(cases)("%s", (spelling, f) => {
        const ascii = sampleOf(c, f, f.ascii ?? "");
        const sample = sampleOf(c, f, spelling);
        const asTyped = typed(`${sample} `, c);
        const asPressed = ascii.split(f.ascii ?? "").join(f.symbol);
        const expected = read(c, ascii);
        expect(expected).not.toHaveProperty("refused");
        if (spelling !== f.symbol) expect(asTyped).not.toContain(spelling);
        expect(read(c, asTyped)).toEqual(expected);
        expect(read(c, asPressed)).toEqual(expected);
      });
    });

  it.each(LETTERS.flatMap((f) => spellingsOf(f).map((s) => [s, f] as const)))(
    "%s is an atom of its own",
    (spelling, f) => {
      for (const c of [ordinary("classical"), modal("K"), linear("classical")]) {
        const text = typed(`${spelling} |- ${spelling} `, c);
        expect(text).toBe(`${f.symbol} ⊢ ${f.symbol} `);
        expect(JSON.stringify(read(c, text))).toContain(`"${f.symbol}"`);
      }
      // In lambda-terms λ is the binder: its name writes the binder, no variable.
      for (const c of CALCULI.filter((c) => c.suite === "lambda")) {
        if (!lettersOf(c).includes(f)) continue;
        const term = typed(`\\x. ${spelling} x `, c);
        expect(term).toContain(f.symbol);
        if (c.suite === "lambda" && c.calculus === "untyped")
          expect(read(c, term)).not.toHaveProperty("refused");
      }
    },
  );

  it("offers in each palette only what the suite reads", () => {
    for (const c of CALCULI) for (const f of paletteOf(c)) expect(f.hidden).toBeFalsy();
  });

  it("reads a quoted name as the atom it names, and refuses a quoted keyword", () => {
    for (const c of CALCULI.filter((c) => c.suite !== "lambda" && c !== linear("lambek")))
      for (const f of formsOf(c)) {
        const word = quotable(f, c);
        if (!word) continue;
        const text = typed(`"${word}" |- "${word}" `, c);
        expect(text, label(c)).toBe(`"${word}" ⊢ "${word}" `);
        expect(read(c, text), `${label(c)} "${word}"`).not.toHaveProperty("refused");
        expect(JSON.stringify(read(c, text)), `${label(c)} "${word}"`).toContain(`"${word}"`);
      }
    // In lambda-terms a quoted name is a variable, or in a typed calculus a type's atom.
    for (const c of CALCULI.filter((c) => c.suite === "lambda"))
      for (const f of formsOf(c)) {
        const word = quotable(f, c);
        if (!word || c.suite !== "lambda") continue;
        const term = c.calculus.startsWith("untyped")
          ? `\\"${word}". "${word}"`
          : `\\x:"${word}". x`;
        expect(typed(`${term} `, c), `${label(c)} "${word}"`).toBe(`${term.replace("\\", "λ")} `);
        expect(read(c, term), `${label(c)} "${word}"`).not.toHaveProperty("refused");
      }
    for (const [c, keywords] of [
      [CLASSICAL, ["true", "false", "top", "bot", "forall", "exists"]],
      [K, ["true", "false", "top", "bot"]],
      [LINEAR, ["par", "top", "bot", "forall", "exists"]],
    ] as const)
      for (const word of keywords)
        expect(read(c, `"${word}" |- "${word}"`), `${label(c)} "${word}"`).toHaveProperty(
          "refused",
        );
  });

  it("reads each scripted name as an atom of its own", () => {
    for (const c of [CLASSICAL, K, LINEAR]) {
      const text = typed("p_1, A^2, alpha_1 |- p_i ", c);
      expect(text).toBe("p₁, A², α₁ ⊢ pᵢ ");
      const read_ = JSON.stringify(read(c, text));
      for (const name of ["p₁", "A²", "α₁", "pᵢ"])
        expect(read_, `${label(c)} ${name}`).toContain(`"${name}"`);
    }
  });

  it("leaves out of every palette the signs typed as they are shown", () => {
    for (const c of CALCULI)
      for (const sign of ["0", "1", "?", "!"])
        expect(paletteOf(c).map((f) => f.symbol)).not.toContain(sign);
  });
});
