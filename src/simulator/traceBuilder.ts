import {
  CycleHardwareState,
  CycleTraceEntry,
  InstructionMatrixRow,
  PipelineStage,
  Scenario,
  StageStateDetail,
} from '../types';
import { CycleRecord, SimulationResult, StageTraceSnapshot } from './types';

const STAGES: PipelineStage[] = ['IF', 'ID', 'EX', 'MEM', 'WB'];
const MATRIX_COLLECTION_STAGES: PipelineStage[] = ['WB', 'MEM', 'EX', 'ID', 'IF'];

function formatPcHex(pc: number | null): string | undefined {
  if (pc === null) return undefined;
  return `0x${(pc >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

function snapshotToStageDetail(snap: StageTraceSnapshot): StageStateDetail {
  return {
    pc: formatPcHex(snap.pc),
    instText: snap.kind === 'idle' ? undefined : snap.instText,
    status: snap.status,
    details: snap.details,
    extraBadge: snap.extraBadge,
  };
}

/**
 * Constructs per-dynamic-instruction matrix rows directly from engine CycleRecords.
 * Supports loops (each dynamic fetch gets its own row), RAW stalls, inserted bubbles,
 * branch flushes, and forwarding indicators with forwarded register values.
 */
export function buildMatrixRowsFromCycles(cycles: CycleRecord[]): InstructionMatrixRow[] {
  const rowMap = new Map<string, InstructionMatrixRow>();
  const orderedKeys: string[] = [];

  for (const record of cycles) {
    for (const stage of MATRIX_COLLECTION_STAGES) {
      const snap = record.stages[stage];

      if (snap.dynamicId === null && snap.kind === 'bubble' && snap.bubbleId) {
        const bubbleKey = `bubble-${snap.bubbleId}`;
        let row = rowMap.get(bubbleKey);
        if (!row) {
          const reasonMatch = snap.details.match(/waiting on (x\d+)/i);
          const bubbleLabel = reasonMatch ? `NOP (Bubble · ${reasonMatch[1]})` : 'NOP (Bubble)';
          row = {
            instruction: bubbleLabel,
            isBubbleRow: true,
            stages: {},
          };
          rowMap.set(bubbleKey, row);
          orderedKeys.push(bubbleKey);
        }
        row.stages[record.cycle] = {
          stage: 'NOP',
          rawText: `Bubble (${stage}): ${snap.details}`,
          isStall: true,
        };
        continue;
      }

      if (snap.dynamicId === null) continue;

      const instKey = `inst-${snap.dynamicId}`;
      let row = rowMap.get(instKey);
      if (!row) {
        const cleanLabel = snap.instText
          .replace(/\s*\(fwd[^)]*\)\s*/gi, ' ')
          .replace(/\s*\((?:Taken|Not Taken)\)\s*$/i, '')
          .replace(/\s+/g, ' ')
          .trim();
        row = {
          instruction: cleanLabel,
          stages: {},
        };
        rowMap.set(instKey, row);
        orderedKeys.push(instKey);
      }

      if (snap.kind === 'stall') {
        row.stages[record.cycle] = {
          stage: 'STALL',
          rawText: `${stage} Stalled: ${snap.details}`,
          isStall: true,
        };
      } else if (snap.kind === 'flush') {
        row.stages[record.cycle] = {
          stage: 'FLUSH',
          rawText: `FLUSH: ${snap.details}`,
          isFlush: true,
        };
      } else if (snap.kind === 'instruction') {
        row.stages[record.cycle] = {
          stage,
          rawText: `${stage}: ${snap.instText} (${snap.details})`,
          hasForwarding: snap.hasForwarding,
          forwardingNote: snap.forwardingNote,
        };
      }
    }
  }

  return orderedKeys.map((key) => rowMap.get(key)!);
}

/**
 * Converts a live SimulationResult into the Scenario structure consumed by existing UI components.
 */
export function buildScenarioFromSimulation(
  sourceCode: string,
  result: SimulationResult,
  title?: string
): Scenario {
  const modeLabel = result.forwardingEnabled ? 'Forwarding Enabled' : 'Forwarding Disabled';
  const resolvedTitle = title ?? `Custom Assembly (${modeLabel})`;

  const pipelineTrace: CycleTraceEntry[] = result.cycles.map((rec) => ({
    cycle: rec.cycle,
    IF: rec.stages.IF.instText,
    ID: rec.stages.ID.instText,
    EX: rec.stages.EX.instText,
    MEM: rec.stages.MEM.instText,
    WB: rec.stages.WB.instText,
  }));

  const hardwareStagesPerCycle: Record<number, CycleHardwareState> = {};
  for (const rec of result.cycles) {
    hardwareStagesPerCycle[rec.cycle] = {
      cycle: rec.cycle,
      IF: snapshotToStageDetail(rec.stages.IF),
      ID: snapshotToStageDetail(rec.stages.ID),
      EX: snapshotToStageDetail(rec.stages.EX),
      MEM: snapshotToStageDetail(rec.stages.MEM),
      WB: snapshotToStageDetail(rec.stages.WB),
      registers: rec.registers,
      memory: rec.memory,
      activeForwarding: rec.activeForwarding.length > 0 ? rec.activeForwarding : undefined,
      detectedDependencies:
        rec.detectedDependencies.length > 0
          ? rec.detectedDependencies.map(
              (d) =>
                `x${d.register} (${d.operand} <- ${d.producerStage}${
                  d.resolvedByForwarding ? ', forwarded' : ', stall'
                })`
            )
          : undefined,
      forwardingControl: rec.forwardingDecision
        ? {
            forwardA: rec.forwardingDecision.forwardA,
            forwardB: rec.forwardingDecision.forwardB,
            events: rec.forwardingDecision.events,
          }
        : undefined,
      dependencyDetails:
        rec.detectedDependencies.length > 0 ? rec.detectedDependencies : undefined,
      stallInfo: rec.stalled
        ? {
            stalled: true,
            stallType: rec.stallType,
            bubbleInserted: rec.bubbleInserted,
            reason: rec.stages.ID.details,
          }
        : undefined,
      branchPredictionFetch: rec.branchPredictionFetch ?? undefined,
      branchResolution: rec.branchResolution ?? undefined,
      branchPredictorTable:
        rec.branchPredictorTable.length > 0 ? rec.branchPredictorTable : undefined,
    };
  }

  const {
    cycles,
    instructionsRetired,
    stalls,
    flushes,
    forwardingOps,
    totalBranches,
    correctPredictions,
    mispredictions,
    branchPenaltyCycles,
  } = result.counters;
  const ipc = cycles > 0 ? instructionsRetired / cycles : 0;

  let diagnosticSummary: string;
  if (result.status === 'cycle-limit') {
    diagnosticSummary = `Execution reached the safety limit of ${cycles} simulated cycles (${instructionsRetired} retired, ${stalls} RAW stalls, ${forwardingOps} forwarding ops, ${flushes} flushes). Check branch exit conditions.`;
  } else if (result.status === 'error' && result.runtimeError) {
    diagnosticSummary = `Simulation halted at cycle ${cycles} due to a runtime fault: ${result.runtimeError}.`;
  } else if (cycles === 0) {
    diagnosticSummary = 'No executable instructions were assembled. Enter supported RV32I instructions (ADD, SUB, ADDI, AND, OR, XOR, LW, SW, BEQ, BNE) and click Assemble & Simulate.';
  } else {
    const details: string[] = [];
    if (stalls > 0) {
      details.push(`${stalls} RAW stall ${stalls === 1 ? 'cycle' : 'cycles'}`);
    }
    if (forwardingOps > 0) {
      details.push(`${forwardingOps} forwarding ${forwardingOps === 1 ? 'operation' : 'operations'}`);
    }
    if (totalBranches > 0) {
      const acc = ((correctPredictions / totalBranches) * 100).toFixed(1);
      details.push(
        `${totalBranches} ${totalBranches === 1 ? 'branch' : 'branches'} (${correctPredictions}/${totalBranches} predicted = ${acc}%, ${mispredictions} mispredicted, ${branchPenaltyCycles} penalty cycles)`
      );
    }
    if (flushes > 0) {
      details.push(`${flushes} squashed ${flushes === 1 ? 'slot' : 'slots'}`);
    }
    const eventText =
      details.length > 0
        ? `Recorded ${details.join(', ')}.`
        : 'Executed without data stalls, forwarding bypasses, or branch flushes.';

    diagnosticSummary = `Live 5-stage simulation (${modeLabel.toLowerCase()}, predictor: ${result.branchPredictionStrategy}) completed in ${cycles} simulated cycles with ${instructionsRetired} ${
      instructionsRetired === 1 ? 'instruction' : 'instructions'
    } retired. ${eventText}`;
  }

  return {
    id: 'custom-live-simulation',
    title: resolvedTitle,
    description:
      'Dynamically simulated using the 5-stage in-order RV32I pipeline execution engine with Hazard Detection Unit, Forwarding Unit, and configurable Branch Predictor.',
    code: sourceCode,
    cycles,
    ipc,
    category: 'Live Simulation',
    stalls,
    flushes,
    instructionCount: instructionsRetired,
    pipelineTrace,
    hardwareStagesPerCycle,
    matrixRows: result.matrixRows,
    aiDiagnostic: diagnosticSummary,
    isLiveSimulation: true,
    forwardingEnabled: result.forwardingEnabled,
    branchPredictionStrategy: result.branchPredictionStrategy,
    branchPredictorInitialState: result.branchPredictorInitialState,
    executionStatus: result.status,
  };
}
