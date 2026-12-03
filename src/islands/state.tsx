// deduxit © Fabian Lukas Grubmüller 2026
// Licensed under the EUPL

/**
 * The prover's state and every action on it: the open proofs (each its
 * session document, mode, redo stack and the note at a goal), the settings,
 * and the calls to deduxit through the worker. The components read the store
 * and call these actions; nothing else changes it.
 */

import { createMemo, createSignal, createStore, flush, onFlush, snapshot } from "solid-js";
import { type Api, createApi } from "../lib/api";
import {
  assumptionsJson,
  BUILT_IN,
  type CustomSession,
  type CustomStep,
  type CustomView,
  fileOf,
  isCustom,
  nameOf,
} from "../lib/custom";
import {
  type Engines,
  failure,
  type Hint,
  type Failure,
  type GoalFormula,
  MATH_FONTS,
  type MathFont,
  type Offered,
  type Outcome,
  type Ran,
  type Reached,
  type SessionDoc,
  type StepForm,
  type Taken,
  type View,
} from "../lib/deduxit";
import type { Example } from "../lib/content";
import { APART, closedBy, ENGINE_ORDER, engineName, engineOf } from "../lib/engines";
import {
  asView,
  hintSteps,
  isOrdinary,
  isOrdinarySequent,
  json as parsed,
  type OrdinarySession,
  ordinaryRefusal,
  ordinaryStep,
  ordinaryVerdict,
  placeOf,
  replaySteps,
  retract as retractOrdinary,
  sequentText as ordinaryText,
  WITNESSED_ORDINARY,
} from "../lib/ordinary";
import {
  type Evaluation,
  type Model,
  type ModalOutcome,
  modelJson,
  rootSequent,
} from "../lib/modal";
import {
  eraseTypes,
  type Inhabitants,
  type Inhabitation,
  isTerm,
  isUntyped,
  type Reduction,
} from "../lib/lambda";
import { Cancelled } from "../lib/protocol";
import {
  type Shelf,
  type StoredProof,
  dropAside,
  SHELF_PREFIX,
  saveShelf,
  setAside,
  type Store,
} from "../lib/shelf";
import {
  type Action,
  actions as actionsOf,
  type Decided,
  goalAt,
  byPaths,
  lettered,
  placesOf,
  paths,
  type Path,
  retract,
  wayBack,
  within,
} from "../lib/steps";
import { SETTINGS_KEY } from "../lib/storage";
import {
  type Calculus,
  custom,
  FIRST,
  linear,
  type Logic,
  modal,
  modeOf,
  ordinary,
  SUITES,
  sameCalculus,
} from "../lib/suites";
import {
  cutProblem,
  displayed,
  eliminationStopped,
  inputProblem,
  refusal,
  type Said,
  short,
  shown,
  type Tone,
  verdict,
  wentBack,
} from "../lib/words";

/** A note at a goal: a refusal, or what a search answered there. */
export interface Note {
  readonly path: Path;
  readonly said: Said;
  readonly tone: Tone;
  /** A search's outcome, for its certificate or a retry with a larger budget. */
  readonly outcome?: Outcome;
  /** The budget the search had, for "Search longer" with twice the budget. */
  readonly budget?: number;
  /** Whether the search was Close all's, which "Search longer" runs again on every open goal. */
  readonly all?: boolean;
}

/**
 * A rule the popover offers for a formula: deduxit's rule of its connective, with the reason it is
 * not a legal step on this goal, or null where it is one.
 */
export interface Candidate extends Offered {
  readonly refused: Said | null;
}

/** The two premises a split or a cut would make, by the formulas each takes beside the goal's own. */
export interface Premises {
  /**
   * The formulas each premise holds of its own, as shown and with their side of ⊢ in
   * intuitionistic mode: the principal's parts, or the cut formula and its dual.
   */
  readonly own: readonly [readonly Shown[], readonly Shown[]];
}

/** A formula as a premise shows it: its text, and in intuitionistic mode its side of ⊢. */
export interface Shown {
  readonly text: string;
  readonly side: GoalFormula["side"];
}

/** How a search answered whether a goal has a proof, by the goal's sequent. */
export type Marked = "proof" | "none" | "unknown";

/** Where the cuts of a finished proof are eliminated: on its derivation, or on its net. */
export type On = "tree" | "net";

/** A step taken in an elimination, with the drawing of the proof or net it was taken on. */
export type StepDone = Taken & { readonly drawing: string | null };

/**
 * A way back in an elimination: the state before a step; or, for a step of a run to the
 * end, the run's start and how many of its steps lead there, taken again on undo (the
 * strategy is deterministic, and nothing of the run but its drawings is kept).
 */
type Back =
  | { readonly kind: "state"; readonly reached: Reached; readonly taken: number }
  | {
      readonly kind: "run";
      readonly from: Reached;
      readonly taken: number;
      readonly steps: number;
    };

/** The elimination of a finished proof's cuts on one view: where it stands and the way back. */
export interface Elim {
  /** The proof or net reached, with its cuts and drawing. */
  reached: Reached;
  /** The steps taken, in order, each with the drawing it was taken on. */
  taken: StepDone[];
  /** The way back, the last step's last. */
  back: Back[];
  /** Why the last run to the end stopped with cuts left, if a bound stopped it. */
  stopped: Said | null;
  /** The first step of the last run whose drawing the bound on drawings left out. */
  undrawn: number | null;
  /** Which step's drawing the stage shows, from 1, or null for the proof or net reached. */
  shown: number | null;
  /** What deduxit refused, said at the elimination. */
  problem: Said | null;
}

/** A proof's session: its suite's own document. */
export type Session = SessionDoc | OrdinarySession;

/**
 * A proof in a calculus given as a rule file: the file as the editor holds it, the assumptions,
 * and the session once started, which holds the file it was started in. Kept apart from
 * `Proof.session`, so that the linear and ordinary calls never get such a session.
 */
export interface CustomWork {
  /** The rule file's text. */
  file: string;
  /** The assumptions, one sequent per line. */
  assumptions: string;
  session: CustomSession | null;
  /** What the page shows of the session; never stored. */
  view: CustomView | null;
  /** The finished derivation's verdict, once deduxit checked it whole; never stored. */
  checked: string | null;
  /** What deduxit said of the rule file or the last step, shown in the panel; never stored. */
  problem: Said | null;
  /** The goal worked on, by its id: the one a step opened or undo reopened; never stored. */
  goal: number | null;
}

/**
 * A proof of modal logic: the statement deduxit read, the outcome of deciding it, and the Kripke
 * model the visitor edits and has checked. Only the sequent and the system are stored: the
 * outcome is decided again when the proof is read back.
 */
export interface ModalWork {
  /** The statement: the sequent's JSON with its system and its text, as deduxit wrote it. */
  statement: string | null;
  outcome: ModalOutcome | null;
  /** The model being edited: the countermodel's, or one begun from a single world. */
  model: Model | null;
  /** The world the model is checked at; null for every world. */
  world: number | null;
  /** The last check of the model, cleared by any change of it. */
  evaluation: Evaluation | null;
  /** What deduxit said of the last call, shown in the panel. */
  problem: Said | null;
}

/**
 * The work of a lambda tab: the field's text read as a term, checked, or as a type, with the term
 * deduxit found and, when asked for, the type's terms listed. Only the text and the calculus are
 * stored: the rest is made again when the proof is read back.
 */
export interface LambdaWork {
  /** What the field's text was read as, or null before it is read. */
  kind: "term" | "type" | null;
  /** The term's statement, as deduxit wrote it, or the type's. */
  statement: string | null;
  /** The checked term: its document with `typing` and `judgement`, as deduxit wrote it. */
  typing: string | null;
  /** The judgement of the checked term, with every type. */
  judgement: string | null;
  /** Why the term is not well typed, as deduxit says it. */
  illTyped: string | null;
  /** Whether the type has a term. */
  found: Inhabitation | null;
  /** The type's terms, listed and counted, once asked for. */
  listed: Inhabitants | null;
  /** What deduxit said of the last call, shown in the panel. */
  problem: Said | null;
  /** Whether the calculus is untyped: the term is reduced step by step and given a simple type. */
  untyped: boolean;
  /** An untyped term's most general simple type: the judgement of the term typed at it. */
  principal: string | null;
  /** Why no simple type fits the untyped term, as deduxit says it. */
  untypable: string | null;
  /** How many steps of β the stage shows taken from the term as read. */
  taken: number;
  /**
   * The term reached after `taken` steps, its next redex and how the reduction ended. Every step
   * is taken again from the term as read, so Undo is one step fewer.
   */
  reached: Reduction | null;
  /** Whether `reached` is "To the end"'s, which its bound on steps may have stopped. */
  bounded: boolean;
}

/** One open proof. */
export interface Proof {
  readonly id: string;
  /** The sequent field's text. */
  input: string;
  /** The calculus it is proved in: its suite, method and the suite's parameter. */
  calculus: Calculus;
  session: Session | null;
  view: View | null;
  /** What undo took back in a linear proof, replayed by redo. */
  redo: Action[][];
  /**
   * What undo took back in an ordinary proof: the session before each undo with its grafts'
   * engines, restored by redo.
   */
  later: { session: OrdinarySession; engines: Record<string, string> }[];
  /** Whether the tab shows the sequent field. */
  editing: boolean;
  /** Why the field's text was not started, with the place to mark. */
  inputProblem: (Said & { readonly span?: { start: number; end: number } }) | null;
  /** The goal worked on, by its path (paths survive replays, numbers do not). */
  active: Path | null;
  note: Note | null;
  /** The whole sequent's verdict, when a search on its root or every goal said one. */
  verdict: (Said & { tone: Tone; outcome?: Outcome }) | null;
  /** The fragment of the text being typed, as deduxit detects it, before it is started. */
  typed: { classical: string; intuitionistic: string } | null;
  /** A line on the stage that is no goal's: a proof the link could not restore. */
  banner: Said | null;
  /** What the last search closed and the engines that closed it, until the next change. */
  searched: string | null;
  /** The engine of each search that closed a goal, by the goal's path joined with dots. */
  engines: Record<string, string>;
  /** The tab and goal the proof was opened from ("Open in a new tab"), or null. */
  origin: { readonly from: string; readonly path: Path } | null;
  /**
   * The proof whose sequent this one is a view of, beside it in that chip's rail: a copy of it,
   * or the same sequent in another calculus. Null for a proof with a chip of its own.
   */
  beside: Beside | null;
  /** The elimination of a finished proof's cuts on each view, never stored. */
  elim: { tree: Elim | null; net: Elim | null };
  /** The work of a proof in a calculus given as a rule file; null in the other suites. */
  custom: CustomWork | null;
  /** The work of a proof of modal logic; null in the other suites. */
  modal: ModalWork | null;
  /** The work of a lambda tab; null in the other suites. */
  lambda: LambdaWork | null;
}

/** How a proof joins another's chip: as a copy of its proof, or as its sequent in another calculus. */
export interface Beside {
  readonly of: string;
  readonly kind: "copy" | "calculus";
}

/** The visitor's settings, kept in the browser but for the engine, which holds for the visit. */
export interface Settings {
  /** The search's work budget per call, `limits.work`: the shown proof's logic's. */
  budget: number;
  /** Whether the single keys act (Settings, "Keys"); off, only the keys with Ctrl or Cmd do (WCAG 2.2, 2.1.4). */
  singleKeys: boolean;
  /** Whether the guide is on: the tools' names, a sentence of help, the examples. */
  guide: boolean;
  /** How a net is drawn, `export.svg.net`: every formula written, or compact. */
  net: NetDrawing;
  /** How a net looks, `export.svg.net_look`: deduxit's own look, the textbooks', or a mix. */
  netLook: NetLook;
  /**
   * The engine every search is forced to, `search.engine`; null for deduxit's own choice. Never
   * stored: a forced engine refuses what it does not take, so every visit starts on deduxit's.
   */
  engine: string | null;
  /** The math font the stage's drawing, its formulas and the tabs' sequents are set in. */
  stageFont: MathFont;
  /** The math font the SVG, PNG and PDF exports are set in, `export.svg.font`; null for the stage's. */
  font: MathFont | null;
  /** Whether deduxit applies every invertible rule by itself after each step, `interactive.invertible`. */
  invertible: boolean;
  /** Whether a classical derivation is drawn two-sided, as its sequent was written, `view.classical`. */
  twoSided: boolean;
  /** The most steps an elimination to the end takes, `linear.cut.steps`. */
  cutSteps: number;
  /** Whether an ordinary derivation draws its weakenings and contractions, `view.structural`. */
  structural: "admissible" | "explicit";
  /** How deep a witness the search builds at first order, `linear.search.witness_depth`. */
  witnessDepth: number;
  /** The most instances of quantified formulas a first-order search holds, `linear.search.instances`. */
  instances: number;
  /** The most terms a first-order session or sequent holds, `limits.terms`. */
  terms: number;
  /** Whether a goal the search shows to have no proof is marked after each step (Settings, "Proving"). */
  marking: boolean;
  /** How the exports look: the Export panel's settings of each format. */
  exports: ExportLook;
  /**
   * The search's defaults of each logic (Settings, "Search"): the budget and the first-order
   * bounds. The fields above of the same names are the shown proof's logic's.
   */
  search: Readonly<Record<SearchLogic, SearchDefaults>>;
}

/** The logics whose search has defaults of its own: ordinary, linear and modal logic. */
export type SearchLogic = "ordinary" | "linear" | "modal";

/** The search's defaults of one logic. */
export interface SearchDefaults {
  readonly budget: number;
  readonly witnessDepth: number;
  readonly instances: number;
  readonly terms: number;
}

/** The logic whose search defaults hold for a calculus: natural deduction and lambda-terms are ordinary logic's. */
export const searchLogic = (calculus: Calculus | undefined): SearchLogic =>
  calculus?.suite === "linear" ? "linear" : calculus?.suite === "modal" ? "modal" : "ordinary";

/**
 * How the exports look, each one of deduxit's `--style` options: a picture's background
 * (`svg.background`) and a PNG's scale (`png.scale`), the form of the rule names (`labels` of
 * every format), a whole LaTeX or Typst document (`form`), the text tree's line (`text.bar`) and
 * the Rocq lemma's name (`rocq.lemma`).
 */
export interface ExportLook {
  readonly background: "none" | "white";
  readonly scale: number;
  readonly labels: "upright" | "subscript" | "off";
  readonly whole: boolean;
  readonly bar: "─" | "=";
  readonly lemma: string;
}

/** deduxit's defaults for the exports, but a whole Rocq file's lemma, named for what it proves. */
export const DEFAULT_EXPORT: ExportLook = {
  background: "none",
  scale: 2,
  labels: "upright",
  whole: false,
  bar: "─",
  lemma: "certificate",
};

/** The scales a PNG is offered at. */
export const SCALES = [1, 2, 3, 4] as const;

/** The exports' look as stored, each field deduxit's default where the stored value is not one of its own. */
const storedExport = (stored: unknown): ExportLook => {
  const s = (stored ?? {}) as Partial<Record<keyof ExportLook, unknown>>;
  return {
    background: s.background === "white" ? "white" : "none",
    scale: SCALES.find((n) => n === s.scale) ?? DEFAULT_EXPORT.scale,
    labels: s.labels === "subscript" || s.labels === "off" ? s.labels : "upright",
    whole: s.whole === true,
    bar: s.bar === "=" ? "=" : "─",
    lemma: typeof s.lemma === "string" && s.lemma.length <= 60 ? s.lemma : DEFAULT_EXPORT.lemma,
  };
};

/**
 * The view of the settings as deduxit reads it: a classical linear derivation two-sided when
 * asked; an ordinary one with its structural rules drawn when asked.
 */
export const viewJson = (settings: Settings, calculus?: Calculus) => {
  const view =
    calculus?.suite === "ordinary"
      ? settings.structural === "explicit"
        ? { structural: "explicit" }
        : null
      : settings.twoSided
        ? { classical: "two" }
        : null;
  return view ? { view } : {};
};

/** The math font the exports are set in: the one chosen for them, else the stage's. */
export const exportFont = (settings: Settings): MathFont => settings.font ?? settings.stageFont;

/** deduxit's two drawings of a net: every formula occurrence written, or only the literals and the conclusions. */
export type NetDrawing = "formulas" | "compact";

/**
 * How a net looks, deduxit's `svg::NetLook`: the edges into a ⅋ or ? dashed or plain; a ! with
 * auxiliary doors a row up or with every conclusion at the bottom; a ? one node or its rules'
 * nodes ?d, ?c and ?w.
 */
export interface NetLook {
  readonly premises: "dashed" | "plain";
  readonly conclusions: "raised" | "bottom";
  readonly whyNot: "node" | "rules";
}

/** deduxit's own look, its default. */
export const DEDUXIT_LOOK: NetLook = { premises: "dashed", conclusions: "raised", whyNot: "node" };

/** The look the textbooks share, deduxit's preset `textbook`. */
export const TEXTBOOK_LOOK: NetLook = { premises: "plain", conclusions: "bottom", whyNot: "rules" };

/** Whether two looks are the same. */
export const sameLook = (a: NetLook, b: NetLook) =>
  a.premises === b.premises && a.conclusions === b.conclusions && a.whyNot === b.whyNot;

/** A look as deduxit's settings write it, `export.svg.net_look`. */
export const lookJson = (look: NetLook) => ({
  premises: look.premises,
  conclusions: look.conclusions,
  why_not: look.whyNot,
});

/** A stored look, each field deduxit's default where it is not one of its values. */
const storedLook = (stored: unknown): NetLook => {
  const look = (typeof stored === "object" && stored !== null ? stored : {}) as Partial<NetLook>;
  return {
    premises: look.premises === "plain" ? "plain" : "dashed",
    conclusions: look.conclusions === "bottom" ? "bottom" : "raised",
    whyNot: look.whyNot === "rules" ? "rules" : "node",
  };
};

/** The tab's default work budget: deduxit's tab default, about a second of search. */
export const DEFAULT_BUDGET = 2 ** 26;
/** The most steps of an elimination to the end by default: deduxit's, `cut::Options::DEFAULT_STEPS`. */
export const DEFAULT_CUT_STEPS = 10_000;
/** The witness depth by default: deduxit's, `Options::DEFAULT_WITNESS_DEPTH`. */
export const DEFAULT_WITNESS_DEPTH = 64;
/** The instances by default: deduxit's, `Options::DEFAULT_INSTANCES`. */
export const DEFAULT_INSTANCES = 2 ** 16;
/** The terms by default: deduxit's tab, `tab::TERMS`, as many as its occurrences. */
export const DEFAULT_TERMS = 1_000_000;
/**
 * The budget of the search that marks a goal with no proof after a step: a sixty-fourth of the
 * tab's, since it runs on every goal a step opens, before the next step can start.
 */
export const MARK_BUDGET = 2 ** 20;

/** A stored count, the default where it is none. */
const count = (stored: unknown, fallback: number) =>
  typeof stored === "number" && Number.isInteger(stored) && stored > 0 ? stored : fallback;

const storage = (): Store | undefined => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};

/**
 * The search's defaults as stored, each logic's: a value the logic does not hold is the one
 * stored before the defaults were each logic's own, else deduxit's.
 */
function storedSearch(stored: Partial<Settings>): Record<SearchLogic, SearchDefaults> {
  const before: SearchDefaults = {
    budget: count(stored.budget, DEFAULT_BUDGET),
    witnessDepth: count(stored.witnessDepth, DEFAULT_WITNESS_DEPTH),
    instances: count(stored.instances, DEFAULT_INSTANCES),
    terms: count(stored.terms, DEFAULT_TERMS),
  };
  const of = (logic: SearchLogic): SearchDefaults => {
    const own = (stored.search?.[logic] ?? {}) as Partial<Record<keyof SearchDefaults, unknown>>;
    return {
      budget: count(own.budget, before.budget),
      witnessDepth: count(own.witnessDepth, before.witnessDepth),
      instances: count(own.instances, before.instances),
      terms: count(own.terms, before.terms),
    };
  };
  return { ordinary: of("ordinary"), linear: of("linear"), modal: of("modal") };
}

/** The search's defaults where nothing is stored: deduxit's, in every logic. */
const DEFAULT_SEARCH: SearchDefaults = {
  budget: DEFAULT_BUDGET,
  witnessDepth: DEFAULT_WITNESS_DEPTH,
  instances: DEFAULT_INSTANCES,
  terms: DEFAULT_TERMS,
};

function loadSettings(): Settings {
  try {
    const stored = JSON.parse(storage()?.getItem(SETTINGS_KEY) ?? "{}") as Partial<Settings>;
    return {
      budget:
        typeof stored.budget === "number" && stored.budget > 0 ? stored.budget : DEFAULT_BUDGET,
      singleKeys: stored.singleKeys !== false,
      guide: stored.guide === true,
      net: stored.net === "compact" ? "compact" : "formulas",
      netLook: storedLook(stored.netLook),
      engine: null,
      stageFont: MATH_FONTS.find((f) => f.key === stored.stageFont)?.key ?? "euler",
      font: MATH_FONTS.find((f) => f.key === stored.font)?.key ?? null,
      invertible: stored.invertible === true,
      twoSided: stored.twoSided === true,
      structural: stored.structural === "explicit" ? "explicit" : "admissible",
      cutSteps:
        typeof stored.cutSteps === "number" && stored.cutSteps > 0
          ? stored.cutSteps
          : DEFAULT_CUT_STEPS,
      witnessDepth: count(stored.witnessDepth, DEFAULT_WITNESS_DEPTH),
      instances: count(stored.instances, DEFAULT_INSTANCES),
      terms: count(stored.terms, DEFAULT_TERMS),
      marking: stored.marking !== false,
      exports: storedExport(stored.exports),
      search: storedSearch(stored),
    };
  } catch {
    return {
      budget: DEFAULT_BUDGET,
      singleKeys: true,
      guide: false,
      net: "formulas",
      netLook: DEDUXIT_LOOK,
      engine: null,
      stageFont: "euler",
      font: null,
      invertible: false,
      twoSided: false,
      structural: "admissible",
      cutSteps: DEFAULT_CUT_STEPS,
      witnessDepth: DEFAULT_WITNESS_DEPTH,
      instances: DEFAULT_INSTANCES,
      terms: DEFAULT_TERMS,
      marking: true,
      exports: DEFAULT_EXPORT,
      search: { ordinary: DEFAULT_SEARCH, linear: DEFAULT_SEARCH, modal: DEFAULT_SEARCH },
    };
  }
}

let counter = 0;
const freshId = () => `p${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Whether an open proof is a stored one: the same session, or the same text not started. */
const isOpen = (open: Proof, stored: StoredProof) =>
  open.custom?.session
    ? JSON.stringify(open.custom.session) === JSON.stringify(stored.custom?.session)
    : open.session
      ? JSON.stringify(open.session) === JSON.stringify(stored.session)
      : !stored.session &&
        !stored.custom?.session &&
        open.input.trim() !== "" &&
        open.input === stored.input;

/** The work of a new proof in `calculus`: a custom one's, its file read later. */
const customWork = (calculus: Calculus): CustomWork | null =>
  calculus.suite === "rules"
    ? {
        file: "",
        assumptions: "",
        session: null,
        view: null,
        checked: null,
        problem: null,
        goal: null,
      }
    : null;

/** The work of a new proof in `calculus`: a modal one's, nothing decided yet. */
const modalWork = (calculus: Calculus): ModalWork | null =>
  calculus.suite === "modal"
    ? { statement: null, outcome: null, model: null, world: null, evaluation: null, problem: null }
    : null;

/** How many steps "To the end" takes at most, deduxit's default bound of a reduction. */
const LAMBDA_RUN = 1000;

/** The work of a new lambda tab, nothing read yet. */
const lambdaWork = (calculus: Calculus): LambdaWork | null =>
  calculus.suite === "lambda"
    ? {
        kind: null,
        statement: null,
        typing: null,
        judgement: null,
        illTyped: null,
        found: null,
        listed: null,
        problem: null,
        untyped: isUntyped(calculus.calculus),
        principal: null,
        untypable: null,
        taken: 0,
        reached: null,
        bounded: false,
      }
    : null;

const blank = (calculus: Calculus): Proof => ({
  id: freshId(),
  input: "",
  calculus,
  session: null,
  view: null,
  redo: [],
  later: [],
  editing: true,
  inputProblem: null,
  active: null,
  note: null,
  verdict: null,
  typed: null,
  banner: null,
  searched: null,
  engines: {},
  origin: null,
  beside: null,
  elim: { tree: null, net: null },
  custom: customWork(calculus),
  modal: modalWork(calculus),
  lambda: lambdaWork(calculus),
});

/**
 * A goal's sequent as the sequent field reads it: two-sided where the formulas have sides, each
 * formula as deduxit writes it, which in intuitionistic mode is as the reading writes it in its
 * position (a hypothesis `A ⊸ B`), in the syntax the strict reading takes; an ordinary goal's
 * formulas as the ordinary parser reads them.
 */
const sequentText = (formulas: readonly GoalFormula[]) => {
  const left = formulas.filter((f) => f.side === "input").map((f) => f.text);
  const right = formulas.filter((f) => f.side !== "input").map((f) => f.text);
  return `${left.join(", ")}${left.length ? " " : ""}|- ${right.join(", ")}`;
};

/** A goal's path as the key of `Proof.engines`. */
export const pathKey = (path: Path) => path.join(".");

/** The prover's state and actions, for one island. */
export type Prover = ReturnType<typeof createProver>;

/** Creates the state, its worker and its actions; `say` speaks in the page's live region. */
/** An elimination begun at a proof or net. */
const fresh = (reached: Reached): Elim => ({
  reached,
  taken: [],
  back: [],
  stopped: null,
  undrawn: null,
  shown: null,
  problem: null,
});

/** The document of a proof or net reached, as the next call takes it. */
const documentOf = (reached: Reached) => {
  const document = reached.proof ?? reached.net;
  return document === undefined ? "" : JSON.stringify(document);
};

/** What deduxit refused in an elimination, in the page's words. */
const eliminationProblem = (failed: Failure): Said => ({
  keyword: failed.code === "no_cut" ? "No cut there" : "Not taken",
  sentence: `${failed.message.charAt(0).toUpperCase()}${failed.message.slice(1)}.`,
});

/** What a course pack bars on a proof: the reason said, or null where it is allowed. */
export interface Limits {
  /** A change of the proof's sequent or calculus. */
  readonly fixed: (id: string) => string | null;
}

/** No pack open: nothing barred. */
export const NO_LIMITS: Limits = { fixed: () => null };

/** A pack's reason on a tab's banner. */
const PACK_SAYS = (sentence: string): Said => ({ keyword: "Course pack", sentence });

export function createProver(say: (text: string) => void = () => undefined) {
  // How many worker calls are under way; a view asks from inside its answer's computation
  // (`asked`), so the count is written there too.
  const [pending, setPending] = createSignal(0, { ownedWrite: true });
  const api: Api = createApi(setPending);
  const [store, setStore] = createStore<{ proofs: Proof[]; active: string | null }>({
    proofs: [],
    active: null,
  });
  /** The settings as stored, with every logic's search defaults; `settings` holds the shown proof's. */
  const [storedSettings, setSettingsSignal] = createSignal<Settings>(loadSettings());
  /** The settings changed for this visit alone, by their values before: those are what is stored. */
  const lent: Partial<Settings> = {};
  const [aside, setAsideShelf] = createSignal<Shelf | undefined>(undefined);
  /** The calculus last chosen in this visit, which a new empty tab starts in. */
  const [lastCalculus, setLastCalculus] = createSignal<Calculus>(FIRST);
  const [busy, setBusy] = createSignal(false);
  /**
   * What a course pack bars, by proof: a change of the sequent or the calculus, the reason said,
   * or null where it is allowed. Every action that would do one asks here, so a key does no more
   * than a button.
   */
  const [limits, setLimits] = createSignal<Limits>(NO_LIMITS);
  /**
   * What the marking's search said of each goal, by the goal's calculus and formulas: a goal's
   * formulas never change once a step made it, so an answer holds for the visit, wherever the
   * goal stands.
   */
  const [marks, setMarks] = createStore<Record<string, Marked>>({});
  /** What the marking's search said of each proof's sequent itself, asked while its root was open. */
  const [roots, setRoots] = createStore<Record<string, Marked>>({});
  /** Takes the marks of proofs made apart off the proof shown, before steps are taken back. */
  const dropApart = () => {
    const p = current();
    if (p && Object.values(p.engines).includes(APART))
      update(p.id, (q) => {
        q.engines = Object.fromEntries(Object.entries(q.engines).filter(([, e]) => e !== APART));
      });
  };
  /** Keeps what the marking said of a proof's sequent; with no proof, its chip and cell say so. */
  const rooted = (id: string, said: Marked) => {
    setRoots((r) => {
      r[id] = said;
    });
    if (said === "none")
      update(id, (q) => {
        q.verdict ??= {
          keyword: "No proof",
          sentence: "The search shows that this sequent has no proof.",
          tone: "bad",
          outcome: { verdict: "unprovable" } as Outcome,
        };
      });
  };
  /** The goals asked of the marking's search and not yet answered, by the same key. */
  const asking = new Set<string>();
  const markKey = (calculus: Calculus, formulas: readonly GoalFormula[]) =>
    `${JSON.stringify(calculus)}\n${formulas.map((f) => `${f.side ?? ""}${f.text}`).join("\n")}`;
  /** This visit's key among the stored proofs; a link opened in the page starts a new one. */
  let visit = freshId();

  /**
   * One action that changes a proof at a time: each reads the session before
   * it waits on the worker and shows the answer after, so a second one begun
   * meanwhile would build on the session the first replaces, and one answer
   * would overwrite the other. An action asked for while another runs does
   * nothing (and answers undefined); its buttons and keys wait on `busy`.
   */
  let running: Promise<unknown> = Promise.resolve();
  /** Whether an action runs: the guard's own lock, which a second action in the same frame reads at once. */
  let acting = false;
  const guard =
    <A extends unknown[], R>(run: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R | undefined> => {
      if (acting) return undefined;
      acting = true;
      setBusy(true);
      // An action reads the proofs as its caller left them: what the caller wrote just before
      // (a proof added, its text set) is applied first.
      flush();
      const now = run(...args);
      running = now.catch(() => undefined);
      try {
        return await now;
      } finally {
        acting = false;
        setBusy(false);
      }
    };
  /** As `guard`, but an action asked for while another runs waits for it instead of doing nothing. */
  const queued =
    <A extends unknown[], R>(run: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R | undefined> => {
      while (acting) await running;
      return guard(run)(...args);
    };

  /**
   * The settings as deduxit reads them: the tab's defaults with the budget, the engine forced,
   * the invertible rules applied by themselves when they are on, the derivation's sides, and
   * the first-order bounds where they are not the tab's.
   */
  const json = (budget = settings().budget, invertible = invertibleOn(current()?.id)) => {
    const s = settings();
    const search = {
      ...(s.engine ? { engine: s.engine } : {}),
      ...(s.witnessDepth !== DEFAULT_WITNESS_DEPTH ? { witness_depth: s.witnessDepth } : {}),
      ...(s.instances !== DEFAULT_INSTANCES ? { instances: s.instances } : {}),
    };
    return JSON.stringify({
      limits: { work: budget, ...(s.terms !== DEFAULT_TERMS ? { terms: s.terms } : {}) },
      ...(Object.keys(search).length ? { linear: { search } } : {}),
      ...(invertible ? { session: { invertible } } : {}),
      ...viewJson(s),
    });
  };
  /**
   * The settings of an ordinary call: the budget, the terms where they are not the tab's, the
   * structural rules drawn when asked, and the invertible rules applied by themselves where a
   * start or a step asks for them. A forced engine is the linear suite's: the ordinary search
   * runs on deduxit's translation with its own choice.
   */
  const ordinaryJson = (
    budget = settings().budget,
    structural = settings().structural,
    invertible = false,
  ) => {
    const s = { ...settings(), structural };
    return JSON.stringify({
      limits: { work: budget, ...(s.terms !== DEFAULT_TERMS ? { terms: s.terms } : {}) },
      ...(invertible ? { session: { invertible } } : {}),
      ...viewJson(s, ordinary("classical")),
    });
  };
  /** The settings of an ordinary start or step on proof `id`: the invertible rules as it has them. */
  const ordinaryStepping = (id: string | undefined) =>
    ordinaryJson(undefined, undefined, invertibleOn(id));
  /** The settings of a modal call: the budget alone, the tab's defaults for the rest. */
  const modalJson = () => JSON.stringify({ limits: { work: settings().budget } });
  /**
   * The settings of a lambda call: the budget, and every λ with its variable's type, as deduxit
   * reads a term back.
   */
  const lambdaJson = () =>
    JSON.stringify({ limits: { work: settings().budget }, lambda: { types: true } });
  /**
   * The engines of the grafts a session still holds: an entry whose goal undo reopened, or took
   * back with the step below it, goes with it.
   */
  const keptGrafts = (session: OrdinarySession, engines: Readonly<Record<string, string>>) =>
    Object.fromEntries(
      Object.entries(engines).filter(([key]) => {
        const at = goalAt(session, key === "" ? [] : key.split(".").map(Number));
        return at !== undefined && session.inferences[at]?.rule !== undefined;
      }),
    );
  /** A search's verdict, of either suite, as the way back reads it. */
  const decidedOf = (verdict: string): Decided =>
    verdict === "proved" || verdict === "valid"
      ? "proved"
      : verdict === "unprovable" || verdict === "not_valid"
        ? "unprovable"
        : "unknown";
  /** A proof's ordinary session, with its logic, where it is one. */
  const ordinaryOf = (p: Proof | undefined) =>
    p?.calculus.suite === "ordinary" && p.session && isOrdinary(p.session)
      ? { session: p.session, logic: p.calculus.logic }
      : undefined;
  /**
   * The settings of a replay, and of a start that only reads the sequent: without the
   * invertible rules, which a replay plays as the steps they were, so that applying them
   * again after each would leave the recorded ones no goal.
   */
  const replaying = () => json(settings().budget, false);

  /** Whether deduxit applies the invertible rules by itself on proof `id`: the setting is on. */
  const invertibleOn = (_id: string | undefined): boolean => settings().invertible;

  const current = () => store.proofs.find((p) => p.id === store.active);
  /** The settings in force: the stored ones, the search's defaults those of the shown proof's logic. */
  const settings = createMemo((): Settings => {
    const s = storedSettings();
    return { ...s, ...s.search[searchLogic(current()?.calculus)] };
  });
  const index = (id: string) => store.proofs.findIndex((p) => p.id === id);

  /** A proof's actions, a proof filled in from another tab replayed from its own inferences. */
  const actionsFor = (p: Proof, list: readonly Action[]): Action[] =>
    list.map((a) =>
      a.kind === "close" && p.engines[pathKey(a.path)]?.startsWith("tab:")
        ? { ...a, own: true }
        : a,
    );

  /**
   * Changes proof `id` in place. The proof is found in the draft, which holds the writes not yet
   * applied, so a proof added in the same frame is found too.
   */
  const update = (id: string, change: (p: Proof) => void) =>
    setStore((s) => {
      const p = s.proofs.find((q) => q.id === id);
      if (p) change(p);
    });

  /** The goal the actions act on: the active one if still open, else the first open one. */
  const activeGoal = (p: Proof | undefined = current()): number | undefined => {
    if (!p?.session || !p.view) return undefined;
    const open = p.view.goals.map((g) => g.goal);
    const at = p.active ? goalAt(p.session, p.active) : undefined;
    return at !== undefined && open.includes(at) ? at : open[0];
  };

  const pathOf = (p: Proof, goal: number): Path =>
    p.session ? (paths(p.session).get(goal) ?? []) : [];

  /** Shows a played session, the active goal moved to `goal` (or kept where it is still open). */
  const show = (id: string, played: { session: Session; view: View }, goal?: number) => {
    update(id, (p) => {
      p.session = played.session;
      p.view = played.view;
      p.elim = { tree: null, net: null };
      p.editing = false;
      p.inputProblem = null;
      p.note = null;
      p.banner = null;
      p.searched = null;
      if (goal !== undefined) p.active = paths(played.session).get(goal) ?? null;
      if (played.view.finished) p.verdict = null;
    });
  };

  /** Runs a call, turning a stop into nothing and every other failure into the library's error. */
  async function attempt<T>(
    call: () => Promise<T>,
  ): Promise<{ ok: true; value: T } | { ok: false; failed: Failure | null }> {
    try {
      return { ok: true, value: await call() };
    } catch (thrown) {
      if (thrown instanceof Cancelled) return { ok: false, failed: null };
      return { ok: false, failed: failure(thrown instanceof Error ? thrown.message : thrown) };
    }
  }

  /**
   * Stores the open proofs once the writes made so far have landed (a read right after a write
   * still sees the old value), once however often it is asked in one frame.
   */
  let saving = false;
  function save() {
    if (saving) return;
    saving = true;
    onFlush(() => {
      saving = false;
      persist();
    });
  }

  function persist() {
    const shelf: Shelf = {
      version: 2,
      active: store.active,
      proofs: store.proofs
        .filter((p) => p.session || p.custom?.session || p.input.trim())
        .map(
          (p): StoredProof => ({
            id: p.id,
            input: p.input,
            calculus: p.calculus,
            session: p.session,
            ...(p.custom
              ? {
                  custom: {
                    file: p.custom.file,
                    assumptions: p.custom.assumptions,
                    session: p.custom.session,
                  },
                }
              : {}),
            redo: p.redo,
            ...(p.later.length ? { later: p.later } : {}),
            engines: p.engines,
            origin: p.origin,
            ...(p.beside ? { beside: p.beside } : {}),
            saved: Date.now(),
          }),
        ),
    };
    saveShelf(storage(), visit, shelf);
  }

  /** Why a text was not started, with the place to mark where deduxit gives one. */
  const problemAt = (failed: Failure) => {
    const span = failed.details?.["span_utf16"] as { start: number; end: number } | undefined;
    return { ...inputProblem(failed), ...(span ? { span } : {}) };
  };

  /** Shows an ordinary session on a proof, in its logic: a document opened, pasted or linked. */
  async function showOrdinary(id: string, session: OrdinarySession): Promise<Failure | null> {
    const view = await attempt(() => api.ordinary.view(session, ordinaryJson()));
    if (!view.ok) return view.failed ?? { code: "page", kind: "stopped", message: "stopped" };
    update(id, (q) => {
      q.calculus = ordinary(session.logic);
      q.input = ordinaryText(session);
      q.redo = [];
      q.later = [];
      q.verdict = null;
      q.engines = {};
    });
    show(id, { session, view: asView(view.value) }, view.value.goals[0]?.goal);
    save();
    return null;
  }

  /** Shows a custom session on a proof, with the rule file the editor keeps. */
  const showCustom = (
    id: string,
    played: { session: CustomSession; view: CustomView },
    goal: number | null = null,
  ) =>
    update(id, (q) => {
      q.calculus = custom(played.view.calculus.name);
      q.input = played.view.sequent;
      q.custom = {
        file: q.custom?.file.trim() ? q.custom.file : fileOf(played.session),
        assumptions: played.view.assumptions.join("\n"),
        session: played.session,
        view: played.view,
        checked: null,
        problem: null,
        goal,
      };
      q.editing = false;
      q.inputProblem = null;
      q.note = null;
      q.banner = null;
      q.verdict = null;
    });

  /** The rule file of a proof in a calculus given as data: the editor's, else the built-in one named. */
  async function fileFor(id: string): Promise<string> {
    const p = store.proofs.find((q) => q.id === id);
    if (p?.calculus.suite !== "rules") return "";
    if (p.custom?.file.trim()) return p.custom.file;
    const name = p.calculus.calculus;
    if (!BUILT_IN.includes(name)) return "";
    const file = await attempt(() => api.custom.calculus(name));
    if (!file.ok) return "";
    update(id, (q) => {
      if (q.custom && !q.custom.file.trim()) q.custom.file = file.value;
    });
    return file.value;
  }

  /** Starts the field's text as a derivation in the proof's rule file, from its assumptions. */
  async function startCustom(id: string, text: string) {
    const file = await fileFor(id);
    const p = store.proofs.find((q) => q.id === id);
    if (!p?.custom) return;
    if (!file.trim()) {
      update(id, (q) => {
        if (q.custom)
          q.custom.problem = { keyword: "No rules", sentence: "Write the rule file first." };
      });
      return;
    }
    const started = await attempt(() =>
      api.custom.start(file, text, assumptionsJson(p.custom?.assumptions ?? ""), ordinaryJson()),
    );
    if (!started.ok) {
      const failed = started.failed;
      if (!failed) return;
      update(id, (q) => {
        // The goal's problem marks the field; the rule file's and the assumptions' the panel.
        if (failed.code === "parse" && !q.custom?.assumptions.trim())
          q.inputProblem = problemAt(failed);
        else if (q.custom) q.custom.problem = inputProblem(failed);
      });
      return;
    }
    setLastCalculus(custom(started.value.view.calculus.name));
    showCustom(id, started.value);
    save();
  }

  /**
   * Opens a custom session as a new proof (a document opened, pasted or linked), checked again
   * by deduxit as it is read.
   */
  async function openCustom(session: CustomSession): Promise<{ kind: string } | { problem: Said }> {
    const view = await attempt(() => api.custom.view(session, ordinaryJson()));
    if (!view.ok)
      return {
        problem: view.failed ? inputProblem(view.failed) : { keyword: "Stopped", sentence: "" },
      };
    const id = actions.add();
    update(id, (q) => (q.custom = customWork(custom(view.value.calculus.name))));
    showCustom(id, { session, view: view.value });
    update(id, (q) => {
      if (q.custom) q.custom.file = fileOf(session);
    });
    save();
    return { kind: "session" };
  }

  /**
   * Reads the field's text as a modal sequent claimed in `system` and decides it: the statement
   * and the outcome shown in the panel, a parse error marked in the field.
   */
  async function startModal(id: string, text: string, system: string) {
    const settings = modalJson();
    const read = await attempt(() => api.modal.read(text, system, settings));
    if (!read.ok) {
      const failed = read.failed;
      if (failed) update(id, (q) => (q.inputProblem = problemAt(failed)));
      return;
    }
    const calculus = modal(system);
    setLastCalculus(calculus);
    update(id, (q) => {
      q.calculus = calculus;
      q.modal = { ...(modalWork(calculus) as ModalWork), statement: read.value };
      // A tab that held another suite's proof holds none now: no call of that suite gets it.
      q.session = null;
      q.view = null;
      q.custom = null;
      q.redo = [];
      q.later = [];
      q.editing = false;
      q.inputProblem = null;
      q.note = null;
      q.banner = null;
      q.verdict = null;
    });
    const decided = await attempt(() => api.modal.decide(read.value, settings));
    update(id, (q) => {
      if (!q.modal || q.modal.statement !== read.value) return;
      if (decided.ok) {
        q.modal.outcome = decided.value;
        q.modal.model = decided.value.countermodel?.model ?? null;
      } else if (decided.failed) q.modal.problem = inputProblem(decided.failed);
    });
    save();
  }

  /**
   * Reads the field's text in a lambda calculus: a term, checked, or a type, whose term deduxit
   * looks for. A text deduxit cannot read is marked in the field; an ill-typed term is the
   * panel's verdict.
   */
  async function startLambda(id: string, text: string, calculus: Calculus) {
    if (calculus.suite !== "lambda") return;
    const settings = lambdaJson();
    // Terms of a type are found in the simple calculus alone: there every text is a term.
    const kind = calculus.calculus !== "simple" || isTerm(text) ? "term" : "type";
    const read = await attempt(() =>
      kind === "term"
        ? api.lambda.read(text, calculus.calculus, settings)
        : api.lambda.readType(text, settings),
    );
    const illTyped = (failed: Failure | null) =>
      failed?.code === "ill_typed" ? String(failed.details?.["reason"] ?? failed.message) : null;
    if (!read.ok && !illTyped(read.failed)) {
      const failed = read.failed;
      if (failed) update(id, (q) => (q.inputProblem = problemAt(failed)));
      return;
    }
    setLastCalculus(calculus);
    update(id, (q) => {
      q.calculus = calculus;
      q.lambda = {
        ...(lambdaWork(calculus) as LambdaWork),
        kind,
        statement: read.ok ? read.value : null,
        illTyped: read.ok ? null : illTyped(read.failed),
      };
      // A tab that held another suite's proof holds none now: no call of that suite gets it.
      q.session = null;
      q.view = null;
      q.custom = null;
      q.modal = null;
      q.redo = [];
      q.later = [];
      q.editing = false;
      q.inputProblem = null;
      q.note = null;
      q.banner = null;
      q.verdict = null;
    });
    if (!read.ok) {
      save();
      return;
    }
    const statement = read.value;
    if (kind === "term") {
      const checked = await attempt(() => api.lambda.check(statement, settings));
      update(id, (q) => {
        if (!q.lambda || q.lambda.statement !== statement) return;
        if (checked.ok) {
          q.lambda.typing = checked.value;
          q.lambda.judgement = (JSON.parse(checked.value) as { judgement: string }).judgement;
        } else if (illTyped(checked.failed)) q.lambda.illTyped = illTyped(checked.failed);
        else if (checked.failed) q.lambda.problem = inputProblem(checked.failed);
      });
      if (checked.ok && isUntyped(calculus.calculus)) {
        await reduceTo(id, statement, 0, false);
        const typed = await attempt(() => api.lambda.infer(statement, settings));
        update(id, (q) => {
          if (!q.lambda || q.lambda.statement !== statement) return;
          if (typed.ok) q.lambda.principal = typed.value.judgement;
          else if (illTyped(typed.failed)) q.lambda.untypable = illTyped(typed.failed);
          else if (typed.failed) q.lambda.problem = inputProblem(typed.failed);
        });
      }
    } else {
      const found = await attempt(() => api.lambda.inhabit(statement, settings));
      update(id, (q) => {
        if (!q.lambda || q.lambda.statement !== statement) return;
        if (found.ok) q.lambda.found = found.value;
        else if (found.failed) q.lambda.problem = inputProblem(found.failed);
      });
      const term = found.ok ? found.value.term : undefined;
      if (term) {
        const checked = await attempt(() => api.lambda.check(JSON.stringify(term), settings));
        update(id, (q) => {
          if (!q.lambda || q.lambda.statement !== statement) return;
          if (checked.ok) q.lambda.typing = checked.value;
        });
      }
    }
    save();
  }

  /**
   * Shows an untyped term reduced by at most `steps` steps of β from the term as read: the term
   * reached and its next redex. A refusal leaves the step shown as it was and says why.
   */
  async function reduceTo(id: string, statement: string, steps: number, bounded: boolean) {
    const options = JSON.stringify({ steps });
    const reduced = await attempt(() => api.lambda.reduce(statement, options, lambdaJson()));
    update(id, (q) => {
      if (!q.lambda || q.lambda.statement !== statement) return;
      if (!reduced.ok) {
        if (reduced.failed) q.lambda.problem = inputProblem(reduced.failed);
        return;
      }
      q.lambda.reached = reduced.value;
      q.lambda.taken = reduced.value.steps.length;
      q.lambda.bounded = bounded;
      q.lambda.problem = null;
    });
  }

  /**
   * Reads a text into a proof in a calculus and starts it: the field's text in the suite's own
   * syntax, a sequent's JSON, or a session pasted there, an ordinary one in its own logic.
   */
  async function startText(id: string, text: string, calculus: Calculus) {
    const doc = parsed(text);
    if (isCustom(doc)) {
      const opened = await openCustom(doc);
      if ("problem" in opened) update(id, (q) => (q.inputProblem = opened.problem));
      else actions.remove(id);
      return;
    }
    if (calculus.suite === "rules") {
      update(id, (q) => {
        q.calculus = calculus;
        q.custom ??= customWork(calculus);
      });
      // The rule file is read off the proof as just written.
      flush();
      await startCustom(id, text);
      return;
    }
    if (calculus.suite === "modal") {
      await startModal(id, text, calculus.system);
      return;
    }
    if (calculus.suite === "lambda") {
      await startLambda(id, text, calculus);
      return;
    }
    if (isOrdinary(doc)) {
      const failed = await showOrdinary(id, doc);
      if (failed) update(id, (q) => (q.inputProblem = problemAt(failed)));
      return;
    }
    if (calculus.suite === "ordinary") {
      const started = await attempt(() =>
        api.ordinary.start(text, calculus.logic, ordinaryStepping(id)),
      );
      if (!started.ok) {
        if (started.failed)
          update(id, (q) => (q.inputProblem = problemAt(started.failed as Failure)));
        return;
      }
      setLastCalculus(calculus);
      update(id, (q) => {
        q.calculus = calculus;
        q.redo = [];
        q.later = [];
        q.verdict = null;
        q.engines = {};
      });
      show(id, { session: started.value.session, view: asView(started.value.view) }, 0);
      save();
      return;
    }
    const read = await attempt(() => api.readAs(text, calculus.mode, json()));
    if (!read.ok) {
      if (read.failed) update(id, (q) => (q.inputProblem = problemAt(read.failed as Failure)));
      return;
    }
    if (read.value.kind === "session" && read.value.session) {
      const session = read.value.session;
      const view = await attempt(() => api.view(session, json()));
      if (view.ok) {
        update(id, (q) => (q.calculus = linear(session.mode)));
        show(id, { session, view: view.value }, view.value.goals[0]?.goal);
      }
      return;
    }
    const started = await attempt(() => api.start(read.value.sequent, calculus.mode, json()));
    if (!started.ok) {
      if (started.failed)
        update(id, (q) => (q.inputProblem = inputProblem(started.failed as Failure)));
      return;
    }
    setLastCalculus(calculus);
    update(id, (q) => {
      q.calculus = calculus;
      q.redo = [];
      q.later = [];
      q.verdict = null;
      q.engines = {};
    });
    show(id, started.value, 0);
    save();
  }

  /**
   * Opens an ordinary document or text as a new proof: a session in its own logic, a sequent
   * (typed, or its JSON) in `into`'s logic, or the suite's first where `into` is linear.
   */
  async function openOrdinary(
    text: string,
    doc: unknown,
    into: Calculus,
  ): Promise<{ kind: string } | { problem: Said }> {
    if (isOrdinary(doc)) {
      const id = actions.add();
      const failed = await showOrdinary(id, doc);
      if (failed) {
        actions.remove(id);
        return { problem: inputProblem(failed) };
      }
      return { kind: "session" };
    }
    const start = SUITES.find((x) => x.key === "ordinary")?.start;
    const logic: Logic =
      into.suite === "ordinary"
        ? into.logic
        : start?.suite === "ordinary"
          ? start.logic
          : "intuitionistic";
    // The method chosen stays: a sequent opened for natural deduction is proved by it.
    const method = into.suite === "ordinary" ? into.method : "sequent";
    const started = await attempt(() =>
      api.ordinary.start(text, logic, ordinaryStepping(undefined)),
    );
    if (!started.ok) {
      const failed = started.failed;
      if (!failed) return { problem: { keyword: "Stopped", sentence: "" } };
      if (failed.code === "parse" || failed.code === "json") return { problem: problemAt(failed) };
      const id = actions.add();
      update(id, (q) => {
        q.calculus = ordinary(logic, method);
        q.input = text;
        q.inputProblem = inputProblem(failed);
      });
      return { kind: "sequent" };
    }
    const id = actions.add();
    setLastCalculus(ordinary(logic, method));
    update(id, (q) => {
      q.calculus = ordinary(logic, method);
      q.input = doc === undefined ? text : ordinaryText(started.value.session);
    });
    show(id, { session: started.value.session, view: asView(started.value.view) }, 0);
    save();
    return { kind: "sequent" };
  }

  /**
   * Closes an ordinary goal by the search within `budget`: the derivation found grafted, or the
   * verdict noted at the goal (and on the tab for the root). Returns the engine that closed it,
   * true where none is named, false where it did not close. Alone (not `all`), the line over the
   * bottom box names the engine.
   */
  async function closeOrdinary(
    p: Proof,
    session: OrdinarySession,
    goal: number,
    budget: number,
    all = false,
  ): Promise<string | boolean> {
    const path = pathOf(p, goal);
    const result = await attempt(() => api.ordinary.close(session, goal, ordinaryJson(budget)));
    if (!result.ok) {
      const failed = result.failed;
      update(p.id, (q) => {
        q.note =
          failed === null
            ? {
                path,
                said: { keyword: "Stopped", sentence: "The search was stopped." },
                tone: "warn",
              }
            : { path, said: inputProblem(failed), tone: "bad" };
      });
      return false;
    }
    const closed = result.value;
    const outcome = closed.outcome as unknown as Outcome;
    // A valid goal deduxit has no derivation of to graft stays open.
    const grafted = !closed.view.goals.some((g) => g.goal === goal);
    if (closed.outcome.verdict === "valid" && !closed.refused && grafted) {
      const engine = engineOf(outcome);
      update(p.id, (q) => {
        q.later = [];
        if (engine) q.engines = { ...q.engines, [pathKey(path)]: engine };
      });
      show(
        p.id,
        { session: closed.session, view: asView(closed.view) },
        closed.view.goals[0]?.goal,
      );
      if (engine && !all) update(p.id, (q) => (q.searched = closedBy([engine], goal, false)));
      say(
        `Goal ${goal + 1} closed${engine ? ` by the ${engineName(engine)}` : ""}${closed.view.finished ? ": the proof is finished" : ""}.`,
      );
      save();
      return engine ?? true;
    }
    const said = closed.refused
      ? {
          keyword: "Proved, but not added to the derivation",
          sentence: closed.refused.message,
          tone: "warn" as Tone,
        }
      : closed.outcome.verdict === "valid"
        ? {
            keyword: "Valid, but not added to the derivation",
            sentence:
              "deduxit showed the goal valid, but not by a derivation of this goal alone: by a clausal proof, or with the equality axioms the goal lacks. The goal stays open; prove it step by step.",
            tone: "warn" as Tone,
          }
        : ordinaryVerdict(closed.outcome);
    update(p.id, (q) => {
      q.note = { path, said, tone: said.tone, outcome, budget, ...(all ? { all } : {}) };
      if (path.length === 0) q.verdict = { ...said, outcome };
    });
    return false;
  }

  /** The linear modes whose sequents keep the order of their formulas. */
  const ORDERED: ReadonlySet<string> = new Set(["cyclic", "lambek", "lambek-star"]);

  /** Whether a sequent's formulas are a goal's, in the same order and on the same sides. */
  const inOrder = (root: readonly GoalFormula[] | undefined, goal: readonly GoalFormula[]) =>
    root?.length === goal.length &&
    root.every((f, i) => f.text === goal[i]?.text && f.side === goal[i]?.side);

  /** Each proof's sequent as its first goal shows it, by the proof and its sequent's document. */
  const sequentsShown = new Map<string, readonly GoalFormula[]>();

  /** The settings a start that only reads a sequent is asked with: the ordinary suite's and a replay's. */
  const reading = () => ({ ordinary: ordinaryJson(), replay: replaying() });

  /**
   * A proof's sequent as a goal shows it (its formulas, each with its side of ⊢), read from
   * deduxit's start of the proof's sequent without a step; undefined where deduxit refuses it.
   */
  async function rootOf(
    q: Pick<Proof, "id" | "session">,
    asks = reading(),
  ): Promise<readonly GoalFormula[] | undefined> {
    const session = snapshot(q.session);
    if (!session) return undefined;
    const key = `${q.id} ${JSON.stringify(session.sequent)}`;
    const known = sequentsShown.get(key);
    if (known) return known;
    const started = await attempt(async () =>
      isOrdinary(session)
        ? asView(
            (
              await api.ordinary.start(
                JSON.stringify(session.sequent),
                session.logic,
                asks.ordinary,
              )
            ).view,
          )
        : (await api.start(session.sequent, session.mode, asks.replay)).view,
    );
    const formulas = started.ok ? started.value.goals[0]?.formulas : undefined;
    if (formulas) sequentsShown.set(key, formulas);
    return formulas;
  }

  /**
   * Takes a proof's steps again on the goal at `base` of another session, in order, each checked
   * by deduxit there, and a goal the search closed in the proof is closed by the search again.
   * With `mapped`, the proof's sequent is the goal's in another order: each step's formulas are
   * found in the goal it acts on by how deduxit writes them (`placesOf`), never by position, as
   * equal formulas serve alike; no substitution is made. Answers the session reached, with no
   * goal left open under `base`, or the number of the first step (from 1) that did not hold; 0
   * where every step held but a goal stayed open.
   */
  async function replayOnto(
    source: Proof,
    start: { session: Session; view: View },
    base: Path,
    mapped = false,
  ): Promise<{ played: { session: Session; view: View } } | { failed: number }> {
    if (!source.session) return { failed: 1 };
    let played = start;
    let taken = 0;
    const at = (path: Path) => goalAt(played.session, [...base, ...path]);
    /** The formulas of the goal `goal` of the session as played so far. */
    const goalShown = (goal: number) =>
      played.view.goals.find((g) => g.goal === goal)?.formulas ?? [];
    if (isOrdinary(source.session)) {
      // A step's run of weakenings and contractions differs between LK and LJ, so the goals are
      // followed step by step, each premise the source made to the goal the replay opened for it,
      // never by path.
      const root = goalAt(start.session, base);
      if (root === undefined) return { failed: 1 };
      const into = new Map<number, number>([[0, root]]);
      // Started from the same sequent document (a change of logic), a formula is found by what it
      // is; a sequent of its own (a proof made apart) is written as the goal, positions alike.
      const same =
        isOrdinary(start.session) &&
        JSON.stringify(start.session.sequent) === JSON.stringify(source.session.sequent);
      // In another order, each step's formula is found by how deduxit writes it.
      const doc = source.session;
      const texts =
        mapped && !same ? await attempt(() => api.ordinaryPrincipals(doc, ordinaryJson())) : null;
      if (texts && !texts.ok) return { failed: 1 };
      // Each quantifier step's term as the source took it, and each eigenvariable's name there by
      // the name the replay's step made: a given witness is given again in the replay's names. A
      // name is read as an identifier of Unicode's ID_Start and ID_Continue, as deduxit reads one.
      const terms = new Map((source.view?.opened ?? []).map((o) => [o.inference, o.term]));
      const names = new Map<string, string>();
      const renamed = (term: string) =>
        term.replace(/[\p{ID_Start}_]\p{ID_Continue}*/gu, (word) => names.get(word) ?? word);
      for (const { goal: goalOf, step, formula, premises } of replaySteps(doc)) {
        taken += 1;
        const target = into.get(goalOf);
        if (target === undefined || !isOrdinary(played.session)) return { failed: taken };
        const session = played.session;
        const wanted = texts?.ok ? texts.value[doc.history.indexOf(goalOf)] : undefined;
        const side = step.side === "left" ? "input" : "output";
        const position = same
          ? placeOf(session, target, step.side, formula)
          : texts
            ? goalShown(target)
                .filter((f) => f.side === side)
                .findIndex((f) => f.text === wanted)
            : step.position;
        if (position < 0) return { failed: taken };
        const term = terms.get(goalOf);
        const witness = term && WITNESSED_ORDINARY.has(step.rule) ? renamed(term) : undefined;
        const done = await attempt(() =>
          api.ordinary.apply(
            session,
            target,
            { ...step, position, ...(witness ? { witness } : {}) },
            ordinaryJson(),
          ),
        );
        if (!done.ok || done.value.opened.length !== premises.length) return { failed: taken };
        const made = done.value.view.opened?.find((o) => o.inference === target)?.term;
        if (term && made && !WITNESSED_ORDINARY.has(step.rule)) names.set(term, made);
        for (const [i, p] of premises.entries()) into.set(p, done.value.opened[i] as number);
        played = { session: done.value.session, view: asView(done.value.view) };
      }
      if (taken < source.session.history.length) return { failed: taken + 1 };
      // A goal the source closed by the search (a graft), the search closes here again.
      for (const [from, to] of into) {
        const session = played.session;
        if (!isOrdinary(session) || !played.view.goals.some((g) => g.goal === to)) continue;
        if (source.session.inferences[from]?.rule === undefined) continue;
        const done = await attempt(() => api.ordinary.close(session, to, ordinaryJson()));
        if (!done.ok) return { failed: 0 };
        played = { session: done.value.session, view: asView(done.value.view) };
      }
      const open = new Set(
        [...into]
          .filter(([from]) => source.session?.inferences[from]?.rule === undefined)
          .map(([, to]) => to),
      );
      const reached = played;
      return reached.view.goals.every(
        (g) => open.has(g.goal) || !within(paths(reached.session).get(g.goal) ?? [], base),
      )
        ? { played: reached }
        : { failed: 0 };
    } else {
      const doc = source.session;
      const todo = actionsOf(doc, source.view?.cuts, source.view);
      // In another order, each step's formulas are found by how deduxit writes them.
      const operands = mapped ? await attempt(() => api.principals(doc, todo, replaying())) : null;
      if (operands && !operands.ok) return { failed: 1 };
      for (const [index, action] of todo.entries()) {
        taken += 1;
        const target = at(action.path);
        if (target === undefined || isOrdinary(played.session)) return { failed: taken };
        const session = played.session;
        // A recorded witness or cut formula names each eigenvariable by its step's path: the
        // letter that step took here, as `play` reads it.
        const here = (text: string) => lettered(text, { session, view: played.view }, base);
        const found = operands?.ok ? operands.value[index] : undefined;
        // The source's eigenvariables are written by their steps' paths; so are the goal's.
        const keyed = byPaths({ session, view: played.view }, base);
        const goal = goalShown(target).map((f) => ({ ...f, text: keyed(f.text) }));
        const free = goal.map(() => false);
        let call: () => Promise<{ session: Session; view: View }>;
        if (action.kind === "step") {
          const recorded = action.step.witness;
          const witness = recorded === undefined ? undefined : here(recorded);
          if (recorded !== undefined && witness === undefined) return { failed: taken };
          let step: StepForm = witness === undefined ? action.step : { ...action.step, witness };
          if (operands) {
            // An axiom acts on its whole goal and names no formula of its own.
            const principal = doc.inferences[doc.history[index] ?? -1]?.principal;
            const [position] =
              principal === undefined
                ? [step.position]
                : (placesOf(goal, found?.principal ?? [], free) ?? []);
            const left = found?.left && placesOf(goal, found.left, free);
            if (!found || position === undefined || (found.left && !left)) return { failed: taken };
            step = { ...step, position, ...(left ? { left } : {}) };
          }
          const form = step;
          call = () => api.apply(session, target, form, replaying());
        } else if (action.kind === "cut") {
          const formula = here(action.formula);
          if (formula === undefined) return { failed: taken };
          const left = operands ? placesOf(goal, found?.left ?? [], free) : action.left;
          if (!left) return { failed: taken };
          call = () => api.cut(session, target, formula, left, replaying());
        } else call = () => api.close(session, target, replaying());
        const done = await attempt<{ session: Session; view: View }>(call);
        if (!done.ok) return { failed: taken };
        played = done.value;
      }
    }
    // A goal the source has closed and the steps have not (a search's graft) is closed by the
    // search again; every goal left open must be open in the source too.
    const source_ = source.session;
    const closedThere = (path: Path) => {
      const at = goalAt(source_, path.slice(base.length));
      return at !== undefined && source_.inferences[at]?.rule !== undefined;
    };
    for (const g of played.view.goals.map((x) => x.goal)) {
      const path = paths(played.session).get(g) ?? [];
      if (!within(path, base) || !closedThere(path)) continue;
      const session = played.session;
      const done = await attempt<{ session: Session; view: View }>(() =>
        isOrdinary(session)
          ? api.ordinary
              .close(session, g, ordinaryJson())
              .then((c) => ({ session: c.session, view: asView(c.view) }))
          : api.close(session as SessionDoc, g, replaying()),
      );
      if (!done.ok) return { failed: 0 };
      played = done.value;
    }
    const reached = played;
    if (
      reached.view.goals.some((g) => {
        const path = paths(reached.session).get(g.goal) ?? [];
        return within(path, base) && closedThere(path);
      })
    )
      return { failed: 0 };
    return { played: reached };
  }

  /** Runs a call on a proof's custom session and shows what it answered, or keeps its failure. */
  async function onCustom(
    id: string,
    call: (session: CustomSession) => Promise<{ session: CustomSession; view: CustomView }>,
    next: (answer: Record<string, unknown>) => number | null = () => null,
  ): Promise<Failure | null> {
    const session = store.proofs.find((q) => q.id === id)?.custom?.session;
    if (!session) return null;
    const played = await attempt(() => call(session));
    if (!played.ok) {
      if (played.failed) {
        const failed = played.failed;
        update(id, (q) => {
          if (q.custom) q.custom.problem = inputProblem(failed);
        });
      }
      return played.failed;
    }
    showCustom(id, played.value, next(played.value as unknown as Record<string, unknown>));
    save();
    return null;
  }

  /** Says why a pack bars an action on proof `id`, on its tab's banner; true when it does. */
  const barred = (id: string | undefined, why: (id: string) => string | null): boolean => {
    const reason = id === undefined ? null : why(id);
    if (reason && id !== undefined) update(id, (q) => (q.banner = PACK_SAYS(reason)));
    return reason !== null;
  };

  const actions = {
    /** What a course pack bars, by proof. */
    limits,
    /** Sets what a course pack bars: `NO_LIMITS` when no pack is open. */
    restrict(next: Limits) {
      setLimits(() => next);
    },
    /** Shows a statement on a modal tab, as the workspace holds it: its sequent and system, decided again. */
    async showModalStatement(id: string, statement: string) {
      if (barred(id, limits().fixed)) return;
      const read = JSON.parse(statement) as { system?: string; text?: string };
      const text = read.text;
      if (!text) return;
      update(id, (q) => (q.input = text));
      await startModal(id, text, read.system ?? "K");
    },

    /** Changes the model a modal proof's panel edits; its last check no longer holds. */
    setModalModel(id: string, model: Model | null) {
      update(id, (q) => {
        if (!q.modal) return;
        q.modal.model = model;
        q.modal.evaluation = null;
        q.modal.problem = null;
        if (model && q.modal.world !== null && q.modal.world >= model.worlds.length)
          q.modal.world = null;
      });
    },

    /** Chooses the world a modal proof's model is checked at; null for every world. */
    setModalWorld(id: string, world: number | null) {
      update(id, (q) => {
        if (!q.modal) return;
        q.modal.world = world;
        q.modal.evaluation = null;
      });
    },

    /** Checks a modal proof's model against its statement, at its world or at every world. */
    modalCheck: guard(async (id: string) => {
      const work = store.proofs.find((q) => q.id === id)?.modal;
      if (!work?.statement || !work.model) return;
      const statement = work.statement;
      const json = modelJson(work.model);
      const world = work.world;
      const checked = await attempt(() =>
        api.modal.evaluate(statement, json, world ?? undefined, modalJson()),
      );
      update(id, (q) => {
        // An answer for a model or a world changed meanwhile is dropped: the check is the one
        // shown.
        if (!q.modal?.model || modelJson(q.modal.model) !== json || q.modal.world !== world) return;
        if (checked.ok) q.modal.evaluation = checked.value;
        else if (checked.failed) q.modal.problem = inputProblem(checked.failed);
      });
    }),

    /** The settings of a modal call, for the panel's drawings. */
    modalJson,

    /** The settings of a lambda call, for the panel's drawing. */
    lambdaJson,

    /** Lists and counts a lambda tab's type's terms, within the page's bounds. */
    lambdaList: guard(async (id: string) => {
      const statement = store.proofs.find((q) => q.id === id)?.lambda?.statement;
      if (!statement) return;
      const listed = await attempt(() =>
        api.lambda.enumerate(statement, JSON.stringify({ max_terms: 12 }), lambdaJson()),
      );
      update(id, (q) => {
        if (!q.lambda || q.lambda.statement !== statement) return;
        if (listed.ok) q.lambda.listed = listed.value;
        else if (listed.failed) q.lambda.problem = inputProblem(listed.failed);
      });
    }),

    /**
     * Moves an untyped term's reduction: `step` 1 one step on, -1 one step back, null to the end
     * within the bounds.
     */
    lambdaStep: guard(async (id: string, step: 1 | -1 | null) => {
      const work = store.proofs.find((q) => q.id === id)?.lambda;
      if (!work?.statement || !work.reached) return;
      if (step === -1 && work.taken === 0) return;
      if (step !== -1 && !work.reached.next) return;
      await reduceTo(id, work.statement, work.taken + (step ?? LAMBDA_RUN), step === null);
    }),

    /** Changes a custom proof's rule file as typed; the calculus is named by the file's name. */
    setCustomFile(id: string, file: string) {
      update(id, (q) => {
        if (!q.custom) return;
        q.custom.file = file;
        q.custom.problem = null;
        const name = nameOf(file);
        if (name && !q.custom.session) q.calculus = custom(name);
      });
    },

    /** Changes a custom proof's assumptions, one sequent per line. */
    setCustomAssumptions(id: string, assumptions: string) {
      update(id, (q) => {
        if (!q.custom) return;
        q.custom.assumptions = assumptions;
        q.custom.problem = null;
      });
    },

    /** Starts a custom proof's rule file afresh from a built-in calculus, with its example goal. */
    customFrom: guard(async (id: string, name: string, example: string) => {
      if (barred(id, limits().fixed)) return;
      const file = await attempt(() => api.custom.calculus(name));
      if (!file.ok) return;
      update(id, (q) => {
        q.calculus = custom(name);
        q.custom = { ...(customWork(custom(name)) as CustomWork), file: file.value };
        q.input = example;
        q.inputProblem = null;
        q.editing = true;
      });
    }),

    /**
     * Proves a modal tab's sequent step by step: a session in the system's labelled calculus
     * (`G3S4`), every formula at world w0, built as a calculus given as data, opens beside the
     * decision in its chip.
     */
    modalSteps: guard(async (id: string) => {
      if (barred(id, limits().fixed)) return;
      const p = store.proofs.find((q) => q.id === id);
      const statement = p?.modal?.statement;
      const text = rootSequent(p?.modal?.outcome?.derivation);
      if (!p || !statement || !text) return;
      const file = await attempt(() => api.modal.calculus(statement, modalJson()));
      if (!file.ok) return;
      // Started first, so that a sequent the calculus cannot read leaves the modal tab whole.
      const started = await attempt(() =>
        api.custom.start(file.value, text, assumptionsJson(""), ordinaryJson()),
      );
      if (!started.ok) {
        const failed = started.failed;
        if (failed)
          update(id, (q) => {
            if (q.modal) q.modal.problem = inputProblem(failed);
          });
        return;
      }
      // The labelled calculus is a view of the sequent beside its decision, in the same chip.
      const steps: Proof = {
        ...blank(custom(started.value.view.calculus.name)),
        input: p.input,
        beside: { of: actions.chipOf(id), kind: "calculus" },
      };
      setStore((s) => {
        s.proofs.splice(s.proofs.findIndex((q) => q.id === id) + 1, 0, steps);
        s.active = steps.id;
      });
      showCustom(steps.id, started.value);
      save();
    }),

    /** Reads a custom proof's rule file from the built-in calculus it names, where it has none. */
    async customFile(id: string) {
      await fileFor(id);
    },

    /** The steps deduxit offers for a goal of a custom proof, or its failure. */
    async customRules(id: string, goal: number) {
      const session = store.proofs.find((q) => q.id === id)?.custom?.session;
      if (!session) return { ok: false as const, failed: null };
      return attempt(() => api.custom.rules(session, goal, ordinaryJson()));
    },

    /** Applies a step to a goal of a custom proof; answers deduxit's refusal, if any. */
    customApply: guard((id: string, goal: number, step: CustomStep) =>
      onCustom(
        id,
        (session) => api.custom.apply(session, goal, step, ordinaryJson()),
        (answer) => (answer["opened"] as number[] | undefined)?.[0] ?? null,
      ),
    ),

    /** Chooses the goal of a custom proof to work on. */
    customChoose(id: string, goal: number) {
      update(id, (q) => {
        if (q.custom) q.custom.goal = goal;
      });
    },

    /** Closes a goal of a custom proof by a hypothesis in force. */
    customAssume: guard((id: string, goal: number) =>
      onCustom(id, (session) => api.custom.assume(session, goal, ordinaryJson())),
    ),

    /** Checks a finished custom derivation whole and keeps the verdict. */
    customCheck: guard(async (id: string) => {
      const session = store.proofs.find((q) => q.id === id)?.custom?.session;
      if (!session) return;
      const checked = await attempt(() => api.custom.check(session, ordinaryJson()));
      update(id, (q) => {
        if (!q.custom) return;
        if (checked.ok) q.custom.checked = checked.value.verdict;
        else if (checked.failed) q.custom.problem = inputProblem(checked.failed);
      });
    }),

    /** Leaves a custom proof's session for its start: the file and goal kept to change. */
    customRestart(id: string) {
      update(id, (q) => {
        if (!q.custom) return;
        q.custom.session = null;
        q.custom.view = null;
        q.custom.checked = null;
        q.custom.problem = null;
        q.editing = true;
      });
      save();
    },

    api,
    store,
    pending,
    busy,
    settings,
    aside,
    current,
    activeGoal,
    json,
    invertibleOn,

    /**
     * Turns the invertible rules applied by themselves on or off; on, they are applied at once to
     * every open goal of every proof, as they would have been after each step. Asked for while
     * another action runs, it waits for that one: the switch never shows a setting the page lacks.
     */
    setInvertible: queued(async (on: boolean) => {
      actions.setSettings({ invertible: on });
      if (!on) return;
      for (const p of store.proofs) {
        if (!p.session || p.view?.finished) continue;
        const o = ordinaryOf(p);
        if (o) {
          const done = await attempt(() => api.ordinary.invertAll(o.session, ordinaryJson()));
          if (!done.ok || done.value.inverted === 0) continue;
          const played = { session: done.value.session, view: asView(done.value.view) };
          // The sessions redo would bring back lack these steps.
          update(p.id, (q) => (q.later = []));
          show(p.id, played, activeGoal({ ...p, ...played }));
          continue;
        }
        if (p.calculus.suite !== "linear") continue;
        const result = await attempt(() => api.invertAll(p.session as SessionDoc, replaying()));
        if (!result.ok || result.value.inverted === 0) continue;
        show(p.id, result.value, activeGoal({ ...p, ...result.value }));
      }
      save();
    }),

    /**
     * Draws the ordinary derivations with their structural rules or without: each ordinary
     * proof's view is asked again, since its map of the drawing's inferences to goals follows
     * the setting, and the new views and the setting change together.
     */
    setStructural: guard(async (structural: Settings["structural"]) => {
      const settings = ordinaryJson(undefined, structural);
      const views = new Map<string, View>();
      for (const p of store.proofs) {
        const o = ordinaryOf(p);
        if (!o) continue;
        const result = await attempt(() => api.ordinary.view(o.session, settings));
        if (result.ok) views.set(p.id, asView(result.value));
      }
      actions.setSettings({ structural });
      for (const [id, view] of views) update(id, (q) => (q.view = view));
    }),

    /**
     * Changes settings and stores them for the next visit; with `visitOnly`, the change holds for
     * this visit alone, the values before it are what is stored, until the visitor sets them.
     */
    setSettings(
      change: Partial<Settings> | ((now: Settings) => Partial<Settings>),
      visitOnly = false,
    ) {
      // The updater sees a change made earlier in the same frame, which a read does not yet.
      let next = storedSettings();
      setSettingsSignal((now) => {
        const changed = typeof change === "function" ? change(now) : change;
        for (const key of Object.keys(changed) as (keyof Settings)[]) {
          if (!visitOnly) delete lent[key];
          else if (!(key in lent)) Object.assign(lent, { [key]: now[key] });
        }
        next = { ...now, ...changed };
        return next;
      });
      try {
        // The search's flat fields are the shown proof's logic's: `search` holds them each.
        const {
          engine: _,
          budget: _b,
          witnessDepth: _w,
          instances: _i,
          terms: _t,
          ...kept
        } = { ...next, ...lent };
        storage()?.setItem(SETTINGS_KEY, JSON.stringify(kept));
      } catch {
        // The settings hold for this visit alone.
      }
    },

    /** Changes the search's defaults of one logic (Settings, "Search"), stored for the next visit. */
    setSearch(logic: SearchLogic, change: Partial<SearchDefaults>) {
      actions.setSettings(({ search }) => ({
        search: { ...search, [logic]: { ...search[logic], ...change } },
      }));
    },

    /** At the page's start: sets the last visit's proofs aside, to be restored. */
    begin() {
      setAsideShelf(setAside(storage(), visit));
    },

    /**
     * Before a link pasted into the open page is opened, as a new load would: stops the work
     * under way, closes every proof and starts a new visit in the first calculus, so that
     * the closed proofs are set aside to restore with those set aside before.
     */
    leave() {
      if (busy()) api.cancel();
      // Stored now, under this visit's key, before the new visit takes its place.
      persist();
      visit = freshId();
      setLastCalculus(FIRST);
      setStore((s) => {
        s.proofs = [];
        s.active = null;
      });
      actions.begin();
    },

    /** Restores the last visit's proofs beside the open ones. */
    restore() {
      const shelf = aside();
      if (!shelf) return;
      setStore((s) => {
        // A stored proof left out as one open already, by the proof open in its place.
        const kept = new Map<string, string>();
        for (const stored of shelf.proofs) {
          const open = s.proofs.find((p) => p.id === stored.id || isOpen(p, stored));
          if (open) {
            kept.set(stored.id, open.id);
            continue;
          }
          const proof: Proof = {
            ...blank(stored.calculus),
            id: stored.id,
            input: stored.input,
            session: stored.session,
            redo: stored.redo.map((r) => [...r]),
            later: (stored.later ?? []).map((l) => ({
              session: l.session,
              engines: { ...l.engines },
            })),
            engines: { ...(stored.engines ?? {}) },
            origin: stored.origin ?? null,
            beside: stored.beside ?? null,
            editing: !stored.session && !stored.custom?.session,
            custom: stored.custom
              ? { ...stored.custom, view: null, checked: null, problem: null, goal: null }
              : customWork(stored.calculus),
          };
          s.proofs = [
            ...s.proofs.filter((p) => p.session || p.custom?.session || p.input.trim()),
            proof,
          ];
        }
        const chosen = shelf.active === null ? null : (kept.get(shelf.active) ?? shelf.active);
        s.active = s.proofs.find((p) => p.id === chosen)?.id ?? s.proofs[0]?.id ?? null;
      });
      dropAside(storage());
      setAsideShelf(undefined);
      // Read once the proofs restored are in the store.
      onFlush(() => {
        for (const p of store.proofs)
          if ((p.session && !p.view) || (p.custom?.session && !p.custom.view))
            void actions.refresh(p.id);
          else if (
            ((p.modal && !p.modal.statement) ||
              (p.lambda && !p.lambda.statement && !p.lambda.illTyped)) &&
            p.input.trim()
          )
            void actions.submit(p.id);
      });
      save();
    },

    /** Takes out of the proofs to restore those open already (a link's). */
    prune() {
      // The updater sees a restore made just before, which leaves nothing aside.
      setAsideShelf(
        (shelf) =>
          shelf && dropAside(storage(), (stored) => !store.proofs.some((p) => isOpen(p, stored))),
      );
    },

    discard() {
      dropAside(storage());
      setAsideShelf(undefined);
    },

    save,

    /** This visit's shelf key, which the visit holds a lock of the same name on while it is open. */
    shelfKey: () => SHELF_PREFIX + visit,

    /** Reads the view of a stored session again. */
    async refresh(id: string) {
      const p = store.proofs.find((q) => q.id === id);
      const mine = p?.custom?.session;
      if (mine) {
        const view = await attempt(() => api.custom.view(mine, ordinaryJson()));
        update(id, (q) => {
          if (!q.custom) return;
          if (view.ok) q.custom.view = view.value;
          else {
            // A stored session deduxit no longer reads: its sequent and file stay to start again.
            q.custom.session = null;
            q.editing = true;
            if (view.failed) q.banner = inputProblem(view.failed);
          }
        });
        return;
      }
      if (!p?.session) return;
      const o = ordinaryOf(p);
      const result = o
        ? await attempt(async () => asView(await api.ordinary.view(o.session, ordinaryJson())))
        : await attempt(() => api.view(p.session as SessionDoc, json()));
      if (result.ok) update(id, (q) => (q.view = result.value));
    },

    /** Opens a new proof with the sequent field where none is open, counting those just opened. */
    keepOne() {
      const proof = blank(lastCalculus());
      setStore((s) => {
        if (s.proofs.length > 0) return;
        s.proofs.push(proof);
        s.active = proof.id;
      });
    },

    /** Opens a new proof with the sequent field. */
    add(): string {
      const proof = blank(lastCalculus());
      setStore((s) => {
        s.proofs.push(proof);
        s.active = proof.id;
      });
      return proof.id;
    },

    activate(id: string) {
      setStore((s) => {
        s.active = id;
      });
    },

    /** The proof whose chip a proof is shown under: the one it is beside, else itself. */
    chipOf(id: string): string {
      const p = store.proofs.find((q) => q.id === id);
      const of = p?.beside?.of;
      return of && store.proofs.some((q) => q.id === of) ? of : id;
    },

    /** The proofs a chip holds, its own first, then those beside it in the order they opened. */
    members(chip: string): Proof[] {
      return store.proofs.filter((p) => p.id === chip || actions.chipOf(p.id) === chip);
    },

    /** Puts a proof beside another, in that proof's chip: a copy of it, or its sequent in another calculus. */
    setBeside(id: string, of: string, kind: Beside["kind"]) {
      const chip = actions.chipOf(of);
      if (chip === id) return;
      update(id, (q) => (q.beside = { of: chip, kind }));
      save();
    },

    /**
     * Closes a chip with every proof beside it; the page keeps one. Returns what puts them back
     * where they were, for the notice's Undo.
     */
    closeChip(chip: string): () => void {
      let closed: { proof: Proof; at: number }[] = [];
      let active: string | null = null;
      let before = new Set<string>();
      let empty = false;
      // All read in the draft, which holds a close made just before (a pack's chips close in one
      // go): the chip's proofs as `members` and `chipOf` find them, where they stand.
      setStore((s) => {
        const chipIn = (id: string) => {
          const of = s.proofs.find((q) => q.id === id)?.beside?.of;
          return of && s.proofs.some((q) => q.id === of) ? of : id;
        };
        closed = s.proofs.flatMap((p, at) =>
          p.id === chip || chipIn(p.id) === chip
            ? [{ proof: structuredClone(snapshot(p)) as Proof, at }]
            : [],
        );
        active = s.active;
        before = new Set(s.proofs.map((p) => p.id));
        const ids = new Set(closed.map((c) => c.proof.id));
        const first = closed[0]?.at ?? 0;
        s.proofs = s.proofs.filter((p) => !ids.has(p.id));
        if (active && ids.has(active)) s.active = s.proofs[Math.max(0, first - 1)]?.id ?? null;
        empty = s.proofs.length === 0;
      });
      if (empty) actions.add();
      save();
      return () => {
        setStore((s) => {
          // Only the empty sequent the close itself left gives way to them.
          const back = s.proofs.filter((p) => before.has(p.id) || p.session || p.input.trim());
          for (const c of closed)
            if (!back.some((p) => p.id === c.proof.id))
              back.splice(Math.min(c.at, back.length), 0, c.proof);
          s.proofs = back;
          const live = (id: string | null) => !!id && back.some((p) => p.id === id);
          s.active = live(active) ? active : live(s.active) ? s.active : chip;
        });
        save();
      };
    },

    /** Closes a proof's tab; the page always keeps one. */
    remove(id: string) {
      let empty = false;
      setStore((s) => {
        const at = s.proofs.findIndex((p) => p.id === id);
        if (at >= 0) s.proofs.splice(at, 1);
        if (s.active === id) s.active = s.proofs[Math.max(0, at - 1)]?.id ?? null;
        empty = s.proofs.length === 0;
      });
      if (empty) actions.add();
      save();
    },

    edit(id: string, editing: boolean) {
      update(id, (p) => {
        p.editing = editing;
        if (!editing) p.inputProblem = null;
      });
    },

    setInput(id: string, input: string) {
      update(id, (p) => {
        p.input = input;
        p.inputProblem = null;
      });
    },

    /** Reads the field's text as it is typed, for the fragment beside it. */
    async preview(id: string, input: string) {
      const calculus = store.proofs.find((q) => q.id === id)?.calculus ?? lastCalculus();
      // An ordinary sequent has no fragment of linear logic: its mark is its calculus.
      if (calculus.suite !== "linear") return;
      const read = await attempt(() => api.readAs(input, calculus.mode, json()));
      const p = store.proofs.find((q) => q.id === id);
      if (!p || p.input !== input) return;
      update(id, (q) => (q.typed = read.ok ? (read.value.fragment ?? null) : null));
    },

    /**
     * Starts the field's text as a new session in the proof's calculus, or in `calculus` (or
     * opens a session pasted there); asked for while another action runs, it waits for that one.
     */
    submit: queued(async (id: string, calculus?: Calculus) => {
      if (barred(id, limits().fixed)) return;
      const p = store.proofs.find((q) => q.id === id);
      if (p) await startText(id, p.input, calculus ?? p.calculus);
    }),

    /**
     * Changes the proof's calculus, which restarts a started proof: from its sequent within the
     * suite, from the field's text in another suite, whose parser reads it anew.
     */
    setCalculus: guard(async (id: string, calculus: Calculus) => {
      if (barred(id, limits().fixed)) return;
      const p = store.proofs.find((q) => q.id === id);
      if (!p) return;
      setLastCalculus(calculus);
      if (
        calculus.suite === "modal" ||
        p.calculus.suite === "modal" ||
        calculus.suite === "lambda" ||
        p.calculus.suite === "lambda"
      ) {
        // A modal sequent is decided again in the system chosen; one of another suite is read
        // again from the field's text, which the modal syntax reads as ordinary logic's. A typed
        // term read as an untyped one drops its types, which the untyped calculi refuse.
        const input =
          p.calculus.suite === "lambda" &&
          !isUntyped(p.calculus.calculus) &&
          calculus.suite === "lambda" &&
          isUntyped(calculus.calculus)
            ? eraseTypes(p.input)
            : p.input;
        update(id, (q) => {
          q.input = input;
          q.calculus = calculus;
          q.session = null;
          q.view = null;
          q.redo = [];
          q.later = [];
          q.verdict = null;
          q.engines = {};
          q.note = null;
          q.banner = null;
          q.elim = { tree: null, net: null };
          q.editing = true;
          q.custom = customWork(calculus);
          q.modal = modalWork(calculus);
          q.lambda = lambdaWork(calculus);
        });
        if (input.trim()) await startText(id, input, calculus);
        return;
      }
      if (calculus.suite === "rules" || p.calculus.suite === "rules") {
        // A rule file's proof starts from the file chosen; its steps do not carry over.
        update(id, (q) => {
          q.calculus = calculus;
          q.session = null;
          q.view = null;
          q.redo = [];
          q.later = [];
          q.verdict = null;
          q.engines = {};
          q.note = null;
          q.banner = null;
          q.elim = { tree: null, net: null };
          q.editing = true;
          q.custom = customWork(calculus);
        });
        // The rule file is read off the proof as just written.
        flush();
        if (calculus.suite === "rules") await fileFor(id);
        return;
      }
      if (!p.session) {
        update(id, (q) => (q.calculus = calculus));
        return;
      }
      if (calculus.suite !== p.calculus.suite) {
        update(id, (q) => {
          q.calculus = calculus;
          q.session = null;
          q.view = null;
          q.redo = [];
          q.later = [];
          q.verdict = null;
          q.engines = {};
          q.note = null;
          q.banner = null;
          q.elim = { tree: null, net: null };
          q.editing = true;
        });
        if (p.input.trim()) await startText(id, p.input, calculus);
        return;
      }
      const session = p.session;
      // A proof with steps starts again without the invertible rules: its steps are taken again.
      const bare = (p.view?.steps ?? 0) > 0;
      const started =
        calculus.suite === "ordinary"
          ? await attempt(async () => {
              const played = await api.ordinary.start(
                JSON.stringify(session.sequent),
                calculus.logic,
                bare ? ordinaryJson() : ordinaryStepping(id),
              );
              return { session: played.session, view: asView(played.view) };
            })
          : await attempt(() =>
              api.start(
                (session as SessionDoc).sequent,
                calculus.mode,
                bare ? replaying() : json(),
              ),
            );
      if (!started.ok) {
        if (started.failed) update(id, (q) => (q.banner = inputProblem(started.failed as Failure)));
        return;
      }
      // The steps taken again in the new calculus: where all hold, the proof stays; where one
      // does not, this proof keeps its calculus and the new one opens beside it.
      const steps = p.view?.steps ?? 0;
      const kept = steps > 0 ? await replayOnto(p, started.value, []) : { played: started.value };
      if ("failed" in kept) {
        const at = index(id);
        const opened = await actions.open(
          sequentText(started.value.view.goals[0]?.formulas ?? []),
          calculus,
        );
        if ("problem" in opened) return;
        const q = current();
        if (q && q.id !== id) {
          // Beside the proof it was opened from, a view of the same sequent in that chip's rail.
          setStore((s) => {
            const [moved] = s.proofs.splice(
              s.proofs.findIndex((x) => x.id === q.id),
              1,
            );
            if (moved) s.proofs.splice(at + 1, 0, moved);
          });
          actions.setBeside(q.id, id, "calculus");
        }
        save();
        return { beside: kept.failed };
      }
      update(id, (q) => {
        q.calculus = calculus;
        q.redo = [];
        q.later = [];
        q.verdict = null;
        if (steps === 0) q.engines = {};
      });
      // What the marking said of the sequent held in the calculus before.
      setRoots((r) => {
        delete r[id];
      });
      show(id, kept.played, kept.played.view.goals[0]?.goal ?? 0);
      save();
      return steps > 0 ? { kept: steps } : undefined;
    }),

    /**
     * Opens a document (a sequent or a session as deduxit writes them, of either suite) as a new
     * proof, a sequent typed in `calculus` or the last chosen; says which it got.
     */
    async open(text: string, calculus?: Calculus): Promise<{ kind: string } | { problem: Said }> {
      const doc = parsed(text);
      const into = calculus ?? lastCalculus();
      if (isCustom(doc)) return openCustom(doc);
      if (doc === undefined && into.suite === "modal") {
        const id = actions.add();
        update(id, (q) => {
          q.calculus = into;
          q.modal = modalWork(into);
          q.input = text;
        });
        await startModal(id, text, into.system);
        return { kind: "sequent" };
      }
      if (doc === undefined && into.suite === "lambda") {
        const id = actions.add();
        update(id, (q) => {
          q.calculus = into;
          q.lambda = lambdaWork(into);
          q.input = text;
        });
        await startLambda(id, text, into);
        return { kind: "sequent" };
      }
      if (doc === undefined && into.suite === "rules") {
        // A sequent of a rule file's: started at once in a built-in calculus, else left to the
        // visitor with the field filled, the file to be written.
        const id = actions.add();
        update(id, (q) => {
          q.calculus = into;
          q.custom = customWork(into);
          q.input = text;
        });
        // The rule file is read off the proof as just written.
        flush();
        if (BUILT_IN.includes(into.calculus)) await startCustom(id, text);
        return { kind: "sequent" };
      }
      if (
        isOrdinary(doc) ||
        isOrdinarySequent(doc) ||
        (doc === undefined && into.suite === "ordinary")
      )
        return openOrdinary(text, doc, into);
      const mode = modeOf(into);
      const read = await attempt(() => api.readAs(text, mode, json()));
      if (!read.ok)
        return {
          problem: read.failed ? inputProblem(read.failed) : { keyword: "Stopped", sentence: "" },
        };
      const id = actions.add();
      if (read.value.kind === "session" && read.value.session) {
        const session = read.value.session;
        const view = await attempt(() => api.view(session, json()));
        if (!view.ok)
          return {
            problem: view.failed ? inputProblem(view.failed) : { keyword: "Stopped", sentence: "" },
          };
        update(id, (q) => {
          q.calculus = linear(session.mode);
          q.input = read.value.text;
        });
        show(id, { session, view: view.value }, view.value.goals[0]?.goal);
        save();
        return { kind: "session" };
      }
      update(id, (q) => (q.input = text.trim().startsWith("{") ? read.value.text : text));
      const startMode = calculus?.suite === "linear" ? calculus.mode : (read.value.mode ?? mode);
      const started = await attempt(() => api.start(read.value.sequent, startMode, json()));
      if (!started.ok) {
        if (started.failed)
          update(id, (q) => (q.inputProblem = inputProblem(started.failed as Failure)));
        return { kind: "sequent" };
      }
      update(id, (q) => (q.calculus = linear(startMode)));
      show(id, started.value, 0);
      save();
      return { kind: "sequent" };
    },

    /**
     * Opens a problem (Learn's or Practice's) as a proof of its own, in place
     * of the page's empty one if that is shown: its sequent to prove, or with `watch` its proof
     * taken back to the sequent, each step on the redo stack by itself, so
     * that Redo plays the proof one step at a time. Nothing open is replaced.
     */
    example: guard(
      async (example: Pick<Example, "sequent" | "mode" | "session">, watch: boolean) => {
        const empty = current();
        const blankId = empty && !empty.session && !empty.input.trim() ? empty.id : null;
        const opened = await actions.open(
          watch && example.session ? example.session : example.sequent,
          linear(example.mode),
        );
        if ("problem" in opened) return;
        const p = current();
        if (blankId && blankId !== p?.id) actions.remove(blankId);
        if (!watch || !p?.session) return;
        const all = actionsOf(p.session as SessionDoc, p.view?.cuts, p.view);
        const result = await attempt(() => api.replay(p.session as SessionDoc, [], replaying()));
        if (!result.ok) return;
        update(p.id, (q) => {
          q.input = example.sequent;
          q.redo = all.toReversed().map((action) => [action]);
        });
        show(p.id, result.value, 0);
        save();
      },
    ),

    /** Shows a session in a calculus given as data on the proof `id`: a step of a lesson's tableau. */
    showCustomSession(id: string, played: { session: CustomSession; view: CustomView }) {
      showCustom(id, played);
      save();
    },

    /** Shows an ordinary session on the proof `id`: a step of an ordinary lesson's worked proof. */
    async showOrdinarySession(id: string, session: OrdinarySession) {
      await showOrdinary(id, session);
    },

    /**
     * Opens a sequent in a calculus as a proof of its own, in place of the page's empty one if
     * that is shown: a problem of a suite's store. Nothing open is replaced.
     */
    openProblem: guard(async (sequent: string, calculus: Calculus) => {
      const empty = current();
      const blankId = empty && !empty.session && !empty.input.trim() ? empty.id : null;
      const opened = await actions.open(sequent, calculus);
      if ("problem" in opened) return;
      const p = current();
      if (blankId && blankId !== p?.id) actions.remove(blankId);
    }),

    /**
     * Shows a lesson's worked proof after its first `played` steps, on the tab `tab` while
     * that tab still holds the problem's sequent, else on a new tab as `example` opens one.
     * With `watch` the steps after are on the redo stack, each by itself, so that Redo plays
     * them; without, the rest of the proof is the visitor's. Returns the tab's id.
     */
    worked: guard(
      async (
        example: Pick<Example, "sequent" | "mode" | "session">,
        played: number,
        watch: boolean,
        tab: string | null,
      ): Promise<string | null> => {
        if (!example.session) return null;
        let p = store.proofs.find(
          (q) =>
            q.id === tab &&
            q.session &&
            sameCalculus(q.calculus, linear(example.mode)) &&
            q.input === example.sequent,
        );
        if (p) actions.activate(p.id);
        else {
          const empty = current();
          const blankId = empty && !empty.session && !empty.input.trim() ? empty.id : null;
          const opened = await actions.open(example.session, linear(example.mode));
          if ("problem" in opened) return null;
          p = current();
          if (blankId && blankId !== p?.id) actions.remove(blankId);
        }
        if (!p?.session) return null;
        // With the session's view, a cut replays from its formula and a quantifier step with its witness.
        const doc = JSON.parse(example.session) as SessionDoc;
        const full = await attempt(() => api.view(doc, json()));
        if (!full.ok) return null;
        const all = actionsOf(doc, full.value.cuts, full.value);
        const result = await attempt(() =>
          api.replay(p.session as SessionDoc, all.slice(0, played), replaying()),
        );
        if (!result.ok) return null;
        const id = p.id;
        update(id, (q) => {
          q.input = example.sequent;
          q.redo = watch
            ? all
                .slice(played)
                .toReversed()
                .map((action) => [action])
            : [];
        });
        const next = all[played];
        show(id, result.value, next ? goalAt(result.value.session, next.path) : undefined);
        save();
        return id;
      },
    ),

    /** Notes a line on the stage that is no goal's. */
    banner(id: string, said: Said | null) {
      update(id, (p) => (p.banner = said));
    },

    focus(goal: number) {
      const p = current();
      if (p) update(p.id, (q) => (q.active = pathOf(p, goal)));
    },

    /** Moves the active goal to the next (or previous) open one. */
    cycle(by: 1 | -1) {
      const p = current();
      const goals = p?.view?.goals.map((g) => g.goal) ?? [];
      const now = activeGoal(p);
      if (!p || now === undefined || goals.length === 0) return;
      const next = goals[(goals.indexOf(now) + by + goals.length) % goals.length] as number;
      actions.focus(next);
    },

    /**
     * The rules of a goal's formula, each with whether its step is legal on the goal as it stands:
     * deduxit's `candidates`, one call that judges each rule by the goal's other formulas, and the
     * refusal of one that is not legal said in the page's words. Whether a goal can still be closed
     * is never judged.
     */
    async rules(goal: number, position: number): Promise<Candidate[]> {
      const p = current();
      if (!p?.session) return [];
      const formulas = p.view?.goals.find((g) => g.goal === goal)?.formulas ?? [];
      const o = ordinaryOf(p);
      if (o) {
        const { side, position: at } = ordinaryStep(formulas, { position, rule: "" });
        const result = await attempt(() =>
          api.ordinary.candidates(o.session, goal, side, at, ordinaryJson()),
        );
        if (!result.ok) return [];
        // A rule of two premises shares the goal's context, G3's form a first course reads: the
        // page applies it at once.
        return result.value.map((c) => ({
          rule: c.rule,
          split: false,
          ...(c.needs === "witness" ? { witness: true } : {}),
          refused: c.refusal ? ordinaryRefusal(c.refusal, formulas, c.rule) : null,
        }));
      }
      const session = p.session as SessionDoc;
      const result = await attempt(() => api.candidates(session, goal, position, json()));
      if (!result.ok) return [];
      return result.value.map((c) => ({
        rule: c.rule,
        split: c.needs === "split",
        ...(c.needs === "witness" ? { witness: true } : {}),
        refused: c.refusal ? refusal(c.refusal, formulas, c.rule) : null,
      }));
    },

    /**
     * The premises a split or a cut of a goal would make, read off a trial that sends no formula
     * of the goal to the first premise: what each holds of its own beside the goal's formulas.
     * A cut whose formula does not read, or a step deduxit refuses, is the refusal to say.
     */
    async premises(
      goal: number,
      step: { rule: string; position: number } | { cut: string },
    ): Promise<Premises | Said | null> {
      const p = current();
      if (!p?.session || isOrdinary(p.session)) return null;
      const session = p.session as SessionDoc;
      const formulas = p.view?.goals.find((g) => g.goal === goal)?.formulas ?? [];
      const result = await attempt(() =>
        "cut" in step
          ? api.cut(session, goal, step.cut, [], json(undefined, false))
          : api.apply(session, goal, { ...step, left: [] }, json(undefined, false)),
      );
      if (!result.ok) {
        if (!result.failed) return null;
        return "cut" in step
          ? cutProblem(result.failed, formulas)
          : refusal(result.failed, formulas, step.rule);
      }
      const opened = result.value.opened.map((g) =>
        (result.value.view.goals.find((x) => x.goal === g)?.formulas ?? []).map((f) => ({
          text: shown(f),
          side: f.side,
        })),
      );
      // The first premise took nothing of the goal; the second took all of it but the principal.
      const second = [...(opened[1] ?? [])];
      formulas.forEach((f, i) => {
        if (!("cut" in step) && i === step.position) return;
        const at = second.findIndex((x) => x.text === shown(f) && x.side === f.side);
        if (at >= 0) second.splice(at, 1);
      });
      return { own: [opened[0] ?? [], second] };
    },

    /** Applies a step; a refusal becomes the note at the goal. Returns whether it applied. */
    apply: guard(async (goal: number, step: StepForm): Promise<boolean> => {
      const p = current();
      if (!p?.session) return false;
      // The step's time, from its request to its view, measured beside the marking's after it.
      const begun = performance.now();
      const measured = () =>
        performance.measure("deduxit:step", { start: begun, end: performance.now() });
      const o = ordinaryOf(p);
      if (o) {
        const formulas = p.view?.goals.find((g) => g.goal === goal)?.formulas ?? [];
        const done = await attempt(() =>
          api.ordinary.apply(o.session, goal, ordinaryStep(formulas, step), ordinaryStepping(p.id)),
        );
        if (!done.ok) {
          if (done.failed) {
            const said = ordinaryRefusal(done.failed, formulas, step.rule);
            const path = pathOf(p, goal);
            update(p.id, (q) => (q.note = { path, said, tone: "bad" }));
          }
          return false;
        }
        update(p.id, (q) => (q.later = []));
        show(
          p.id,
          { session: done.value.session, view: asView(done.value.view) },
          done.value.opened[0] ?? done.value.view.goals[0]?.goal,
        );
        measured();
        save();
        return true;
      }
      const result = await attempt(() => api.apply(p.session as SessionDoc, goal, step, json()));
      if (!result.ok) {
        if (result.failed) {
          const formulas = p.view?.goals.find((g) => g.goal === goal)?.formulas ?? [];
          const said = refusal(result.failed, formulas, step.rule);
          const path = pathOf(p, goal);
          update(p.id, (q) => (q.note = { path, said, tone: "bad" }));
        }
        return false;
      }
      update(p.id, (q) => (q.redo = []));
      show(p.id, result.value, result.value.opened[0] ?? result.value.view.goals[0]?.goal);
      measured();
      save();
      return true;
    }),

    /**
     * Applies a quantifier step with its witness typed (or left open): what to say at the
     * witness's form when it was not taken (the term, the eigenvariable condition), else null.
     */
    witnessed: guard(async (goal: number, step: StepForm): Promise<Said | null> => {
      const p = current();
      if (!p?.session) return null;
      const formulas = p.view?.goals.find((g) => g.goal === goal)?.formulas ?? [];
      const o = ordinaryOf(p);
      if (o) {
        const done = await attempt(() =>
          api.ordinary.apply(o.session, goal, ordinaryStep(formulas, step), ordinaryStepping(p.id)),
        );
        if (!done.ok) return done.failed ? ordinaryRefusal(done.failed, formulas, step.rule) : null;
        update(p.id, (q) => (q.later = []));
        show(
          p.id,
          { session: done.value.session, view: asView(done.value.view) },
          done.value.opened[0] ?? done.value.view.goals[0]?.goal,
        );
        save();
        return null;
      }
      const result = await attempt(() => api.apply(p.session as SessionDoc, goal, step, json()));
      if (!result.ok) return result.failed ? refusal(result.failed, formulas, step.rule) : null;
      update(p.id, (q) => (q.redo = []));
      show(p.id, result.value, result.value.opened[0] ?? result.value.view.goals[0]?.goal);
      save();
      return null;
    }),

    /**
     * Cuts a goal on a formula typed in the tab's syntax, the goal's formulas at `left` going
     * to the first premise; both premises open. Returns what to say at the cut's form when
     * it was not made (its formula's text, or the step's refusal), else null.
     */
    cut: guard(
      async (goal: number, formula: string, left: readonly number[]): Promise<Said | null> => {
        const p = current();
        if (!p?.session) return null;
        const result = await attempt(() =>
          api.cut(p.session as SessionDoc, goal, formula, left, json()),
        );
        if (!result.ok) {
          const formulas = p.view?.goals.find((g) => g.goal === goal)?.formulas ?? [];
          return result.failed ? cutProblem(result.failed, formulas) : null;
        }
        update(p.id, (q) => (q.redo = []));
        show(p.id, result.value, result.value.opened[0] ?? result.value.view.goals[0]?.goal);
        save();
        return null;
      },
    ),

    /** Starts eliminating the finished proof's cuts on a view, `settings` the stage's drawing's. */
    eliminate: guard(async (on: On, settings: string) => {
      const p = current();
      if (!p?.session || !p.view?.finished) return;
      const result = await attempt(() => api.cuts(on, p.session as SessionDoc, "", settings));
      update(p.id, (q) => {
        q.elim[on] = result.ok
          ? fresh(result.value)
          : {
              ...fresh({ cuts: [], next: null, drawing: null }),
              problem: result.failed ? eliminationProblem(result.failed) : null,
            };
      });
    }),

    /** One step of elimination: the cut named (a node, or a vertex at a cut link), or the strategy's. */
    eliminationStep: guard(async (on: On, at: number | undefined, settings: string) => {
      const p = current();
      const e = p?.elim[on];
      if (!p?.session || !e) return;
      const result = await attempt(() =>
        api.cutStep(on, p.session as SessionDoc, documentOf(e.reached), at, settings),
      );
      update(p.id, (q) => {
        const now = q.elim[on];
        if (!now) return;
        if (!result.ok) {
          now.problem = result.failed ? eliminationProblem(result.failed) : null;
          return;
        }
        const { step, marked, ...reached } = result.value;
        now.back.push({ kind: "state", reached: now.reached, taken: now.taken.length });
        now.taken.push({
          ...step,
          drawing: on === "tree" ? now.reached.drawing : (marked ?? null),
        });
        Object.assign(now, { reached, stopped: null, undrawn: null, shown: null, problem: null });
      });
    }),

    /** Eliminates to the end within the settings' bounds, each step undoable alone. */
    eliminationRun: guard(async (on: On, settings: string) => {
      const p = current();
      const e = p?.elim[on];
      if (!p?.session || !e) return;
      const result = await attempt(() =>
        api.eliminate(on, p.session as SessionDoc, documentOf(e.reached), settings),
      );
      update(p.id, (q) => {
        const now = q.elim[on];
        if (!now) return;
        if (!result.ok) {
          now.problem = result.failed ? eliminationProblem(result.failed) : null;
          return;
        }
        const { steps, end, reason, undrawn, ...reached } = result.value;
        const from = now.reached;
        const taken = now.taken.length;
        steps.forEach((_, i) => {
          now.back.push({ kind: "run", from, taken, steps: i });
        });
        now.taken.push(...steps);
        Object.assign(now, {
          reached,
          stopped: end === "refused" ? eliminationStopped(reason, steps.length) : null,
          undrawn: undrawn === null ? null : taken + undrawn,
          shown: null,
          problem: null,
        });
      });
    }),

    /** Takes back the last step of an elimination. */
    eliminationUndo: guard(async (on: On, settings: string) => {
      const p = current();
      const e = p?.elim[on];
      const back = e?.back.at(-1);
      if (!p?.session || !e || !back) return;
      let reached: Reached = back.kind === "state" ? back.reached : back.from;
      if (back.kind === "run" && back.steps > 0) {
        // Its steps are taken again undrawn: the drawings are kept already.
        const page = JSON.parse(settings);
        const linear = { ...page.linear, cut: { steps: back.steps, drawn_bytes: 0 } };
        const bounded = { ...page, linear };
        const result = await attempt(() =>
          api.eliminate(
            on,
            p.session as SessionDoc,
            documentOf(back.from),
            JSON.stringify(bounded),
          ),
        );
        if (!result.ok) return;
        const again: Ran = result.value;
        reached = again;
      }
      update(p.id, (q) => {
        const now = q.elim[on];
        if (!now) return;
        now.back.pop();
        now.taken.splice(back.taken + (back.kind === "run" ? back.steps : 0));
        Object.assign(now, { reached, stopped: null, undrawn: null, shown: null, problem: null });
      });
    }),

    /** Shows the drawing a step was taken on, from 1, or with null the proof or net reached. */
    eliminationShow(on: On, step: number | null) {
      const p = current();
      if (!p?.elim[on]) return;
      update(p.id, (q) => {
        const now = q.elim[on];
        if (now) now.shown = step;
      });
    },

    /** Leaves an elimination: the view shows the finished proof again. */
    eliminationLeave(on: On) {
      const p = current();
      if (p) update(p.id, (q) => (q.elim[on] = null));
    },

    /** Undo on the active goal's branch (on a finished proof, the last step). */
    undo: guard(async () => {
      // Steps taken back may be those a proof made apart brought: its mark goes with them.
      dropApart();
      const p = current();
      // A custom proof takes back its last step: its session keeps no branches apart.
      if (p?.custom?.session) {
        await onCustom(
          p.id,
          (session) => api.custom.undo(session, ordinaryJson()),
          (answer) => (answer["reopened"] as number | null | undefined) ?? null,
        );
        return;
      }
      if (!p?.session) return;
      const o = ordinaryOf(p);
      if (o) {
        // Undo on the active goal's branch; on a finished proof, its last step. With the
        // invertible rules on, it goes past the steps they took to the visitor's last choice; a
        // search's graft is the visitor's choice whatever rule its derivation starts with.
        const goal = p.view?.finished ? undefined : activeGoal(p);
        let invertible: Set<number> | undefined;
        if (invertibleOn(p.id)) {
          invertible = new Set(p.view?.invertible ?? []);
          for (const [key, engine] of Object.entries(p.engines)) {
            // The marks `dropApart` takes off are still read here, until its write lands.
            if (engine === APART) continue;
            const at = goalAt(o.session, key === "" ? [] : key.split(".").map(Number));
            if (at !== undefined) invertible.delete(at);
          }
        }
        const back = retractOrdinary(o.session, goal, invertible);
        if (!back) {
          // Steps there are, but each one the page applied by itself.
          const automatic =
            invertible !== undefined && retractOrdinary(o.session, goal) !== undefined;
          update(p.id, (q) => {
            q.note = {
              path: [],
              said: {
                keyword: "Nothing to undo on this branch",
                sentence: automatic
                  ? "Every step on this branch is an invertible rule the page applied by itself."
                  : "This goal is the sequent itself, with no step on it yet.",
              },
              tone: "plain",
            };
          });
          return;
        }
        // deduxit's reader checks the session again, every inference and the order of the steps.
        const view = await attempt(() => api.ordinary.view(back.session, ordinaryJson()));
        if (!view.ok) {
          if (view.failed)
            update(
              p.id,
              (q) =>
                (q.note = { path: [], said: inputProblem(view.failed as Failure), tone: "bad" }),
            );
          return;
        }
        update(p.id, (q) => {
          q.later.push({ session: o.session, engines: { ...q.engines } });
          q.engines = keptGrafts(back.session, q.engines);
        });
        show(p.id, { session: back.session, view: asView(view.value) }, back.reopened);
        save();
        return;
      }
      // With the invertible rules on, undo takes back the visitor's last choice with the
      // invertible steps after it: taking back one of those alone, the page would apply it again.
      const invertible = invertibleOn(p.id) ? new Set(p.view?.invertible ?? []) : undefined;
      const retracted = retract(
        p.session as SessionDoc,
        p.view?.finished ? undefined : activeGoal(p),
        invertible,
        p.view?.cuts,
        p.view,
      );
      const back = retracted && {
        ...retracted,
        kept: actionsFor(p, retracted.kept),
        removed: actionsFor(p, retracted.removed),
      };
      if (!back) {
        // Steps there are, but each one the page applied by itself.
        const automatic =
          invertible !== undefined &&
          retract(p.session as SessionDoc, activeGoal(p), undefined, p.view?.cuts, p.view) !==
            undefined;
        update(p.id, (q) => {
          q.note = {
            path: [],
            said: {
              keyword: "Nothing to undo on this branch",
              sentence: automatic
                ? "Every step on this branch is an invertible rule the page applied by itself."
                : "This goal is the sequent itself, with no step on it yet.",
            },
            tone: "plain",
          };
        });
        return;
      }
      const result = await attempt(() =>
        api.replay(p.session as SessionDoc, back.kept, replaying()),
      );
      if (!result.ok) return;
      const reopened = goalAt(result.value.session, back.reopened);
      update(p.id, (q) => q.redo.push([...back.removed]));
      show(p.id, result.value, reopened);
      if (result.value.failed.length) actions.lost(p.id, result.value.failed);
      save();
    }),

    /**
     * From a goal the search refuted, goes back on its branch to the nearest goal below it that
     * still has a proof: each goal below, nearest first, reopened by a replay without the steps
     * above it and searched within the budget (the sequent's own verdict where one is kept).
     * The steps taken back are one undo, which redo takes again. Without such a goal, the note
     * says why.
     */
    goBack: guard(async (goal: number) => {
      // Steps taken back may be those a proof made apart brought: its mark goes with them.
      dropApart();
      const p = current();
      const doc = p?.session;
      if (!p || !doc) return;
      const path = pathOf(p, goal);
      if (path.length === 0) return;
      const budget = settings().budget;
      const kept = p.verdict?.outcome ? decidedOf(p.verdict.outcome.verdict) : "unknown";
      const o = ordinaryOf(p);
      /** Why the walk ended early: a call refused (said at the goal), or null for a stop. */
      // Set in the walk's callbacks, which the compiler's narrowing does not follow.
      let failed = null as Failure | null;
      /**
       * Each goal reopened so far, by its path: what the search said and how to show it. In an
       * ordinary proof a goal inside a step's own run (the contractions below a rule) reopens
       * as the step's goal, below it, so two goals of the walk may reopen the same one.
       */
      const reopened = new Map<
        string,
        { decided: Decided | null; at: Path; display: () => void }
      >();
      let last = null as { at: Path; display: () => void } | null;
      const ask = async (
        at: Path,
        display: () => void,
        searched: () => Promise<Decided | null>,
      ): Promise<Decided | null> => {
        const key = pathKey(at);
        const known = reopened.get(key);
        const decided = known
          ? known.decided
          : at.length === 0 && kept !== "unknown"
            ? kept
            : await searched();
        if (!known) reopened.set(key, { decided, at, display });
        last = known ?? { at, display };
        return decided;
      };
      const found = await wayBack(path, async (below) => {
        const child = goalAt(doc, path.slice(0, below.length + 1));
        if (o) {
          const back = retractOrdinary(o.session, child);
          if (!back) return null;
          const at = paths(back.session).get(back.reopened) ?? [];
          if (reopened.has(pathKey(at)))
            return ask(
              at,
              () => undefined,
              async () => null,
            );
          const view = await attempt(() => api.ordinary.view(back.session, ordinaryJson()));
          if (!view.ok) {
            failed = view.failed;
            return null;
          }
          const display = () => {
            update(p.id, (q) => {
              q.later.push({ session: o.session, engines: { ...q.engines } });
              q.engines = keptGrafts(back.session, q.engines);
            });
            show(p.id, { session: back.session, view: asView(view.value) }, back.reopened);
          };
          return ask(at, display, async () => {
            const closed = await attempt(() =>
              api.ordinary.close(back.session, back.reopened, ordinaryJson(budget)),
            );
            if (!closed.ok) failed = closed.failed;
            return closed.ok ? decidedOf(closed.value.outcome.verdict) : null;
          });
        }
        const retracted = retract(doc as SessionDoc, child, undefined, p.view?.cuts, p.view);
        if (!retracted) return null;
        const replayed = await attempt(() =>
          api.replay(doc as SessionDoc, actionsFor(p, retracted.kept), replaying()),
        );
        if (!replayed.ok) {
          failed = replayed.failed;
          return null;
        }
        const goal = goalAt(replayed.value.session, retracted.reopened) ?? 0;
        const display = () => {
          update(p.id, (q) => q.redo.push(actionsFor(p, retracted.removed)));
          show(p.id, replayed.value, goal);
          if (replayed.value.failed.length) actions.lost(p.id, replayed.value.failed);
        };
        return ask(retracted.reopened, display, async () => {
          const closed = await attempt(() => api.close(replayed.value.session, goal, json(budget)));
          if (!closed.ok) failed = closed.failed;
          return closed.ok ? decidedOf(closed.value.outcome.verdict) : null;
        });
      });
      const noted = (at: Path, said: Said & { tone: Tone }) => {
        update(p.id, (q) => (q.note = { path: at, said, tone: said.tone }));
        say(`${said.keyword}. ${said.sentence}`);
      };
      if (found === null) {
        noted(
          path,
          failed
            ? { ...inputProblem(failed), tone: "bad" }
            : { keyword: "Stopped", sentence: "The search was stopped.", tone: "warn" },
        );
        return;
      }
      if (found.to === null) {
        noted(path, wentBack(found.why));
        return;
      }
      // The goal the walk stopped at was the last one asked.
      const back = last as { at: Path; display: () => void } | null;
      if (!back) return;
      back.display();
      noted(back.at, wentBack("proved"));
      save();
    }),

    /** Goes back to the session as it was after its first `count` actions; redo brings the rest back. */
    backTo: guard(async (count: number) => {
      // Steps taken back may be those a proof made apart brought: its mark goes with them.
      dropApart();
      const p = current();
      if (!p?.session) return;
      const o = ordinaryOf(p);
      if (o) {
        // deduxit's undo takes back the session's last step, so going back is undoing to there.
        let session = o.session;
        const before: { session: OrdinarySession; engines: Record<string, string> }[] = [];
        let reopened: number | null = null;
        while (session.history.length > count) {
          const now = session;
          const back = await attempt(() => api.ordinary.undo(now, ordinaryJson()));
          if (!back.ok) return;
          before.push({ session: now, engines: keptGrafts(now, p.engines) });
          session = back.value.session;
          reopened = back.value.reopened;
        }
        if (before.length === 0) return;
        const view = await attempt(() => api.ordinary.view(session, ordinaryJson()));
        if (!view.ok) return;
        const engines = keptGrafts(session, p.engines);
        update(p.id, (q) => {
          q.later.push(...before);
          q.engines = engines;
        });
        show(p.id, { session, view: asView(view.value) }, reopened ?? undefined);
        save();
        return;
      }
      const all = actionsFor(p, actionsOf(p.session as SessionDoc, p.view?.cuts, p.view));
      if (count >= all.length) return;
      const result = await attempt(() =>
        api.replay(p.session as SessionDoc, all.slice(0, count), replaying()),
      );
      if (!result.ok) return;
      const removed = all.slice(count);
      update(p.id, (q) => q.redo.push(removed));
      const reopened = removed[0] ? goalAt(result.value.session, removed[0].path) : undefined;
      show(p.id, result.value, reopened);
      if (result.value.failed.length) actions.lost(p.id, result.value.failed);
      save();
    }),

    /** Redoes what the last undo took back. */
    redo: guard(async () => {
      const o = ordinaryOf(current());
      const p = current();
      if (o && p) {
        const next = p.later.at(-1);
        if (!next) return;
        const view = await attempt(() => api.ordinary.view(next.session, ordinaryJson()));
        if (!view.ok) return;
        update(p.id, (q) => {
          q.later.pop();
          q.engines = { ...next.engines };
        });
        show(p.id, { session: next.session, view: asView(view.value) }, view.value.goals[0]?.goal);
        save();
        return;
      }
      const todo = p?.redo.at(-1);
      if (!p?.session || !p.view || !todo) return;
      const result = await attempt(() =>
        api.play({ session: p.session as SessionDoc, view: p.view as View }, todo, replaying()),
      );
      if (!result.ok) return;
      update(p.id, (q) => q.redo.pop());
      const under = todo[0]?.path ?? [];
      const open = result.value.view.goals.map((g) => g.goal);
      const where = paths(result.value.session);
      const next = open.find((g) => within(where.get(g) ?? [], under)) ?? open[0];
      show(p.id, result.value, next);
      if (result.value.failed.length) actions.lost(p.id, result.value.failed);
      save();
    }),

    /** Says that a replay left goals open that it had closed before. */
    lost(id: string, failed: readonly Path[]) {
      update(id, (q) => {
        q.note = {
          path: failed[0] ?? [],
          said: {
            keyword: "Not closed again",
            sentence:
              "A goal the search had closed did not close again within the budget, so it stays open; raise the budget in Settings and close it again.",
          },
          tone: "warn",
        };
      });
    },

    /**
     * Opens a goal as a proof of its own in a new tab, in the same calculus; the new proof
     * remembers the tab and goal it came from.
     */
    openGoal: guard(async (goal: number) => {
      const p = current();
      const g = p?.view?.goals.find((x) => x.goal === goal);
      if (!p?.session || !g) return;
      const opened = await actions.open(sequentText(g.formulas), p.calculus);
      if ("problem" in opened) return;
      const q = current();
      if (q && q.id !== p.id)
        update(q.id, (x) => (x.origin = { from: p.id, path: pathOf(p, goal) }));
      say(`Goal ${goal + 1} opened in tab ${index(q?.id ?? "") + 1}.`);
      save();
    }),

    /**
     * The finished proofs made apart that can close a goal: every other sequent at the top in the
     * same calculus, with no goal open, whose formulas are the goal's on each side of ⊢, in any
     * order; the one opened from this goal by "Prove apart" first.
     */
    async apartFor(goal: number): Promise<{ id: string; tab: string }[]> {
      // The stage asks this in an async computation, which follows nothing read after an await:
      // what it reads is read first, as plain copies.
      const p = current();
      const goalFormulas = p?.view?.goals.find((g) => g.goal === goal)?.formulas;
      if (!p?.session || !goalFormulas) return [];
      const formulas = snapshot(goalFormulas);
      const id = p.id;
      const calculus = p.calculus;
      const path = pathKey(pathOf(p, goal));
      const made = (x: Proof) => x.origin?.from === id && pathKey(x.origin.path) === path;
      const found: { id: string; tab: string }[] = [];
      const candidates = store.proofs
        .filter((x) => x.id !== id && x.view?.finished === true && x.session)
        .filter((x) => sameCalculus(x.calculus, calculus))
        .sort((a, b) => Number(made(b)) - Number(made(a)))
        .map((x) => ({ id: x.id, input: x.input, session: snapshot(x.session) }));
      // In an ordered calculus a sequent in another order is another sequent.
      const ordered = !isOrdinary(p.session) && ORDERED.has(p.session.mode);
      const asks = reading();
      for (const q of candidates) {
        const root = await rootOf(q, asks);
        const fits = ordered
          ? inOrder(root, formulas)
          : root?.length === formulas.length && placesOf(formulas, root) !== undefined;
        if (fits) found.push({ id: q.id, tab: short(displayed(q.input)) });
      }
      return found;
    },

    /**
     * The formula each step of a proof acted on, by its entry in the history, written as the page
     * shows a goal's formulas: a rule's principal formula, an axiom's formulas; null where a step
     * names none (a cut, a search's graft) or deduxit's replay did not reach it.
     */
    async principals(p: Proof): Promise<(string | null)[]> {
      const session = snapshot(p.session);
      if (!session) return [];
      if (isOrdinary(session)) {
        const found = await attempt(() => api.ordinaryPrincipals(session, ordinaryJson()));
        return found.ok ? found.value : session.history.map(() => null);
      }
      const view = snapshot(p.view);
      const todo = actionsOf(session, view?.cuts, view);
      const found = await attempt(() => api.principals(session, todo, replaying()));
      // Each eigenvariable, written by its step's path, takes the letter this session gave it.
      const letter = (text: string) => (view ? (lettered(text, { session, view }) ?? text) : text);
      const written = (f: GoalFormula) =>
        shown({
          text: letter(f.text),
          ...(f.reading === undefined ? {} : { reading: letter(f.reading) }),
        });
      return found.ok
        ? found.value.map((o) => (o?.principal.length ? o.principal.map(written).join(", ") : null))
        : todo.map(() => null);
    },

    /**
     * Closes a goal with the proof made apart of it: its steps are taken again on the goal, in
     * order, each checked by deduxit in this proof, and a goal a search closed there is closed by
     * the search again. Where a step is refused or a goal stays open, nothing changes and the
     * note says so.
     */
    useApart: guard(async (goal: number, from: string) => {
      const p = current();
      const q = store.proofs.find((x) => x.id === from);
      if (!p?.session || !q?.session || !p.view) return;
      const base = pathOf(p, goal);
      const tab = short(displayed(q.input));
      const refused = () =>
        update(p.id, (x) => {
          x.note = {
            path: base,
            said: {
              keyword: "Not used",
              sentence: `The steps of the proof of ${tab} did not all hold on this goal, so nothing was changed.`,
            },
            tone: "bad",
          };
        });
      // A sequent written in another order than the goal has its steps' positions mapped.
      const goalFormulas = p.view.goals.find((g) => g.goal === goal)?.formulas ?? [];
      const root = await rootOf(q);
      const mapped = !inOrder(root, goalFormulas);
      const reached = await replayOnto(q, { session: p.session, view: p.view }, base, mapped);
      if ("failed" in reached) return refused();
      update(p.id, (x) => {
        x.redo = [];
        x.later = [];
        x.engines = { ...x.engines, [pathKey(base)]: APART };
      });
      show(p.id, reached.played, reached.played.view.goals[0]?.goal);
      say(
        `Goal ${goal + 1} closed by the proof of ${tab}${reached.played.view.finished ? ": the proof is finished" : ""}.`,
      );
      save();
    }),

    /** Closes a goal by the search, within the budget (times `factor`). */
    close: guard(async (goal: number, factor: number = 1) => {
      const p = current();
      if (!p?.session) return;
      // What an earlier search closed is old news once another search runs.
      update(p.id, (q) => (q.searched = null));
      // A unit of work is whole: a fraction of a budget the visitor set rounds to one.
      const budget = Math.max(1, Math.round(settings().budget * factor));
      const path = pathOf(p, goal);
      const o = ordinaryOf(p);
      if (o) {
        await closeOrdinary(p, o.session, goal, budget);
        return;
      }
      const result = await attempt(() => api.close(p.session as SessionDoc, goal, json(budget)));
      if (!result.ok) {
        if (result.failed === null) {
          update(
            p.id,
            (q) =>
              (q.note = {
                path,
                said: { keyword: "Stopped", sentence: "The search was stopped." },
                tone: "warn",
              }),
          );
        } else {
          update(
            p.id,
            (q) => (q.note = { path, said: inputProblem(result.failed as Failure), tone: "bad" }),
          );
        }
        return;
      }
      const closed = result.value;
      const engine = engineOf(closed.outcome);
      if (closed.outcome.verdict === "proved" && !closed.refused) {
        update(p.id, (q) => {
          q.redo = [];
          if (engine) q.engines = { ...q.engines, [pathKey(path)]: engine };
        });
        show(p.id, closed, closed.view.goals[0]?.goal);
        if (engine) update(p.id, (q) => (q.searched = closedBy([engine], goal, false)));
        say(
          `Goal ${goal + 1} closed${engine ? ` by the ${engineName(engine)}` : ""}${closed.view.finished ? ": the proof is finished" : ""}.`,
        );
        save();
        return;
      }
      const said = closed.refused
        ? {
            keyword: "Proved, but not added to the derivation",
            sentence: closed.refused.message,
            tone: "warn" as Tone,
          }
        : verdict(closed.outcome, closed.refutation_checked);
      update(p.id, (q) => {
        q.note = { path, said, tone: said.tone, outcome: closed.outcome, budget };
        if (path.length === 0) q.verdict = { ...said, outcome: closed.outcome };
      });
    }),

    /** Closes every open goal within one budget (the settings' times `factor`). */
    closeAll: guard(async (factor: number = 1) => {
      const p = current();
      if (!p?.session) return;
      update(p.id, (q) => (q.searched = null));
      const budget = Math.max(1, Math.round(settings().budget * factor));
      const o = ordinaryOf(p);
      if (o) {
        // Each open goal in turn, each within the budget, until one is not closed.
        const engines: string[] = [];
        const tell = () => {
          const left = current()?.view?.goals.length ?? 0;
          if (engines.length) update(p.id, (q) => (q.searched = closedBy(engines, null, !left)));
        };
        for (const goal of p.view?.goals.map((g) => g.goal) ?? []) {
          const now = current();
          const doc = ordinaryOf(now)?.session;
          if (!now || now.id !== p.id || !doc) return tell();
          const closed = await closeOrdinary(now, doc, goal, budget, true);
          if (typeof closed === "string") engines.push(closed);
          if (!closed) return tell();
        }
        return tell();
      }
      const result = await attempt(() => api.closeAll(p.session as SessionDoc, json(budget)));
      if (!result.ok) {
        if (result.failed === null) {
          update(
            p.id,
            (q) =>
              (q.note = {
                path: q.active ?? [],
                said: { keyword: "Stopped", sentence: "The search was stopped." },
                tone: "warn",
              }),
          );
        }
        return;
      }
      const closed = result.value;
      const before = p.session;
      const where = paths(before);
      const unproved = closed.results.find((r) => r.outcome && r.outcome.verdict !== "proved");
      const grafted: Record<string, string> = {};
      for (const r of closed.results) {
        const engine = engineOf(r.outcome);
        if (r.outcome?.verdict === "proved" && !r.refused && engine)
          grafted[pathKey(where.get(r.goal) ?? [])] = engine;
      }
      update(p.id, (q) => {
        q.redo = closed.session.history.length !== before.history.length ? [] : q.redo;
        q.engines = { ...q.engines, ...grafted };
      });
      show(p.id, closed, closed.view.goals[0]?.goal);
      const engines = Object.values(grafted);
      if (engines.length)
        update(p.id, (q) => (q.searched = closedBy(engines, null, !closed.view.goals.length)));
      if (unproved?.outcome) {
        const said = verdict(unproved.outcome, null);
        const path = where.get(unproved.goal) ?? [];
        update(p.id, (q) => {
          q.note = {
            path,
            said,
            tone: said.tone,
            outcome: unproved.outcome as Outcome,
            budget,
            all: true,
          };
          if (path.length === 0) q.verdict = { ...said, outcome: unproved.outcome as Outcome };
        });
      }
      save();
    }),

    stop() {
      api.cancel();
    },

    /**
     * The search's hint on a goal: its outcome and the first steps of the proof it found, none
     * where it found none.
     */
    async hint(goal: number): Promise<Hint> {
      const p = current();
      const o = ordinaryOf(p);
      if (!o) return api.hint(p?.session as SessionDoc, goal, json());
      const formulas = p?.view?.goals.find((g) => g.goal === goal)?.formulas ?? [];
      const answer = await api.ordinary.hint(o.session, goal, ordinaryJson());
      return {
        outcome: answer.outcome as unknown as Outcome,
        steps: answer.steps.length ? hintSteps(formulas, answer.steps) : null,
        invertible: null,
      };
    },

    /**
     * The engines for a proof's sequent: the one deduxit picks, and for each
     * engine whether it takes the sequent or the refusal a search forced to it
     * answers before it starts (each asked with a budget of one unit, so that
     * none searches).
     */
    async engines(doc: SessionDoc): Promise<Engines> {
      // Read before the first await, which a panel's async computation that asks this follows.
      const { sequent, mode } = snapshot(doc);
      const asked = (engine?: string) =>
        attempt(() =>
          api.prove(
            sequent,
            mode,
            JSON.stringify({
              limits: { work: 1 },
              linear: { search: { classical_work: 1, ...(engine ? { engine } : {}) } },
            }),
          ),
        );
      const automatic = await asked();
      const engines = [];
      for (const engine of ENGINE_ORDER) {
        const answer = await asked(engine);
        engines.push({ engine, refused: answer.ok ? null : answer.failed });
      }
      return {
        automatic: automatic.ok ? (automatic.value.outcome.engine ?? null) : null,
        engines,
      };
    },

    /**
     * What the marking's search said of a goal of the proof shown: no proof, a proof, or nothing
     * known (not asked yet, the marking off, or the budget decided nothing).
     */
    marked(goal: number): Marked | undefined {
      const p = current();
      const formulas = p?.view?.goals.find((g) => g.goal === goal)?.formulas;
      return p && formulas && settings().marking ? marks[markKey(p.calculus, formulas)] : undefined;
    },

    /** What the marking's search said of a proof's sequent itself, while the marking is on. */
    rootMarked(id: string): Marked | undefined {
      return settings().marking ? roots[id] : undefined;
    },

    /**
     * Asks the search, within `MARK_BUDGET`, whether each open goal of a proof has a proof, for
     * the goals not asked before; nothing while the marking is off. A stopped search marks
     * nothing.
     */
    async mark(id: string) {
      const p = store.proofs.find((x) => x.id === id);
      if (!p?.session || !p.view || !settings().marking) return;
      // One snapshot: each goal's key is built from the formulas its search is asked of, even
      // where an action replaces the proof's view between two searches.
      const session = p.session;
      const calculus = p.calculus;
      const goals = p.view.goals;
      const begun = performance.now();
      let asked = 0;
      for (const g of goals) {
        const key = markKey(calculus, g.formulas);
        const known = marks[key];
        if (known !== undefined && g.goal === 0) rooted(id, known);
        if (known !== undefined || asking.has(key)) continue;
        asking.add(key);
        asked += 1;
        const answer = await attempt<{ outcome: { verdict: string } }>(() =>
          isOrdinary(session)
            ? api.ordinary.hint(session, g.goal, ordinaryJson(MARK_BUDGET))
            : api.hint(session as SessionDoc, g.goal, json(MARK_BUDGET, false)),
        );
        asking.delete(key);
        if (answer.ok) {
          const decided = decidedOf(answer.value.outcome.verdict);
          const said =
            decided === "proved" ? "proof" : decided === "unprovable" ? "none" : "unknown";
          setMarks((m) => {
            m[key] = said;
          });
          if (g.goal === 0) rooted(id, said);
        }
      }
      if (asked > 0) performance.measure("deduxit:mark", { start: begun, end: performance.now() });
    },

    /** Notes at a goal what the page has to say there: a hint's failure. */
    note(goal: number, said: Said, tone: Tone) {
      const p = current();
      if (p) update(p.id, (q) => (q.note = { path: pathOf(p, goal), said, tone }));
    },

    /** The note at a goal shown, cleared. */
    clearNote() {
      const p = current();
      if (p) update(p.id, (q) => (q.note = null));
    },
  };
  return actions;
}
