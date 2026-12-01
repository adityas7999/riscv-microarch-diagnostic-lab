import assert from 'node:assert/strict';
import { SCENARIOS } from '../data/scenarios';
import { Scenario } from '../types';
import { computePipelineMetrics, formatMetricValue } from './metrics';

function findScenario(id: string): Scenario {
  const found = SCENARIOS.find((s) => s.id === id);
  assert.ok(found, `Expected scenario "${id}" to exist`);
  return found;
}

// 1. Validate all nine predefined scenarios exist
assert.equal(SCENARIOS.length, 9, 'All 9 predefined scenarios must be preserved');

// 2. RAW Data Hazard (ADDI x1, x0, 5; ADD x2, x1, x3)
// Trace has 8 cycles, 2 retired instructions -> IPC = 2/8 = 0.25, CPI = 8/2 = 4.00
// (Must ignore stale hardcoded scenario.ipc = 0.29)
const rawHazard = findScenario('raw-hazard');
const rawMetricsAtC1 = computePipelineMetrics(rawHazard, 1);
const rawMetricsAtC5 = computePipelineMetrics(rawHazard, 5);
const rawMetricsAtC8 = computePipelineMetrics(rawHazard, 8);

assert.equal(rawMetricsAtC8.totalSimulatedCycles, 8);
assert.equal(rawMetricsAtC8.instructionsRetired, 2);
assert.equal(rawMetricsAtC8.ipc, 0.25);
assert.equal(formatMetricValue(rawMetricsAtC8.ipc), '0.25');
assert.equal(rawMetricsAtC8.cpi, 4.0);
assert.equal(formatMetricValue(rawMetricsAtC8.cpi), '4.00');
assert.equal(rawMetricsAtC8.stallCycles, 2);
assert.equal(rawMetricsAtC8.flushedSlots, 0);

// Timeline position must not change final simulated cycle count, IPC, or CPI
assert.equal(rawMetricsAtC1.totalSimulatedCycles, 8);
assert.equal(rawMetricsAtC1.ipc, 0.25);
assert.equal(rawMetricsAtC1.cpi, 4.0);
assert.equal(rawMetricsAtC1.retiredAtCurrentCycle, 0);
assert.equal(rawMetricsAtC5.retiredAtCurrentCycle, 1);
assert.equal(rawMetricsAtC8.retiredAtCurrentCycle, 2);

// 3. Program with no stalls (forwarding-resolved: 3 instructions in 7 cycles; loop-unrolling: 4 in 8 cycles)
const forwarding = findScenario('forwarding-resolved');
const fwdMetrics = computePipelineMetrics(forwarding, 7);
assert.equal(fwdMetrics.totalSimulatedCycles, 7);
assert.equal(fwdMetrics.instructionsRetired, 3);
assert.equal(fwdMetrics.stallCycles, 0);
assert.equal(fwdMetrics.flushedSlots, 0);
assert.equal(formatMetricValue(fwdMetrics.ipc), '0.43'); // 3 / 7 = 0.42857...
assert.equal(formatMetricValue(fwdMetrics.cpi), '2.33'); // 7 / 3 = 2.33333...

const loopUnroll = findScenario('loop-unrolling');
const unrollMetrics = computePipelineMetrics(loopUnroll, 8);
assert.equal(unrollMetrics.totalSimulatedCycles, 8);
assert.equal(unrollMetrics.instructionsRetired, 4);
assert.equal(unrollMetrics.stallCycles, 0);
assert.equal(unrollMetrics.flushedSlots, 0);
assert.equal(formatMetricValue(unrollMetrics.ipc), '0.50'); // 4 / 8
assert.equal(formatMetricValue(unrollMetrics.cpi), '2.00'); // 8 / 4

// 4. Program with data stalls (load-use-stall: 2 instructions in 7 cycles, 1 stall)
const loadUse = findScenario('load-use-stall');
const loadUseMetrics = computePipelineMetrics(loadUse, 7);
assert.equal(loadUseMetrics.totalSimulatedCycles, 7);
assert.equal(loadUseMetrics.instructionsRetired, 2);
assert.equal(loadUseMetrics.stallCycles, 1);
assert.equal(formatMetricValue(loadUseMetrics.ipc), '0.29'); // 2 / 7
assert.equal(formatMetricValue(loadUseMetrics.cpi), '3.50'); // 7 / 2 (exact, not 1/0.29 = 3.45)

// Cache miss penalty (2 instructions in 9 cycles, 3 stalls)
const cacheMiss = findScenario('cache-miss-penalty');
const cacheMissMetrics = computePipelineMetrics(cacheMiss, 9);
assert.equal(cacheMissMetrics.totalSimulatedCycles, 9);
assert.equal(cacheMissMetrics.instructionsRetired, 2);
assert.equal(cacheMissMetrics.stallCycles, 3);
assert.equal(formatMetricValue(cacheMissMetrics.ipc), '0.22'); // 2 / 9
assert.equal(formatMetricValue(cacheMissMetrics.cpi), '4.50'); // 9 / 2 (exact, not 1/0.22 = 4.55)

// Multi-cycle EX stall (3 instructions in 10 cycles, 3 stalls; DIV uses 4 active EX cycles)
const multicycleEx = findScenario('multicycle-ex-stall');
const multicycleMetrics = computePipelineMetrics(multicycleEx, 10);
assert.equal(multicycleMetrics.totalSimulatedCycles, 10);
assert.equal(multicycleMetrics.instructionsRetired, 3);
assert.equal(multicycleMetrics.stallCycles, 3);
assert.equal(formatMetricValue(multicycleMetrics.ipc), '0.30'); // 3 / 10
assert.equal(formatMetricValue(multicycleMetrics.cpi), '3.33'); // 10 / 3
assert.equal(multicycleMetrics.activeStageCycles, 18); // 3 * 5 + 3 extra active DIV EX cycles
assert.equal(multicycleMetrics.totalStageCycles, 50);

// Structural hazard (3 instructions in 8 cycles, 1 stall)
const structural = findScenario('structural-hazard');
const structuralMetrics = computePipelineMetrics(structural, 8);
assert.equal(structuralMetrics.totalSimulatedCycles, 8);
assert.equal(structuralMetrics.instructionsRetired, 3);
assert.equal(structuralMetrics.stallCycles, 1);
assert.equal(formatMetricValue(structuralMetrics.ipc), '0.38'); // 3 / 8
assert.equal(formatMetricValue(structuralMetrics.cpi), '2.67'); // 8 / 3

// 5. Program with branch flushing (BEQ has WB status "Retired", ADD has "Writeback")
const branchMispredict = findScenario('branch-mispredict');
const branchAtC5 = computePipelineMetrics(branchMispredict, 5);
const branchAtC8 = computePipelineMetrics(branchMispredict, 8);
assert.equal(branchAtC8.totalSimulatedCycles, 8);
assert.equal(branchAtC8.instructionsRetired, 2); // BEQ (Retired) + ADD (Writeback)
assert.equal(branchAtC5.retiredAtCurrentCycle, 1); // BEQ retired at C5
assert.equal(branchAtC8.retiredAtCurrentCycle, 2); // BEQ + ADD retired by C8
assert.equal(branchAtC8.flushedSlots, 2);
assert.equal(formatMetricValue(branchAtC8.ipc), '0.25'); // 2 / 8
assert.equal(formatMetricValue(branchAtC8.cpi), '4.00'); // 8 / 2

// 6. Program with zero retired instructions (bubbles/flushes only, non-empty trace)
const zeroRetiredScenario: Pick<Scenario, 'pipelineTrace' | 'hardwareStagesPerCycle'> = {
  pipelineTrace: [
    { cycle: 1, IF: 'stall', ID: '-', EX: '-', MEM: '-', WB: '-' },
    { cycle: 2, IF: 'FLUSH (NOP)', ID: 'NOP', EX: '-', MEM: '-', WB: '-' },
    { cycle: 3, IF: '-', ID: 'NOP', EX: 'NOP', MEM: '-', WB: '-' },
    { cycle: 4, IF: '-', ID: '-', EX: 'NOP', MEM: 'NOP', WB: 'NOP' },
  ],
};
const zeroRetiredMetrics = computePipelineMetrics(zeroRetiredScenario, 4);
assert.equal(zeroRetiredMetrics.totalSimulatedCycles, 4);
assert.equal(zeroRetiredMetrics.instructionsRetired, 0);
assert.equal(zeroRetiredMetrics.ipc, 0);
assert.equal(formatMetricValue(zeroRetiredMetrics.ipc), '0.00');
assert.equal(zeroRetiredMetrics.cpi, null);
assert.equal(formatMetricValue(zeroRetiredMetrics.cpi), 'N/A');
assert.equal(zeroRetiredMetrics.activeStageCycles, 0);
assert.equal(zeroRetiredMetrics.stageUtilizationPercent, 0);

// 7. Empty 0-cycle trace (both IPC and CPI must safely return null -> "N/A")
const emptyTraceMetrics = computePipelineMetrics({ pipelineTrace: [] }, 1);
assert.equal(emptyTraceMetrics.totalSimulatedCycles, 0);
assert.equal(emptyTraceMetrics.instructionsRetired, 0);
assert.equal(emptyTraceMetrics.ipc, null);
assert.equal(formatMetricValue(emptyTraceMetrics.ipc), 'N/A');
assert.equal(emptyTraceMetrics.cpi, null);
assert.equal(formatMetricValue(emptyTraceMetrics.cpi), 'N/A');
assert.equal(emptyTraceMetrics.stageUtilizationPercent, null);

console.log('ALL METRICS VALIDATION TESTS PASSED');
for (const scenario of SCENARIOS) {
  const m = computePipelineMetrics(scenario, scenario.pipelineTrace.length);
  console.log(
    `${scenario.id}: cycles=${m.totalSimulatedCycles}, retired=${m.instructionsRetired}, IPC=${formatMetricValue(m.ipc)}, CPI=${formatMetricValue(m.cpi)}, stalls=${m.stallCycles}, flushes=${m.flushedSlots}, util=${m.stageUtilizationPercent?.toFixed(1)}%`
  );
}
