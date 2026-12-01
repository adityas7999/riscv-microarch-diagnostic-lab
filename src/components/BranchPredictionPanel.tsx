import React from 'react';
import { GitBranch, CheckCircle2, XCircle, FlaskConical } from 'lucide-react';
import { Scenario } from '../types';
import {
  BranchPredictionStrategy,
  BranchPredictorInitialState,
  normalizeInitialStateForStrategy,
} from '../simulator';
import { formatMetricValue, PipelineMetrics } from '../utils/metrics';

export const BRANCH_TAKEN_EXAMPLE_CODE = `# Branch Taken Example (explicit register initialization)
ADDI x1, x0, 5
ADDI x2, x0, 5
BEQ x1, x2, target
ADDI x3, x0, 1
ADDI x4, x0, 2
target:
ADDI x5, x0, 20`;

export const BRANCH_NOT_TAKEN_EXAMPLE_CODE = `# Branch Not Taken Example (explicit register initialization)
ADDI x1, x0, 5
ADDI x2, x0, 8
BEQ x1, x2, skip
ADDI x3, x0, 11
ADDI x4, x0, 22
skip:
ADD x5, x3, x4`;

export const LOOP_BRANCH_EXPERIMENT_CODE = `# Repetitive Loop Branch Experiment (3x3 Nested Loop)
# Inner loop (T, T, NT x 3) demonstrates 2-bit hysteresis vs 1-bit & static
ADDI x1, x0, 3
ADDI x3, x0, 0
outer:
ADDI x2, x0, 3
inner:
ADDI x3, x3, 1
ADDI x2, x2, -1
BNE x2, x0, inner
ADDI x1, x1, -1
BNE x1, x0, outer`;

export interface BranchStrategyComparisonRow {
  strategy: BranchPredictionStrategy;
  label: string;
  initialStateLabel: string;
  metrics: PipelineMetrics;
  registersMatch: boolean;
}

interface BranchPredictionPanelProps {
  scenario: Scenario;
  currentCycle: number;
  strategy: BranchPredictionStrategy;
  initialState: BranchPredictorInitialState;
  onChangeStrategy: (strategy: BranchPredictionStrategy) => void;
  onChangeInitialState: (state: BranchPredictorInitialState) => void;
  onLoadBranchExample: (code: string) => void;
  comparisonRows?: BranchStrategyComparisonRow[] | null;
}

const STRATEGY_OPTIONS: Array<{ value: BranchPredictionStrategy; label: string }> = [
  { value: 'always-not-taken', label: 'Static Always Not Taken' },
  { value: 'always-taken', label: 'Static Always Taken' },
  { value: '1-bit', label: 'Dynamic 1-Bit Predictor' },
  { value: '2-bit', label: 'Dynamic 2-Bit Saturating Counter' },
];

const ONE_BIT_STATES: Array<{ value: BranchPredictorInitialState; label: string }> = [
  { value: 'NOT_TAKEN', label: 'Not Taken (0)' },
  { value: 'TAKEN', label: 'Taken (1)' },
];

const TWO_BIT_STATES: Array<{ value: BranchPredictorInitialState; label: string }> = [
  { value: 'STRONGLY_NOT_TAKEN', label: 'Strongly Not Taken (00)' },
  { value: 'WEAKLY_NOT_TAKEN', label: 'Weakly Not Taken (01)' },
  { value: 'WEAKLY_TAKEN', label: 'Weakly Taken (10)' },
  { value: 'STRONGLY_TAKEN', label: 'Strongly Taken (11)' },
];

export const BranchPredictionPanel: React.FC<BranchPredictionPanelProps> = ({
  scenario,
  currentCycle,
  strategy,
  initialState,
  onChangeStrategy,
  onChangeInitialState,
  onLoadBranchExample,
  comparisonRows,
}) => {
  const hwState = scenario.hardwareStagesPerCycle?.[currentCycle];
  const currentResolution = hwState?.branchResolution;
  const currentFetchPred = hwState?.branchPredictionFetch;
  const predictorTable = hwState?.branchPredictorTable ?? [];

  // Find the most recent branch resolution up to currentCycle if none resolved on exact cycle
  let latestResolution = currentResolution;
  let latestResolutionCycle = currentResolution ? currentCycle : null;
  if (!latestResolution && scenario.hardwareStagesPerCycle) {
    for (let c = currentCycle - 1; c >= 1; c--) {
      const candidate = scenario.hardwareStagesPerCycle[c]?.branchResolution;
      if (candidate) {
        latestResolution = candidate;
        latestResolutionCycle = c;
        break;
      }
    }
  }

  const isDynamic = strategy === '1-bit' || strategy === '2-bit';
  const normalizedInit = normalizeInitialStateForStrategy(strategy, initialState);
  const stateOptions = strategy === '1-bit' ? ONE_BIT_STATES : TWO_BIT_STATES;

  return (
    <div
      id="branch-prediction-panel"
      className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
        <div className="flex items-center gap-2">
          <GitBranch className="w-4 h-4 text-[#2563EB]" />
          <h2 className="text-[13px] font-semibold text-[#172033]">
            Branch Prediction Unit
          </h2>
          <span className="text-[11px] font-mono-code text-[#64748B]">
            Resolution: EX
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            id="btn-load-branch-taken"
            type="button"
            onClick={() => onLoadBranchExample(BRANCH_TAKEN_EXAMPLE_CODE)}
            className="px-2 py-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-[#334155] text-[11px] font-medium transition-colors cursor-pointer"
          >
            Branch Taken
          </button>
          <button
            id="btn-load-branch-not-taken"
            type="button"
            onClick={() => onLoadBranchExample(BRANCH_NOT_TAKEN_EXAMPLE_CODE)}
            className="px-2 py-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-[#334155] text-[11px] font-medium transition-colors cursor-pointer"
          >
            Branch Not Taken
          </button>
          <button
            id="btn-load-loop-experiment"
            type="button"
            onClick={() => onLoadBranchExample(LOOP_BRANCH_EXPERIMENT_CODE)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-[11px] font-medium transition-colors cursor-pointer"
          >
            <FlaskConical className="w-3 h-3" />
            <span>Loop Experiment</span>
          </button>
        </div>
      </div>

      {/* Strategy & Initial State Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label
            htmlFor="branch-strategy-select"
            className="text-[11px] font-medium text-[#475569]"
          >
            Prediction Strategy
          </label>
          <select
            id="branch-strategy-select"
            value={strategy}
            onChange={(e) => onChangeStrategy(e.target.value as BranchPredictionStrategy)}
            className="bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#2563EB] rounded-md px-2.5 py-1.5 text-xs font-medium text-[#172033] outline-none cursor-pointer"
          >
            {STRATEGY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="branch-initial-state-select"
            className="text-[11px] font-medium text-[#475569]"
          >
            Initial Predictor State {isDynamic ? '' : '(Static Strategy)'}
          </label>
          {isDynamic ? (
            <select
              id="branch-initial-state-select"
              value={normalizedInit}
              onChange={(e) =>
                onChangeInitialState(e.target.value as BranchPredictorInitialState)
              }
              className="bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#2563EB] rounded-md px-2.5 py-1.5 text-xs font-medium text-[#172033] outline-none cursor-pointer"
            >
              {stateOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <div
              id="branch-initial-state-select"
              className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-2.5 py-1.5 text-xs font-mono-code text-[#64748B]"
            >
              {strategy === 'always-taken'
                ? 'Fixed: Always Taken'
                : 'Fixed: Always Not Taken'}
            </div>
          )}
        </div>
      </div>

      {/* Fetch Prediction & Actual Outcome / Hit-Miss Indicator */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {/* IF Fetch Prediction */}
        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-2 flex flex-col gap-1">
          <span className="text-[11px] font-medium text-[#64748B]">
            IF Fetch Prediction (C{currentCycle})
          </span>
          {currentFetchPred ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs font-mono-code">
                <span className="font-semibold text-[#172033]">
                  0x{(currentFetchPred.branchPc >>> 0).toString(16).toUpperCase().padStart(8, '0')}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                    currentFetchPred.predictedTaken
                      ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                      : 'bg-white text-[#475569] border-[#CBD5E1]'
                  }`}
                >
                  {currentFetchPred.predictedTaken ? 'Predicted Taken' : 'Predicted Not Taken'}
                </span>
              </div>
              <span className="text-[11px] font-mono-code text-[#64748B]">
                State: {currentFetchPred.stateLabelAtFetch}
              </span>
            </>
          ) : (
            <span className="text-xs font-mono-code text-[#64748B]">
              No branch fetched in C{currentCycle}
            </span>
          )}
        </div>

        {/* EX Actual Outcome & Correct/Incorrect Indicator */}
        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-2 flex flex-col gap-1">
          <span className="text-[11px] font-medium text-[#64748B]">
            Actual Branch Outcome {latestResolutionCycle ? `(C${latestResolutionCycle})` : ''}
          </span>
          {latestResolution ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs font-mono-code flex-wrap">
                <span className="font-semibold text-[#172033]">
                  {latestResolution.instText} ·{' '}
                  <span className={latestResolution.actualTaken ? 'text-[#2563EB]' : 'text-[#475569]'}>
                    Actual: {latestResolution.actualTaken ? 'Taken' : 'Not Taken'}
                  </span>
                </span>
                <span
                  id="branch-prediction-indicator"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                    latestResolution.correct
                      ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                      : 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]'
                  }`}
                >
                  {latestResolution.correct ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Correct Prediction</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3 h-3" />
                      <span>Mispredicted ({latestResolution.flushedInstructions} flushed)</span>
                    </>
                  )}
                </span>
              </div>
              {latestResolution.comparison && (
                <span
                  id="branch-operand-comparison"
                  className="text-[11px] font-mono-code font-medium text-[#172033]"
                >
                  Operands: {latestResolution.comparison}
                </span>
              )}
              <span className="text-[11px] font-mono-code text-[#64748B]">
                Pred: {latestResolution.predictedTaken ? 'Taken' : 'Not Taken'} ·{' '}
                {latestResolution.stateBefore} {'->'} {latestResolution.stateAfter}
              </span>
            </>
          ) : (
            <span className="text-xs font-mono-code text-[#64748B]">
              No branch resolved by C{currentCycle}
            </span>
          )}
        </div>
      </div>

      {/* Prediction Table State (Indexed by Branch PC) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#172033]">
            Prediction Table State (Indexed by Branch PC @ C{currentCycle})
          </span>
          <span className="text-[11px] font-mono-code text-[#64748B]">
            {predictorTable.length} {predictorTable.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {predictorTable.length > 0 ? (
          <div className="overflow-x-auto rounded border border-[#E2E8F0]">
            <table id="branch-predictor-table" className="w-full text-left border-collapse text-[11px] font-mono-code">
              <thead className="bg-[#F8FAFC] text-[#475569] border-b border-[#E2E8F0]">
                <tr>
                  <th className="py-1.5 px-2.5 font-semibold">PC</th>
                  <th className="py-1.5 px-2.5 font-semibold">Instruction</th>
                  <th className="py-1.5 px-2.5 font-semibold">State</th>
                  <th className="py-1.5 px-2.5 font-semibold">Next Pred</th>
                  <th className="py-1.5 px-2.5 font-semibold">Last Actual</th>
                  <th className="py-1.5 px-2.5 font-semibold text-right">Hits / Exec</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-[#172033]">
                {predictorTable.map((entry) => (
                  <tr key={entry.pc} className="hover:bg-[#F8FAFC]">
                    <td className="py-1.5 px-2.5 text-[#2563EB] font-medium">{entry.pcHex}</td>
                    <td className="py-1.5 px-2.5 truncate max-w-[140px]" title={entry.instText}>
                      {entry.instText || '-'}
                    </td>
                    <td className="py-1.5 px-2.5 text-[#334155]">{entry.stateLabel}</td>
                    <td className="py-1.5 px-2.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          entry.predictedTaken
                            ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'bg-[#F1F5F9] text-[#475569]'
                        }`}
                      >
                        {entry.predictedTaken ? 'Taken' : 'Not Taken'}
                      </span>
                    </td>
                    <td className="py-1.5 px-2.5 text-[#475569]">
                      {entry.lastActualTaken === null
                        ? '-'
                        : entry.lastActualTaken
                        ? 'Taken'
                        : 'Not Taken'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-semibold">
                      {entry.correctCount} / {entry.executions}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-2 text-xs text-[#64748B]">
            No branch PC entries observed in the predictor table by Cycle {currentCycle}.
          </div>
        )}
      </div>

      {/* Same-Program Strategy Comparison (All 4 Predictors) */}
      {comparisonRows && comparisonRows.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-2 border-t border-[#E2E8F0]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#172033]">
              Strategy Comparison (Same Program &amp; Input)
            </span>
            <span className="text-[11px] font-mono-code text-[#15803D]">
              {comparisonRows.every((r) => r.registersMatch)
                ? 'All Final Registers Match'
                : 'Register Mismatch'}
            </span>
          </div>

          <div className="overflow-x-auto rounded border border-[#E2E8F0]">
            <table id="branch-strategy-comparison-table" className="w-full text-left border-collapse text-[11px] font-mono-code">
              <thead className="bg-[#F8FAFC] text-[#475569] border-b border-[#E2E8F0]">
                <tr>
                  <th className="py-1.5 px-2 font-semibold">Strategy</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Br</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Hit</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Miss</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Acc %</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Flush</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Pen</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Cyc</th>
                  <th className="py-1.5 px-2 font-semibold text-right">CPI</th>
                  <th className="py-1.5 px-2 font-semibold text-right">IPC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-[#172033]">
                {comparisonRows.map((row) => {
                  const isActive = row.strategy === strategy;
                  const accText =
                    row.metrics.branchAccuracyPercent !== null
                      ? `${row.metrics.branchAccuracyPercent.toFixed(1)}%`
                      : 'N/A';
                  return (
                    <tr
                      key={row.strategy}
                      onClick={() => onChangeStrategy(row.strategy)}
                      className={`cursor-pointer transition-colors ${
                        isActive ? 'bg-[#EFF6FF]/70 font-semibold' : 'hover:bg-[#F8FAFC]'
                      }`}
                      title={`Switch to ${row.label} (${row.initialStateLabel})`}
                    >
                      <td className="py-1.5 px-2 font-sans">
                        <div className="flex items-center gap-1.5">
                          <span className={isActive ? 'text-[#1D4ED8] font-semibold' : 'text-[#172033]'}>
                            {row.label}
                          </span>
                          {row.strategy !== 'always-not-taken' && row.strategy !== 'always-taken' && (
                            <span className="text-[10px] font-mono-code text-[#64748B]">
                              ({row.initialStateLabel})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-1.5 px-2 text-right">{row.metrics.totalBranches}</td>
                      <td className="py-1.5 px-2 text-right text-[#15803D]">{row.metrics.correctPredictions}</td>
                      <td className="py-1.5 px-2 text-right text-[#DC2626]">{row.metrics.mispredictions}</td>
                      <td className="py-1.5 px-2 text-right font-semibold">{accText}</td>
                      <td className="py-1.5 px-2 text-right">{row.metrics.flushedSlots}</td>
                      <td className="py-1.5 px-2 text-right">{row.metrics.branchPenaltyCycles}</td>
                      <td className="py-1.5 px-2 text-right">{row.metrics.totalSimulatedCycles}</td>
                      <td className="py-1.5 px-2 text-right">{formatMetricValue(row.metrics.cpi, 2)}</td>
                      <td className="py-1.5 px-2 text-right">{formatMetricValue(row.metrics.ipc, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
