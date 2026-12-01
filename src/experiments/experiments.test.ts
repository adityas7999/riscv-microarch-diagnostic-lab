import assert from 'node:assert/strict';
import {
  buildScenarioFromSimulation,
  simulateAssembly,
} from '../simulator';
import { computePipelineMetrics, formatMetricValue } from '../utils/metrics';
import {
  EXPERIMENT_WORKLOAD_PRESETS,
  exportReportToCsv,
  exportReportToJson,
  runControlledExperiment,
} from './index';

// ============================================================================
// 1. Category A: Data Hazard & Forwarding Controlled Experiment
// ============================================================================
{
  const report = runControlledExperiment('data-hazard-forwarding', {
    forwardingEnabled: false,
    branchPredictionStrategy: 'always-not-taken',
    branchPredictorInitialState: 'WEAKLY_NOT_TAKEN',
    workloadPresetId: 'fwd-raw-and-load-use',
  });

  assert.equal(report.baseline.runId, 'fwd-disabled');
  assert.equal(report.variants.length, 1);
  assert.equal(report.variants[0].runId, 'fwd-enabled');

  // Identical workload & initial conditions
  assert.equal(report.baseline.assembly, report.variants[0].assembly);
  assert.equal(report.baseline.config.branchPredictionStrategy, report.variants[0].config.branchPredictionStrategy);
  assert.deepEqual(report.baseline.config.initialRegisters, report.variants[0].config.initialRegisters);

  // Architectural equivalence required & verified
  assert.equal(report.comparisons[0].equivalenceRequired, true);
  assert.equal(report.comparisons[0].equivalence?.valid, true);
  assert.deepEqual(report.variants[0].finalRegisters, report.baseline.finalRegisters);
  assert.deepEqual(report.variants[0].finalMemory, report.baseline.finalMemory);

  // Forwarding reduces cycles & RAW stalls (while preserving mandatory load-use stall = 1)
  assert.ok(report.variants[0].metrics.totalSimulatedCycles < report.baseline.metrics.totalSimulatedCycles);
  assert.ok(report.variants[0].metrics.stallCycles < report.baseline.metrics.stallCycles);
  assert.equal(report.variants[0].metrics.stallCycles, 1, 'Mandatory 1-cycle load-use stall remains');
  assert.ok(report.variants[0].metrics.forwardingOps > 0);
  assert.ok(report.comparisons[0].speedup! > 1);
  assert.ok(report.comparisons[0].cycleReductionPercent! > 0);
}

// ============================================================================
// 2. Category B: Branch Prediction Controlled Experiment (4 strategies)
// ============================================================================
{
  const report = runControlledExperiment('branch-prediction', {
    forwardingEnabled: true,
    branchPredictionStrategy: 'always-not-taken',
    branchPredictorInitialState: 'WEAKLY_NOT_TAKEN',
    workloadPresetId: 'bp-nested-loop',
  });

  assert.equal(report.baseline.runId, 'bp-ant');
  assert.equal(report.variants.length, 3);

  const allRuns = [report.baseline, ...report.variants];
  for (const run of allRuns) {
    assert.equal(run.assembly, report.baseline.assembly, 'All branch runs must use same program');
    assert.equal(run.config.forwardingEnabled, true);
    assert.equal(run.metrics.totalBranches, 12);
    assert.equal(run.finalRegisters.x3, 9);
  }
  for (const cmp of report.comparisons) {
    assert.equal(cmp.equivalenceRequired, true);
    assert.equal(cmp.equivalence?.valid, true);
  }

  // Verify 2-bit (WNT: 50.0% = 6/12) outperforms 1-bit (NT: 33.3% = 4/12)
  const oneBit = report.variants.find((v) => v.runId === 'bp-1bit')!;
  const twoBit = report.variants.find((v) => v.runId === 'bp-2bit')!;
  assert.ok(twoBit.metrics.branchAccuracyPercent! > oneBit.metrics.branchAccuracyPercent!);
  assert.ok(twoBit.metrics.totalSimulatedCycles < oneBit.metrics.totalSimulatedCycles);
}

// ============================================================================
// 3. Category C: Instruction Scheduling Controlled Experiment
// ============================================================================
{
  const report = runControlledExperiment('instruction-scheduling', {
    forwardingEnabled: true,
    branchPredictionStrategy: 'always-not-taken',
    branchPredictorInitialState: 'WEAKLY_NOT_TAKEN',
    workloadPresetId: 'sched-load-use-ilp',
  });

  assert.equal(report.baseline.runId, 'sched-original');
  assert.equal(report.variants.length, 1);
  assert.equal(report.comparisons[0].equivalenceRequired, true);
  assert.equal(report.comparisons[0].equivalence?.valid, true);
  assert.ok(report.variants[0].metrics.totalSimulatedCycles < report.baseline.metrics.totalSimulatedCycles);
  assert.equal(report.variants[0].metrics.stallCycles, 0);
  assert.ok(report.comparisons[0].speedup! > 1);
  assert.ok(report.comparisons[0].cpiImprovementPercent! > 0);
}

// ============================================================================
// 4. Category D: Workload Characterization (5 distinct workloads)
// ============================================================================
{
  const report = runControlledExperiment('workload-characterization', {
    forwardingEnabled: true,
    branchPredictionStrategy: '2-bit',
    branchPredictorInitialState: 'WEAKLY_NOT_TAKEN',
  });

  const allRuns = [report.baseline, ...report.variants];
  assert.equal(allRuns.length, 5, 'Workload Characterization must execute all 5 workloads');
  assert.equal(report.equivalenceRequired, false);

  for (const run of allRuns) {
    assert.equal(run.status, 'halted');
    assert.equal(run.config.forwardingEnabled, true);
    assert.equal(run.config.branchPredictionStrategy, '2-bit');

    // Trace parity check
    const rawSim = simulateAssembly(run.assembly, run.config);
    const rawMetrics = computePipelineMetrics(
      buildScenarioFromSimulation(run.assembly, rawSim),
      rawSim.cycles.length
    );
    assert.deepEqual(run.metrics, rawMetrics);
  }
}

// ============================================================================
// 5. Reproducibility, Zero-Denominator Safety & CSV / JSON Export Parity
// ============================================================================
{
  // Reproducibility: identical inputs/config produce identical results
  const opts = {
    forwardingEnabled: true,
    branchPredictionStrategy: '2-bit' as const,
    branchPredictorInitialState: 'WEAKLY_NOT_TAKEN' as const,
    workloadPresetId: 'bp-nested-loop',
  };
  const r1 = runControlledExperiment('branch-prediction', opts);
  const r2 = runControlledExperiment('branch-prediction', opts);
  assert.deepEqual(r1.baseline.metrics, r2.baseline.metrics);
  assert.deepEqual(
    r1.variants.map((v) => v.metrics),
    r2.variants.map((v) => v.metrics)
  );

  // Zero-denominator safety (empty custom code)
  const emptyReport = runControlledExperiment('data-hazard-forwarding', {
    forwardingEnabled: false,
    branchPredictionStrategy: 'always-not-taken',
    branchPredictorInitialState: 'WEAKLY_NOT_TAKEN',
    customCode: '# empty workload',
  });
  assert.equal(emptyReport.baseline.metrics.totalSimulatedCycles, 0);
  assert.equal(emptyReport.comparisons[0].speedup, null);
  assert.equal(emptyReport.comparisons[0].cycleReductionPercent, null);
  assert.equal(emptyReport.comparisons[0].cpiImprovementPercent, null);

  // CSV & JSON export parity against displayed report
  const jsonStr = exportReportToJson(r1);
  const parsedJson = JSON.parse(jsonStr);
  assert.equal(parsedJson.experimentName, r1.experimentName);
  assert.equal(parsedJson.baseline.metrics.totalSimulatedCycles, r1.baseline.metrics.totalSimulatedCycles);
  assert.equal(parsedJson.variants.length, r1.variants.length);
  assert.deepEqual(parsedJson.comparisons, r1.comparisons);

  const csvStr = exportReportToCsv(r1);
  const csvLines = csvStr.split('\n');
  const headerLine = csvLines.find((l) => l.startsWith('Run,'))!;
  assert.ok(headerLine, 'CSV must contain data header');
  const dataLines = csvLines.slice(csvLines.indexOf(headerLine) + 1);
  assert.equal(dataLines.length, 4, 'CSV must contain 1 baseline + 3 branch predictor rows');
  assert.ok(
    dataLines[0].includes(String(r1.baseline.metrics.totalSimulatedCycles)) &&
      dataLines[0].includes(formatMetricValue(r1.baseline.metrics.cpi, 2)) &&
      dataLines[0].includes(formatMetricValue(r1.baseline.metrics.ipc, 2))
  );

  // Verify every preset executes cleanly without errors
  for (const preset of EXPERIMENT_WORKLOAD_PRESETS) {
    const r = runControlledExperiment(preset.category, {
      forwardingEnabled: true,
      branchPredictionStrategy: '2-bit',
      branchPredictorInitialState: 'WEAKLY_NOT_TAKEN',
      workloadPresetId: preset.id,
    });
    assert.equal(r.baseline.status, 'halted', `Preset ${preset.id} baseline failed`);
    for (const v of r.variants) {
      assert.equal(v.status, 'halted', `Preset ${preset.id} variant ${v.runId} failed`);
    }
    for (const c of r.comparisons) {
      if (c.equivalenceRequired) {
        assert.equal(c.equivalence?.valid, true, `Preset ${preset.id} equivalence failed`);
      }
    }
  }
}

console.log('ALL STAGE 7 ACA PERFORMANCE EXPERIMENT LAB TESTS PASSED');
