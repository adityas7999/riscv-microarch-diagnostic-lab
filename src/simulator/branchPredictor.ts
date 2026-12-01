import {
  BranchPredictionStrategy,
  BranchPredictorInitialState,
  BranchPredictorTableEntry,
  OneBitPredictorState,
  TwoBitPredictorState,
} from './types';

interface InternalEntry {
  pc: number;
  instText?: string;
  state: string;
  executions: number;
  correctCount: number;
  mispredictCount: number;
  lastActualTaken: boolean | null;
}

export interface PredictionLookup {
  predictedTaken: boolean;
  strategy: BranchPredictionStrategy;
  state: string;
  stateLabel: string;
}

export interface PredictorUpdateResult {
  stateBefore: string;
  stateBeforeLabel: string;
  stateAfter: string;
  stateAfterLabel: string;
}

const TWO_BIT_LABELS: Record<TwoBitPredictorState, string> = {
  STRONGLY_NOT_TAKEN: 'Strongly Not Taken (00)',
  WEAKLY_NOT_TAKEN: 'Weakly Not Taken (01)',
  WEAKLY_TAKEN: 'Weakly Taken (10)',
  STRONGLY_TAKEN: 'Strongly Taken (11)',
};

const ONE_BIT_LABELS: Record<OneBitPredictorState, string> = {
  NOT_TAKEN: 'Not Taken (0)',
  TAKEN: 'Taken (1)',
};

export function formatBranchPcHex(pc: number): string {
  return `0x${(pc >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

export function normalizeInitialStateForStrategy(
  strategy: BranchPredictionStrategy,
  initialState?: BranchPredictorInitialState
): BranchPredictorInitialState {
  if (strategy === '1-bit') {
    if (initialState === 'TAKEN' || initialState === 'WEAKLY_TAKEN' || initialState === 'STRONGLY_TAKEN') {
      return 'TAKEN';
    }
    return 'NOT_TAKEN';
  }

  if (strategy === '2-bit') {
    if (initialState === 'STRONGLY_NOT_TAKEN' || initialState === 'WEAKLY_NOT_TAKEN' || initialState === 'WEAKLY_TAKEN' || initialState === 'STRONGLY_TAKEN') {
      return initialState;
    }
    if (initialState === 'TAKEN') {
      return 'WEAKLY_TAKEN';
    }
    return 'WEAKLY_NOT_TAKEN';
  }

  if (strategy === 'always-taken') {
    return 'TAKEN';
  }
  return 'NOT_TAKEN';
}

export function formatPredictorStateLabel(strategy: BranchPredictionStrategy, state: string): string {
  if (strategy === 'always-not-taken') {
    return 'Static: Always Not Taken';
  }
  if (strategy === 'always-taken') {
    return 'Static: Always Taken';
  }
  if (strategy === '1-bit') {
    return ONE_BIT_LABELS[(state as OneBitPredictorState) ?? 'NOT_TAKEN'] ?? state;
  }
  return TWO_BIT_LABELS[(state as TwoBitPredictorState) ?? 'WEAKLY_NOT_TAKEN'] ?? state;
}

function doesStatePredictTaken(strategy: BranchPredictionStrategy, state: string): boolean {
  switch (strategy) {
    case 'always-not-taken':
      return false;
    case 'always-taken':
      return true;
    case '1-bit':
      return state === 'TAKEN';
    case '2-bit':
      return state === 'WEAKLY_TAKEN' || state === 'STRONGLY_TAKEN';
  }
}

function transitionOneBit(current: OneBitPredictorState, actualTaken: boolean): OneBitPredictorState {
  return actualTaken ? 'TAKEN' : 'NOT_TAKEN';
}

function transitionTwoBit(current: TwoBitPredictorState, actualTaken: boolean): TwoBitPredictorState {
  if (actualTaken) {
    switch (current) {
      case 'STRONGLY_NOT_TAKEN':
        return 'WEAKLY_NOT_TAKEN';
      case 'WEAKLY_NOT_TAKEN':
        return 'WEAKLY_TAKEN';
      case 'WEAKLY_TAKEN':
        return 'STRONGLY_TAKEN';
      case 'STRONGLY_TAKEN':
        return 'STRONGLY_TAKEN';
    }
  } else {
    switch (current) {
      case 'STRONGLY_TAKEN':
        return 'WEAKLY_TAKEN';
      case 'WEAKLY_TAKEN':
        return 'WEAKLY_NOT_TAKEN';
      case 'WEAKLY_NOT_TAKEN':
        return 'STRONGLY_NOT_TAKEN';
      case 'STRONGLY_NOT_TAKEN':
        return 'STRONGLY_NOT_TAKEN';
    }
  }
}

/**
 * Hardware Branch Predictor Unit supporting static and dynamic PC-indexed predictors:
 * - Static Always Not Taken
 * - Static Always Taken
 * - Dynamic 1-bit Predictor
 * - Dynamic 2-bit Saturating-Counter Predictor
 */
export class BranchPredictor {
  public readonly strategy: BranchPredictionStrategy;
  public readonly initialState: BranchPredictorInitialState;
  private readonly table: Map<number, InternalEntry>;

  constructor(
    strategy: BranchPredictionStrategy = 'always-not-taken',
    initialState?: BranchPredictorInitialState
  ) {
    this.strategy = strategy;
    this.initialState = normalizeInitialStateForStrategy(strategy, initialState);
    this.table = new Map();
  }

  private getDefaultEntryState(): string {
    if (this.strategy === 'always-not-taken') return 'ALWAYS_NOT_TAKEN';
    if (this.strategy === 'always-taken') return 'ALWAYS_TAKEN';
    return this.initialState;
  }

  private ensureEntry(pc: number, instText?: string): InternalEntry {
    const key = pc >>> 0;
    let entry = this.table.get(key);
    if (!entry) {
      entry = {
        pc: key,
        instText,
        state: this.getDefaultEntryState(),
        executions: 0,
        correctCount: 0,
        mispredictCount: 0,
        lastActualTaken: null,
      };
      this.table.set(key, entry);
    } else if (instText && !entry.instText) {
      entry.instText = instText;
    }
    return entry;
  }

  /**
   * Queries the predictor at IF fetch time using the branch PC.
   * Does not mutate execution counts; initializes a table entry if unseen.
   */
  predict(pc: number, instText?: string): PredictionLookup {
    const entry = this.ensureEntry(pc, instText);
    const predictedTaken = doesStatePredictTaken(this.strategy, entry.state);
    return {
      predictedTaken,
      strategy: this.strategy,
      state: entry.state,
      stateLabel: formatPredictorStateLabel(this.strategy, entry.state),
    };
  }

  /**
   * Updates predictor state and statistics when a non-squashed branch resolves in EX.
   */
  update(
    pc: number,
    actualTaken: boolean,
    predictedTaken: boolean,
    instText?: string
  ): PredictorUpdateResult {
    const entry = this.ensureEntry(pc, instText);
    const stateBefore = entry.state;
    const stateBeforeLabel = formatPredictorStateLabel(this.strategy, stateBefore);

    entry.executions += 1;
    if (predictedTaken === actualTaken) {
      entry.correctCount += 1;
    } else {
      entry.mispredictCount += 1;
    }
    entry.lastActualTaken = actualTaken;

    let stateAfter = stateBefore;
    if (this.strategy === '1-bit') {
      stateAfter = transitionOneBit(stateBefore as OneBitPredictorState, actualTaken);
    } else if (this.strategy === '2-bit') {
      stateAfter = transitionTwoBit(stateBefore as TwoBitPredictorState, actualTaken);
    }
    entry.state = stateAfter;

    return {
      stateBefore,
      stateBeforeLabel,
      stateAfter,
      stateAfterLabel: formatPredictorStateLabel(this.strategy, stateAfter),
    };
  }

  /**
   * Returns a deterministic PC-sorted snapshot of the prediction table.
   */
  snapshotTable(): BranchPredictorTableEntry[] {
    const sorted = Array.from(this.table.values()).sort((a, b) => a.pc - b.pc);
    return sorted.map((entry) => ({
      pc: entry.pc,
      pcHex: formatBranchPcHex(entry.pc),
      instText: entry.instText,
      strategy: this.strategy,
      state: entry.state,
      stateLabel: formatPredictorStateLabel(this.strategy, entry.state),
      predictedTaken: doesStatePredictTaken(this.strategy, entry.state),
      executions: entry.executions,
      correctCount: entry.correctCount,
      mispredictCount: entry.mispredictCount,
      lastActualTaken: entry.lastActualTaken,
    }));
  }
}
