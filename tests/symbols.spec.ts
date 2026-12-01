// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

// The formula field: the suite a first visit opens on, the faces of what is typed (ASCII in the
// mono face, symbols in the math font), the ASCII forms turned into symbols as they are typed
// with Backspace to take a change back, and the palette of each suite's symbols.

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
  await field(page).fill("a /\\ b |- b /\\ a");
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

/**
 * The faces the browser set the field's text in, each with its count of glyphs. The mono file's
 * own family name carries "ExtraLight" (its weight class is 400): a face is named by its family's
 * start.
 */
async function faces(page: Page, value: string): Promise<Record<string, number>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const nodeId = await textNode(cdp, value);
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
  await cdp.detach();
  const family = (name: string) =>
    name.startsWith("Atkinson Hyperlegible Mono") ? "Atkinson Hyperlegible Mono" : name;
  return Object.fromEntries(fonts.map((f) => [family(f.familyName), f.glyphCount]));
}

test("in every suite, what is still ASCII is set in the mono face and each symbol in Euler Math", async ({
  page,
}) => {
  await goto(page);
  const cases: [string, string, number][] = [
    ["Ordinary", "a → b ∧ c", 7],
    ["Linear", "a ⊸ b ⊗ c", 7],
    ["Modal logic", "□p → ◇q", 4],
    ["Lambda-terms", "λx. x", 4],
  ];
  for (const [suite, text, ascii] of cases) {
    await calculus(page, [suite]);
    await field(page).fill(text);
    // The faces load once used.
    await page.evaluate(() => document.fonts.ready);
    await expect
      .poll(async () => faces(page, text).catch(() => ({})), { message: suite })
      .toEqual({
        "Atkinson Hyperlegible Mono": ascii,
        "Euler Math": text.length - ascii,
      });
  }
  // The field stays a text box named by its label, its text the field's own.
  await expect(field(page)).toHaveValue("λx. x");
  await expect(field(page)).toHaveJSProperty("tagName", "INPUT");
});

test("each suite's ASCII forms turn into symbols as typed, and Backspace right after takes one back", async ({
  page,
}) => {
  await goto(page);
  const box = field(page);
  await box.pressSequentially("forall x. p(x) -> \\alpha /\\ q |- ~r");
  await expect(box).toHaveValue("∀x. p(x) → α ∧ q ⊢ ¬r");

  // Backspace right after `->` became → gives `->` back; the next key leaves it as typed.
  await box.fill("");
  await box.pressSequentially("a ->");
  await expect(box).toHaveValue("a →");
  await box.press("Backspace");
  await expect(box).toHaveValue("a ->");
  await box.pressSequentially(" b");
  await expect(box).toHaveValue("a -> b");
  // A second Backspace is a plain one.
  await box.press("Backspace");
  await box.press("Backspace");
  await expect(box).toHaveValue("a ->");
  // The browser's own undo takes the replacement back too.
  await box.pressSequentially(" /\\");
  await expect(box).toHaveValue("a -> ∧");
  await box.press("ControlOrMeta+z");
  await expect(box).toHaveValue("a -> /\\");

  // An atom named like a Greek letter, or starting like a keyword, stays as typed.
  await box.fill("");
  await box.pressSequentially("beta, falsehood |- pi");
  await expect(box).toHaveValue("beta, falsehood ⊢ pi");

  // A logic chosen on the new tab view keeps the field's text: each suite starts on an empty one.
  await calculus(page, ["Linear"]);
  await field(page).fill("");
  await field(page).pressSequentially("a * b | c, top, topic -o !d & ?e");
  await expect(field(page)).toHaveValue("a ⊗ b ⅋ c, ⊤, topic ⊸ !d & ?e");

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
  await page.keyboard.press("Enter");
  await expect(disclosure).toHaveAttribute("aria-expanded", "true");
  const bar = page.getByRole("toolbar", { name: "Symbols" });
  await expect(bar).toBeVisible();
  await expect(page.locator(".symbols-help")).toContainText("Type -> and it becomes →");
  const names = await bar
    .getByRole("button")
    .evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")));
  expect(names).toEqual([
    "¬ ~, not",
    "∧ /\\, and",
    "∨ \\/, or",
    "→ ->, implies",
    "↔ <->, if and only if",
    "⊤ true, true",
    "⊥ false, false",
    "∀ forall, for all",
    "∃ exists, there is",
    "⊢ |-, entails",
  ]);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Enter", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(bar.getByRole("button", { name: "¬ ~, not" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(bar.getByRole("button", { name: "∧ /\\, and" })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await expect(bar.getByRole("button", { name: "∃ exists, there is" })).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  await expect(bar.getByRole("button", { name: "→ ->, implies" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("a → b");
  await expect(box).toBeFocused();

  // A press with the pointer keeps the focus in the field, at the caret.
  await box.press("End");
  await bar.getByRole("button", { name: "⊢ |-, entails" }).click();
  await expect(box).toHaveValue("a → b⊢");
  await expect(box).toBeFocused();

  // Each suite's own: linear logic's connectives, modal logic's, lambda's binder and arrow.
  await calculus(page, ["Linear"]);
  await expect(bar.getByRole("button")).toHaveCount(15);
  await expect(bar.getByRole("button", { name: "⅋ |, par" })).toBeVisible();
  // A connective is math, an ASCII one too: its sign is in the math font, its ASCII form not.
  const zero = bar.getByRole("button", { name: "0, zero" }).locator(".symbol-sign");
  await expect(zero).toHaveCSS("font-family", /^"Euler Math"/);
  await expect(bar.locator(".symbol-ascii").first()).toHaveCSS("font-family", /^"Formula Mono"/);
  await calculus(page, ["Modal logic"]);
  await expect(bar.getByRole("button", { name: "□ [], necessarily" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "◇ <>, possibly" })).toBeVisible();
  await calculus(page, ["Lambda-terms"]);
  await expect(bar.getByRole("button", { name: "λ \\, lambda" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "→ ->, implies" })).toBeVisible();
});

test("on a phone the open symbols shorten the stage, and the drawing moves up and back with its middle", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await start(page, "A * B |- B * A");
  const drawing = page.locator(".drawing svg");
  const top = async () => (await drawing.boundingBox())?.y ?? 0;
  const before = await top();
  await page.getByRole("button", { name: "Symbols", exact: true }).click();
  const card = page.locator(".symbols");
  await expect(card).toBeVisible();
  // No button of the drawing lies under the card.
  await expect
    .poll(async () => {
      const edge = (await card.boundingBox())?.y ?? 0;
      const bottoms = await page
        .locator(".stage button.fb")
        .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().bottom));
      return bottoms.length > 0 && bottoms.every((b) => b <= edge);
    })
    .toBe(true);
  await expect.poll(top).toBeLessThan(before);
  await page.getByRole("button", { name: "Symbols", exact: true }).click();
  await expect(card).toBeHidden();
  await expect.poll(async () => Math.round(await top())).toBe(Math.round(before));
});

test("a binder in lambda-terms named like a letter binds that name, and a letter elsewhere is the letter", async ({
  page,
}) => {
  await goto(page);
  await calculus(page, ["Lambda-terms"]);
  await field(page).pressSequentially("\\pi. pi");
  await expect(field(page)).toHaveValue("λpi. pi");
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
  await chooser.getByRole("button", { name: "⊗ *, tensor" }).click();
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
  await form.getByRole("button", { name: "∧ /\\, and" }).click();
  await expect(value).toHaveValue("b → c∧");
});
