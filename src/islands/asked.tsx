// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

/**
 * An answer the island asks of deduxit's worker (a drawing, a translation, a check) and shows
 * beside the proof. Each view waits on its own answer: none holds the rest of the page, which
 * moves on as the visitor acts while the worker answers.
 */

import { type Accessor, createDeferred, isPending, untrack } from "solid-js";

/** Whether there is something to ask: a source gives nothing to ask as `null`, `undefined` or `false`. */
const asking = <S,>(now: S | null | undefined | false): now is S =>
  now !== null && now !== undefined && now !== false;

/** The source each answer is asked of, for `waiting`. */
const sources = new WeakMap<Accessor<unknown>, () => unknown>();

/**
 * The answer `ask` gives for what `source` reads, asked again whenever that changes and never
 * when something `ask` reads does. Undefined until the first answer lands, and while `source`
 * gives nothing to ask; the last answer stays shown while the next is asked.
 */
export function asked<S, T>(
  source: () => S | null | undefined | false,
  ask: (source: S) => T | PromiseLike<T>,
): Accessor<T | undefined> {
  const answer = createDeferred<T | undefined>(
    () => {
      const now = source();
      return asking(now) ? untrack(() => ask(now)) : undefined;
    },
    { loadingValue: undefined },
  );
  sources.set(answer, source);
  return answer;
}

/**
 * Whether an answer is not in yet: the first one, or the one asked since the last landed; never
 * while its source gives nothing to ask.
 */
export const waiting = <T,>(answer: Accessor<T | undefined>): boolean =>
  asking(sources.get(answer)?.()) && (answer() === undefined || isPending(answer));
