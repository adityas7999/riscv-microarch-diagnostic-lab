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
 * Supports loops (each dynamic fetch gets its own row), RAW stalls, branch flushes,
 * and forwarding indicators with forwarded register values.
 */
export function buildMatrixRowsFromCycles(cycles: CycleRecord[]): InstructionMatrixRow[] {
  const rowMap = new Map<number, InstructionMatrixRow>();
  const orderedIds: number[] = [];

  for (const record of cycles) {
    for (const stage of STAGES) {
      const snap = record.stages[stage];
      if (snap.dynamicId === null) continue;

      let row = rowMap.get(snap.dynamicId);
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
        rowMap.set(snap.dynamicId, row);
        orderedIds.push(snap.dynamicId);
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

  return orderedIds.map((id) => rowMap.get(id)!);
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
    };
  }

  const { cycles, instructionsRetired, stalls, flushes, forwardingOps } = result.counters;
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
    if (flushes > 0) {
      details.push(`${flushes} branch ${flushes === 1 ? 'flush' : 'flushes'}`);
    }
    const eventText =
      details.length > 0
        ? `Recorded ${details.join(', ')}.`
        : 'Executed without data stalls, forwarding bypasses, or branch flushes.';

    diagnosticSummary = `Live 5-stage simulation (${modeLabel.toLowerCase()}) completed in ${cycles} simulated cycles with ${instructionsRetired} ${
      instructionsRetired === 1 ? 'instruction' : 'instructions'
    } retired. ${eventText}`;
  }

  return {
    id: 'custom-live-simulation',
    title: resolvedTitle,
    description:
      'Dynamically simulated using the 5-stage in-order RV32I pipeline execution engine with Hazard Detection Unit and EX/MEM & MEM/WB Forwarding Unit.',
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
    executionStatus: result.status,
  };
}
