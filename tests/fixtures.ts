// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

// Playwright's `test', with every page watched for what the
// Content-Security-Policy blocked: a test fails when anything it did was
// refused by the policy (an inline style in a drawing, a fetch, a worker),
// which only the deployed site would otherwise show. Under E2E_DEV=1 (the
// suite against `astro dev') it also writes every diagnostic Solid's dev build
// prints (`[CODE] message') to test-results/solid-diagnostics.jsonl, one JSON
// object a line with the test that met it.

import { appendFileSync, mkdirSync } from "node:fs";
import { test as base, expect, type Page } from "@playwright/test";

const DIAGNOSTICS = "test-results/solid-diagnostics.jsonl";

export const test = base.extend<{ policy: undefined; diagnostics: undefined }>({
  diagnostics: [
    async ({ context }, use, info) => {
      if (process.env["E2E_DEV"] !== "1") {
        await use(undefined);
        return;
      }
      mkdirSync("test-results", { recursive: true });
      // The report names no owner or source line here, so the stack of the
      // call that printed it is kept beside it: its frames under /src/ are
      // the island's code that read or wrote.
      await context.addInitScript(() => {
        Error.stackTraceLimit = 50;
        const warn = console.warn.bind(console);
        console.warn = (...args: unknown[]) => {
          const [first] = args;
          if (typeof first === "string" && /^\[[A-Z_]+\]/.test(first)) {
            const frames = (new Error().stack ?? "").split("\n").filter((f) => f.includes("/src/"));
            warn(`${first}\n  stack:\n${frames.join("\n")}`, ...args.slice(1));
          } else warn(...args);
        };
      });
      const watch = (page: Page) =>
        page.on("console", (message) => {
          const text = message.text();
          const code = /^\[([A-Z_]+)\]/.exec(text)?.[1];
          if (code === undefined) return;
          const test = `${info.file.replace(/.*\/tests\//, "")}: ${info.title}`;
          appendFileSync(DIAGNOSTICS, `${JSON.stringify({ code, test, text })}\n`);
        });
      context.pages().forEach(watch);
      context.on("page", watch);
      await use(undefined);
    },
    { auto: true },
  ],
  policy: [
    async ({ context }, use) => {
      await context.addInitScript(() => {
        const seen: string[] = [];
        (window as unknown as { __blocked: string[] }).__blocked = seen;
        document.addEventListener("securitypolicyviolation", (event) =>
          seen.push(`${event.effectiveDirective} ${event.blockedURI}`),
        );
      });
      await use(undefined);
      for (const page of context.pages()) {
        const blocked = await page
          .evaluate(() => (window as unknown as { __blocked?: string[] }).__blocked ?? [])
          .catch(() => []);
        expect(blocked, "what the Content-Security-Policy blocked").toEqual([]);
      }
    },
    { auto: true },
  ],
});

export { expect };
