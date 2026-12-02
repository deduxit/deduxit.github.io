// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

import { describe, expect, it } from "vitest";
import { MODES } from "./deduxit";
import {
  displayed,
  formulaText,
  lost,
  modeWords,
  pretty,
  readingOf,
  SHORT,
  short,
  verdict,
  wentBack,
} from "./words";
import { deduxit } from "./testing";

describe("the typed sequent's signs", () => {
  it("read as the same sequent as the ASCII the visitor typed", () => {
    const typed = [
      "A * B |- B * A",
      "|- (~A | A) & (~B | B)",
      "A -o B, A |- B",
      "!A |- ?A + (A * 1)",
      "|- bot, top, 0, A",
      "A&B|-B+A",
    ];
    for (const text of typed) {
      const ascii = JSON.parse(deduxit.read(text, "")).sequent;
      expect(JSON.parse(deduxit.read(pretty(text), "")).sequent, text).toEqual(ascii);
    }
  });
});

describe("the tab's sequent", () => {
  it("shows negations as duals and every connective by its sign", () => {
    expect(displayed("a^ par b |- b * a")).toBe("a⊥ ⅋ b ⊢ b ⊗ a");
    expect(displayed("|- ~A | A, bot, top")).toBe("⊢ A⊥ ⅋ A, ⊥, ⊤");
    expect(displayed("~(A * ~B) |- ~~C, ~!D")).toBe("(A ⊗ B⊥)⊥ ⊢ C⊥⊥, (!D)⊥");
    expect(displayed("A, A -o B |- B")).toBe("A, A ⊸ B ⊢ B");
    // A name of Greek letters, sub- or superscripts takes its dual whole.
    expect(displayed("~p₁, ~α, ~A² |- B")).toBe("p₁⊥, α⊥, A²⊥ ⊢ B");
    expect(formulaText("~p₁ | ~αᵢ")).toBe("p₁⊥ | αᵢ⊥");
    expect(displayed("exists y. forall x. r(x, y) |- forall x. exists y. r(x, y)")).toBe(
      "∃y. ∀x. r(x, y) ⊢ ∀x. ∃y. r(x, y)",
    );
  });
});

describe("a verdict", () => {
  it("names a saturation refutation, checked, as the other checked refutations", () => {
    const answer = JSON.parse(
      deduxit.prove("!(a -o a * a * a), !(a -o a), a |- a * (a + 0)", "intuitionistic", ""),
    );
    expect(answer.outcome.refutation.kind).toBe("saturated");
    expect(answer.outcome.version).toBe(3);
    const said = verdict(answer.outcome, answer.refutation_checked);
    expect(said).toMatchObject({ keyword: "Unprovable, checked: saturation", tone: "bad" });
    // The long reason shows its first sentence, the rest on request.
    expect(said.sentence).toMatch(/^The inverse method built every sequent/);
    expect(said.more).toMatch(/checker confirmed the set\.$/);
  });
});

describe("an atom-balance refutation", () => {
  const said = (text: string) => {
    const answer = JSON.parse(deduxit.prove(text, "classical", ""));
    expect(answer.outcome.refutation.kind, text).toBe("unbalanced");
    return verdict(answer.outcome, answer.refutation_checked).sentence;
  };

  it("names the literal that is ahead, the dual too, and never a negative count", () => {
    expect(said("|- A, A, ~A")).toMatch(/here A occurs 1 more time than A⊥\.$/);
    expect(said("|- ~A, ~A, ~A, A")).toMatch(/here A⊥ occurs 2 more times than A\.$/);
    expect(said("|- A + (A * A)")).toMatch(/here A occurs 1 to 2 more times than A⊥\.$/);
    expect(said("|- ~A + (~A * ~A)")).toMatch(/here A⊥ occurs 1 to 2 more times than A\.$/);
  });
});

describe("a goal lost by an earlier step", () => {
  it("offers Go back while the sequent may have a proof, and says no step lost one when it has none", () => {
    expect(lost(false)).toMatch(/an earlier step lost it\. Press the goal's ⊢ and Go back/);
    expect(lost(true)).not.toMatch(/Go back/);
    expect(wentBack("proved").tone).toBe("ok");
    expect(wentBack("unprovable").sentence).toBe(lost(true));
    expect(wentBack("unknown").sentence).toMatch(/within the budget/);
  });
});

describe("a mode's words", () => {
  it("are the switches' labels, not deduxit's names", () => {
    expect(MODES.map(modeWords)).toEqual([
      "Classical",
      "Classical, affine",
      "Classical, Mix",
      "Classical, Mix, affine",
      "Intuitionistic",
      "Intuitionistic, affine",
    ]);
  });
});

describe("a tab's sequent, shortened to name the tab", () => {
  it("is kept whole when short, and cut with an ellipsis at SHORT characters", () => {
    expect(short("⊢ A⊥, B⊥, B ⊗ A")).toBe("⊢ A⊥, B⊥, B ⊗ A");
    const long = displayed("!(a -o a * a * a), !(a -o a), a |- a * (a + 0)");
    const cut = short(long);
    expect(Array.from(cut).length).toBeLessThanOrEqual(SHORT);
    expect(cut.endsWith("…")).toBe(true);
    expect(long.startsWith(cut.slice(0, -1))).toBe(true);
  });
});

describe("a formula's reading, for its hover with Learn on", () => {
  it("names the connective it is built by last, or what its literal is", () => {
    expect(readingOf("(A ⊗ B) ⊕ (A ⊗ C)")).toBe("⊕, plus: one of them, the prover's choice");
    expect(readingOf("A⊥ ⅋ (B⊥ & C⊥)")).toBe("⅋, par: the dual of tensor");
    expect(readingOf("?A⊥")).toBe("?, why not: the dual of of course");
    expect(readingOf("⊤")).toBe("⊤, top: the unit of &");
    expect(readingOf("B⊥")).toBe("The dual of the atom B");
    expect(readingOf("A")).toBe("The atom A");
    expect(readingOf("∀x. (p(x) ⊸ q(x))")).toBe("∀, for all: A for every x; the dual of exists");
    expect(readingOf("(∀x. p(x)) ⊸ ∀x. q(x)")).toBe(
      "⊸, linear implication: consumes A, gives B; A⊥ ⅋ B",
    );
    expect(readingOf("∃y. (∀x. r(x, y))")).toBe("∃, exists: A for some x, a witness chosen");
    expect(readingOf("r(a, b)")).toBe("The atom r(a, b)");
  });
});
