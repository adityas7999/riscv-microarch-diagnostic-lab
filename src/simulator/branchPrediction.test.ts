import assert from 'node:assert/strict';
import {
  BranchPredictionStrategy,
  BranchPredictorInitialState,
  buildScenarioFromSimulation,
  SimulationResult,
  simulateAssembly,
} from './index';
import { computePipelineMetrics, formatMetricValue } from '../utils/metrics';

function verifyMetricsParity(code: string, res: SimulationResult, label: string): void {
  const sc = buildScenarioFromSimulation(code, res);
  const m = computePipelineMetrics(sc, res.counters.cycles);
  assert.equal(m.totalSimulatedCycles, res.counters.cycles, `${label}: cycles`);
  assert.equal(m.instructionsRetired, res.counters.instructionsRetired, `${label}: retired`);
  assert.equal(m.stallCycles, res.counters.stalls, `${label}: stalls`);
  assert.equal(m.flushedSlots, res.counters.flushes, `${label}: flushes`);
  assert.equal(m.forwardingOps, res.counters.forwardingOps, `${label}: fwdOps`);
  assert.equal(m.totalBranches, res.counters.totalBranches, `${label}: totalBranches`);
  assert.equal(m.correctPredictions, res.counters.correctPredictions, `${label}: correctPredictions`);
  assert.equal(m.mispredictions, res.counters.mispredictions, `${label}: mispredictions`);
  assert.equal(m.branchPenaltyCycles, res.counters.branchPenaltyCycles, `${label}: branchPenaltyCycles`);

  if (res.counters.totalBranches === 0) {
    assert.equal(m.branchAccuracyPercent, null, `${label}: zero branches accuracy must be null`);
    assert.equal(formatMetricValue(m.branchAccuracyPercent), 'N/A');
  } else {
    const expectedAcc = (res.counters.correctPredictions / res.counters.totalBranches) * 100;
    assert.equal(m.branchAccuracyPercent, expectedAcc, `${label}: accuracy formula mismatch`);
  }
}

// ============================================================================
// 1. Static Always Not Taken vs Static Always Taken on single taken & not-taken branches
// ============================================================================
{
  const takenBranchCode = `
    BEQ x1, x2, target
    ADDI x3, x0, 1
    ADDI x4, x0, 2
    target:
    ADDI x5, x0, 99
  `;

  const ant = simulateAssembly(takenBranchCode, {
    initialRegisters: { x1: 5, x2: 5 },
    branchPredictionStrategy: 'always-not-taken',
  });
  assert.equal(ant.ok, true);
  assert.equal(ant.finalRegisters.x3, 0);
  assert.equal(ant.finalRegisters.x4, 0);
  assert.equal(ant.finalRegisters.x5, 99);
  assert.equal(ant.counters.totalBranches, 1);
  assert.equal(ant.counters.correctPredictions, 0);
  assert.equal(ant.counters.mispredictions, 1);
  assert.equal(ant.counters.flushes, 2);
  assert.equal(ant.counters.branchPenaltyCycles, 2);
  assert.equal(ant.counters.cycles, 8);
  verifyMetricsParity(takenBranchCode, ant, 'ANT taken');

  const at = simulateAssembly(takenBranchCode, {
    initialRegisters: { x1: 5, x2: 5 },
    branchPredictionStrategy: 'always-taken',
  });
  assert.equal(at.ok, true);
  assert.equal(at.finalRegisters.x3, 0);
  assert.equal(at.finalRegisters.x4, 0);
  assert.equal(at.finalRegisters.x5, 99);
  assert.equal(at.counters.totalBranches, 1);
  assert.equal(at.counters.correctPredictions, 1);
  assert.equal(at.counters.mispredictions, 0);
  assert.equal(at.counters.flushes, 0);
  assert.equal(at.counters.branchPenaltyCycles, 0);
  assert.equal(at.counters.cycles, 6, 'Predicted taken branch fetches target immediately with 0 penalty');
  verifyMetricsParity(takenBranchCode, at, 'AT taken');

  // Not-taken branch: Always Taken mispredicts and redirects back to fall-through
  const notTakenCode = `
    BEQ x1, x2, target
    ADDI x3, x0, 11
    ADDI x4, x0, 22
    target:
    ADD x5, x3, x4
  `;
  const atMiss = simulateAssembly(notTakenCode, {
    initialRegisters: { x1: 5, x2: 6 },
    branchPredictionStrategy: 'always-taken',
    forwardingEnabled: true,
  });
  assert.equal(atMiss.ok, true);
  assert.equal(atMiss.finalRegisters.x3, 11);
  assert.equal(atMiss.finalRegisters.x4, 22);
  assert.equal(atMiss.finalRegisters.x5, 33);
  assert.equal(atMiss.counters.totalBranches, 1);
  assert.equal(atMiss.counters.correctPredictions, 0);
  assert.equal(atMiss.counters.mispredictions, 1);
  assert.equal(atMiss.counters.branchPenaltyCycles, 2);
  verifyMetricsParity(notTakenCode, atMiss, 'AT not-taken miss');
}

// ============================================================================
// 2. Dynamic 1-bit & 2-bit Saturating Counter State Transitions + PC Indexing
// ============================================================================
{
  // A branch taken 3 times then not taken once: BNE x1, x0, loop (x1 starts at 4)
  const loop4 = `
    ADDI x1, x0, 4
    loop:
    ADDI x1, x1, -1
    BNE  x1, x0, loop
    ADDI x2, x0, 77
  `;

  // 2-bit starting at STRONGLY_NOT_TAKEN:
  // iter 1 (actual T): SNT -> WNT (miss)
  // iter 2 (actual T): WNT -> WT  (miss)
  // iter 3 (actual T): WT  -> ST  (hit)
  // iter 4 (actual NT): ST -> WT  (miss)
  const twoBitSnt = simulateAssembly(loop4, {
    forwardingEnabled: true,
    branchPredictionStrategy: '2-bit',
    branchPredictorInitialState: 'STRONGLY_NOT_TAKEN',
  });
  assert.equal(twoBitSnt.finalRegisters.x1, 0);
  assert.equal(twoBitSnt.finalRegisters.x2, 77);
  assert.equal(twoBitSnt.counters.totalBranches, 4);
  assert.equal(twoBitSnt.counters.correctPredictions, 1);
  assert.equal(twoBitSnt.counters.mispredictions, 3);
  assert.equal(twoBitSnt.finalPredictorTable.length, 1);
  assert.equal(twoBitSnt.finalPredictorTable[0].state, 'WEAKLY_TAKEN');
  verifyMetricsParity(loop4, twoBitSnt, '2-bit SNT');

  // 2-bit starting at STRONGLY_TAKEN:
  // iter 1 (T): ST -> ST (hit)
  // iter 2 (T): ST -> ST (hit)
  // iter 3 (T): ST -> ST (hit)
  // iter 4 (NT): ST -> WT (miss)
  const twoBitSt = simulateAssembly(loop4, {
    forwardingEnabled: true,
    branchPredictionStrategy: '2-bit',
    branchPredictorInitialState: 'STRONGLY_TAKEN',
  });
  assert.equal(twoBitSt.finalRegisters.x2, 77);
  assert.equal(twoBitSt.counters.totalBranches, 4);
  assert.equal(twoBitSt.counters.correctPredictions, 3);
  assert.equal(twoBitSt.counters.mispredictions, 1);
  assert.equal(twoBitSt.finalPredictorTable[0].state, 'WEAKLY_TAKEN');
  verifyMetricsParity(loop4, twoBitSt, '2-bit ST');

  // 1-bit starting at TAKEN:
  // iter 1 (T): T -> T (hit)
  // iter 2 (T): T -> T (hit)
  // iter 3 (T): T -> T (hit)
  // iter 4 (NT): T -> NT (miss)
  const oneBitT = simulateAssembly(loop4, {
    forwardingEnabled: true,
    branchPredictionStrategy: '1-bit',
    branchPredictorInitialState: 'TAKEN',
  });
  assert.equal(oneBitT.finalRegisters.x2, 77);
  assert.equal(oneBitT.counters.totalBranches, 4);
  assert.equal(oneBitT.counters.correctPredictions, 3);
  assert.equal(oneBitT.counters.mispredictions, 1);
  assert.equal(oneBitT.finalPredictorTable[0].state, 'NOT_TAKEN');
  verifyMetricsParity(loop4, oneBitT, '1-bit TAKEN');
}

// ============================================================================
// 3. Squashed Speculative Branch Must NOT Be Counted + Stalled Branch Counted Once
// ============================================================================
{
  const squashedBranchCode = `
    BEQ x1, x2, target
    BEQ x3, x4, wrong_target
    ADDI x5, x0, 1
    wrong_target:
    ADDI x6, x0, 2
    target:
    ADDI x7, x0, 42
  `;
  const res = simulateAssembly(squashedBranchCode, {
    initialRegisters: { x1: 5, x2: 5, x3: 1, x4: 1 },
    branchPredictionStrategy: 'always-not-taken',
  });
  assert.equal(res.ok, true);
  assert.equal(res.finalRegisters.x5, 0);
  assert.equal(res.finalRegisters.x6, 0);
  assert.equal(res.finalRegisters.x7, 42);
  assert.equal(res.counters.totalBranches, 1, 'Speculative squashed branch must not be counted');
  assert.equal(res.counters.mispredictions, 1);
  verifyMetricsParity(squashedBranchCode, res, 'Squashed speculative branch');

  // Branch stalled in ID due to RAW hazard (forwarding disabled) must still be counted once
  const stalledBranchCode = `
    ADDI x1, x0, 5
    BEQ  x1, x2, skip
    ADDI x3, x0, 10
    skip:
    ADDI x4, x0, 20
  `;
  const stalledBranchRes = simulateAssembly(stalledBranchCode, {
    initialRegisters: { x2: 5 },
    forwardingEnabled: false,
    branchPredictionStrategy: 'always-taken',
  });
  assert.equal(stalledBranchRes.finalRegisters.x3, 0);
  assert.equal(stalledBranchRes.finalRegisters.x4, 20);
  assert.equal(stalledBranchRes.counters.stalls, 2);
  assert.equal(stalledBranchRes.counters.totalBranches, 1);
  assert.equal(stalledBranchRes.counters.correctPredictions, 1);
  assert.equal(stalledBranchRes.counters.flushes, 0);
  verifyMetricsParity(stalledBranchCode, stalledBranchRes, 'Stalled branch');
}

// ============================================================================
// 4. Zero-branch program safety check
// ============================================================================
{
  const noBranchCode = `
    ADDI x1, x0, 10
    ADDI x2, x0, 20
    ADD  x3, x1, x2
  `;
  const res = simulateAssembly(noBranchCode, {
    forwardingEnabled: true,
    branchPredictionStrategy: '2-bit',
  });
  assert.equal(res.counters.totalBranches, 0);
  assert.equal(res.counters.correctPredictions, 0);
  assert.equal(res.counters.mispredictions, 0);
  assert.equal(res.counters.branchPenaltyCycles, 0);
  assert.equal(res.finalPredictorTable.length, 0);
  verifyMetricsParity(noBranchCode, res, 'Zero branches');
}

// ============================================================================
// 5. Nested-Loop Experiment Across All 4 Strategies (Same Program & Input)
// ============================================================================
{
  const nestedLoopCode = `
    ADDI x1, x0, 3
    ADDI x3, x0, 0
    outer:
    ADDI x2, x0, 3
    inner:
    ADDI x3, x3, 1
    ADDI x2, x2, -1
    BNE  x2, x0, inner
    ADDI x1, x1, -1
    BNE  x1, x0, outer
  `;

  const configs: Array<{
    strategy: BranchPredictionStrategy;
    init?: BranchPredictorInitialState;
    expectedHits: number;
    expectedMisses: number;
  }> = [
    { strategy: 'always-not-taken', expectedHits: 4, expectedMisses: 8 },
    { strategy: 'always-taken', expectedHits: 8, expectedMisses: 4 },
    { strategy: '1-bit', init: 'NOT_TAKEN', expectedHits: 4, expectedMisses: 8 },
    { strategy: '2-bit', init: 'WEAKLY_NOT_TAKEN', expectedHits: 6, expectedMisses: 6 },
    { strategy: '2-bit', init: 'WEAKLY_TAKEN', expectedHits: 8, expectedMisses: 4 },
  ];

  for (const cfg of configs) {
    const res = simulateAssembly(nestedLoopCode, {
      forwardingEnabled: true,
      branchPredictionStrategy: cfg.strategy,
      branchPredictorInitialState: cfg.init,
    });
    assert.equal(res.ok, true);
    assert.equal(res.status, 'halted');
    assert.equal(res.finalRegisters.x3, 9, `${cfg.strategy}: 3x3 loop sum must equal 9`);
    assert.equal(res.finalRegisters.x1, 0);
    assert.equal(res.finalRegisters.x2, 0);
    assert.equal(res.counters.instructionsRetired, 38);
    assert.equal(res.counters.totalBranches, 12);
    assert.equal(res.counters.correctPredictions, cfg.expectedHits, `${cfg.strategy} hits`);
    assert.equal(res.counters.mispredictions, cfg.expectedMisses, `${cfg.strategy} misses`);
    assert.equal(res.counters.branchPenaltyCycles, cfg.expectedMisses * 2);
    assert.equal(res.finalPredictorTable.length, 2, 'Two distinct branch PCs (inner + outer)');
    verifyMetricsParity(nestedLoopCode, res, `NestedLoop ${cfg.strategy} (${cfg.init ?? 'static'})`);
  }
}

console.log('ALL PROMPT 5 BRANCH PREDICTION TESTS PASSED');
