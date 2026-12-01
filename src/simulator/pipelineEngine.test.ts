import assert from 'node:assert/strict';
import {
  buildScenarioFromSimulation,
  parseAssembly,
  simulateAssembly,
} from './index';
import { computePipelineMetrics, formatMetricValue } from '../utils/metrics';

// ============================================================================
// Test 1: Independent arithmetic instructions + x0 immutability + 32-bit wrap
// ============================================================================
{
  const code = `
    ADDI x1, x0, 15
    ADDI x2, x0, 6
    ADDI x0, x0, 99
    ADD  x3, x10, x11
    SUB  x4, x10, x11
    AND  x5, x10, x11
    OR   x6, x10, x11
    XOR  x7, x10, x11
  `;
  const res = simulateAssembly(code, {
    initialRegisters: { x10: 0b1100, x11: 0b1010 },
  });

  assert.equal(res.ok, true);
  assert.equal(res.status, 'halted');
  assert.equal(res.counters.stalls, 0, 'Independent instructions should incur 0 stalls');
  assert.equal(res.counters.flushes, 0, 'No branches should incur 0 flushes');
  assert.equal(res.counters.instructionsRetired, 8);
  assert.equal(res.counters.cycles, 12, '8 independent instructions in 5-stage pipeline take 8 + 4 = 12 cycles');

  assert.equal(res.finalRegisters.x0, 0, 'x0 must always remain 0');
  assert.equal(res.finalRegisters.x1, 15);
  assert.equal(res.finalRegisters.x2, 6);
  assert.equal(res.finalRegisters.x3, 22);
  assert.equal(res.finalRegisters.x4, 2);
  assert.equal(res.finalRegisters.x5, 0b1000);
  assert.equal(res.finalRegisters.x6, 0b1110);
  assert.equal(res.finalRegisters.x7, 0b0110);

  // 32-bit signed two's-complement overflow test
  const overflowRes = simulateAssembly('ADDI x2, x1, 1', {
    initialRegisters: { x1: 0x7fffffff },
  });
  assert.equal(overflowRes.finalRegisters.x2, -2147483648, '32-bit signed overflow must wrap properly');
}

// ============================================================================
// Test 2: Sequential dependent arithmetic instructions (RAW hazard interlocking)
// ============================================================================
{
  const rawCode = `
    ADDI x1, x0, 5
    ADD  x2, x1, x3
  `;
  const res = simulateAssembly(rawCode, { initialRegisters: { x3: 10 } });

  assert.equal(res.ok, true);
  assert.equal(res.status, 'halted');
  assert.equal(res.counters.cycles, 8);
  assert.equal(res.counters.instructionsRetired, 2);
  assert.equal(res.counters.stalls, 2);
  assert.equal(res.counters.flushes, 0);
  assert.equal(res.finalRegisters.x1, 5);
  assert.equal(res.finalRegisters.x2, 15);

  const scenario = buildScenarioFromSimulation(rawCode, res);
  const metrics = computePipelineMetrics(scenario, 8);
  assert.equal(metrics.totalSimulatedCycles, 8);
  assert.equal(metrics.instructionsRetired, 2);
  assert.equal(formatMetricValue(metrics.ipc), '0.25');
  assert.equal(formatMetricValue(metrics.cpi), '4.00');
  assert.equal(metrics.stallCycles, 2);

  // Chained RAW dependencies
  const chainCode = `
    ADDI x1, x0, 12
    ADDI x2, x1, 8
    SUB  x3, x2, x1
    XOR  x4, x3, x1
  `;
  const chainRes = simulateAssembly(chainCode);
  assert.equal(chainRes.ok, true);
  assert.equal(chainRes.status, 'halted');
  assert.equal(chainRes.counters.instructionsRetired, 4);
  assert.equal(chainRes.finalRegisters.x1, 12);
  assert.equal(chainRes.finalRegisters.x2, 20);
  assert.equal(chainRes.finalRegisters.x3, 8);
  assert.equal(chainRes.finalRegisters.x4, 8 ^ 12);
}

// ============================================================================
// Test 3: Load and store instructions (data memory persistence + alignment fault)
// ============================================================================
{
  const memCode = `
    ADDI x1, x0, 42
    ADDI x2, x0, 100
    SW   x1, 0(x2)
    ADDI x3, x1, 8
    SW   x3, 4(x2)
    LW   x4, 0(x2)
    LW   x5, 4(x2)
    ADD  x6, x4, x5
  `;
  const res = simulateAssembly(memCode);

  assert.equal(res.ok, true);
  assert.equal(res.status, 'halted');
  assert.equal(res.counters.instructionsRetired, 8);
  assert.equal(res.finalMemory[100], 42);
  assert.equal(res.finalMemory[104], 50);
  assert.equal(res.finalRegisters.x4, 42);
  assert.equal(res.finalRegisters.x5, 50);
  assert.equal(res.finalRegisters.x6, 92);

  // Unaligned memory access must report a fault cleanly
  const badMem = simulateAssembly('ADDI x1, x0, 2\nLW x2, 0(x1)');
  assert.equal(badMem.status, 'error');
  assert.ok(badMem.runtimeError && badMem.runtimeError.includes('alignment fault'));
}

// ============================================================================
// Test 4: Branch taken (BEQ and BNE) — verifies flush & skipped instructions
// ============================================================================
{
  const branchTakenCode = `
    BEQ x1, x2, target
    ADDI x3, x0, 1
    ADDI x4, x0, 2
    target:
    ADD x5, x6, x7
  `;
  const res = simulateAssembly(branchTakenCode, {
    initialRegisters: { x1: 5, x2: 5, x6: 12, x7: 8 },
  });

  assert.equal(res.ok, true);
  assert.equal(res.status, 'halted');
  assert.equal(res.counters.cycles, 8);
  assert.equal(res.counters.instructionsRetired, 2); // BEQ + ADD x5
  assert.equal(res.counters.flushes, 2); // ADDI x3 + ADDI x4 squashed
  assert.equal(res.finalRegisters.x3, 0, 'Flushed instruction must not modify x3');
  assert.equal(res.finalRegisters.x4, 0, 'Flushed instruction must not modify x4');
  assert.equal(res.finalRegisters.x5, 20);

  const scenario = buildScenarioFromSimulation(branchTakenCode, res);
  const metrics = computePipelineMetrics(scenario, 8);
  assert.equal(metrics.instructionsRetired, 2);
  assert.equal(metrics.flushedSlots, 2);
  assert.equal(formatMetricValue(metrics.ipc), '0.25');
  assert.equal(formatMetricValue(metrics.cpi), '4.00');

  // BNE taken
  const bneTaken = simulateAssembly(
    `
      BNE x1, x2, skip
      ADDI x3, x0, 99
      skip:
      ADDI x4, x0, 7
    `,
    { initialRegisters: { x1: 1, x2: 2 } }
  );
  assert.equal(bneTaken.status, 'halted');
  assert.equal(bneTaken.finalRegisters.x3, 0);
  assert.equal(bneTaken.finalRegisters.x4, 7);
  assert.equal(bneTaken.counters.flushes, 2);
}

// ============================================================================
// Test 5: Branch not taken (BEQ and BNE) — verifies 0 flushes & fall-through
// ============================================================================
{
  const branchNotTakenCode = `
    BEQ x1, x2, skip
    ADDI x3, x0, 11
    ADDI x4, x0, 22
    skip:
    ADD x5, x3, x4
  `;
  const res = simulateAssembly(branchNotTakenCode, {
    initialRegisters: { x1: 5, x2: 6 },
  });

  assert.equal(res.ok, true);
  assert.equal(res.status, 'halted');
  assert.equal(res.counters.flushes, 0, 'Not-taken branch must incur 0 flushes');
  assert.equal(res.counters.instructionsRetired, 4);
  assert.equal(res.finalRegisters.x3, 11);
  assert.equal(res.finalRegisters.x4, 22);
  assert.equal(res.finalRegisters.x5, 33);
}

// ============================================================================
// Test 6: Terminating countdown loop writing final sum to memory
// ============================================================================
{
  const loopCode = `
    ADDI x1, x0, 3
    ADDI x2, x0, 0
    loop:
    ADD  x2, x2, x1
    ADDI x1, x1, -1
    BNE  x1, x0, loop
    SW   x2, 0(x0)
  `;
  const res = simulateAssembly(loopCode);

  assert.equal(res.ok, true);
  assert.equal(res.status, 'halted', 'Countdown loop must terminate cleanly');
  assert.equal(res.finalRegisters.x1, 0);
  assert.equal(res.finalRegisters.x2, 6, '3 + 2 + 1 must equal 6');
  assert.equal(res.finalMemory[0], 6, 'Sum 6 must be stored to Mem[0x0]');
  // 2 init + 3 iterations * 3 insts + 1 store = 12 retired instructions
  assert.equal(res.counters.instructionsRetired, 12);
  assert.ok(res.counters.flushes > 0, 'Backward taken loop branches must trigger flushes');
  assert.ok(res.matrixRows.length >= 12, 'Dynamic matrix rows must track every loop iteration');

  const scenario = buildScenarioFromSimulation(loopCode, res);
  const metrics = computePipelineMetrics(scenario, res.counters.cycles);
  assert.equal(metrics.totalSimulatedCycles, res.counters.cycles);
  assert.equal(metrics.instructionsRetired, 12);
}

// ============================================================================
// Test 7: Unsupported instructions & syntax error validation
// ============================================================================
{
  const unsupported = parseAssembly('ADDI x1, x0, 5\nMUL x2, x1, x1');
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.errors.length, 1);
  assert.equal(unsupported.errors[0].line, 2);
  assert.ok(unsupported.errors[0].message.includes('Unsupported instruction "MUL"'));

  const badReg = parseAssembly('ADD x32, x0, x1');
  assert.equal(badReg.ok, false);
  assert.ok(badReg.errors[0].message.includes('Invalid register'));

  const badLabel = parseAssembly('BEQ x1, x2, nonexistent');
  assert.equal(badLabel.ok, false);
  assert.ok(badLabel.errors[0].message.includes('Undefined branch label'));
}

console.log('ALL 5-STAGE PIPELINE ENGINE VALIDATION TESTS PASSED');
