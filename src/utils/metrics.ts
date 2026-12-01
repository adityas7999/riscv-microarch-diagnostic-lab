import { CycleHardwareState, CycleTraceEntry, PipelineStage, Scenario, StageStateDetail } from '../types';

export interface PipelineMetrics {
  /** Total cycles in the complete simulated execution trace (independent of timeline scrubber position). */
  totalSimulatedCycles: number;
  /** Total instructions that successfully completed the WB stage across the full trace. */
  instructionsRetired: number;
  /** Cumulative instructions retired from Cycle 1 through the currently inspected cycle. */
  retiredAtCurrentCycle: number;
  /** Instructions Per Cycle = instructionsRetired / totalSimulatedCycles (null if 0 simulated cycles). */
  ipc: number | null;
  /** Cycles Per Instruction = totalSimulatedCycles / instructionsRetired (null if 0 retired instructions). */
  cpi: number | null;
  /** Number of simulated cycles where instruction fetch/issue was stalled or frozen. */
  stallCycles: number;
  /** Number of pipeline stage slots squashed due to control hazard flushes. */
  flushedSlots: number;
  /** Number of operand forwarding bypass operations executed in the EX stage. */
  forwardingOps: number;
  /** Total resolved conditional branch instructions executed. */
  totalBranches: number;
  /** Number of branches whose predicted direction matched the actual outcome. */
  correctPredictions: number;
  /** Number of branches whose predicted direction did not match the actual outcome. */
  mispredictions: number;
  /** Branch prediction accuracy (%) = (correctPredictions / totalBranches) * 100 (null if 0 branches). */
  branchAccuracyPercent: number | null;
  /** Wasted pipeline cycles incurred due to branch mispredictions. */
  branchPenaltyCycles: number;
  /** Number of active (non-idle, non-stalled, non-bubble, non-flushed) stage-cycles across all 5 stages. */
  activeStageCycles: number;
  /** Total available stage-cycles across the 5-stage pipeline (5 * totalSimulatedCycles). */
  totalStageCycles: number;
  /** Stage Utilization (%) = (activeStageCycles / totalStageCycles) * 100 (null if 0 simulated cycles). */
  stageUtilizationPercent: number | null;
}

const PIPELINE_STAGES: PipelineStage[] = ['IF', 'ID', 'EX', 'MEM', 'WB'];

const NON_RETIRING_WB_STATUSES = [
  'idle',
  'bubble',
  'nop',
  'stall',
  'stalled',
  'flush',
  'flushed',
  'freeze',
  'frozen',
];

const RETIRING_WB_STATUSES = [
  'writeback',
  'retired',
  'branch resolved',
  'committed',
  'store complete',
];

const STALLED_STAGE_STATUS_KEYWORDS = [
  'idle',
  'bubble',
  'nop',
  'stall',
  'hazard',
  'hold',
  'flush',
  'frozen',
  'miss',
  'wait',
];

function normalizeText(value?: string): string {
  return (value ?? '').trim();
}

/**
 * Returns true if a pipeline trace stage cell contains an actual instruction
 * rather than an idle marker, bubble/NOP, stall, flush, or freeze token.
 */
export function isRealInstructionCell(cellText?: string): boolean {
  const trimmed = normalizeText(cellText);
  if (!trimmed || trimmed === '-' || trimmed === '--') {
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (
    lower === 'idle' ||
    lower === 'none' ||
    lower === 'stall' ||
    lower === 'freeze' ||
    lower === 'bubble' ||
    lower === 'nop' ||
    lower.startsWith('nop ') ||
    lower.startsWith('nop(') ||
    lower.startsWith('flush') ||
    lower.startsWith('stall')
  ) {
    return false;
  }

  return true;
}

/**
 * Determines whether a single cycle entry retired a valid instruction in the WB stage.
 * Counts all completed instructions, including register-writing ops, stores, and branches
 * (supporting both "Writeback" and "Retired" / "Branch Resolved" statuses).
 */
export function isInstructionRetiredInCycle(
  entry: CycleTraceEntry,
  wbHardwareState?: StageStateDetail
): boolean {
  const traceWb = normalizeText(entry.WB);
  const traceHasRealInst = isRealInstructionCell(traceWb);

  if (!wbHardwareState) {
    return traceHasRealInst;
  }

  const statusLower = normalizeText(wbHardwareState.status).toLowerCase();
  const hwInstText = normalizeText(wbHardwareState.instText);
  const hwHasRealInst = isRealInstructionCell(hwInstText);

  // If the trace explicitly shows a real instruction in WB, trust retirement unless
  // the matching hardware stage explicitly marks that same instruction as non-retiring.
  if (traceHasRealInst) {
    const matchesSameInstruction =
      !hwInstText ||
      traceWb.toLowerCase().includes(hwInstText.toLowerCase()) ||
      hwInstText.toLowerCase().includes(traceWb.toLowerCase());

    if (matchesSameInstruction && NON_RETIRING_WB_STATUSES.includes(statusLower)) {
      return false;
    }
    return true;
  }

  // Fallback: if trace WB is blank/placeholder but hardware stage explicitly records
  // a real instruction with a retiring status (e.g. Writeback / Retired / Branch Resolved).
  if (
    traceWb === '' &&
    hwHasRealInst &&
    RETIRING_WB_STATUSES.some((s) => statusLower.includes(s))
  ) {
    return true;
  }

  return false;
}

function isStageSlotActive(
  stage: PipelineStage,
  cellText: string,
  hwStageState?: StageStateDetail
): boolean {
  if (!isRealInstructionCell(cellText)) {
    return false;
  }

  const lowerCell = cellText.toLowerCase();
  if (
    lowerCell.includes('(hold)') ||
    lowerCell.includes('(freeze)') ||
    lowerCell.includes('[d$ miss]') ||
    lowerCell.includes('[wait dram]')
  ) {
    return false;
  }

  if (hwStageState) {
    const statusLower = normalizeText(hwStageState.status).toLowerCase();
    const hwInstText = normalizeText(hwStageState.instText);
    const matchesSameInstruction =
      !hwInstText ||
      lowerCell.includes(hwInstText.toLowerCase()) ||
      hwInstText.toLowerCase().includes(lowerCell);

    if (matchesSameInstruction) {
      // For WB, any retired instruction counts as an active WB stage-cycle.
      if (stage === 'WB') {
        return !NON_RETIRING_WB_STATUSES.includes(statusLower);
      }

      if (STALLED_STAGE_STATUS_KEYWORDS.some((kw) => statusLower.includes(kw))) {
        return false;
      }
    }
  }

  return true;
}

export function computeTotalSimulatedCycles(scenario: Pick<Scenario, 'pipelineTrace'>): number {
  return scenario.pipelineTrace.length;
}

/**
 * Computes mathematically consistent pipeline performance metrics directly from the
 * execution trace and per-cycle hardware stage state.
 * Never uses manually entered Scenario.ipc, Scenario.cycles, or Scenario.instructionCount.
 */
export function computePipelineMetrics(
  scenario: Pick<Scenario, 'pipelineTrace' | 'hardwareStagesPerCycle'>,
  currentCycle: number
): PipelineMetrics {
  const trace = scenario.pipelineTrace;
  const hwMap: Record<number, CycleHardwareState> | undefined = scenario.hardwareStagesPerCycle;
  const totalSimulatedCycles = trace.length;

  let instructionsRetired = 0;
  let retiredAtCurrentCycle = 0;
  let stallCycles = 0;
  let flushedSlots = 0;
  let forwardingOps = 0;
  let totalBranches = 0;
  let correctPredictions = 0;
  let mispredictions = 0;
  let branchPenaltyCycles = 0;
  let activeStageCycles = 0;

  const clampedCycle = totalSimulatedCycles > 0
    ? Math.max(0, Math.min(currentCycle, totalSimulatedCycles))
    : 0;

  for (let i = 0; i < trace.length; i++) {
    const entry = trace[i];
    const cycleNum = entry.cycle ?? i + 1;
    const hwState = hwMap?.[cycleNum];

    // 1. Instruction retirement counting (includes Writeback, Retired, Branch Resolved, etc.)
    const retiredThisCycle = isInstructionRetiredInCycle(entry, hwState?.WB);
    if (retiredThisCycle) {
      instructionsRetired++;
      if (cycleNum <= clampedCycle) {
        retiredAtCurrentCycle++;
      }
    }

    // 2. Stall cycle counting (cycles where IF fetch/issue is stalled or pipeline is frozen)
    const ifLower = normalizeText(entry.IF).toLowerCase();
    if (ifLower === 'stall' || ifLower.startsWith('stall') || ifLower === 'freeze' || ifLower.startsWith('freeze')) {
      stallCycles++;
    }

    // 3. Forwarding operation counting (prefer explicit hardware activeForwarding events, else EX trace annotation)
    if (hwState?.activeForwarding && hwState.activeForwarding.length > 0) {
      forwardingOps += hwState.activeForwarding.length;
    } else if (!hwState && normalizeText(entry.EX).toLowerCase().includes('(fwd')) {
      forwardingOps += 1;
    }

    // 3b. Branch prediction outcome counting from EX-stage branch resolution events
    if (hwState?.branchResolution) {
      totalBranches += 1;
      if (hwState.branchResolution.correct) {
        correctPredictions += 1;
      } else {
        mispredictions += 1;
        branchPenaltyCycles += hwState.branchResolution.penaltyCycles;
      }
    }

    // 4. Flushed slot counting & active stage-cycles across all 5 stages
    for (const stage of PIPELINE_STAGES) {
      const cell = normalizeText(entry[stage]);
      if (cell.toLowerCase().includes('flush')) {
        flushedSlots++;
      }

      if (isStageSlotActive(stage, cell, hwState?.[stage])) {
        activeStageCycles++;
      }
    }
  }

  const totalStageCycles = totalSimulatedCycles * PIPELINE_STAGES.length;

  const ipc = totalSimulatedCycles > 0 ? instructionsRetired / totalSimulatedCycles : null;
  const cpi =
    totalSimulatedCycles > 0 && instructionsRetired > 0
      ? totalSimulatedCycles / instructionsRetired
      : null;
  const stageUtilizationPercent =
    totalStageCycles > 0 ? (activeStageCycles / totalStageCycles) * 100 : null;
  const branchAccuracyPercent =
    totalBranches > 0 ? (correctPredictions / totalBranches) * 100 : null;

  return {
    totalSimulatedCycles,
    instructionsRetired,
    retiredAtCurrentCycle,
    ipc,
    cpi,
    stallCycles,
    flushedSlots,
    forwardingOps,
    totalBranches,
    correctPredictions,
    mispredictions,
    branchAccuracyPercent,
    branchPenaltyCycles,
    activeStageCycles,
    totalStageCycles,
    stageUtilizationPercent,
  };
}

export function formatMetricValue(value: number | null, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) {
    return 'N/A';
  }
  return value.toFixed(decimals);
}
