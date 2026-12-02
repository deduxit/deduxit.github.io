// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

// The formula field: the suite a first visit opens on, the face of what is typed (the math font,
// ASCII and all), the spellings turned into symbols as they are typed with Backspace to take a
// change back, and the palette of each suite's symbols over the page.

import type { CDPSession, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { calculus, goto, start } from "./prover";

const field = (page: Page) => page.getByRole("textbox", { name: "Sequent" });

test("a first visit opens on ordinary logic, and a link still opens its own suite", async ({
  page,
}) => {
  await goto(page);
  const logics = page.getByRole("region", { name: "New sequent" });
  await expect(logics.getByRole("button", { name: "Ordinary logic" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const toggles = page.getByRole("group", { name: "Calculus of this view" });
  await expect(toggles.getByRole("button", { name: "Classical", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(field(page)).toHaveAttribute("placeholder", "a /\\ b |- b /\\ a");
  // A learner who types the example sees each connective turn into its symbol: the field says
  // itself that it converts, with no sentence beside it.
  await field(page).pressSequentially("a /\\ b |- b /\\ a");
  await expect(field(page)).toHaveValue("a ∧ b ⊢ b ∧ a");
  await field(page).press("Enter");
  await expect(page.getByRole("tab", { name: /^Sequent calculus, LK/ })).toBeVisible();

  const linked = await page.context().newPage();
  await linked.goto("/#v=2&u=linear&m=classical&s=A%20%E2%8A%A2%20A");
  await expect(linked.getByRole("tab", { name: /^A ⊢ A/ })).toBeVisible();
  await expect(linked.getByRole("tab", { name: /^Classical linear logic, LL/ })).toBeVisible();
});

/**
 * The DOM node of the field's text, its user agent shadow tree pierced: the element whose text is
 * `value` (another holds the placeholder).
 */
async function textNode(cdp: CDPSession, value: string): Promise<number> {
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  type Node = (typeof root)["children"] extends (infer N)[] | undefined ? N : never;
  const find = (n: Node): Node | undefined => {
    const attributes = n.attributes ?? [];
    if (n.nodeName === "INPUT" && attributes.join(" ").includes("aria-label Sequent"))
      return n.shadowRoots?.[0]?.children?.find(
        (c) => c.nodeName === "DIV" && c.children?.some((t) => t.nodeValue === value),
      );
    for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) {
      const found = find(c as Node);
      if (found) return found;
    }
    return undefined;
  };
  const inner = find(root as Node);
  if (!inner) throw new Error("the field's text was not found");
  return inner.nodeId;
}

/** The faces the browser set the field's text in, each with its count of glyphs. */
async function faces(page: Page, value: string): Promise<Record<string, number>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const nodeId = await textNode(cdp, value);
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
  await cdp.detach();
  return Object.fromEntries(fonts.map((f) => [f.familyName, f.glyphCount]));
}

test("in every suite, a formula as typed is in Euler Math, its ASCII still typed too", async ({
  page,
}) => {
  await goto(page);
  // Each with ASCII a trigger has not turned yet, an atom's name with a digit and `_`.
  const cases: [string, string][] = [
    ["Ordinary", "a → b ∧ c, forall, p_1 -"],
    ["Linear", "a ⊸ b ⊗ c, a | b, x' -"],
    ["Modal logic", "□p → ◇q, [] <"],
    ["Lambda-terms", "λx. x \\y /"],
  ];
  for (const [suite, text] of cases) {
    await calculus(page, [suite]);
    await field(page).fill(text);
    // The faces load once used.
    await page.evaluate(() => document.fonts.ready);
    await expect
      .poll(async () => faces(page, text).catch(() => ({})), { message: suite })
      .toEqual({ "Euler Math": text.length });
  }
  // The field stays a text box named by its label, its text the field's own.
  await expect(field(page)).toHaveValue("λx. x \\y /");
  await expect(field(page)).toHaveJSProperty("tagName", "INPUT");
});

test("each suite's spellings turn into symbols as typed, and Backspace right after gives back what was typed less its last character", async ({
  page,
}) => {
  await goto(page);
  const box = field(page);
  await box.pressSequentially("forall x. p(x) -> \\alpha /\\ q |- ~r");
  await expect(box).toHaveValue("∀x. p(x) → α ∧ q ⊢ ¬r");
  // A name as a whole word, as Typst writes it.
  await box.fill("");
  await box.pressSequentially("not alpha and Beta or top |- aleph ");
  await expect(box).toHaveValue("¬ α ∧ Β ∨ ⊤ ⊢ ℵ ");

  // Backspace right after `->` became → leaves `-`, as if nothing had been replaced: typing `>`
  // again makes the arrow again.
  await box.fill("");
  await box.pressSequentially("a ->");
  await expect(box).toHaveValue("a →");
  await box.press("Backspace");
  await expect(box).toHaveValue("a -");
  await box.pressSequentially(">");
  await expect(box).toHaveValue("a →");
  // A name's trigger is the character after it: Backspace takes the trigger alone, and the name
  // waits for a new one.
  await box.pressSequentially(" alpha ");
  await expect(box).toHaveValue("a → α ");
  await box.press("Backspace");
  await expect(box).toHaveValue("a → alpha");
  await box.pressSequentially("x ");
  await expect(box).toHaveValue("a → alphax ");
  // A second Backspace is a plain one.
  await box.fill("");
  await box.pressSequentially("a /\\");
  await box.press("Backspace");
  await box.press("Backspace");
  await expect(box).toHaveValue("a ");
  // A move of the caret ends it: Backspace then deletes the symbol.
  await box.pressSequentially("/\\");
  await box.press("ArrowLeft");
  await box.press("ArrowRight");
  await box.press("Backspace");
  await expect(box).toHaveValue("a ");
  // The browser's own undo takes the replacement back as one step.
  await box.pressSequentially("/\\");
  await expect(box).toHaveValue("a ∧");
  await box.press("ControlOrMeta+z");
  await expect(box).toHaveValue("a /\\");

  // A name within a longer one, or before a digit, `_` or `'`, stays as typed.
  await box.fill("");
  await box.pressSequentially("alphabet, falsehood, p_x, pi' |- pi1 ");
  await expect(box).toHaveValue("alphabet, falsehood, p_x, pi' ⊢ pi1 ");

  // A quoted word stays a word, its closing quote no trigger; a name's script turns with it.
  await box.fill("");
  await box.pressSequentially('"alpha" -> alpha, p_1, A^2 ');
  await expect(box).toHaveValue('"alpha" → α, p₁, A² ');
  await box.press("Backspace");
  await expect(box).toHaveValue('"alpha" → α, p₁, A^2');
  // deduxit reads the quoted word as the atom `alpha`: the sequent starts.
  await box.fill("");
  await box.pressSequentially('"alpha", p_1 |- p_1 ');
  await box.press("Enter");
  await expect(page.getByRole("tab", { name: /^"alpha", p₁ ⊢ p₁ ?, 1 goal open/ })).toBeVisible();

  // A logic chosen on the new tab view keeps the field's text: each suite starts on an empty one.
  await calculus(page, ["Linear"]);
  await field(page).fill("");
  await field(page).pressSequentially("a * b | c, top, topic -o !d & ?e");
  await expect(field(page)).toHaveValue("a ⊗ b ⅋ c, ⊤, topic ⊸ !d & ?e");
  await field(page).fill("");
  await field(page).pressSequentially("a -o");
  await field(page).press("Backspace");
  await expect(field(page)).toHaveValue("a -");
  await field(page).pressSequentially("o b par c, a and b ");
  await expect(field(page)).toHaveValue("a ⊸ b ⅋ c, a and b ");

  await calculus(page, ["Modal logic"]);
  await field(page).fill("");
  await field(page).pressSequentially("[]p -> <>p, p <-> q");
  await expect(field(page)).toHaveValue("□p → ◇p, p ↔ q");

  await calculus(page, ["Lambda-terms"]);
  await field(page).fill("");
  await field(page).pressSequentially("\\x:a /\\ b. \\y:a. x");
  await expect(field(page)).toHaveValue("λx:a ∧ b. λy:a. x");
  // The term reads as typed: deduxit checks it.
  await field(page).press("Enter");
  await expect(page.locator(".lambda .method-verdict .kw").first()).toHaveText("Well typed");
});

test("a paste is left as it comes, and an IME's composition until it ends", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await goto(page);
  const box = field(page);
  await box.focus();
  await page.evaluate(() => navigator.clipboard.writeText("a -> b"));
  await box.press("ControlOrMeta+v");
  await expect(box).toHaveValue("a -> b");

  // A composition that writes `->` is the IME's: nothing is replaced while it lasts. Once it
  // ends, its text is read as typed (a phone's keyboard composes the letters of `\alpha`).
  await box.fill("");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "->", selectionStart: 2, selectionEnd: 2 });
  await expect(box).toHaveValue("->");
  await cdp.send("Input.imeSetComposition", { text: "->>", selectionStart: 3, selectionEnd: 3 });
  await expect(box).toHaveValue("->>");
  await cdp.send("Input.insertText", { text: "->" });
  await expect(box).toHaveValue("→");
  await cdp.detach();
});

test("the palette, collapsed at first, inserts each symbol of the suite at the caret by keyboard", async ({
  page,
}) => {
  await goto(page);
  const disclosure = page.getByRole("button", { name: "Symbols", exact: true });
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("toolbar", { name: "Symbols" })).toBeHidden();

  const box = field(page);
  await box.fill("a  b");
  await box.press("Home");
  await box.press("ArrowRight");
  await box.press("ArrowRight");
  // Tab reaches the disclosure from the field and Enter opens it; past Enter's button, Tab enters
  // the toolbar, the disclosure's content.
  await box.press("Tab");
  await expect(disclosure).toBeFocused();
  // Its tip says how to keep a name a word.
  await expect(page.locator(".tip")).toHaveText('Symbols; "alpha" in quotes stays a word');
  await page.keyboard.press("Enter");
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  const bar = page.getByRole("toolbar", { name: "Symbols" });
  await expect(bar).toBeVisible();
  // Symbols alone: no sentence, no ASCII form on a button; each named by what it is.
  await expect(bar.getByRole("button")).toHaveText([
    "¬",
    "∧",
    "∨",
    "→",
    "↔",
    "⊤",
    "⊥",
    "∀",
    "∃",
    "⊢",
  ]);
  const names = await bar
    .getByRole("button")
    .evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")));
  expect(names).toEqual([
    "not",
    "and",
    "or",
    "implies",
    "if and only if",
    "true",
    "false",
    "for all",
    "there is",
    "entails",
  ]);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Enter", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(bar.getByRole("button", { name: "not" })).toBeFocused();
  // The keyboard's focus shows the tip: every way to type the symbol.
  // The tip also says how to keep a name a word.
  await expect(page.locator(".tip")).toHaveText(
    'not: type ~ or not or \\neg or \\lnot; "not" stays a word',
  );
  await page.keyboard.press("ArrowRight");
  await expect(bar.getByRole("button", { name: "and", exact: true })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await expect(bar.getByRole("button", { name: "there is" })).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  await expect(bar.getByRole("button", { name: "implies" })).toBeFocused();
  await expect(page.locator(".tip")).toHaveText("implies: type -> or \\to");
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("a → b");
  await expect(box).toBeFocused();

  // A press with the pointer keeps the focus in the field, at the caret; hover shows the tip.
  await box.press("End");
  await bar.getByRole("button", { name: "entails" }).hover();
  await expect(page.locator(".tip")).toHaveText("entails: type |- or \\vdash");
  await bar.getByRole("button", { name: "entails" }).click();
  await expect(box).toHaveValue("a → b⊢");
  await expect(box).toBeFocused();

  // Each suite's own, without the signs typed as shown (0, 1, ?, !). A press on the toggles is a
  // press outside, which closes the palette.
  await calculus(page, ["Linear"]);
  await expect(bar).toBeHidden();
  await disclosure.click();
  await expect(bar.getByRole("button")).toHaveText([
    "⊗",
    "⅋",
    "&",
    "⊕",
    "⊸",
    "~",
    "⊥",
    "⊤",
    "∀",
    "∃",
    "⊢",
  ]);
  await expect(bar.getByRole("button", { name: "par" })).toBeVisible();
  // A connective is math, an ASCII one too: the buttons are in the math font.
  await expect(bar.getByRole("button", { name: "with" }).locator(".m")).toHaveCSS(
    "font-family",
    /^"Euler Math"/,
  );
  await calculus(page, ["Modal logic"]);
  await disclosure.click();
  await expect(bar.getByRole("button", { name: "necessarily" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "possibly" })).toBeVisible();
  await calculus(page, ["Lambda-terms"]);
  await disclosure.click();
  await expect(bar.getByRole("button", { name: "lambda" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "implies" })).toBeVisible();
});

test("the open palette lies over the page and moves nothing; Escape and a press outside close it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await start(page, "A * B |- B * A");
  const where = () =>
    page.evaluate(() =>
      [".drawing svg", ".bottom .box", ".bottom", ".stage"].map((s) => {
        const r = document.querySelector(s)?.getBoundingClientRect();
        return r
          ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
          : null;
      }),
    );
  const before = await where();
  const toggle = page.getByRole("button", { name: "Symbols", exact: true });
  await toggle.click();
  const card = page.getByRole("toolbar", { name: "Symbols" });
  await expect(card).toBeVisible();
  expect(await where()).toEqual(before);
  // It stands on the box, inside the window, its end at the box's end.
  const box = await page.locator(".bottom .box").boundingBox();
  const shown = await card.boundingBox();
  if (!box || !shown) throw new Error("no box");
  expect(shown.y + shown.height).toBeLessThanOrEqual(box.y);
  expect(shown.y + shown.height).toBeGreaterThan(box.y - 12);
  expect(Math.round(shown.x + shown.width)).toBe(Math.round(box.x + box.width));
  expect(shown.x).toBeGreaterThanOrEqual(0);

  // Escape closes it from its buttons, the focus back in the field.
  await card.getByRole("button").first().focus();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(field(page)).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // Escape on its button, just pressed, closes it, the focus going to the field.
  await toggle.click();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(field(page)).toBeFocused();
  // Escape in the field closes it first, the field keeping the focus.
  await toggle.click();
  await field(page).focus();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(field(page)).toBeFocused();
  // A press outside closes it; a press in the field does not. On a blank spot of the stage the
  // focus goes back to the field.
  await toggle.click();
  await field(page).click();
  await expect(card).toBeVisible();
  await page.mouse.click(4, 400);
  await expect(card).toBeHidden();
  await expect(field(page)).toBeFocused();
  expect(await where()).toEqual(before);
});

for (const [how, fallback] of [
  ["by CSS anchor positioning", false],
  ["where the browser places nothing by an anchor", true],
] as const)
  test(`${how}, a field's palette follows its button`, async ({ page }) => {
    if (fallback)
      await page.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = ((...args: [string, string?]) =>
          args.join(":").includes("position-area")
            ? false
            : supports(...(args as [string, string]))) as typeof CSS.supports;
      });
    await start(page, "A, A -o B |- B");
    await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Cut" }).click();
    const chooser = page.getByRole("dialog", { name: "Cut" });
    const toggle = chooser.getByRole("button", { name: "Symbols" });
    await toggle.click();
    const card = chooser.getByRole("toolbar", { name: "Symbols" });
    await expect(card).toBeVisible();
    const attached = async () => {
      const a = await toggle.boundingBox();
      const c = await card.boundingBox();
      if (!a || !c) return false;
      // Under the button or over it, a small gap between, its start at the button's start or,
      // where the window ends first, its end at the button's end.
      const below = Math.abs(c.y - (a.y + a.height) - 4) <= 1;
      const above = Math.abs(a.y - (c.y + c.height) - 4) <= 1;
      const flush = Math.abs(c.x - a.x) <= 1 || Math.abs(c.x + c.width - (a.x + a.width)) <= 1;
      return (below || above) && flush;
    };
    await expect.poll(attached).toBe(true);
    // The window narrows and the dialog moves: the card stays with its button.
    await page.setViewportSize({ width: 900, height: 700 });
    await expect.poll(attached).toBe(true);
  });

test("a binder in lambda-terms named like a letter binds the letter, and a letter elsewhere is the letter", async ({
  page,
}) => {
  await goto(page);
  await calculus(page, ["Lambda-terms"]);
  await field(page).pressSequentially("\\pi. pi ");
  await expect(field(page)).toHaveValue("λπ. π ");
  await field(page).fill("");
  await field(page).pressSequentially("\\x:\\alpha . x");
  await expect(field(page)).toHaveValue("λx:α . x");
});

test("the cut formula and natural deduction's values have symbols of their own", async ({
  page,
}) => {
  await start(page, "A, A -o B |- B");
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Cut" }).click();
  const chooser = page.getByRole("dialog", { name: "Cut" });
  const formula = chooser.getByRole("textbox");
  await formula.pressSequentially("A -o");
  await expect(formula).toHaveValue("A ⊸");
  const toggle = chooser.getByRole("button", { name: "Symbols" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await chooser.getByRole("button", { name: "tensor" }).click();
  await expect(formula).toHaveValue("A ⊸⊗");
  await expect(formula).toBeFocused();

  await goto(page);
  await calculus(page, ["Ordinary", "Intuitionistic", "Natural deduction"]);
  await page.getByRole("textbox", { name: "Sequent" }).fill("a |- a \\/ b");
  await page.getByRole("textbox", { name: "Sequent" }).press("Enter");
  await page.getByRole("button", { name: "From lines" }).click();
  const form = page.getByRole("form", { name: "A step from lines" });
  await form.getByRole("combobox", { name: "Rule" }).selectOption("∨I₁");
  await form.getByRole("textbox", { name: "From lines" }).fill("1");
  await form.getByRole("button", { name: "Derive a line" }).click();
  const value = form.locator("input.m-in").first();
  await value.pressSequentially("b -> c");
  await expect(value).toHaveValue("b → c");
  await form.getByRole("button", { name: "Symbols" }).click();
  await form.getByRole("button", { name: "and", exact: true }).click();
  await expect(value).toHaveValue("b → c∧");
  // Escape in the field the group focused last closes the card.
  await value.press("Escape");
  await expect(form.getByRole("toolbar", { name: "Symbols" })).toBeHidden();
  await expect(value).toBeFocused();
});
