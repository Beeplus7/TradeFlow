import {
  ASSESSMENT_GATE,
  GUARDIAN_TRIPS,
  assessmentGate,
  dailyCapGbp,
  journeySplit,
  stageIndex,
  stageLabel,
} from './stageModel';

export type ExplainerState = {
  stage: string;
  amount: number;
  target: number;
  guardian: number;
  score: number;
  market?: string;
  held?: number;
  available?: number;
  dayCapUsed?: number;
};

export type StageExplainerCopy = {
  stage: string;
  index: number;
  total: number;
  title: string;
  recap: string;
  does: string;
  why: string;
  gate: string;
  next: string;
  hold: boolean;
};

const gbp = (n: number) => `£${Number.isInteger(n) ? n : n.toFixed(2)}`;

export function buildStageExplainer(state: ExplainerState): StageExplainerCopy {
  const stage = String(state.stage || 'ignition');
  const index = stageIndex(stage);
  const label = stageLabel(stage);
  const amount = Number(state.amount) || 0;
  const target = Number(state.target) || 0;
  const guardian = Number(state.guardian) || GUARDIAN_TRIPS[1];
  const split = journeySplit(amount);
  const cap = dailyCapGbp(amount);
  const gate = assessmentGate(state.score);
  const title = `Stage ${index + 1} of 11: ${label}`;

  const common = {
    stage,
    index,
    total: 11,
    title,
    hold: false,
  };

  if (stage === 'ignition') {
    return {
      ...common,
      recap: `${title}. FIRE opens a paper journey record before any amount is chosen.`,
      does: `Ignition records who you are, then asks market, amount, and target. This journey is paper only. Amount now ${amount ? gbp(amount) : 'not set'}, target now ${target ? `+${gbp(target)}` : 'not set'}.`,
      why: 'FIRE creates the journey row first so pause, resume, UPRM, and the dock all read the same record. Without that row, a later screen can invent a different amount or stage.',
      gate: 'The gate is a named market plus a saved journey id. If FIRE fails, no journey starts and no TFC moves.',
      next: 'Next you choose the market. After the scan you will set amount and target from this journey, not from a default.',
    };
  }

  if (stage === 'market_scan') {
    return {
      ...common,
      recap: `${title}. Scan first, then decide. Signal % is paper strength, not a promise.`,
      does: 'Before we risk even paper money, Eyes Boat and Elite Tracker check what is actually moving and where large wallets are positioning. This stops us picking a coin just because it is popular today.',
      why: 'Trading without a scan is guessing. Signal % is strength in the paper model, not a promise. Elite wallet activity is a clue, not a copy order.',
      gate: 'If no coin passes, we hold instead of forcing a trade. A weak scan does not unlock Simulation.',
      next: 'Next I will show the scan, then ask you to continue to set amount or pause.',
    };
  }

  if (stage === 'simulation') {
    return {
      ...common,
      recap: `${title}. Paper rehearsal for ${gbp(amount)}, daily cap ${gbp(cap)}.`,
      does: `Simulation runs a paper rehearsal of ${gbp(amount)} toward +${gbp(target)} by Friday. No real money moves. The paper P/L path can rise or fall. Daily cap on this journey is ${gbp(cap)}.`,
      why: 'The rehearsal shows a possible path and a daily cap before any TFC is locked. A green paper day is still a possibility, not a result you can bank.',
      gate: 'The gate is a completed paper path. If the path breaks the plan, we hold and do not treat the rehearsal as a live fill.',
      next: 'Next you will see the paper path, then Assessment scores whether the target is even feasible.',
    };
  }

  if (stage === 'assessment') {
    return {
      ...common,
      hold: gate.hold,
      recap: `${title}. Score ${gate.score}% against the ${ASSESSMENT_GATE}% gate.`,
      does: `Assessment scores whether +${gbp(target)} on ${gbp(amount)} is feasible on paper. This journey score is ${gate.score}%. The gate is ${ASSESSMENT_GATE}%.`,
      why: 'The score is a paper feasibility mark, not a chance of profit. Below the gate, the honest move is to hold rather than force a week that the model already marks unrealistic.',
      gate: gate.hold
        ? `${gate.reason} If the gate fails, Advance stays blocked and the Captain asks you to change amount or target.`
        : `${gate.reason} If a later score falls below ${ASSESSMENT_GATE}%, Advance blocks again.`,
      next: gate.hold
        ? 'Next: hold. Change the amount or target, or pause. TFC holds stay closed.'
        : 'Next you will see the score card, then decide whether to place TFC holds.',
    };
  }

  if (stage === 'tfc_holds') {
    return {
      ...common,
      recap: `${title}. Safety reserve stays locked while the paper week is open.`,
      does: `TFC holds split this journey: simulator ${gbp(split.simulator)}, journey ${gbp(split.journey)}, safety ${gbp(split.safety)}. Available TFC stays spendable. Held TFC stays locked for this journey.`,
      why: 'The lock stops the same TFC being promised to two journeys. The safety reserve is there if Guardian later pauses the week.',
      gate: 'The gate is enough available TFC for the fee and FIRE buffer. If the wallet is short, holds fail and the journey pauses. No silent debit.',
      next: 'Next you confirm holds, or pause. Monday does not start until holds succeed.',
    };
  }

  if (['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].includes(stage)) {
    return {
      ...common,
      recap: `${title}. Daily cap ${gbp(cap)} on this paper day.`,
      does: `${label} deploys only today's slice of the ${gbp(split.journey)} journey budget. Daily cap is ${gbp(cap)}. The week is split so one day cannot spend the whole amount.`,
      why: 'A single all-in day can hit the Guardian trip before the plan has a chance to work. The cap keeps paper size inside the journey amount.',
      gate: `The gate is staying inside ${gbp(cap)} and above the Guardian trip at ${guardian}%. If the cap or Guardian fails, the day holds and Advance stops.`,
      next: `Next you review today's paper result, then advance or pause. Guardian trips stay ${GUARDIAN_TRIPS.join('% / ')}%.`,
    };
  }

  if (stage === 'legacy_uprm') {
    return {
      ...common,
      recap: `${title}. Close-out writes the record and ledger.`,
      does: `Legacy/UPRM closes the paper week for ${gbp(amount)} targeting +${gbp(target)}. The record, ledger, and UPRM desk keep what happened. The next journey starts from that history.`,
      why: 'Without a close-out, the next FIRE can mix old amounts with a new stage. The ledger is the carry-forward, not a promise about the next week.',
      gate: 'The gate is a finished Friday or an honest abandon. If close-out fails, the journey stays open and a new FIRE does not start.',
      next: 'Next you review the record. A new journey needs a new FIRE.',
    };
  }

  return buildStageExplainer({ ...state, stage: 'ignition' });
}

export function buildGuardianExplainer(state: ExplainerState): StageExplainerCopy {
  const guardian = Number(state.guardian) || GUARDIAN_TRIPS[1];
  return {
    stage: 'guardian',
    index: stageIndex(state.stage),
    total: 11,
    title: 'Guardian thresholds',
    recap: `Guardian trips at ${GUARDIAN_TRIPS.join('% / ')}%. This journey is set to ${guardian}%.`,
    does: `Guardian watches paper drawdown. At ${GUARDIAN_TRIPS[0]}% it tightens and warns. At ${GUARDIAN_TRIPS[1]}% it pauses new paper risk. At ${GUARDIAN_TRIPS[2]}% it holds the journey. This journey chose ${guardian}%.`,
    why: 'The trips exist so a panic click cannot widen risk after the path has already gone against the plan. You cannot override Guardian in the moment.',
    gate: `The gate is staying above the chosen ${guardian}% trip. If drawdown hits the trip, Guardian pauses the journey. Advance stays blocked until you resume on purpose.`,
    next: 'Next you pick 8%, 15%, or 25%, then confirm. The number is saved on this journey.',
    hold: false,
  };
}

export function explainerPlainText(copy: StageExplainerCopy): string {
  return [copy.title, copy.does, copy.why, copy.gate, copy.next].join(' ');
}

export const EXPLAINER_STAGES = [
  'ignition',
  'market_scan',
  'simulation',
  'assessment',
  'tfc_holds',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'legacy_uprm',
] as const;
