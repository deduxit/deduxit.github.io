// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

/**
 * deduxit's calls as the page makes them: through the module worker
 * (src/worker/deduxit.worker.ts), each answer read from its JSON. A call
 * rejects with what the call threw (deduxit's error JSON, which `failure`
 * reads), or with `Cancelled` when the page stopped it.
 */

import type {
  Closed,
  Failure,
  ClosedAll,
  Hint,
  Inverted,
  Judged,
  Mode,
  Outcome,
  Played,
  Ran,
  Reached,
  ReadResult,
  SequentDoc,
  SessionDoc,
  StepForm,
  Stepped,
  Termed,
} from "./deduxit";
import type {
  CustomChecked,
  CustomHinted,
  CustomJudged,
  CustomOffered,
  CustomPlayed,
  CustomSearched,
  CustomSession,
  CustomStep,
  CustomView,
  DeriveStep,
  Described,
} from "./custom";
import type { Forcing } from "./kripke";
import type { Evaluated } from "./structure";
import {
  deduxitCalculus,
  type Inhabitants,
  type Inhabitation,
  type LambdaCalculus,
  type Reduction,
} from "./lambda";
import type { TableauReview } from "./written";
import type { Evaluation, ModalOutcome } from "./modal";
import type { OrdinaryOutcome, OrdinarySession, OrdinaryStep, OrdinaryView } from "./ordinary";
import type { Comparison, Interpolation } from "./transforms";
import type { NormalForm, Refutation, Resolution, Stepped as ResolvedStep } from "./clausal";
import type { Action as WorkspaceAction, WorkspaceView } from "./workspace";
import { type Client, createClient, type WorkerLike } from "./protocol";
import type { Action, Operands, Replayed } from "./steps";

/** What `about` answers. */
export interface About {
  readonly deduxit: string;
  readonly level: number;
  readonly stack_bytes: number;
  /** The suites, each with the prefix of its calls and its parameters. */
  readonly suites: readonly {
    readonly suite: string;
    readonly name: string;
    /** Whether the session calls (`start`, `view`, `apply`, …) take its name. */
    readonly session: boolean;
    readonly calls: string;
    readonly parameters: readonly {
      readonly name: string;
      readonly values: readonly string[];
      /** Where deduxit starts the suite on its own; the linear, ordinary and modal suites name none. */
      readonly default?: string;
    }[];
    readonly settings: readonly string[];
    /** The name of its call for a finished proof's λ-term, or null for a suite without terms. */
    readonly term: string | null;
  }[];
}

/** An ordinary session with its view, as `start`, `apply` and `undo` answer with `ordinary`. */
export interface OrdinaryPlayed {
  readonly session: OrdinarySession;
  readonly view: OrdinaryView;
}

/** The page's handle on deduxit. */
export type Api = ReturnType<typeof createApi>;

/** A handle on a fresh worker; `changed` hears the number of pending calls. */
export function createApi(changed: (pending: number) => void) {
  const client: Client = createClient(
    () =>
      new Worker(new URL("../worker/deduxit.worker.ts", import.meta.url), {
        type: "module",
      }) as WorkerLike,
    changed,
  );
  const json = async <T>(call: string, ...args: unknown[]) =>
    JSON.parse(await client.call<string>(call, ...args)) as T;
  const doc = (session: SessionDoc) => JSON.stringify(session);
  return {
    cancel: () => client.cancel(),
    about: () => json<About>("about"),
    defaults: () => json<{ limits: { work: number } }>("defaults"),
    read: (input: string, settings: string) => json<ReadResult>("read", input, settings),
    /** Reads a document for a proof in `mode`: in intuitionistic mode in its own syntax alone. */
    readAs: (input: string, mode: Mode, settings: string) =>
      json<ReadResult>("read_as", input, mode, settings),
    start: (sequent: SequentDoc, mode: Mode, settings: string) =>
      json<Inverted>("start", "linear", JSON.stringify(sequent), mode, settings),
    view: (session: SessionDoc, settings: string) =>
      json<Played["view"]>("view", "linear", doc(session), settings),
    /** Every rule of a formula with whether its step is legal on the goal as it stands. */
    candidates: (session: SessionDoc, goal: number, position: number, settings: string) =>
      json<Judged[]>(
        "candidates",
        "linear",
        doc(session),
        goal,
        JSON.stringify({ position }),
        settings,
      ),
    apply: (session: SessionDoc, goal: number, step: StepForm, settings: string) =>
      json<Inverted & { opened: number[] }>(
        "apply",
        "linear",
        doc(session),
        goal,
        JSON.stringify(step),
        settings,
      ),
    cut: (
      session: SessionDoc,
      goal: number,
      formula: string,
      left: readonly number[],
      settings: string,
    ) =>
      json<Inverted & { opened: number[] }>(
        "cut",
        doc(session),
        goal,
        formula,
        JSON.stringify(left),
        settings,
      ),
    /** A proof's or net's cuts and drawing: `on` the derivation or the net, `of` its document or "" for the session's. */
    cuts: (on: "tree" | "net", session: SessionDoc, of: string, settings: string) =>
      json<Reached>(on === "tree" ? "cuts" : "net_cuts", doc(session), of, settings),
    /** One step of elimination, on the cut `at` (a node, or a vertex at a cut link) or the strategy's. */
    cutStep: (
      on: "tree" | "net",
      session: SessionDoc,
      of: string,
      at: number | undefined,
      settings: string,
    ) => json<Stepped>(on === "tree" ? "cut_step" : "net_cut_step", doc(session), of, at, settings),
    /** Elimination to the end within the settings' bounds. */
    eliminate: (on: "tree" | "net", session: SessionDoc, of: string, settings: string) =>
      json<Ran>(on === "tree" ? "eliminate" : "net_eliminate", doc(session), of, settings),
    close: (session: SessionDoc, goal: number, settings: string) =>
      json<Closed>("close", "linear", doc(session), goal, settings),
    invertAll: (session: SessionDoc, settings: string) =>
      json<Inverted>("invert_all", doc(session), settings),
    closeAll: (session: SessionDoc, settings: string) =>
      json<ClosedAll>("close_all", doc(session), settings),
    hint: (session: SessionDoc, goal: number, settings: string) =>
      json<Hint>("hint", "linear", doc(session), goal, settings),
    proof: (session: SessionDoc, settings: string) =>
      json<unknown>("proof", doc(session), settings),
    /** A finished proof's λ-term by its suite's call (`Suite.term`), or why it has none. */
    term: (call: string, session: SessionDoc | OrdinarySession, settings: string) =>
      json<Termed>(call, JSON.stringify(session), settings),
    prove: (sequent: SequentDoc, mode: Mode, settings: string) =>
      json<{ outcome: Outcome; refutation_checked: boolean | null }>(
        "prove",
        JSON.stringify(sequent),
        mode,
        settings,
      ),
    draw: (session: SessionDoc, settings: string) =>
      client.call<string>("draw", doc(session), settings),
    drawNet: (session: SessionDoc, settings: string) =>
      client.call<string>("draw_net", doc(session), settings),
    exportAs: (session: SessionDoc, format: string, settings: string) =>
      client.call<string>("export_as", doc(session), format, settings),
    render: (svg: string, format: "png" | "pdf", font: Uint8Array, settings: string) =>
      client.call<Uint8Array>("render", svg, format, font, settings),
    certificate: (outcome: Outcome, settings: string) =>
      client.call<string>("certificate", JSON.stringify(outcome), settings),
    /** The ordinary suite's calls (`ordinary_…`): sessions of LK and LJ. */
    ordinary: {
      start: (sequent: string, logic: string, settings: string) =>
        json<OrdinaryPlayed>("start", "ordinary", sequent, logic, settings),
      view: (session: OrdinarySession, settings: string) =>
        json<OrdinaryView>("view", "ordinary", JSON.stringify(session), settings),
      /** Every rule of the logic on a formula, with whether its step is legal on the goal. */
      candidates: (
        session: OrdinarySession,
        goal: number,
        side: string,
        position: number,
        settings: string,
      ) =>
        json<Judged[]>(
          "candidates",
          "ordinary",
          JSON.stringify(session),
          goal,
          JSON.stringify({ side, position }),
          settings,
        ),
      apply: (session: OrdinarySession, goal: number, step: OrdinaryStep, settings: string) =>
        json<OrdinaryPlayed & { opened: number[] }>(
          "apply",
          "ordinary",
          JSON.stringify(session),
          goal,
          JSON.stringify(step),
          settings,
        ),
      /** Applies every invertible rule to every open goal, whatever the settings say. */
      invertAll: (session: OrdinarySession, settings: string) =>
        json<OrdinaryPlayed & { inverted: number; inverted_refused?: Failure }>(
          "ordinary_invert_all",
          JSON.stringify(session),
          settings,
        ),
      undo: (session: OrdinarySession, settings: string) =>
        json<OrdinaryPlayed & { reopened: number | null }>(
          "undo",
          "ordinary",
          JSON.stringify(session),
          settings,
        ),
      close: (session: OrdinarySession, goal: number, settings: string) =>
        json<OrdinaryPlayed & { outcome: OrdinaryOutcome; refused: Failure | null }>(
          "close",
          "ordinary",
          JSON.stringify(session),
          goal,
          settings,
        ),
      hint: (session: OrdinarySession, goal: number, settings: string) =>
        json<{ outcome: OrdinaryOutcome; steps: OrdinaryStep[] }>(
          "hint",
          "ordinary",
          JSON.stringify(session),
          goal,
          settings,
        ),
      draw: (session: OrdinarySession, settings: string) =>
        client.call<string>("ordinary_draw", JSON.stringify(session), settings),
      exportAs: (session: OrdinarySession, format: string, settings: string) =>
        client.call<string>("ordinary_export", JSON.stringify(session), format, settings),
      /** An outcome's countermodel drawn as SVG, checked first. */
      modelDrawing: (outcome: OrdinaryOutcome, settings: string) =>
        client.call<string>("ordinary_model_drawing", JSON.stringify(outcome), settings),
      /** A sequent of `logic`, typed or as JSON, read as the page shows it: its `text`. */
      read: (input: string, logic: string, settings: string) =>
        json<{ text: string }>("ordinary_read", input, logic, settings),
      /**
       * A Kripke model the visitor drew, checked against a sequent (text or JSON) of `logic`, at
       * `world` or at every world; a model of another logic throws `invalid_model`.
       */
      model: (
        model: string,
        sequent: string,
        logic: string,
        world: number | undefined,
        settings: string,
      ) => json<Forcing>("ordinary_model", model, sequent, logic, world, settings),
      /**
       * A finite structure checked against a first-order sequent: whether it refutes it, and
       * each formula's value there.
       */
      structure: (structure: string, sequent: string, logic: string, settings: string) =>
        json<Evaluated>("ordinary_structure", structure, sequent, logic, settings),
      /** The Rocq certificate of an outcome's countermodel. */
      modelCertificate: (outcome: OrdinaryOutcome, settings: string) =>
        client.call<string>("ordinary_model_certificate", JSON.stringify(outcome), settings),
      /** A classical sequent decided by its truth table, the table in the outcome's `search`. */
      table: (sequent: string, settings: string) =>
        json<OrdinaryOutcome>("ordinary_table", sequent, settings),
      /**
       * A tableau written by hand, reviewed against a sequent (`""` for the one its first lines
       * state): the first wrong step, an unfinished branch, or a tableau that closes or ends open.
       */
      tableauReview: (text: string, sequent: string, settings: string) =>
        json<TableauReview>("ordinary_tableau_review", text, sequent, settings),
      /** A classical sequent decided by a signed tableau, the tableau in the outcome's `search`. */
      tableau: (sequent: string, settings: string) =>
        json<OrdinaryOutcome>("ordinary_tableau", sequent, settings),
      /** A classical sequent translated negatively, both decided: `options` names the translation. */
      translate: (sequent: string, options: string, settings: string) =>
        json<Comparison>("ordinary_translate", sequent, options, settings),
      /** A sequent decided in `logic` and its interpolant for `partition`, the halves checked. */
      interpolate: (sequent: string, logic: string, partition: string, settings: string) =>
        json<Interpolation>("ordinary_interpolate", sequent, logic, partition, settings),
      /** A classical sequent rewritten into a normal form step by step, its promise checked. */
      normalize: (sequent: string, options: string, settings: string) =>
        json<NormalForm>("ordinary_normalize", sequent, options, settings),
      /** The clauses of a classical sequent's negation decided by resolution or DPLL. */
      resolve: (sequent: string, options: string, settings: string) =>
        json<Resolution>("ordinary_resolve", sequent, options, settings),
      /** A refutation by hand started: the clauses of a sequent's negation, no resolvent yet. */
      clauses: (sequent: string, form: string, settings: string) =>
        json<Refutation>("ordinary_clauses", sequent, form, settings),
      /** A resolvent added to a refutation by hand: clauses by number from 0, the atom from 1. */
      resolveStep: (
        refutation: Refutation,
        first: number,
        second: number,
        atom: number,
        settings: string,
      ) =>
        json<ResolvedStep>(
          "ordinary_resolve_step",
          JSON.stringify(refutation),
          first,
          second,
          atom,
          settings,
        ),
    },
    /** The custom calculus's calls (`rules_…`): derivations in a calculus given as a rule file. */
    custom: {
      /** A built-in calculus's rule file, as text. */
      calculus: (name: string) => client.call<string>("rules_calculus", name),
      /** A rule file (its text, or a built-in name) checked and described. */
      read: (calculus: string, settings: string) =>
        json<Described>("rules_read", calculus, settings),
      /** A derivation of `goal` from the hypotheses `assumptions`, a JSON array or "". */
      start: (calculus: string, goal: string, assumptions: string, settings: string) =>
        json<CustomPlayed>(
          "start",
          "rules",
          assumptions.trim() === ""
            ? goal
            : JSON.stringify({ goal, assumptions: JSON.parse(assumptions) as string[] }),
          calculus,
          settings,
        ),
      view: (session: CustomSession, settings: string) =>
        json<CustomView>("view", "rules", JSON.stringify(session), settings),
      rules: (session: CustomSession, goal: number, settings: string) =>
        json<CustomOffered[]>("rules_rules", JSON.stringify(session), goal, settings),
      /** Every rule with whether its step is legal on the goal, and why not where it is not. */
      candidates: (session: CustomSession, goal: number, settings: string) =>
        json<CustomJudged[]>("candidates", "rules", JSON.stringify(session), goal, "", settings),
      /**
       * In a natural deduction calculus deduxit ships: the search decides the goal from the lines
       * in force and takes the proof it finds step by step, each step checked.
       */
      close: (session: CustomSession, goal: number, settings: string) =>
        json<CustomPlayed & CustomSearched & { refused: Failure | null }>(
          "close",
          "rules",
          JSON.stringify(session),
          goal,
          settings,
        ),
      /** The search's hint on a natural deduction goal: the proof's first step, if it found one. */
      hint: (session: CustomSession, goal: number, settings: string) =>
        json<CustomSearched & { steps: CustomHinted[] }>(
          "hint",
          "rules",
          JSON.stringify(session),
          goal,
          settings,
        ),
      apply: (session: CustomSession, goal: number, step: CustomStep, settings: string) =>
        json<CustomPlayed & { opened: number[] }>(
          "apply",
          "rules",
          JSON.stringify(session),
          goal,
          JSON.stringify(step),
          settings,
        ),
      /** A forward step at a goal: from lines in force to a new line, numbered `line`. */
      derive: (session: CustomSession, goal: number, step: DeriveStep, settings: string) =>
        json<CustomPlayed & { line: number }>(
          "rules_derive",
          JSON.stringify(session),
          goal,
          JSON.stringify(step),
          settings,
        ),
      /** A goal closed by a line in force at it, by the line's number. */
      cite: (session: CustomSession, goal: number, line: number, settings: string) =>
        json<CustomPlayed>("rules_cite", JSON.stringify(session), goal, line, settings),
      assume: (session: CustomSession, goal: number, settings: string) =>
        json<CustomPlayed>("rules_assume", JSON.stringify(session), goal, settings),
      undo: (session: CustomSession, settings: string) =>
        json<CustomPlayed & { reopened: number | null; removed: number | null }>(
          "undo",
          "rules",
          JSON.stringify(session),
          settings,
        ),
      check: (session: CustomSession, settings: string) =>
        json<CustomChecked>("rules_check", JSON.stringify(session), settings),
      draw: (session: CustomSession, settings: string) =>
        client.call<string>("rules_draw", JSON.stringify(session), settings),
      exportAs: (session: CustomSession, format: string, settings: string) =>
        client.call<string>("rules_export", JSON.stringify(session), format, settings),
    },
    /**
     * The modal suite's calls (`modal_…`): a statement is the sequent's JSON with its system,
     * decided at once; a model the visitor edits is checked against it.
     */
    modal: {
      /** A sequent typed in the modal syntax, as a statement claimed in `system`. */
      read: (text: string, system: string, settings: string) =>
        client.call<string>("modal_read", text, system, settings),
      decide: (statement: string, settings: string) =>
        json<ModalOutcome>("modal_decide", statement, settings),
      /** A valid outcome's derivation, or a not-valid one's countermodel, as SVG. */
      draw: (outcome: ModalOutcome, settings: string) =>
        client.call<string>("modal_draw", JSON.stringify(outcome), settings),
      exportAs: (outcome: ModalOutcome, format: string, settings: string) =>
        client.call<string>("modal_export", JSON.stringify(outcome), format, settings),
      /** The system's labelled calculus as a rule file, the one a valid derivation is in. */
      calculus: (statement: string, settings: string) =>
        client.call<string>("modal_calculus", statement, settings),
      /** A model checked against the statement, at `world` or at every world. */
      evaluate: (statement: string, model: string, world: number | undefined, settings: string) =>
        json<Evaluation>("modal_evaluate", statement, model, world, settings),
    },
    /**
     * The lambda suite's calls (`lambda_…`): a term is read and checked, its typing derivation
     * drawn; a type, a formula of intuitionistic logic, gets its terms found and counted.
     */
    lambda: {
      /** A term typed as `--lambda-types` prints terms, as a statement in `calculus`. */
      read: (text: string, calculus: LambdaCalculus, settings: string) =>
        client.call<string>("lambda_read", text, deduxitCalculus(calculus), settings),
      /** The term checked: the type of every subterm and its judgement. */
      check: (term: string, settings: string) =>
        client.call<string>("lambda_check", term, settings),
      /** A checked term's typing derivation as SVG. */
      draw: (typing: string, settings: string) =>
        client.call<string>("lambda_draw", typing, settings),
      exportAs: (typing: string, format: string, settings: string) =>
        client.call<string>("lambda_export", typing, format, settings),
      /** A type typed as a formula of ordinary logic, as a statement in intuitionistic logic. */
      readType: (text: string, settings: string) =>
        client.call<string>("lambda_read_type", text, settings),
      inhabit: (type: string, settings: string) =>
        json<Inhabitation>("lambda_inhabit", type, settings),
      /** The type's terms, listed and counted; `options` `{"depth", "max_terms"}` or `""`. */
      enumerate: (type: string, options: string, settings: string) =>
        json<Inhabitants>("lambda_enumerate", type, options, settings),
      /**
       * The term reduced by β: the term reached with its `text`, how the reduction ended and the
       * next redex's place; `options` `{"strategy", "steps", "nodes"}` or `""`.
       */
      reduce: (term: string, options: string, settings: string) =>
        json<Reduction>("lambda_reduce", term, options, settings),
      /** An untyped term typed at its most general simple type, with its `judgement`. */
      infer: (term: string, settings: string) =>
        json<{ readonly judgement: string }>("lambda_infer", term, settings),
    },
    /**
     * The workspace's calls (`workspace_…`): the linked tabs. `doc` is the workspace's document as
     * the last answer gave it, a string handed back as it is; `work` maps a linked tab's proof node
     * to its session as the tab holds it now.
     */
    workspace: {
      statement: (suite: string, text: string, parameter: string, settings: string) =>
        client.call<string>(
          "workspace_statement",
          suite,
          text,
          suite === "lambda" ? deduxitCalculus(parameter as LambdaCalculus) : parameter,
          settings,
        ),
      open: (doc: string, settings: string) => client.call<string>("workspace_open", doc, settings),
      edit: (doc: string, action: WorkspaceAction, work: string, settings: string) =>
        json<{ workspace: string; made: (number | number[] | null)[] }>(
          "workspace_edit",
          doc,
          JSON.stringify(action),
          work,
          settings,
        ),
      undo: (doc: string, work: string, settings: string, forward: boolean) =>
        json<{ workspace: string; name: string | null; sessions: Record<string, OrdinarySession> }>(
          forward ? "workspace_redo" : "workspace_undo",
          doc,
          work,
          settings,
        ),
      compute: (
        doc: string,
        node: number,
        what: "output" | "check",
        work: string,
        settings: string,
      ) => client.call<string>("workspace_compute", doc, node, what, work, settings),
      accept: (doc: string, computed: string, work: string, settings: string) =>
        json<{ workspace: string; accepted: boolean }>(
          "workspace_accept",
          doc,
          computed,
          work,
          settings,
        ),
      run: (doc: string, nodes: readonly number[], work: string, settings: string) =>
        json<{ workspace: string; ran: number[] }>(
          "workspace_run",
          doc,
          JSON.stringify(nodes),
          "output",
          work,
          settings,
        ),
      view: (doc: string, work: string, settings: string) =>
        json<WorkspaceView>("workspace_view", doc, work, settings),
      pack: (doc: string, nodes: readonly number[], work: string, settings: string) =>
        client.call<string>("workspace_pack", doc, JSON.stringify(nodes), work, settings),
    },
    replay: (session: SessionDoc, todo: readonly Action[], settings: string) =>
      json<Replayed>("replay", doc(session), JSON.stringify(todo), settings),
    play: (start: Played, todo: readonly Action[], settings: string) =>
      json<Replayed>("play", JSON.stringify(start), JSON.stringify(todo), settings),
    /** The formulas each action of a session acted on (`principals` of the step tree). */
    principals: (session: SessionDoc, todo: readonly Action[], settings: string) =>
      json<(Operands | null)[]>("principals", doc(session), JSON.stringify(todo), settings),
    /** The formula each step of an ordinary session acted on (`principalTexts`). */
    ordinaryPrincipals: (session: OrdinarySession, settings: string) =>
      json<(string | null)[]>("ordinary_principals", JSON.stringify(session), settings),
  };
}
