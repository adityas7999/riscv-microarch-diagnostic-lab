import { runSchedulingExperiment, validateArchitecturalEquivalence } from '../scheduling';
import {
  DEFAULT_BASE_PC,
  normalizeInitialStateForStrategy,
  simulateAssembly,
  buildScenarioFromSimulation,
} from '../simulator';
import { PipelineConfig, SimulationResult } from '../simulator/types';
import { computePipelineMetrics } from '../utils/metrics';
import {
  ExperimentCategoryId,
  ExperimentComparison,
  ExperimentControlOptions,
  ExperimentReport,
  ExperimentRunMeasurement,
} from './types';
import {
  EXPERIMENT_WORKLOAD_PRESETS,
  WORKLOAD_CHARACTERIZATION_SUITE,
} from './workloads';

const DEFAULT_MAX_CYCLES = 256;

const COMMON_LIMITATIONS = [
  'Models a single-issue, in-order 5-stage RV32I pipeline subset (ADD, SUB, ADDI, AND, OR, XOR, LW, SW, BEQ, BNE).',
  'Assumes ideal 1-cycle instruction and data memory access (no L1/L2 cache misses or DRAM latency).',
  'Conditional branches resolve in the EX stage with a 2-cycle misprediction penalty.',
];

function executeSingleRun(
  runId: string,
  label: string,
  isBaseline: boolean,
  assembly: string,
  config: PipelineConfig
): { measurement: ExperimentRunMeasurement; sim: SimulationResult } {
  // simulateAssembly creates a fresh PipelineEngine, RegisterFile, DataMemory, and BranchPredictor per call.
  const sim = simulateAssembly(assembly, config);
  const scenario = buildScenarioFromSimulation(assembly, sim);
  const metrics = computePipelineMetrics(scenario, scenario.pipelineTrace.length);

  return {
    measurement: {
      runId,
      label,
      isBaseline,
      assembly,
      config,
      status: sim.status,
      runtimeError: sim.runtimeError,
      metrics,
      finalRegisters: sim.finalRegisters,
      finalMemory: sim.finalMemory,
    },
    sim,
  };
}

function computeComparison(
  baseline: { measurement: ExperimentRunMeasurement; sim: SimulationResult },
  variant: { measurement: ExperimentRunMeasurement; sim: SimulationResult },
  equivalenceRequired: boolean
): ExperimentComparison {
  const baseCycles = baseline.measurement.metrics.totalSimulatedCycles;
  const modCycles = variant.measurement.metrics.totalSimulatedCycles;

  const baseCpi = baseline.measurement.metrics.cpi;
  const modCpi = variant.measurement.metrics.cpi;

  const speedup = baseCycles > 0 && modCycles > 0 ? baseCycles / modCycles : null;
  const cycleReductionPercent =
    baseCycles > 0 ? ((baseCycles - modCycles) / baseCycles) * 100 : null;
  const cpiImprovementPercent =
    baseCpi !== null && baseCpi > 0 && modCpi !== null
      ? ((baseCpi - modCpi) / baseCpi) * 100
      : null;

  const equivalence = equivalenceRequired
    ? validateArchitecturalEquivalence(baseline.sim, variant.sim)
    : null;

  return {
    runId: variant.measurement.runId,
    label: variant.measurement.label,
    speedup,
    cycleReductionPercent,
    cpiImprovementPercent,
    equivalenceRequired,
    equivalence,
  };
}

function buildDynamicInterpretation(
  category: ExperimentCategoryId,
  baseline: ExperimentRunMeasurement,
  variants: ExperimentRunMeasurement[],
  comparisons: ExperimentComparison[]
): string[] {
  const lines: string[] = [];

  if (category === 'data-hazard-forwarding' && variants[0] && comparisons[0]) {
    const mod = variants[0];
    const cmp = comparisons[0];
    const stallDelta = baseline.metrics.stallCycles - mod.metrics.stallCycles;
    if (cmp.speedup !== null && cmp.cycleReductionPercent !== null) {
      if (mod.metrics.totalSimulatedCycles < baseline.metrics.totalSimulatedCycles) {
        lines.push(
          `Enabling forwarding reduced execution from ${baseline.metrics.totalSimulatedCycles} to ${mod.metrics.totalSimulatedCycles} cycles (${cmp.speedup.toFixed(2)}x speedup, ${cmp.cycleReductionPercent.toFixed(1)}% cycle reduction) and eliminated ${stallDelta} RAW stall cycle(s) using ${mod.metrics.forwardingOps} forwarding operation(s).`
        );
      } else {
        lines.push(
          `Enabling forwarding resulted in ${mod.metrics.totalSimulatedCycles} cycles vs ${baseline.metrics.totalSimulatedCycles} baseline cycles (no cycle reduction measured for this program).`
        );
      }
    }
    if (mod.metrics.stallCycles > 0) {
      lines.push(
        `${mod.metrics.stallCycles} stall cycle(s) remained even with forwarding enabled (for example, mandatory 1-cycle load-use interlocks where memory data is not ready until MEM/WB).`
      );
    }
    if (cmp.equivalence) {
      lines.push(
        cmp.equivalence.valid
          ? 'Architectural equivalence verified: final register and memory states are identical between Forwarding Disabled and Forwarding Enabled.'
          : `Architectural mismatch detected: ${cmp.equivalence.mismatchDetails.join('; ')}`
      );
    }
  } else if (category === 'branch-prediction') {
    if (baseline.metrics.totalBranches === 0) {
      lines.push(
        'The selected program contains 0 resolved branch instructions; all branch prediction strategies produced identical cycle counts.'
      );
    } else {
      const allRuns = [baseline, ...variants];
      const best = allRuns.reduce((prev, curr) =>
        curr.metrics.totalSimulatedCycles < prev.metrics.totalSimulatedCycles ? curr : prev
      );
      lines.push(
        `Baseline (${baseline.label}) achieved ${baseline.metrics.branchAccuracyPercent?.toFixed(1) ?? 'N/A'}% accuracy (${baseline.metrics.correctPredictions}/${baseline.metrics.totalBranches} correct, ${baseline.metrics.branchPenaltyCycles} penalty cycles, ${baseline.metrics.totalSimulatedCycles} total cycles).`
      );
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        const c = comparisons[i];
        lines.push(
          `${v.label}: ${v.metrics.branchAccuracyPercent?.toFixed(1) ?? 'N/A'}% accuracy (${v.metrics.correctPredictions}/${v.metrics.totalBranches} correct, ${v.metrics.mispredictions} mispredictions, ${v.metrics.branchPenaltyCycles} penalty cycles, ${v.metrics.totalSimulatedCycles} total cycles, ${c.speedup !== null ? `${c.speedup.toFixed(2)}x` : 'N/A'} vs baseline).`
        );
      }
      lines.push(
        `Lowest total cycle count on this workload was achieved by ${best.label} (${best.metrics.totalSimulatedCycles} cycles).`
      );
    }
  } else if (category === 'instruction-scheduling' && variants[0] && comparisons[0]) {
    const mod = variants[0];
    const cmp = comparisons[0];
    if (mod.metrics.totalSimulatedCycles < baseline.metrics.totalSimulatedCycles) {
      lines.push(
        `Static list scheduling reduced execution from ${baseline.metrics.totalSimulatedCycles} to ${mod.metrics.totalSimulatedCycles} cycles (${cmp.speedup?.toFixed(2)}x speedup, ${cmp.cycleReductionPercent?.toFixed(1)}% cycle reduction) and lowered RAW stalls from ${baseline.metrics.stallCycles} to ${mod.metrics.stallCycles}.`
      );
    } else {
      lines.push(
        `Static scheduling measured ${mod.metrics.totalSimulatedCycles} cycles vs ${baseline.metrics.totalSimulatedCycles} original cycles (no cycle reduction measured under the current dependencies and forwarding mode).`
      );
    }
    if (cmp.equivalence) {
      lines.push(
        cmp.equivalence.valid
          ? 'Architectural equivalence verified: scheduled sequence produced identical registers, memory, and termination status.'
          : `Schedule rejected due to architectural mismatch: ${cmp.equivalence.mismatchDetails.join('; ')}`
      );
    }
  } else if (category === 'workload-characterization') {
    const allRuns = [baseline, ...variants];
    const highestIpc = allRuns.reduce((prev, curr) =>
      (curr.metrics.ipc ?? -1) > (prev.metrics.ipc ?? -1) ? curr : prev
    );
    const highestStalls = allRuns.reduce((prev, curr) =>
      curr.metrics.stallCycles + curr.metrics.branchPenaltyCycles >
      prev.metrics.stallCycles + prev.metrics.branchPenaltyCycles
        ? curr
        : prev
    );
    lines.push(
      `Under identical hardware settings, ${highestIpc.label} achieved the highest throughput (IPC = ${highestIpc.metrics.ipc?.toFixed(2) ?? 'N/A'}, CPI = ${highestIpc.metrics.cpi?.toFixed(2) ?? 'N/A'}).`
    );
    lines.push(
      `${highestStalls.label} incurred the highest combined hazard overhead (${highestStalls.metrics.stallCycles} RAW stall cycles + ${highestStalls.metrics.branchPenaltyCycles} branch penalty cycles).`
    );
  }

  return lines;
}

/**
 * Executes a controlled ACA Performance Experiment using the existing 5-stage pipeline engine.
 */
export function runControlledExperiment(
  category: ExperimentCategoryId,
  options: ExperimentControlOptions
): ExperimentReport {
  const presetsForCat = EXPERIMENT_WORKLOAD_PRESETS.filter((p) => p.category === category);
  const selectedPreset =
    presetsForCat.find((p) => p.id === options.workloadPresetId) ?? presetsForCat[0];

  const basePc = DEFAULT_BASE_PC;
  const maxCycles = DEFAULT_MAX_CYCLES;
  const initialRegisters: Record<string, number> = {
    ...(selectedPreset?.initialRegisters ?? {}),
  };
  const initialMemory: Record<number, number> = {
    ...(selectedPreset?.initialMemory ?? {}),
  };

  const activeAssembly = options.customCode ?? selectedPreset?.code ?? '';

  if (category === 'data-hazard-forwarding') {
    const sharedBranch = options.branchPredictionStrategy;
    const sharedInitState = normalizeInitialStateForStrategy(
      sharedBranch,
      options.branchPredictorInitialState
    );

    const baseCfg: PipelineConfig = {
      basePc,
      maxCycles,
      forwardingEnabled: false,
      branchPredictionStrategy: sharedBranch,
      branchPredictorInitialState: sharedInitState,
      initialRegisters,
      initialMemory,
    };
    const modCfg: PipelineConfig = {
      ...baseCfg,
      forwardingEnabled: true,
    };

    const baselineRes = executeSingleRun(
      'fwd-disabled',
      'Forwarding Disabled (Baseline)',
      true,
      activeAssembly,
      baseCfg
    );
    const enabledRes = executeSingleRun(
      'fwd-enabled',
      'Forwarding Enabled',
      false,
      activeAssembly,
      modCfg
    );

    const comparisons = [computeComparison(baselineRes, enabledRes, true)];
    const interpretation = buildDynamicInterpretation(
      category,
      baselineRes.measurement,
      [enabledRes.measurement],
      comparisons
    );

    return {
      experimentId: `exp-${category}`,
      category,
      experimentName: 'A. Data Hazard & Forwarding Controlled Experiment',
      objective:
        selectedPreset?.objective ??
        'Compare pipeline execution with Forwarding Disabled vs. Forwarding Enabled on the same program.',
      architecturalConcept:
        selectedPreset?.architecturalConcept ??
        'RAW Hazards, EX/MEM & MEM/WB Forwarding, and Load-Use Stalls',
      workloadName: options.customCode ? 'Custom Workload' : selectedPreset?.name ?? 'Workload',
      assemblyCode: activeAssembly,
      equivalenceRequired: true,
      sharedInitialConditions: {
        basePc,
        maxCycles,
        initialRegisters,
        initialMemory,
        controlledConstants: {
          BranchPredictionStrategy: sharedBranch,
          BranchPredictorInitialState: sharedInitState,
          SameAssemblyProgram: true,
        },
      },
      baseline: baselineRes.measurement,
      variants: [enabledRes.measurement],
      comparisons,
      interpretation,
      limitations: COMMON_LIMITATIONS,
      reproducibility: {
        engine: 'RV32I 5-Stage In-Order PipelineEngine',
        timestampIso: new Date().toISOString(),
        forwardingEnabled: false,
        branchPredictionStrategy: sharedBranch,
        branchPredictorInitialState: sharedInitState,
      },
    };
  }

  if (category === 'branch-prediction') {
    const sharedFwd = options.forwardingEnabled;
    const initOneBit = normalizeInitialStateForStrategy(
      '1-bit',
      options.branchPredictorInitialState
    );
    const initTwoBit = normalizeInitialStateForStrategy(
      '2-bit',
      options.branchPredictorInitialState
    );

    const makeCfg = (
      strategy: PipelineConfig['branchPredictionStrategy'],
      init?: PipelineConfig['branchPredictorInitialState']
    ): PipelineConfig => ({
      basePc,
      maxCycles,
      forwardingEnabled: sharedFwd,
      branchPredictionStrategy: strategy,
      branchPredictorInitialState: init,
      initialRegisters,
      initialMemory,
    });

    const ant = executeSingleRun(
      'bp-ant',
      'Always Not Taken (Baseline)',
      true,
      activeAssembly,
      makeCfg('always-not-taken')
    );
    const at = executeSingleRun(
      'bp-at',
      'Always Taken',
      false,
      activeAssembly,
      makeCfg('always-taken')
    );
    const oneBit = executeSingleRun(
      'bp-1bit',
      `1-Bit Predictor (${initOneBit})`,
      false,
      activeAssembly,
      makeCfg('1-bit', initOneBit)
    );
    const twoBit = executeSingleRun(
      'bp-2bit',
      `2-Bit Predictor (${initTwoBit})`,
      false,
      activeAssembly,
      makeCfg('2-bit', initTwoBit)
    );

    const variantRuns = [at, oneBit, twoBit];
    const comparisons = variantRuns.map((v) => computeComparison(ant, v, true));
    const interpretation = buildDynamicInterpretation(
      category,
      ant.measurement,
      variantRuns.map((v) => v.measurement),
      comparisons
    );

    return {
      experimentId: `exp-${category}`,
      category,
      experimentName: 'B. Branch Prediction Controlled Experiment',
      objective:
        selectedPreset?.objective ??
        'Compare Static Always Not Taken, Static Always Taken, 1-Bit, and 2-Bit Predictors on the same program.',
      architecturalConcept:
        selectedPreset?.architecturalConcept ??
        'Control Hazards, Speculative Fetching, Predictor State Machines, and Misprediction Flushes',
      workloadName: options.customCode ? 'Custom Workload' : selectedPreset?.name ?? 'Workload',
      assemblyCode: activeAssembly,
      equivalenceRequired: true,
      sharedInitialConditions: {
        basePc,
        maxCycles,
        initialRegisters,
        initialMemory,
        controlledConstants: {
          ForwardingEnabled: sharedFwd,
          InitialOneBitState: initOneBit,
          InitialTwoBitState: initTwoBit,
          SameAssemblyProgram: true,
        },
      },
      baseline: ant.measurement,
      variants: variantRuns.map((v) => v.measurement),
      comparisons,
      interpretation,
      limitations: [
        ...COMMON_LIMITATIONS,
        'Branch targets are indexed directly by branch instruction PC without aliasing conflicts.',
      ],
      reproducibility: {
        engine: 'RV32I 5-Stage In-Order PipelineEngine',
        timestampIso: new Date().toISOString(),
        forwardingEnabled: sharedFwd,
        branchPredictionStrategy: 'always-not-taken',
        branchPredictorInitialState: initTwoBit,
      },
    };
  }

  if (category === 'instruction-scheduling') {
    const sharedFwd = options.forwardingEnabled;
    const sharedBranch = options.branchPredictionStrategy;
    const sharedInitState = normalizeInitialStateForStrategy(
      sharedBranch,
      options.branchPredictorInitialState
    );

    const sharedCfg: PipelineConfig = {
      basePc,
      maxCycles,
      forwardingEnabled: sharedFwd,
      branchPredictionStrategy: sharedBranch,
      branchPredictorInitialState: sharedInitState,
      initialRegisters,
      initialMemory,
    };

    const schedExp = runSchedulingExperiment(activeAssembly, sharedCfg);
    const origCode = schedExp.schedule.ok ? schedExp.schedule.originalAssembly : activeAssembly;
    const schedCode = schedExp.effectiveScheduledAssembly;

    const origRun = executeSingleRun(
      'sched-original',
      'Original Sequence (Baseline)',
      true,
      origCode,
      sharedCfg
    );
    const schedRun = executeSingleRun(
      'sched-scheduled',
      schedExp.rejectedForIncorrectness
        ? 'Statically Scheduled (Rejected -> Reverted)'
        : 'Statically Scheduled',
      false,
      schedCode,
      sharedCfg
    );

    const comparisons = [computeComparison(origRun, schedRun, true)];
    const interpretation = buildDynamicInterpretation(
      category,
      origRun.measurement,
      [schedRun.measurement],
      comparisons
    );

    return {
      experimentId: `exp-${category}`,
      category,
      experimentName: 'C. Static Instruction Scheduling Controlled Experiment',
      objective:
        selectedPreset?.objective ??
        'Compare original instruction order against dependency-preserving static list scheduling.',
      architecturalConcept:
        selectedPreset?.architecturalConcept ??
        'Instruction-Level Parallelism (ILP), Intra-Block DAG Scheduling, and Latency Hiding',
      workloadName: options.customCode ? 'Custom Workload' : selectedPreset?.name ?? 'Workload',
      assemblyCode: origCode,
      equivalenceRequired: true,
      sharedInitialConditions: {
        basePc,
        maxCycles,
        initialRegisters,
        initialMemory,
        controlledConstants: {
          ForwardingEnabled: sharedFwd,
          BranchPredictionStrategy: sharedBranch,
          BranchPredictorInitialState: sharedInitState,
          SameInitialArchitecturalState: true,
        },
      },
      baseline: origRun.measurement,
      variants: [schedRun.measurement],
      comparisons,
      interpretation,
      limitations: [
        ...COMMON_LIMITATIONS,
        'Static scheduling operates intra-block only (does not move instructions across labels or branches).',
      ],
      reproducibility: {
        engine: 'RV32I 5-Stage In-Order PipelineEngine + Intra-Block ListScheduler',
        timestampIso: new Date().toISOString(),
        forwardingEnabled: sharedFwd,
        branchPredictionStrategy: sharedBranch,
        branchPredictorInitialState: sharedInitState,
      },
    };
  }

  // Category D: Workload Characterization
  const sharedFwd = options.forwardingEnabled;
  const sharedBranch = options.branchPredictionStrategy;
  const sharedInitState = normalizeInitialStateForStrategy(
    sharedBranch,
    options.branchPredictorInitialState
  );

  const sharedCfg: PipelineConfig = {
    basePc,
    maxCycles,
    forwardingEnabled: sharedFwd,
    branchPredictionStrategy: sharedBranch,
    branchPredictorInitialState: sharedInitState,
    initialRegisters: {},
    initialMemory: {},
  };

  const runs = WORKLOAD_CHARACTERIZATION_SUITE.map((w, idx) =>
    executeSingleRun(w.id, w.label, idx === 0, w.code, sharedCfg)
  );
  const baselineRun = runs[0];
  const variantRuns = runs.slice(1);
  const comparisons = variantRuns.map((v) => computeComparison(baselineRun, v, false));
  const interpretation = buildDynamicInterpretation(
    category,
    baselineRun.measurement,
    variantRuns.map((v) => v.measurement),
    comparisons
  );

  return {
    experimentId: `exp-${category}`,
    category,
    experimentName: 'D. Workload Characterization Experiment',
    objective:
      'Characterize CPI, IPC, RAW stalls, forwarding traffic, and branch control penalties across five distinct RV32I workload classes under identical hardware settings.',
    architecturalConcept:
      'Workload Bottleneck Analysis (ILP vs. Data Dependencies vs. Load-Use vs. Control Flow)',
    workloadName: '5-Class RV32I Benchmark Suite',
    assemblyCode: WORKLOAD_CHARACTERIZATION_SUITE.map(
      (w) => `// ${w.label}\n${w.code}`
    ).join('\n\n'),
    equivalenceRequired: false,
    sharedInitialConditions: {
      basePc,
      maxCycles,
      initialRegisters: {},
      initialMemory: {},
      controlledConstants: {
        ForwardingEnabled: sharedFwd,
        BranchPredictionStrategy: sharedBranch,
        BranchPredictorInitialState: sharedInitState,
        IdenticalPipelineHardware: true,
      },
    },
    baseline: baselineRun.measurement,
    variants: variantRuns.map((v) => v.measurement),
    comparisons,
    interpretation,
    limitations: [
      ...COMMON_LIMITATIONS,
      'Workloads differ in instruction count and semantics; architectural equivalence across distinct workloads is not applicable.',
    ],
    reproducibility: {
      engine: 'RV32I 5-Stage In-Order PipelineEngine',
      timestampIso: new Date().toISOString(),
      forwardingEnabled: sharedFwd,
      branchPredictionStrategy: sharedBranch,
      branchPredictorInitialState: sharedInitState,
    },
  };
}
