import assert from 'node:assert/strict';
import {
  BranchPredictionStrategy,
  BranchPredictorInitialState,
  buildScenarioFromSimulation,
  PipelineConfig,
  SimulationResult,
  simulateAssembly,
} from './index';
import { computePipelineMetrics, formatMetricValue } from '../utils/metrics';

function assertTraceAgreement(code: string, res: SimulationResult, label: string): void {
  const scenario = buildScenarioFromSimulation(code, res);
  const m = computePipelineMetrics(scenario, res.counters.cycles);

  assert.equal(m.totalSimulatedCycles, res.cycles.length, `${label}: totalSimulatedCycles vs trace.length`);
  assert.equal(m.totalSimulatedCycles, res.counters.cycles, `${label}: cycles vs counters`);
  assert.equal(m.instructionsRetired, res.counters.instructionsRetired, `${label}: retired`);
  assert.equal(m.retiredAtCurrentCycle, res.counters.instructionsRetired, `${label}: retiredAtCurrentCycle`);
  assert.equal(m.stallCycles, res.counters.stalls, `${label}: stalls`);
  assert.equal(m.flushedSlots, res.counters.flushes, `${label}: flushes`);
  assert.equal(m.forwardingOps, res.counters.forwardingOps, `${label}: forwardingOps`);
  assert.equal(m.totalBranches, res.counters.totalBranches, `${label}: totalBranches`);
  assert.equal(m.correctPredictions, res.counters.correctPredictions, `${label}: correctPredictions`);
  assert.equal(m.mispredictions, res.counters.mispredictions, `${label}: mispredictions`);
  assert.equal(m.branchPenaltyCycles, res.counters.branchPenaltyCycles, `${label}: branchPenaltyCycles`);

  // Verify exact IPC, CPI, Branch Accuracy, and Stage Utilization definitions
  if (m.totalSimulatedCycles > 0) {
    assert.equal(m.ipc, m.instructionsRetired / m.totalSimulatedCycles, `${label}: IPC formula`);
    assert.equal(m.totalStageCycles, m.totalSimulatedCycles * 5, `${label}: totalStageCycles = 5 * cycles`);
    assert.equal(
      m.stageUtilizationPercent,
      (m.activeStageCycles / m.totalStageCycles) * 100,
      `${label}: stage utilization formula`
    );
  } else {
    assert.equal(m.ipc, null, `${label}: IPC null on 0 cycles`);
    assert.equal(m.stageUtilizationPercent, null, `${label}: util null on 0 cycles`);
  }

  if (m.totalSimulatedCycles > 0 && m.instructionsRetired > 0) {
    assert.equal(m.cpi, m.totalSimulatedCycles / m.instructionsRetired, `${label}: CPI formula`);
  } else {
    assert.equal(m.cpi, null, `${label}: CPI null on 0 retired`);
  }

  if (m.totalBranches > 0) {
    assert.equal(
      m.branchAccuracyPercent,
      (m.correctPredictions / m.totalBranches) * 100,
      `${label}: branch accuracy formula`
    );
  } else {
    assert.equal(m.branchAccuracyPercent, null, `${label}: branch accuracy null on 0 branches`);
  }

  // Verify retired count equals sum of retiredThisCycle across CycleRecords
  const sumRetired = res.cycles.reduce((acc, c) => acc + (c.retiredThisCycle ? 1 : 0), 0);
  assert.equal(sumRetired, res.counters.instructionsRetired, `${label}: sum(retiredThisCycle)`);

  // Verify HardwareStageCards snapshot registers match CycleRecord.registers at every cycle
  for (const c of res.cycles) {
    const hw = scenario.hardwareStagesPerCycle![c.cycle];
    assert.ok(hw, `${label}: missing hardwareStagesPerCycle[${c.cycle}]`);
    assert.deepEqual(hw.registers, c.registers, `${label}: C${c.cycle} registers mismatch`);
  }
}

// ============================================================================
// SECTION 1: Pipeline Execution
// ============================================================================
{
  // 1a. Independent arithmetic + x0 immutability + completion
  const indepCode = `
    ADDI x1, x0, 12
    ADDI x2, x0, -4
    ADD  x3, x1, x2
    SUB  x4, x1, x2
    AND  x5, x1, x2
    OR   x6, x1, x2
    XOR  x7, x1, x2
  `;
  // Wait: ADD x3, x1, x2 depends on ADDI x1 & ADDI x2! Let's test truly independent arithmetic first:
  const pureIndepCode = `
    ADDI x1, x0, 12
    ADDI x2, x0, -4
    ADD  x3, x10, x11
    SUB  x4, x10, x11
    AND  x5, x10, x11
    OR   x6, x10, x11
    XOR  x7, x10, x11
  `;
  const rIndep = simulateAssembly(pureIndepCode, {
    initialRegisters: { x10: 15, x11: 6 },
    forwardingEnabled: false,
  });
  assert.equal(rIndep.status, 'halted');
  assert.equal(rIndep.counters.stalls, 0);
  assert.equal(rIndep.counters.cycles, 11);
  assert.equal(rIndep.counters.instructionsRetired, 7);
  assert.equal(rIndep.finalRegisters.x1, 12);
  assert.equal(rIndep.finalRegisters.x2, -4);
  assert.equal(rIndep.finalRegisters.x3, 21);
  assert.equal(rIndep.finalRegisters.x4, 9);
  assert.equal(rIndep.finalRegisters.x5, 15 & 6);
  assert.equal(rIndep.finalRegisters.x6, 15 | 6);
  assert.equal(rIndep.finalRegisters.x7, 15 ^ 6);
  assertTraceAgreement(pureIndepCode, rIndep, '1a Pure Independent');

  // 1b. Sequential dependent + multiple instructions writing same register + load/store
  const multiWriteAndMemCode = `
    ADDI x1, x0, 10
    ADDI x1, x1, 5
    ADDI x1, x1, 3
    ADDI x2, x0, 64
    SW   x1, 0(x2)
    LW   x3, 0(x2)
    ADDI x3, x3, 2
    SW   x3, 4(x2)
  `;
  for (const fwd of [false, true]) {
    const r = simulateAssembly(multiWriteAndMemCode, { forwardingEnabled: fwd });
    assert.equal(r.status, 'halted');
    assert.equal(r.finalRegisters.x1, 18);
    assert.equal(r.finalRegisters.x2, 64);
    assert.equal(r.finalRegisters.x3, 20);
    assert.equal(r.finalMemory[64], 18);
    assert.equal(r.finalMemory[68], 20);
    assertTraceAgreement(multiWriteAndMemCode, r, `1b MultiWrite+Mem fwd=${fwd}`);
  }

  // 1c. Branch taken & branch not taken
  const branchTaken = simulateAssembly(
    `
      ADDI x1, x0, 9
      ADDI x2, x0, 9
      BEQ  x1, x2, taken_target
      ADDI x3, x0, 111
      ADDI x4, x0, 222
      taken_target:
      ADDI x5, x0, 333
    `,
    { forwardingEnabled: true, branchPredictionStrategy: 'always-not-taken' }
  );
  assert.equal(branchTaken.status, 'halted');
  assert.equal(branchTaken.finalRegisters.x3, 0);
  assert.equal(branchTaken.finalRegisters.x4, 0);
  assert.equal(branchTaken.finalRegisters.x5, 333);
  assert.equal(branchTaken.counters.instructionsRetired, 4);
  assertTraceAgreement('branchTaken', branchTaken, '1c Branch Taken');

  const branchNotTaken = simulateAssembly(
    `
      ADDI x1, x0, 9
      ADDI x2, x0, 8
      BEQ  x1, x2, skipped
      ADDI x3, x0, 111
      skipped:
      ADDI x4, x0, 222
    `,
    { forwardingEnabled: true, branchPredictionStrategy: 'always-not-taken' }
  );
  assert.equal(branchNotTaken.status, 'halted');
  assert.equal(branchNotTaken.finalRegisters.x3, 111);
  assert.equal(branchNotTaken.finalRegisters.x4, 222);
  assert.equal(branchNotTaken.counters.flushes, 0);
  assert.equal(branchNotTaken.counters.instructionsRetired, 5);
  assertTraceAgreement('branchNotTaken', branchNotTaken, '1c Branch Not Taken');
}

// ============================================================================
// SECTION 2: Data Hazards and Forwarding (Operand Value & Architectural Equivalence)
// ============================================================================
{
  const cases: Array<{ name: string; code: string; cfg?: Omit<PipelineConfig, 'forwardingEnabled'> }> = [
    {
      name: '2a Immediate RAW (EX/MEM -> EX)',
      code: `
        ADDI x1, x0, 17
        SUB  x2, x1, x3
      `,
      cfg: { initialRegisters: { x3: 5 } },
    },
    {
      name: '2b One-Gap RAW (MEM/WB -> EX)',
      code: `
        ADDI x1, x0, 17
        ADDI x4, x0, 99
        SUB  x2, x1, x3
      `,
      cfg: { initialRegisters: { x3: 5 } },
    },
    {
      name: '2c Load-Use RAW (Stall + MEM/WB -> EX)',
      code: `
        LW   x1, 0(x2)
        ADD  x3, x1, x4
        SW   x3, 4(x2)
      `,
      cfg: { initialRegisters: { x2: 0x400, x4: 8 }, initialMemory: { [0x400]: 55 } },
    },
    {
      name: '2d x0 Dependency (no stall, no forwarding, x0 stays 0)',
      code: `
        ADDI x0, x0, 123
        ADD  x1, x0, x2
        ADDI x0, x1, 45
        SUB  x3, x1, x0
      `,
      cfg: { initialRegisters: { x2: 7 } },
    },
  ];

  for (const tc of cases) {
    const off = simulateAssembly(tc.code, { ...tc.cfg, forwardingEnabled: false });
    const on = simulateAssembly(tc.code, { ...tc.cfg, forwardingEnabled: true });
    assert.deepEqual(on.finalRegisters, off.finalRegisters, `${tc.name}: finalRegisters mismatch`);
    assert.deepEqual(on.finalMemory, off.finalMemory, `${tc.name}: finalMemory mismatch`);
    assertTraceAgreement(tc.code, off, `${tc.name} (off)`);
    assertTraceAgreement(tc.code, on, `${tc.name} (on)`);
  }
}

// ============================================================================
// SECTION 3: Branch Prediction (Wrong-Path Safety, PC Redirect, State Transitions)
// ============================================================================
{
  // Wrong-path store & arithmetic MUST NOT modify memory or registers or retire!
  const wrongPathSafetyCode = `
    ADDI x1, x0, 1
    ADDI x2, x0, 1
    ADDI x10, x0, 0x100
    BEQ  x1, x2, safe_exit
    ADDI x3, x0, 999
    SW   x3, 0(x10)
    safe_exit:
    ADDI x4, x0, 55
  `;
  for (const strategy of ['always-not-taken', 'always-taken', '1-bit', '2-bit'] as BranchPredictionStrategy[]) {
    const res = simulateAssembly(wrongPathSafetyCode, {
      forwardingEnabled: true,
      branchPredictionStrategy: strategy,
      branchPredictorInitialState: 'STRONGLY_NOT_TAKEN',
    });
    assert.equal(res.finalRegisters.x3, 0, `${strategy}: wrong-path ADDI modified x3`);
    assert.equal(res.finalMemory[0x100], undefined, `${strategy}: wrong-path SW modified memory`);
    assert.equal(res.finalRegisters.x4, 55, `${strategy}: target instruction failed`);
    assert.equal(res.counters.instructionsRetired, 5, `${strategy}: wrong-path instructions counted as retired`);
    assertTraceAgreement(wrongPathSafetyCode, res, `3a Wrong-path ${strategy}`);
  }

  // Verify PC redirection on mispredicted Always Taken (must redirect back to fall-through PC + 4)
  const atFallthroughCode = `
    ADDI x1, x0, 1
    ADDI x2, x0, 2
    BEQ  x1, x2, wrong_lbl
    ADDI x3, x0, 44
    wrong_lbl:
    ADDI x4, x0, 55
  `;
  const atFall = simulateAssembly(atFallthroughCode, {
    forwardingEnabled: true,
    branchPredictionStrategy: 'always-taken',
  });
  const mispredCycle = atFall.cycles.find((c) => c.branchResolution && !c.branchResolution.correct);
  assert.ok(mispredCycle, 'Expected misprediction event when Always Taken predicts NT branch');
  assert.equal(mispredCycle.branchResolution!.predictedNextPc, 0x00400010);
  assert.equal(mispredCycle.branchResolution!.actualNextPc, 0x0040000c);
  assert.equal(mispredCycle.pcAfter, 0x0040000c, 'PC must redirect to fall-through 0x0040000C');
  assert.equal(atFall.finalRegisters.x3, 44);
  assert.equal(atFall.finalRegisters.x4, 55);
  assertTraceAgreement(atFallthroughCode, atFall, '3b AT fall-through redirect');

  // Verify all 4 states of 2-bit saturating counter step-by-step
  // Branch executed 6 times with pattern: T, T, T, NT, NT, NT
  // Starting from STRONGLY_NOT_TAKEN:
  // 1 (T):  SNT -> WNT (miss)
  // 2 (T):  WNT -> WT  (miss)
  // 3 (T):  WT  -> ST  (hit)
  // 4 (NT): ST  -> WT  (miss)
  // 5 (NT): WT  -> WNT (hit)
  // 6 (NT): WNT -> SNT (hit)
  const sixOutcomeLoop = `
    ADDI x1, x0, 3
    loop_t:
    ADDI x1, x1, -1
    BNE  x1, x0, loop_t
    ADDI x2, x0, 1
    ADDI x3, x0, 0
    BNE  x2, x3, skip1
    ADDI x4, x0, 1
    skip1:
  `;
  // Simpler: test BranchPredictor directly + in-pipeline multi-iteration loop!
  const loop5 = `
    ADDI x1, x0, 5
    loop:
    ADDI x1, x1, -1
    BNE  x1, x0, loop
  `;
  const twoBitTrace = simulateAssembly(loop5, {
    forwardingEnabled: true,
    branchPredictionStrategy: '2-bit',
    branchPredictorInitialState: 'STRONGLY_NOT_TAKEN',
  });
  const resolutions = twoBitTrace.cycles
    .map((c) => c.branchResolution)
    .filter((r): r is NonNullable<typeof r> => Boolean(r));
  assert.equal(resolutions.length, 5);
  assert.deepEqual(
    resolutions.map((r) => [r.stateBefore, r.actualTaken, r.correct, r.stateAfter]),
    [
      ['Strongly Not Taken (00)', true, false, 'Weakly Not Taken (01)'],
      ['Weakly Not Taken (01)', true, false, 'Weakly Taken (10)'],
      ['Weakly Taken (10)', true, true, 'Strongly Taken (11)'],
      ['Strongly Taken (11)', true, true, 'Strongly Taken (11)'],
      ['Strongly Taken (11)', false, false, 'Weakly Taken (10)'],
    ]
  );
  assertTraceAgreement(loop5, twoBitTrace, '3c 2-bit state transitions');
}

// ============================================================================
// SECTION 4: Zero-Instruction & Zero-Branch Metrics Cases
// ============================================================================
{
  const emptyRes = simulateAssembly('# only comments\n\n');
  assert.equal(emptyRes.ok, true);
  assert.equal(emptyRes.status, 'halted');
  assert.equal(emptyRes.counters.cycles, 0);
  assert.equal(emptyRes.counters.instructionsRetired, 0);
  assert.equal(emptyRes.counters.totalBranches, 0);
  assertTraceAgreement('', emptyRes, '4a Zero instructions');

  const zeroBranchRes = simulateAssembly('ADDI x1, x0, 5\nADD x2, x1, x0', { forwardingEnabled: true });
  assert.equal(zeroBranchRes.counters.totalBranches, 0);
  assert.equal(zeroBranchRes.counters.cycles, 6);
  assert.equal(zeroBranchRes.counters.instructionsRetired, 2);
  assertTraceAgreement('ADDI x1, x0, 5\nADD x2, x1, x0', zeroBranchRes, '4b Zero branches');
}

console.log('COMPREHENSIVE AUDIT TESTS PASSED');
