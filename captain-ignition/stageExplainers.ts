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
  planScore?: number;
  marketScore?: number;
  gateStatus?: string;
  approvalExpiresAt?: string | null;
  scoreExpiresAt?: string | null;
  day1Date?: string | null;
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
      does: `Simulation runs a paper rehearsal of ${gbp(amount)} toward +${gbp(target)} across Day 1 to Day 5. No real money moves. The paper P/L path can rise or fall. Daily cap on this journey is ${gbp(cap)}.`,
      why: 'The rehearsal shows a possible path and a daily cap before any TFC is locked. A green paper day is still a possibility, not a result you can bank.',
      gate: 'The gate is a completed paper path. If the path breaks the plan, we hold and do not treat the rehearsal as a live fill.',
      next: 'Next you will see the paper path, then Assessment scores whether the target is even feasible.',
    };
  }

  if (stage === 'assessment') {
    const plan = Number.isFinite(Number(state.planScore)) ? Number(state.planScore) : null;
    const market = Number.isFinite(Number(state.marketScore)) ? Number(state.marketScore) : null;
    const ratio = amount > 0 ? target / amount : 1;
    const awaiting = state.gateStatus === 'awaiting_approval' || (!gate.hold && state.gateStatus !== 'approved');
    const sub =
      plan != null && market != null
        ? ` Plan feasibility ${plan}%. Market strength ${market}%. Total ${gate.score}% is half plan plus half market.`
        : ` Total ${gate.score}% is half plan feasibility plus half market strength.`;
    const capNote =
      ratio > 1
        ? ` Target is above the amount (ratio ${ratio.toFixed(2)}). The total is capped below ${ASSESSMENT_GATE}%. Re-plan is required.`
        : '';
    return {
      ...common,
      hold: gate.hold && !awaiting,
      recap: `${title}. Score ${gate.score}% against the ${ASSESSMENT_GATE}% gate.${sub}`,
      does: `Assessment scores this paper plan as 50% plan feasibility and 50% market strength.${sub} Day 1 to Day 5 dates stay empty until you approve an open gate. Dates are not backdated.${capNote}`,
      why: 'Keep scanning can change the market half, so the total can move. A high market scan cannot lift a target above the amount through the gate. Below the gate, hold rather than force Day 1.',
      gate: awaiting
        ? `Score ${gate.score}% meets ${ASSESSMENT_GATE}%. Gate OPEN AWAITING APPROVAL. Approval expires after 12 hours, then a fresh scan is required. Trading does not start until you approve.`
        : gate.hold
          ? `${gate.reason} Dates stay unset: Date set when gate opens. Keep scanning, pause, or re-plan.`
          : `${gate.reason} If a later score falls below ${ASSESSMENT_GATE}%, the gate closes.`,
      next: awaiting
        ? 'Next you approve within 12 hours, or wait for expiry and a fresh scan. Holds lock only after approval.'
        : gate.hold
          ? 'Next: Keep scanning, Pause, or Re-plan. TFC holds stay closed. Day 1 is not dated while the gate is on hold.'
          : 'Next you will see the score card, then approve the gate. Holds lock only after approval.',
    };
  }

  if (stage === 'tfc_holds') {
    return {
      ...common,
      recap: `${title}. Safety reserve stays locked while the paper week is open.`,
      does: `TFC holds split this journey: simulator ${gbp(split.simulator)}, journey ${gbp(split.journey)}, safety ${gbp(split.safety)}. Available TFC stays spendable. Held TFC stays locked for this journey.`,
      why: 'The lock stops the same TFC being promised to two journeys. The safety reserve is there if Guardian later pauses the week.',
      gate: 'The gate is enough available TFC for the fee and FIRE buffer. If the wallet is short, holds fail and the journey pauses. No silent debit.',
      next: 'Next you confirm approval, or pause. Day 1 does not start until holds succeed. Day 1 is not backdated.',
    };
  }

  if (['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].includes(stage)) {
    return {
      ...common,
      recap: `${title}. Daily cap ${gbp(cap)} on this paper day. ${state.day1Date ? `Day 1 date ${state.day1Date}.` : 'Date set when gate opens.'}`,
      does: `${label} deploys only today's slice of the ${gbp(split.journey)} journey budget. Daily cap is ${gbp(cap)}. The five days are split so one day cannot spend the whole amount. Weekday names appear only after the real date is written.`,
      why: 'A single all-in day can hit the Guardian trip before the plan has a chance to work. The cap keeps paper size inside the journey amount.',
      gate: `The gate is staying inside ${gbp(cap)} and above the Guardian trip at ${guardian}%. If the cap or Guardian fails, the day holds and Advance stops.`,
      next: `Next you review today's paper result, then advance or pause. Guardian trips stay ${GUARDIAN_TRIPS.join('% / ')}%.`,
    };
  }

  if (stage === 'legacy_uprm') {
    return {
      ...common,
      recap: `${title}. Close-out writes the record and ledger.`,
      does: `Legacy/Cash-out closes the paper Day 1 to Day 5 run for ${gbp(amount)} targeting +${gbp(target)}. The record, ledger, and UPRM desk keep what happened. The next journey starts from that history.`,
      why: 'Without a close-out, the next FIRE can mix old amounts with a new stage. The ledger is the carry-forward, not a promise about the next week.',
      gate: 'The gate is a finished Day 5 or an honest abandon. If close-out fails, the journey stays open and a new FIRE does not start.',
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
