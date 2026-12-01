import assert from 'node:assert/strict';
import { NAV_PAGES, parsePageFromHash } from '../navigation/routes';
import { createInitialSchedulerState, schedulerReducer } from './schedulerState';

// ============================================================================
// 1. Navigation routes & hash parsing
// ============================================================================
{
  assert.equal(NAV_PAGES.length, 4);
  assert.equal(parsePageFromHash(''), 'overview');
  assert.equal(parsePageFromHash('#unknown'), 'overview');
  assert.equal(parsePageFromHash('#overview'), 'overview');
  assert.equal(parsePageFromHash('#pipeline'), 'pipeline');
  assert.equal(parsePageFromHash('#scheduler'), 'scheduler');
  assert.equal(parsePageFromHash('#experiments'), 'experiments');
}

// ============================================================================
// 2. Scheduler blank initial state
// ============================================================================
{
  const s = createInitialSchedulerState();
  assert.equal(s.editorCode, '');
  assert.equal(s.selectedExampleId, '');
  assert.equal(s.report, null);
  assert.deepEqual(s.errors, []);
  assert.equal(s.isDirtySinceLastAnalyze, false);
}

// ============================================================================
// 3. Entering code or loading an example does NOT trigger analysis
// ============================================================================
{
  let s = createInitialSchedulerState();
  s = schedulerReducer(s, {
    type: 'SET_CODE',
    code: 'LW x1, 0(x10)\nADD x2, x1, x3\nADDI x4, x0, 10',
  });
  assert.equal(s.report, null, 'Typing code must not auto-run dependency/scheduling analysis');
  assert.equal(s.errors.length, 0);

  // Loading an example populates editorCode without running analysis
  let sEx = createInitialSchedulerState();
  sEx = schedulerReducer(sEx, { type: 'LOAD_EXAMPLE', exampleId: 'load-use-ilp' });
  assert.ok(sEx.editorCode.length > 0);
  assert.equal(sEx.selectedExampleId, 'load-use-ilp');
  assert.equal(sEx.report, null, 'Selecting Load Example must not auto-run analysis');
}

// ============================================================================
// 4. Explicit ANALYZE generates results; CLEAR resets input and all results
// ============================================================================
{
  let s = createInitialSchedulerState();
  s = schedulerReducer(s, {
    type: 'SET_CODE',
    code: 'ADDI x10, x0, 64\nLW x1, 0(x10)\nADD x2, x1, x10\nADDI x4, x0, 99',
  });
  assert.equal(s.report, null);

  s = schedulerReducer(s, { type: 'ANALYZE' });
  assert.ok(s.report !== null, 'ANALYZE must produce scheduling report');
  assert.equal(s.report.ok, true);
  assert.equal(s.report.correctness.valid, true);
  assert.ok(s.report.schedule.graph.intraBlockEdges.length > 0);
  assert.ok(s.report.performance.scheduled.totalSimulatedCycles < s.report.performance.original.totalSimulatedCycles);

  // Editing code marks dirty without fabricating new results until ANALYZE
  const prevReport = s.report;
  s = schedulerReducer(s, { type: 'SET_CODE', code: 'ADDI x1, x0, 1' });
  assert.equal(s.isDirtySinceLastAnalyze, true);
  assert.equal(s.report, prevReport);

  // CLEAR resets back to blank uninitialized state
  s = schedulerReducer(s, { type: 'CLEAR' });
  assert.equal(s.editorCode, '');
  assert.equal(s.selectedExampleId, '');
  assert.equal(s.report, null);
  assert.deepEqual(s.errors, []);
  assert.equal(s.isDirtySinceLastAnalyze, false);
}

// ============================================================================
// 5. Invalid code on ANALYZE emits errors and clears stale report
// ============================================================================
{
  let s = createInitialSchedulerState();
  s = schedulerReducer(s, { type: 'SET_CODE', code: 'MUL x1, x2, x3' });
  s = schedulerReducer(s, { type: 'ANALYZE' });
  assert.equal(s.report, null);
  assert.ok(s.errors.length > 0);
}

console.log('ALL NAVIGATION & PAGE ISOLATION STATE TESTS PASSED');
