import assert from 'node:assert/strict';
import { simulateAssembly } from '../simulator';
import {
  analyzeProgramDependencies,
  identifyBasicBlocks,
  runSchedulingExperiment,
  scheduleAssemblyProgram,
  SCHEDULING_PRESETS,
  validateArchitecturalEquivalence,
} from './index';

// ============================================================================
// Test 1: Independent arithmetic instructions (no false dependencies, order preserved)
// ============================================================================
{
  const code = `
    ADDI x1, x0, 10
    ADDI x2, x0, 20
    ADDI x3, x0, 30
    ADD  x4, x10, x11
  `;
  const report = runSchedulingExperiment(code, {
    forwardingEnabled: true,
    initialRegisters: { x10: 5, x11: 7 },
  });

  assert.equal(report.ok, true);
  assert.equal(report.schedule.graph.intraBlockEdges.length, 0, 'Independent instructions must have 0 edges');
  assert.equal(report.schedule.wasReordered, false, 'Already optimal independent sequence keeps original order');
  assert.equal(report.correctness.valid, true);
  assert.equal(report.performance.improved, false);
  assert.equal(report.performance.speedup, 1);
  assert.equal(report.performance.cycleReductionPercent, 0);
  assert.equal(report.scheduledSimulation.finalRegisters.x4, 12);
}

// ============================================================================
// Test 2: RAW dependencies (with forwarding disabled, independent insts fill RAW gap)
// ============================================================================
{
  const code = `
    ADDI x1, x0, 10
    ADD  x2, x1, x3
    ADDI x4, x0, 20
    ADDI x5, x0, 30
  `;
  const report = runSchedulingExperiment(code, {
    forwardingEnabled: false,
    initialRegisters: { x3: 5 },
  });

  assert.equal(report.ok, true);
  assert.equal(report.correctness.valid, true);
  assert.equal(report.schedule.wasReordered, true);
  assert.ok(
    report.schedule.graph.intraBlockEdges.some((e) => e.kind === 'RAW' && e.resource === 'x1')
  );
  assert.ok(
    report.performance.scheduled.totalSimulatedCycles < report.performance.original.totalSimulatedCycles,
    'Scheduling independent instructions into RAW gap must reduce cycles'
  );
  assert.ok(
    report.performance.scheduled.stallCycles < report.performance.original.stallCycles,
    'Scheduling must reduce RAW stall cycles'
  );
  assert.ok(report.performance.speedup! > 1);
  assert.ok(report.performance.cycleReductionPercent! > 0);
  assert.equal(report.scheduledSimulation.finalRegisters.x2, 15);
  assert.equal(report.scheduledSimulation.finalRegisters.x4, 20);
  assert.equal(report.scheduledSimulation.finalRegisters.x5, 30);
}

// ============================================================================
// Test 3: WAR dependencies (must prevent overwrite from moving before reader)
// ============================================================================
{
  const code = `
    ADD  x2, x1, x3
    ADDI x1, x0, 99
    ADDI x4, x0, 7
  `;
  const analysis = analyzeProgramDependencies(code, { forwardingEnabled: true });
  assert.equal(analysis.ok, true);
  assert.ok(
    analysis.graph.intraBlockEdges.some(
      (e) => e.kind === 'WAR' && e.resource === 'x1' && e.fromProgramIndex === 0 && e.toProgramIndex === 1
    ),
    'WAR dependency on x1 must be detected'
  );

  const report = runSchedulingExperiment(code, {
    forwardingEnabled: true,
    initialRegisters: { x1: 10, x3: 5 },
  });
  assert.equal(report.correctness.valid, true);
  assert.equal(report.scheduledSimulation.finalRegisters.x2, 15, 'Reader must see original x1=10');
  assert.equal(report.scheduledSimulation.finalRegisters.x1, 99);
}

// ============================================================================
// Test 4: WAW dependencies (must preserve final write order to same rd)
// ============================================================================
{
  const code = `
    ADDI x1, x0, 10
    ADDI x1, x0, 25
    ADD  x2, x1, x0
  `;
  const analysis = analyzeProgramDependencies(code, { forwardingEnabled: true });
  assert.equal(analysis.ok, true);
  assert.ok(
    analysis.graph.intraBlockEdges.some(
      (e) => e.kind === 'WAW' && e.resource === 'x1' && e.fromProgramIndex === 0 && e.toProgramIndex === 1
    ),
    'WAW dependency on x1 must be detected'
  );
  assert.ok(
    analysis.graph.intraBlockEdges.some(
      (e) => e.kind === 'RAW' && e.resource === 'x1' && e.fromProgramIndex === 1 && e.toProgramIndex === 2
    ),
    'RAW dependency must point from newest writer (#2), not killed writer (#1)'
  );
  assert.ok(
    !analysis.graph.intraBlockEdges.some(
      (e) => e.kind === 'RAW' && e.resource === 'x1' && e.fromProgramIndex === 0 && e.toProgramIndex === 2
    ),
    'Killed writer (#1) must not emit false RAW edge to #3'
  );

  const report = runSchedulingExperiment(code, { forwardingEnabled: true });
  assert.equal(report.correctness.valid, true);
  assert.equal(report.scheduledSimulation.finalRegisters.x1, 25);
  assert.equal(report.scheduledSimulation.finalRegisters.x2, 25);
}

// ============================================================================
// Test 5: Load-use dependencies (hides 1-cycle load-use bubble with forwarding on)
// ============================================================================
{
  const code = `
    LW   x1, 0(x10)
    ADD  x2, x1, x3
    ADDI x4, x0, 99
  `;
  const report = runSchedulingExperiment(code, {
    forwardingEnabled: true,
    initialRegisters: { x10: 0x100, x3: 8 },
    initialMemory: { [0x100]: 42 },
  });

  assert.equal(report.ok, true);
  assert.equal(report.correctness.valid, true);
  assert.equal(report.schedule.wasReordered, true);
  assert.equal(report.performance.original.stallCycles, 1);
  assert.equal(report.performance.scheduled.stallCycles, 0, 'Scheduled sequence must eliminate load-use stall');
  assert.equal(
    report.performance.scheduled.totalSimulatedCycles,
    report.performance.original.totalSimulatedCycles - 1
  );
  assert.ok(report.performance.speedup! > 1);
  assert.equal(report.scheduledSimulation.finalRegisters.x1, 42);
  assert.equal(report.scheduledSimulation.finalRegisters.x2, 50);
  assert.equal(report.scheduledSimulation.finalRegisters.x4, 99);
}

// ============================================================================
// Test 6: Store and load ordering (genuine, conservative, and provably disjoint)
// ============================================================================
{
  // 6a. Same base & same offset -> genuine MEM dependency
  const sameAddr = `
    SW x1, 0(x10)
    LW x2, 0(x10)
  `;
  const sameAddrAnalysis = analyzeProgramDependencies(sameAddr, { forwardingEnabled: true });
  assert.ok(sameAddrAnalysis.graph.intraBlockEdges.some((e) => e.kind === 'MEM'));
  const sameAddrReport = runSchedulingExperiment(sameAddr, {
    forwardingEnabled: true,
    initialRegisters: { x1: 77, x10: 0x200 },
  });
  assert.equal(sameAddrReport.correctness.valid, true);
  assert.equal(sameAddrReport.scheduledSimulation.finalRegisters.x2, 77);

  // 6b. Different base registers (x10 vs x11) -> conservative MEM edge preserves order even if aliased!
  const diffBase = `
    SW x1, 0(x10)
    LW x2, 0(x11)
    ADDI x3, x0, 5
  `;
  const diffBaseAnalysis = analyzeProgramDependencies(diffBase, { forwardingEnabled: true });
  assert.ok(
    diffBaseAnalysis.graph.intraBlockEdges.some((e) => e.kind === 'MEM'),
    'Different base registers must conservatively preserve memory order'
  );
  // Run when x10 == x11 (runtime aliasing) to prove correctness
  const aliasReport = runSchedulingExperiment(diffBase, {
    forwardingEnabled: true,
    initialRegisters: { x1: 88, x10: 0x300, x11: 0x300 },
    initialMemory: { [0x300]: 11 },
  });
  assert.equal(aliasReport.correctness.valid, true);
  assert.equal(aliasReport.scheduledSimulation.finalRegisters.x2, 88);

  // 6c. Same unmodified base with distinct 4-byte offsets -> provably disjoint (no false MEM edge)
  const disjointMem = `
    SW x1, 0(x10)
    LW x2, 4(x10)
  `;
  const disjointAnalysis = analyzeProgramDependencies(disjointMem, { forwardingEnabled: true });
  assert.equal(
    disjointAnalysis.graph.intraBlockEdges.some((e) => e.kind === 'MEM'),
    false,
    'Disjoint 4-byte offsets on same unmodified base must not emit false MEM edge'
  );

  // 6d. Two loads -> no MEM edge
  const loadLoad = `
    LW x1, 0(x10)
    LW x2, 4(x11)
  `;
  const loadLoadAnalysis = analyzeProgramDependencies(loadLoad, { forwardingEnabled: true });
  assert.equal(loadLoadAnalysis.graph.intraBlockEdges.some((e) => e.kind === 'MEM'), false);
}

// ============================================================================
// Test 7 & 8: Multiple basic blocks & Branch instructions (CONTROL edges + boundaries)
// ============================================================================
{
  const multiBlockLoop = `
    ADDI x10, x0, 128
    ADDI x1, x0, 2
    ADDI x4, x0, 5
    SW   x4, 0(x10)
    ADDI x5, x0, 0
    loop:
    LW   x2, 0(x10)
    ADD  x5, x5, x2
    ADDI x1, x1, -1
    BNE  x1, x0, loop
    SW   x5, 4(x10)
  `;
  const partition = identifyBasicBlocks(multiBlockLoop);
  assert.equal(partition.ok, true);
  assert.equal(partition.blocks.length, 3, 'Expected 3 basic blocks: entry, loop, exit');
  assert.equal(partition.blocks[1].hasTerminatingBranch, true);
  assert.deepEqual(partition.blocks[1].leadingLabels, ['loop']);

  const analysis = analyzeProgramDependencies(multiBlockLoop, { forwardingEnabled: true });
  assert.ok(analysis.graph.crossBlockControlEdges.length >= 2, 'Expected cross-block control edges');
  assert.ok(
    analysis.graph.blocks[1].edges.some((e) => e.kind === 'CONTROL'),
    'Branch terminator must have intra-block CONTROL edges'
  );

  const report = runSchedulingExperiment(multiBlockLoop, { forwardingEnabled: true });
  assert.equal(report.ok, true);
  assert.equal(report.correctness.valid, true);
  assert.equal(report.schedule.wasReordered, true);
  // In BB2 (loop:), ADDI x1, x1, -1 fills the LW x2 -> ADD x5 load-use gap, while BNE stays at block end!
  assert.ok(report.performance.scheduled.stallCycles < report.performance.original.stallCycles);
  assert.ok(report.performance.scheduled.totalSimulatedCycles < report.performance.original.totalSimulatedCycles);
  assert.equal(report.scheduledSimulation.finalRegisters.x5, 10);
  assert.equal(report.scheduledSimulation.finalMemory[132], 10);
}

// ============================================================================
// Test 9: Program where no safe reordering is possible (retains original order)
// ============================================================================
{
  const serialCode = `
    ADDI x1, x0, 5
    ADDI x2, x1, 10
    ADD  x3, x2, x1
    SUB  x4, x3, x2
  `;
  const report = runSchedulingExperiment(serialCode, { forwardingEnabled: true });
  assert.equal(report.ok, true);
  assert.equal(report.schedule.wasReordered, false);
  assert.equal(report.schedule.decisions.length, 0);
  assert.equal(report.correctness.valid, true);
  assert.equal(report.performance.improved, false);
  assert.equal(report.performance.speedup, 1);
  assert.equal(report.performance.cycleReductionPercent, 0);
}

// ============================================================================
// Test 10: x0 dependency exclusion, zero-denominator safety, and rejection guard
// ============================================================================
{
  // x0 must never create RAW/WAR/WAW edges
  const x0Code = `
    ADDI x0, x0, 50
    ADD  x1, x0, x2
    ADDI x0, x0, 99
  `;
  const x0Analysis = analyzeProgramDependencies(x0Code, { forwardingEnabled: false });
  assert.equal(x0Analysis.graph.intraBlockEdges.length, 0, 'x0 must not produce register dependency edges');

  // Zero-instruction program handles 0 denominators safely
  const emptyReport = runSchedulingExperiment('# empty\n');
  assert.equal(emptyReport.ok, true);
  assert.equal(emptyReport.performance.speedup, null);
  assert.equal(emptyReport.performance.cycleReductionPercent, null);

  // Equivalence validator detects mismatches and rejects unsafe schedules
  const origSim = simulateAssembly('ADDI x1, x0, 10\nADDI x2, x1, 5', { forwardingEnabled: true });
  const badSim = simulateAssembly('ADDI x2, x1, 5\nADDI x1, x0, 10', { forwardingEnabled: true });
  const check = validateArchitecturalEquivalence(origSim, badSim);
  assert.equal(check.valid, false);
  assert.equal(check.registersMatch, false);
  assert.ok(check.mismatchDetails.some((d) => d.includes('Register x2 mismatch')));

  // Verify all built-in presets succeed & validate equivalence
  for (const preset of SCHEDULING_PRESETS) {
    const r = runSchedulingExperiment(preset.code, {
      forwardingEnabled: preset.id !== 'raw-no-fwd-ilp',
      initialRegisters: preset.initialRegisters,
      initialMemory: preset.initialMemory,
    });
    assert.equal(r.ok, true, `Preset ${preset.id} failed`);
    assert.equal(r.correctness.valid, true, `Preset ${preset.id} correctness failed`);
    assert.equal(r.rejectedForIncorrectness, false);
  }
}

console.log('ALL STAGE 6 DEPENDENCY ANALYSIS & STATIC SCHEDULING TESTS PASSED');
