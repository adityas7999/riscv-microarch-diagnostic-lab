import { simulateAssembly } from '../simulator/pipelineEngine';
import { buildScenarioFromSimulation } from '../simulator/traceBuilder';
import { PipelineConfig, SimulationResult } from '../simulator/types';
import { computePipelineMetrics } from '../utils/metrics';
import { scheduleAssemblyProgram } from './listScheduler';
import {
  CorrectnessValidationResult,
  PerformanceComparisonResult,
  SchedulingExperimentReport,
} from './types';

export function validateArchitecturalEquivalence(
  original: SimulationResult,
  scheduled: SimulationResult
): CorrectnessValidationResult {
  const mismatchDetails: string[] = [];

  const statusMatch = original.status === scheduled.status;
  if (!statusMatch) {
    mismatchDetails.push(
      `Termination status mismatch: original=${original.status}, scheduled=${scheduled.status}`
    );
  }

  if (original.runtimeError !== scheduled.runtimeError) {
    mismatchDetails.push(
      `Runtime error mismatch: original="${original.runtimeError ?? 'none'}", scheduled="${scheduled.runtimeError ?? 'none'}"`
    );
  }

  let registersMatch = true;
  for (let i = 0; i < 32; i++) {
    const key = `x${i}`;
    if (original.finalRegisters[key] !== scheduled.finalRegisters[key]) {
      registersMatch = false;
      mismatchDetails.push(
        `Register ${key} mismatch: original=${original.finalRegisters[key]}, scheduled=${scheduled.finalRegisters[key]}`
      );
    }
  }

  let memoryMatch = true;
  const memKeys = new Set([
    ...Object.keys(original.finalMemory),
    ...Object.keys(scheduled.finalMemory),
  ]);
  for (const k of memKeys) {
    const addr = Number(k);
    if (original.finalMemory[addr] !== scheduled.finalMemory[addr]) {
      memoryMatch = false;
      mismatchDetails.push(
        `Memory[0x${addr.toString(16).toUpperCase()}] mismatch: original=${original.finalMemory[addr] ?? 0}, scheduled=${scheduled.finalMemory[addr] ?? 0}`
      );
    }
  }

  return {
    valid: statusMatch && registersMatch && memoryMatch && original.runtimeError === scheduled.runtimeError,
    registersMatch,
    memoryMatch,
    statusMatch,
    mismatchDetails,
  };
}

export function compareSchedulingPerformance(
  originalCode: string,
  scheduledCode: string,
  originalSim: SimulationResult,
  scheduledSim: SimulationResult
): PerformanceComparisonResult {
  const origScenario = buildScenarioFromSimulation(originalCode, originalSim);
  const schedScenario = buildScenarioFromSimulation(scheduledCode, scheduledSim);

  const original = computePipelineMetrics(origScenario, origScenario.pipelineTrace.length);
  const scheduled = computePipelineMetrics(schedScenario, schedScenario.pipelineTrace.length);

  const origCycles = original.totalSimulatedCycles;
  const schedCycles = scheduled.totalSimulatedCycles;

  const speedup = origCycles > 0 && schedCycles > 0 ? origCycles / schedCycles : null;
  const cycleReductionPercent =
    origCycles > 0 ? ((origCycles - schedCycles) / origCycles) * 100 : null;
  const improved = origCycles > 0 && schedCycles > 0 && schedCycles < origCycles;

  let summaryNote: string;
  if (origCycles === 0) {
    summaryNote = 'No instructions executed; performance comparison not applicable.';
  } else if (improved && speedup !== null && cycleReductionPercent !== null) {
    summaryNote = `Static scheduling reduced execution from ${origCycles} to ${schedCycles} cycles (${speedup.toFixed(2)}x speedup, ${cycleReductionPercent.toFixed(1)}% cycle reduction).`;
  } else if (schedCycles === origCycles) {
    summaryNote = `Measured execution took ${origCycles} cycles for both original and scheduled sequences (no cycle reduction).`;
  } else {
    summaryNote = `Scheduled sequence took ${schedCycles} cycles vs ${origCycles} original cycles (no improvement).`;
  }

  return {
    original,
    scheduled,
    originalRuntimeError: originalSim.runtimeError,
    scheduledRuntimeError: scheduledSim.runtimeError,
    speedup,
    cycleReductionPercent,
    improved,
    summaryNote,
  };
}

/**
 * End-to-end Stage 6 orchestrator:
 * 1. Analyzes dependencies & partitions basic blocks.
 * 2. Generates a dependency-preserving static schedule.
 * 3. Executes both original and scheduled programs on the SAME 5-stage pipeline engine.
 * 4. Validates architectural equivalence (rejecting any unsafe schedule).
 * 5. Computes performance metrics, Speedup, and Cycle Reduction (%) from real traces.
 */
export function runSchedulingExperiment(
  source: string,
  config: PipelineConfig = {}
): SchedulingExperimentReport {
  const schedule = scheduleAssemblyProgram(source, {
    basePc: config.basePc,
    forwardingEnabled: config.forwardingEnabled ?? false,
  });

  if (!schedule.ok) {
    const emptySim = simulateAssembly(source, config);
    const emptyPerf = compareSchedulingPerformance(source, source, emptySim, emptySim);
    return {
      ok: false,
      errors: schedule.errors,
      configUsed: config,
      schedule,
      effectiveScheduledAssembly: source,
      rejectedForIncorrectness: false,
      correctness: {
        valid: false,
        registersMatch: false,
        memoryMatch: false,
        statusMatch: false,
        mismatchDetails: ['Assembly parse errors prevented scheduling.'],
      },
      performance: emptyPerf,
      originalSimulation: emptySim,
      scheduledSimulation: emptySim,
    };
  }

  const originalSimulation = simulateAssembly(schedule.originalAssembly, config);
  const candidateSimulation = simulateAssembly(schedule.scheduledAssembly, config);
  const correctness = validateArchitecturalEquivalence(originalSimulation, candidateSimulation);

  if (!correctness.valid) {
    const fallbackPerf = compareSchedulingPerformance(
      schedule.originalAssembly,
      schedule.originalAssembly,
      originalSimulation,
      originalSimulation
    );
    return {
      ok: true,
      errors: [],
      configUsed: config,
      schedule,
      effectiveScheduledAssembly: schedule.originalAssembly,
      rejectedForIncorrectness: true,
      rejectionReason: `Scheduled sequence was rejected because architectural state differed: ${correctness.mismatchDetails.join('; ')}`,
      correctness,
      performance: fallbackPerf,
      originalSimulation,
      scheduledSimulation: originalSimulation,
    };
  }

  const performance = compareSchedulingPerformance(
    schedule.originalAssembly,
    schedule.scheduledAssembly,
    originalSimulation,
    candidateSimulation
  );

  return {
    ok: true,
    errors: [],
    configUsed: config,
    schedule,
    effectiveScheduledAssembly: schedule.scheduledAssembly,
    rejectedForIncorrectness: false,
    correctness,
    performance,
    originalSimulation,
    scheduledSimulation: candidateSimulation,
  };
}
