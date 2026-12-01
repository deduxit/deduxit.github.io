// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

import { describe, expect, it } from "vitest";
import type { LambdaCalculus } from "./lambda";
import { type Calculus, lambda, linear, modal, ordinary } from "./suites";
import { type Form, formsOf, LETTERS, paletteOf, replacement } from "./symbols";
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

  it("writes a letter as soon as its name after a backslash is complete", () => {
    expect(typed("\\alpha, \\Omega |- \\aleph", CLASSICAL)).toBe("α, Ω ⊢ ℵ");
    expect(typed("\\pi \\Pi \\psi \\beth \\gimel \\daleth", LINEAR)).toBe("π Π ψ ℶ ℷ ℸ");
    // Without the backslash a name is an atom.
    expect(typed("alpha, beta |- pi", CLASSICAL)).toBe("alpha, beta ⊢ pi");
  });

  it("in lambda-terms reads a backslash as λ once its name ends, a letter's name where no binder ends", () => {
    const untyped = lambda("untyped");
    expect(typed("\\xi. \\x. x", untyped)).toBe("λxi. λx. x");
    expect(typed("\\alph. alph", untyped)).toBe("λalph. alph");
    // A binder named like a letter binds that name, as its ASCII form does.
    expect(typed("\\pi. pi", untyped)).toBe("λpi. pi");
    expect(typed("\\lambdax. x", untyped)).toBe("λlambdax. x");
    expect(typed("\\f:\\alpha -> b. f", lambda("simple"))).toBe("λf:α → b. f");
    // Elsewhere the name is the letter, once a character that ends it follows.
    expect(typed("\\x. \\pi x (\\alpha)", untyped)).toBe("λx. π x (α)");
    for (const ascii of ["\\pi. pi", "\\lambdax. x"])
      expect(read(untyped, typed(`${ascii} `, untyped))).toEqual(read(untyped, ascii));
  });

  it("waits on a form a longer one may still become", () => {
    expect(replacement("a |", 3, LINEAR)).toBeNull();
    expect(replacement("a <-", 4, CLASSICAL)).toBeNull();
    expect(replacement("top", 3, LINEAR)).toBeNull();
    expect(replacement("\\alp", 4, CLASSICAL)).toBeNull();
  });

  it("gives what was typed back, for Backspace, and leaves text before the floor alone", () => {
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
    // `/\` given back, then `/`: no `\/` is made of the text given back.
    expect(replacement("a /\\/", 5, CLASSICAL, 4)).toBeNull();
    expect(replacement("a /\\/", 5, CLASSICAL)?.text).toBe("∨");
  });
});

/**
 * A statement of a calculus that uses one form, in the form's ASCII spelling, which the test
 * types: a connective between atoms, an operator before one, a constant, a quantifier, a binder.
 */
function sampleOf(c: Calculus, f: Form): string {
  const at = f.ascii;
  const unary = ["~", "[]", "<>", "!", "?"].includes(at);
  const constant = ["true", "false", "top", "bot", "1", "0"].includes(at);
  const quantifier = at === "forall" || at === "exists";
  if (c.suite === "lambda") {
    const untyped = c.calculus.startsWith("untyped");
    if (at === "|-") return untyped ? "f, x |- f x" : "x : a |- x";
    if (at === "\\") return untyped ? "\\x. x" : "\\x:a. x";
    if (at === "/\\" && f.at === "prefix") return "/\\X. \\x:X. x";
    if (quantifier) return "\\f:forall X. X. f";
    if (unary) return `\\x:${at}a. x`;
    return `\\x:a ${at} b. x`;
  }
  const side = unary ? `${at}a` : constant ? at : quantifier ? `${at} x. p(x)` : `a ${at} b`;
  // The turnstile as its symbol, so that a form within `|-` (linear logic's `|`) is the form's alone.
  return at === "|-" ? "a |- a" : `${side} ⊢ ${side}`;
}

/** What deduxit reads a statement as, its echoed text left out, or its refusal. */
function read(c: Calculus, text: string): unknown {
  const call = () => {
    if (c.suite === "ordinary") return deduxit.ordinary_read(text, c.logic, "{}");
    if (c.suite === "modal") return deduxit.modal_read(text, c.system, "{}");
    if (c.suite === "lambda") return deduxit.lambda_read(text, c.calculus, "{}");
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

describe("every symbol reads through deduxit as its ASCII form", () => {
  for (const c of CALCULI)
    describe(label(c), () => {
      it.each(formsOf(c).map((f) => [f.ascii, f] as const))("%s", (_, f) => {
        const ascii = sampleOf(c, f);
        const asTyped = typed(`${ascii} `, c);
        const asPressed = ascii.split(f.ascii).join(f.symbol);
        const expected = read(c, ascii);
        expect(expected).not.toHaveProperty("refused");
        if (f.ascii !== f.symbol) expect(asTyped).not.toContain(f.ascii);
        expect(read(c, asTyped)).toEqual(expected);
        expect(read(c, asPressed)).toEqual(expected);
      });
    });

  it.each(LETTERS.map((f) => [f.ascii, f] as const))("%s is an atom of its own", (_, f) => {
    for (const c of [ordinary("classical"), modal("K"), linear("classical")]) {
      const text = typed(`${f.ascii} |- ${f.ascii} `, c);
      expect(text).toBe(`${f.symbol} ⊢ ${f.symbol} `);
      expect(JSON.stringify(read(c, text))).toContain(`"${f.symbol}"`);
    }
    // In lambda-terms λ is the binder, so `\lambda` writes the binder, no variable.
    if (f.symbol === "λ") return;
    const term = typed(`\\x. ${f.ascii} x `, lambda("untyped"));
    expect(read(lambda("untyped"), term)).not.toHaveProperty("refused");
  });

  it("offers in each palette only what the suite reads", () => {
    for (const c of CALCULI) for (const f of paletteOf(c)) expect(f.hidden).toBeFalsy();
  });
});
