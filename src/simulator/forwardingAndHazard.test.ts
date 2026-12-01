import assert from 'node:assert/strict';
import {
  buildScenarioFromSimulation,
  PipelineConfig,
  SimulationResult,
  simulateAssembly,
} from './index';
import { computePipelineMetrics } from '../utils/metrics';

function assertRegistersEqual(
  a: Record<string, number>,
  b: Record<string, number>,
  context: string
): void {
  for (let i = 0; i < 32; i++) {
    const key = `x${i}`;
    assert.equal(
      a[key],
      b[key],
      `${context}: register ${key} mismatch (disabled=${b[key]}, enabled=${a[key]})`
    );
  }
}

function assertMemoryEqual(
  a: Record<number, number>,
  b: Record<number, number>,
  context: string
): void {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const addr = Number(k);
    assert.equal(
      a[addr],
      b[addr],
      `${context}: memory[0x${addr.toString(16)}] mismatch (disabled=${b[addr]}, enabled=${a[addr]})`
    );
  }
}

function runPair(
  code: string,
  config: Omit<PipelineConfig, 'forwardingEnabled'> = {},
  label = 'test'
): { off: SimulationResult; on: SimulationResult } {
  const off = simulateAssembly(code, { ...config, forwardingEnabled: false });
  const on = simulateAssembly(code, { ...config, forwardingEnabled: true });

  assert.equal(off.ok, true, `${label} (fwd off) failed`);
  assert.equal(on.ok, true, `${label} (fwd on) failed`);
  assert.equal(off.status, 'halted', `${label} (fwd off) did not halt cleanly`);
  assert.equal(on.status, 'halted', `${label} (fwd on) did not halt cleanly`);

  assertRegistersEqual(on.finalRegisters, off.finalRegisters, label);
  assertMemoryEqual(on.finalMemory, off.finalMemory, label);

  // Verify trace-derived performance metrics match engine counters for both modes
  for (const res of [off, on]) {
    const scenario = buildScenarioFromSimulation(code, res);
    const metrics = computePipelineMetrics(scenario, res.counters.cycles);
    assert.equal(metrics.totalSimulatedCycles, res.counters.cycles, `${label}: cycles mismatch`);
    assert.equal(metrics.instructionsRetired, res.counters.instructionsRetired, `${label}: retired mismatch`);
    assert.equal(metrics.stallCycles, res.counters.stalls, `${label}: stalls mismatch`);
    assert.equal(metrics.forwardingOps, res.counters.forwardingOps, `${label}: fwdOps mismatch`);
    assert.equal(metrics.ipc, res.counters.instructionsRetired / res.counters.cycles);
    assert.equal(metrics.cpi, res.counters.cycles / res.counters.instructionsRetired);
  }

  return { off, on };
}

// ============================================================================
// Case 1: Immediate arithmetic dependency (EX/MEM -> EX)
// ============================================================================
{
  const code = `
    ADDI x1, x0, 10
    ADD  x2, x1, x3
  `;
  const { off, on } = runPair(code, { initialRegisters: { x3: 5 } }, 'Case 1 Immediate RAW');

  assert.equal(on.finalRegisters.x1, 10);
  assert.equal(on.finalRegisters.x2, 15);

  // Forwarding Disabled: 2 RAW stalls, 2 bubbles, 8 cycles, 0 forwarding ops
  assert.equal(off.counters.cycles, 8);
  assert.equal(off.counters.instructionsRetired, 2);
  assert.equal(off.counters.stalls, 2);
  assert.equal(off.counters.forwardingOps, 0);

  // Forwarding Enabled: 0 stalls, 1 EX/MEM -> EX forwarding op, 6 cycles
  assert.equal(on.counters.cycles, 6);
  assert.equal(on.counters.instructionsRetired, 2);
  assert.equal(on.counters.stalls, 0);
  assert.equal(on.counters.forwardingOps, 1);

  const fwdCycle = on.cycles.find((c) => c.forwardingDecision && c.forwardingDecision.events.length > 0);
  assert.ok(fwdCycle, 'Expected forwarding cycle in Case 1');
  assert.equal(fwdCycle.forwardingDecision!.forwardA, 'EX_MEM');
  assert.equal(fwdCycle.forwardingDecision!.forwardB, 'NONE');
  assert.equal(fwdCycle.forwardingDecision!.resolvedRs1Val, 10);
}

// ============================================================================
// Case 2: Dependency with one independent instruction in between (MEM/WB -> EX)
// ============================================================================
{
  const code = `
    ADDI x1, x0, 10
    ADDI x4, x0, 20
    ADD  x2, x1, x3
  `;
  const { off, on } = runPair(code, { initialRegisters: { x3: 5 } }, 'Case 2 One-Gap RAW');

  assert.equal(on.finalRegisters.x1, 10);
  assert.equal(on.finalRegisters.x4, 20);
  assert.equal(on.finalRegisters.x2, 15);

  // Forwarding Disabled: 1 stall when producer is in MEM, 8 cycles
  assert.equal(off.counters.cycles, 8);
  assert.equal(off.counters.instructionsRetired, 3);
  assert.equal(off.counters.stalls, 1);
  assert.equal(off.counters.forwardingOps, 0);

  // Forwarding Enabled: 0 stalls, 1 MEM/WB -> EX forwarding op, 7 cycles
  assert.equal(on.counters.cycles, 7);
  assert.equal(on.counters.instructionsRetired, 3);
  assert.equal(on.counters.stalls, 0);
  assert.equal(on.counters.forwardingOps, 1);

  const fwdCycle = on.cycles.find((c) => c.forwardingDecision && c.forwardingDecision.events.length > 0);
  assert.ok(fwdCycle, 'Expected forwarding cycle in Case 2');
  assert.equal(fwdCycle.forwardingDecision!.forwardA, 'MEM_WB');
  assert.equal(fwdCycle.forwardingDecision!.forwardB, 'NONE');
  assert.equal(fwdCycle.forwardingDecision!.resolvedRs1Val, 10);
}

// ============================================================================
// Case 3: Dependency with multiple independent instructions in between
// ============================================================================
{
  const code = `
    ADDI x1, x0, 10
    ADDI x4, x0, 20
    ADDI x5, x0, 30
    ADD  x2, x1, x3
  `;
  const { off, on } = runPair(code, { initialRegisters: { x3: 5 } }, 'Case 3 Multi-Gap RAW');

  assert.equal(on.finalRegisters.x1, 10);
  assert.equal(on.finalRegisters.x4, 20);
  assert.equal(on.finalRegisters.x5, 30);
  assert.equal(on.finalRegisters.x2, 15);

  // Resolved by split-cycle WB write-before-read in both configurations
  assert.equal(off.counters.cycles, 8);
  assert.equal(on.counters.cycles, 8);
  assert.equal(off.counters.stalls, 0);
  assert.equal(on.counters.stalls, 0);
  assert.equal(off.counters.forwardingOps, 0);
  assert.equal(on.counters.forwardingOps, 0);
}

// ============================================================================
// Case 4: Load-use dependency (mandatory 1-cycle stall even with forwarding)
// ============================================================================
{
  const code = `
    LW  x1, 0(x2)
    ADD x3, x1, x4
  `;
  const { off, on } = runPair(
    code,
    {
      initialRegisters: { x2: 0x100, x4: 7 },
      initialMemory: { [0x100]: 42 },
    },
    'Case 4 Load-Use RAW'
  );

  assert.equal(on.finalRegisters.x1, 42);
  assert.equal(on.finalRegisters.x3, 49);

  // Forwarding Disabled: 2 stalls, 8 cycles
  assert.equal(off.counters.cycles, 8);
  assert.equal(off.counters.stalls, 2);
  assert.equal(off.counters.forwardingOps, 0);

  // Forwarding Enabled: 1 mandatory load-use stall + 1 MEM/WB -> EX forwarding op, 7 cycles
  assert.equal(on.counters.cycles, 7);
  assert.equal(on.counters.stalls, 1);
  assert.equal(on.counters.forwardingOps, 1);

  const stallCycle = on.cycles.find((c) => c.stalled);
  assert.ok(stallCycle, 'Expected mandatory load-use stall cycle');
  assert.equal(stallCycle.stallType, 'load-use');
  assert.equal(stallCycle.bubbleInserted, true);

  const bubbleRows = on.matrixRows.filter((r) => r.isBubbleRow);
  assert.equal(bubbleRows.length, 1, 'Expected 1 inserted bubble row in execution matrix');

  const fwdCycle = on.cycles.find((c) => c.forwardingDecision && c.forwardingDecision.events.length > 0);
  assert.ok(fwdCycle);
  assert.equal(fwdCycle.forwardingDecision!.forwardA, 'MEM_WB');
  assert.equal(fwdCycle.forwardingDecision!.resolvedRs1Val, 42);

  // Load-use feeding SW rs2 (store value)
  const lwSwCode = `
    LW x1, 0(x2)
    SW x1, 4(x2)
  `;
  const lwSw = runPair(
    lwSwCode,
    {
      initialRegisters: { x2: 0x200 },
      initialMemory: { [0x200]: 99 },
    },
    'Case 4b LW -> SW'
  );
  assert.equal(lwSw.on.finalMemory[0x204], 99);
  assert.equal(lwSw.off.counters.stalls, 2);
  assert.equal(lwSw.on.counters.stalls, 1);
  assert.equal(lwSw.on.counters.forwardingOps, 1);
}

// ============================================================================
// Case 5: Multiple instructions writing to the same destination register
// ============================================================================
{
  const code = `
    ADDI x1, x0, 10
    ADDI x1, x0, 25
    ADD  x2, x1, x3
  `;
  const { off, on } = runPair(code, { initialRegisters: { x3: 5 } }, 'Case 5 Multi-Write Same rd');

  assert.equal(on.finalRegisters.x1, 25);
  assert.equal(on.finalRegisters.x2, 30);

  assert.equal(off.counters.cycles, 9);
  assert.equal(off.counters.stalls, 2);
  assert.equal(on.counters.cycles, 7);
  assert.equal(on.counters.stalls, 0);
  assert.equal(on.counters.forwardingOps, 1);

  const fwdCycle = on.cycles.find((c) => c.forwardingDecision && c.forwardingDecision.events.length > 0);
  assert.ok(fwdCycle);
  assert.equal(fwdCycle.forwardingDecision!.forwardA, 'EX_MEM', 'EX/MEM newest writer must take priority over MEM/WB');
  assert.equal(fwdCycle.forwardingDecision!.resolvedRs1Val, 25);

  // Older LW overwritten by immediate ADDI before consumer: newest EX producer (ADDI) avoids false load-use stall
  const lwOverwrittenCode = `
    LW   x1, 0(x4)
    ADDI x1, x0, 25
    ADD  x2, x1, x3
  `;
  const lwOverwritten = runPair(
    lwOverwrittenCode,
    {
      initialRegisters: { x3: 5, x4: 0x100 },
      initialMemory: { [0x100]: 99 },
    },
    'Case 5b LW overwritten by ADDI'
  );
  assert.equal(lwOverwritten.on.finalRegisters.x1, 25);
  assert.equal(lwOverwritten.on.finalRegisters.x2, 30);
  assert.equal(lwOverwritten.on.counters.stalls, 0, 'Newest producer is ADDI in EX, not older LW in MEM');
  assert.equal(lwOverwritten.on.counters.forwardingOps, 1);
}

// ============================================================================
// Case 6: Dependency involving x0 (hardwired zero)
// ============================================================================
{
  const code = `
    ADDI x0, x0, 50
    ADD  x1, x0, x2
    SUB  x3, x0, x0
  `;
  const { off, on } = runPair(code, { initialRegisters: { x2: 7 } }, 'Case 6 x0 Dependency');

  assert.equal(on.finalRegisters.x0, 0);
  assert.equal(on.finalRegisters.x1, 7);
  assert.equal(on.finalRegisters.x3, 0);

  assert.equal(off.counters.stalls, 0);
  assert.equal(on.counters.stalls, 0);
  assert.equal(off.counters.forwardingOps, 0);
  assert.equal(on.counters.forwardingOps, 0);
  assert.equal(off.counters.cycles, 7);
  assert.equal(on.counters.cycles, 7);

  for (const c of on.cycles) {
    assert.equal(c.detectedDependencies.length, 0, 'x0 must never trigger RAW dependency detection');
  }
}

// ============================================================================
// Extra check: Dual-operand forwarding (EX/MEM + MEM/WB simultaneously) & Branch forwarding
// ============================================================================
{
  const dualFwdCode = `
    ADDI x1, x0, 12
    ADDI x2, x0, 8
    SUB  x3, x1, x2
  `;
  const { off, on } = runPair(dualFwdCode, {}, 'Dual Operand Fwd');
  assert.equal(on.finalRegisters.x3, 4);
  assert.equal(on.counters.stalls, 0);
  assert.equal(on.counters.forwardingOps, 2);
  assert.ok(off.counters.stalls > 0);

  const exFwdCycle = on.cycles.find((c) => c.forwardingDecision && c.forwardingDecision.events.length === 2);
  assert.ok(exFwdCycle);
  assert.equal(exFwdCycle.forwardingDecision!.forwardA, 'MEM_WB');
  assert.equal(exFwdCycle.forwardingDecision!.forwardB, 'EX_MEM');
  assert.equal(exFwdCycle.forwardingDecision!.resolvedRs1Val, 12);
  assert.equal(exFwdCycle.forwardingDecision!.resolvedRs2Val, 8);

  const branchFwdCode = `
    ADDI x1, x0, 5
    BEQ  x1, x2, taken_lbl
    ADDI x3, x0, 99
    taken_lbl:
    ADDI x4, x0, 1
  `;
  const branchPair = runPair(branchFwdCode, { initialRegisters: { x2: 5 } }, 'Branch Operand Fwd');
  assert.equal(branchPair.on.finalRegisters.x3, 0, 'Squashed instruction must not execute');
  assert.equal(branchPair.on.finalRegisters.x4, 1);
  assert.equal(branchPair.on.counters.stalls, 0);
  assert.equal(branchPair.on.counters.forwardingOps, 1);
  assert.equal(branchPair.off.counters.stalls, 2);
}

console.log('ALL PROMPT 4 HAZARD DETECTION & DATA FORWARDING TESTS PASSED');
