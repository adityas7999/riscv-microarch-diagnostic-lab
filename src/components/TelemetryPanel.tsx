import React from 'react';
import { Scenario } from '../types';
import { computePipelineMetrics, formatMetricValue, PipelineMetrics } from '../utils/metrics';

export interface ForwardingComparisonSummary {
  enabled: PipelineMetrics;
  disabled: PipelineMetrics;
  registersMatch: boolean;
}

interface TelemetryPanelProps {
  scenario: Scenario;
  currentCycle: number;
  onSelectCycle: (cycle: number) => void;
  forwardingComparison?: ForwardingComparisonSummary | null;
}

export const TelemetryPanel: React.FC<TelemetryPanelProps> = ({
  scenario,
  currentCycle,
  onSelectCycle,
  forwardingComparison,
}) => {
  const metrics = computePipelineMetrics(scenario, currentCycle);
  const {
    totalSimulatedCycles,
    instructionsRetired,
    retiredAtCurrentCycle,
    ipc,
    cpi,
    stallCycles,
    flushedSlots,
    forwardingOps,
    totalBranches,
    correctPredictions,
    mispredictions,
    branchAccuracyPercent,
    branchPenaltyCycles,
    activeStageCycles,
    totalStageCycles,
    stageUtilizationPercent,
  } = metrics;

  const formattedIpc = formatMetricValue(ipc, 2);
  const formattedCpi = formatMetricValue(cpi, 2);
  const formattedBranchAccuracy =
    branchAccuracyPercent !== null ? `${branchAccuracyPercent.toFixed(1)}%` : 'N/A';
  const formattedUtilization =
    stageUtilizationPercent !== null ? `${stageUtilizationPercent.toFixed(1)}%` : 'N/A';
  const clampedUtilizationWidth =
    stageUtilizationPercent !== null
      ? Math.max(0, Math.min(100, stageUtilizationPercent))
      : 0;

  const clampedCycle =
    totalSimulatedCycles > 0 ? Math.max(1, Math.min(currentCycle, totalSimulatedCycles)) : 0;
  const hwCycleState = clampedCycle > 0 ? scenario.hardwareStagesPerCycle?.[clampedCycle] : undefined;
  const traceEntry =
    clampedCycle > 0
      ? scenario.pipelineTrace.find((e) => e.cycle === clampedCycle) ?? scenario.pipelineTrace[clampedCycle - 1]
      : undefined;

  const stageRows = (['IF', 'ID', 'EX', 'MEM', 'WB'] as const).map((stg) => {
    const hwStage = hwCycleState?.[stg];
    const traceText = traceEntry?.[stg];
    const text = hwStage?.instText || (traceText && traceText !== '-' ? traceText : 'Idle');
    return {
      stage: stg,
      text,
      status: hwStage?.status || (text === 'Idle' ? 'Idle' : 'Active'),
    };
  });

  const cycleHazards: string[] = [];
  if (hwCycleState?.stallInfo?.stalled) {
    cycleHazards.push(
      hwCycleState.stallInfo.stallType === 'load-use'
        ? 'Load-Use Stall (Bubble inserted)'
        : 'RAW Stall (Bubble inserted)'
    );
  }
  if (hwCycleState?.detectedDependencies && hwCycleState.detectedDependencies.length > 0) {
    cycleHazards.push(...hwCycleState.detectedDependencies);
  } else if (
    !hwCycleState?.stallInfo &&
    hwCycleState?.ID?.status &&
    /stall|hazard|freeze|hold/i.test(hwCycleState.ID.status)
  ) {
    cycleHazards.push(`${hwCycleState.ID.status}: ${hwCycleState.ID.details || ''}`.trim());
  }

  const cycleForwarding: string[] = [];
  if (hwCycleState?.forwardingControl) {
    const { forwardA, forwardB, events } = hwCycleState.forwardingControl;
    if (forwardA !== 'NONE' || forwardB !== 'NONE') {
      cycleForwarding.push(`Mux: FwdA=${forwardA}, FwdB=${forwardB}`);
    }
    for (const ev of events) {
      cycleForwarding.push(`${ev.label} (${ev.operand})`);
    }
  } else if (hwCycleState?.activeForwarding && hwCycleState.activeForwarding.length > 0) {
    cycleForwarding.push(...hwCycleState.activeForwarding);
  }

  const cycleBranchParts: string[] = [];
  if (hwCycleState?.branchPredictionFetch) {
    const fp = hwCycleState.branchPredictionFetch;
    cycleBranchParts.push(
      `IF Pred: ${fp.predictedTaken ? 'Taken' : 'Not Taken'} (${fp.stateLabelAtFetch})`
    );
  }
  if (hwCycleState?.branchResolution) {
    const br = hwCycleState.branchResolution;
    cycleBranchParts.push(
      `EX Resolved: ${br.comparison || `${br.instText} (${br.actualTaken ? 'Taken' : 'Not Taken'})`} · ${
        br.correct ? 'Correct' : `Mispredicted (${br.flushedInstructions} flushed)`
      }`
    );
  }

  return (
    <div
      id="telemetry-panel"
      className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      {/* Section A: Run Summary (Completed Execution) */}
      <div className="flex items-baseline justify-between border-b border-[#E2E8F0] pb-2.5">
        <h2 className="text-[13px] font-semibold text-[#172033]">
          Run Summary
        </h2>
        <span className="text-[11px] font-mono-code text-[#64748B]">
          {totalSimulatedCycles > 0 ? 'Completed Execution' : 'No trace'}
        </span>
      </div>

      {/* Primary Run-Level Measurements: Final IPC & Total Simulated Cycles */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-[#F8FAFC] px-3 py-2.5 rounded border border-[#E2E8F0]">
          <p className="text-[11px] font-medium text-[#64748B]">Final IPC</p>
          <p
            id="metric-ipc"
            className={`text-xl font-mono-code font-semibold mt-0.5 ${
              ipc !== null && ipc >= 0.5 ? 'text-[#15803D]' : 'text-[#172033]'
            }`}
          >
            {formattedIpc}
          </p>
        </div>

        <div className="bg-[#F8FAFC] px-3 py-2.5 rounded border border-[#E2E8F0]">
          <p className="text-[11px] font-medium text-[#64748B]">Total Simulated Cycles</p>
          <p id="metric-cycles" className="text-xl font-mono-code font-semibold text-[#172033] mt-0.5">
            {totalSimulatedCycles}
          </p>
        </div>
      </div>

      {/* Stage Utilization (Active Stage-Cycles / Total Stage-Cycles) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between items-baseline text-xs">
          <span
            className="text-[#64748B]"
            title="Active non-stalled stage-cycles divided by total 5-stage pipeline slots (5 × Total Simulated Cycles)"
          >
            Stage Utilization
          </span>
          <span id="metric-stage-utilization" className="font-mono-code font-semibold text-[#172033]">
            {formattedUtilization}
          </span>
        </div>
        <div className="w-full bg-[#E2E8F0] h-1.5 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-200 ${
              stageUtilizationPercent !== null && stageUtilizationPercent >= 45
                ? 'bg-[#15803D]'
                : stageUtilizationPercent !== null && stageUtilizationPercent >= 30
                ? 'bg-[#2563EB]'
                : 'bg-[#B45309]'
            }`}
            style={{ width: `${clampedUtilizationWidth}%` }}
          />
        </div>
        <div className="text-[11px] font-mono-code text-[#64748B]">
          {activeStageCycles} / {totalStageCycles} active stage-cycles
        </div>
      </div>

      {/* Run Summary Table */}
      <dl className="divide-y divide-[#F1F5F9] border-t border-[#E2E8F0] text-xs">
        <div className="py-1.5 flex items-center justify-between">
          <dt className="text-[#64748B]">Final CPI</dt>
          <dd id="metric-cpi" className="font-mono-code font-semibold text-[#172033]">
            {formattedCpi}
          </dd>
        </div>
        <div className="py-1.5 flex items-center justify-between">
          <dt className="text-[#64748B]">Total Instructions Retired</dt>
          <dd id="metric-retired" className="font-mono-code font-semibold text-[#172033]">
            {instructionsRetired}
          </dd>
        </div>
        <div className="py-1.5 flex items-center justify-between">
          <dt className="text-[#64748B]">Total RAW Stall Cycles</dt>
          <dd id="metric-stalls" className={`font-mono-code font-semibold ${stallCycles > 0 ? 'text-[#B45309]' : 'text-[#172033]'}`}>
            {stallCycles}
          </dd>
        </div>
        <div className="py-1.5 flex items-center justify-between">
          <dt className="text-[#64748B]">Total Forwarding Operations</dt>
          <dd id="metric-forwarding" className={`font-mono-code font-semibold ${forwardingOps > 0 ? 'text-[#6D28D9]' : 'text-[#172033]'}`}>
            {forwardingOps}
          </dd>
        </div>
        <div className="py-1.5 flex items-center justify-between">
          <dt className="text-[#64748B]">Total Flushed Slots</dt>
          <dd id="metric-flushes" className={`font-mono-code font-semibold ${flushedSlots > 0 ? 'text-[#DC2626]' : 'text-[#172033]'}`}>
            {flushedSlots}
          </dd>
        </div>
        <div className="py-1.5 flex items-center justify-between">
          <dt className="text-[#64748B]">Branch Prediction Accuracy</dt>
          <dd id="metric-branch-accuracy" className="font-mono-code font-semibold text-[#2563EB]">
            {formattedBranchAccuracy}
          </dd>
        </div>
        <div className="py-1.5 flex items-center justify-between">
          <dt className="text-[#64748B]">Branches (Correct / Mispred)</dt>
          <dd className="font-mono-code font-semibold text-[#172033]">
            <span id="metric-total-branches">{totalBranches}</span>{' '}
            <span className="text-[#64748B] font-normal">
              (<span id="metric-correct-predictions" className="text-[#15803D] font-semibold">{correctPredictions}</span>
              {' / '}
              <span id="metric-mispredictions" className={mispredictions > 0 ? 'text-[#DC2626] font-semibold' : 'font-semibold'}>{mispredictions}</span>)
            </span>
          </dd>
        </div>
        <div className="py-1.5 flex items-center justify-between">
          <dt className="text-[#64748B]">Branch Penalty Cycles</dt>
          <dd id="metric-branch-penalty" className={`font-mono-code font-semibold ${branchPenaltyCycles > 0 ? 'text-[#DC2626]' : 'text-[#172033]'}`}>
            {branchPenaltyCycles}
          </dd>
        </div>
      </dl>

      {/* Section B: Selected Cycle State & Timeline Scrubber */}
      <div id="selected-cycle-panel" className="flex flex-col gap-2.5 pt-3 border-t border-[#E2E8F0]">
        <div className="flex justify-between items-center text-xs">
          <label htmlFor="timeline-scrubber" className="text-[13px] font-semibold text-[#172033]">
            Selected Cycle
          </label>
          <span className="font-mono-code font-semibold text-[#2563EB]">
            {totalSimulatedCycles > 0 ? `C${clampedCycle} / C${totalSimulatedCycles}` : 'N/A'}
          </span>
        </div>
        <input
          id="timeline-scrubber"
          type="range"
          min="1"
          max={Math.max(1, totalSimulatedCycles)}
          disabled={totalSimulatedCycles <= 1}
          value={Math.min(currentCycle, Math.max(1, totalSimulatedCycles))}
          onChange={(e) => onSelectCycle(parseInt(e.target.value, 10))}
          className="w-full cycle-scrubber cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        />
        <div className="flex justify-between text-[11px] font-mono-code text-[#64748B]">
          <span>C1</span>
          <span id="selected-cycle-retired">
            Retired up to C{clampedCycle}: <strong className="text-[#172033]">{retiredAtCurrentCycle}</strong>
          </span>
          <span>C{totalSimulatedCycles}</span>
        </div>

        {/* Selected Cycle Active Stage Instructions */}
        <div id="selected-cycle-stages" className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2.5 flex flex-col gap-1 text-[11px] font-mono-code">
          {stageRows.map((row) => (
            <div key={row.stage} className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-[#64748B] font-semibold w-8 shrink-0">{row.stage}</span>
              <span className="text-[#172033] truncate flex-1" title={`${row.text} (${row.status})`}>
                {row.text}
              </span>
              <span className="text-[10px] text-[#64748B] shrink-0">{row.status}</span>
            </div>
          ))}
        </div>

        {/* Selected Cycle Hazards, Forwarding & Branch Prediction Info */}
        <div className="flex flex-col gap-1.5 text-[11px]">
          <div id="selected-cycle-hazards" className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2.5 py-1.5">
            <span className="font-semibold text-[#475569]">Hazards (C{clampedCycle}): </span>
            <span className={`font-mono-code ${cycleHazards.length > 0 ? 'text-[#B45309]' : 'text-[#64748B]'}`}>
              {cycleHazards.length > 0 ? cycleHazards.join(' · ') : 'None'}
            </span>
          </div>
          <div id="selected-cycle-forwarding" className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2.5 py-1.5">
            <span className="font-semibold text-[#475569]">Forwarding (C{clampedCycle}): </span>
            <span className={`font-mono-code ${cycleForwarding.length > 0 ? 'text-[#6D28D9]' : 'text-[#64748B]'}`}>
              {cycleForwarding.length > 0 ? cycleForwarding.join(' · ') : 'None'}
            </span>
          </div>
          <div id="selected-cycle-branch" className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2.5 py-1.5">
            <span className="font-semibold text-[#475569]">Branch Pred (C{clampedCycle}): </span>
            <span className={`font-mono-code ${cycleBranchParts.length > 0 ? 'text-[#1D4ED8]' : 'text-[#64748B]'}`}>
              {cycleBranchParts.length > 0 ? cycleBranchParts.join(' · ') : 'None'}
            </span>
          </div>
        </div>
      </div>

      {/* Same-Program Forwarding Comparison (Live Engine) */}
      {forwardingComparison && (
        <div
          id="forwarding-comparison-panel"
          className="flex flex-col gap-2 pt-3 border-t border-[#E2E8F0]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#172033]">
              Forwarding Comparison
            </span>
            <span
              className={`text-[10px] font-mono-code font-medium px-1.5 py-0.5 rounded border ${
                forwardingComparison.registersMatch
                  ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                  : 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]'
              }`}
            >
              {forwardingComparison.registersMatch ? 'Regs Match' : 'Regs Differ'}
            </span>
          </div>
          <div className="overflow-hidden rounded border border-[#E2E8F0] text-[11px] font-mono-code">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E2E8F0]">
                <tr>
                  <th className="py-1.5 px-2 font-medium">Metric</th>
                  <th className="py-1.5 px-2 font-medium text-right text-[#B45309]">Fwd Off</th>
                  <th className="py-1.5 px-2 font-medium text-right text-[#6D28D9]">Fwd On</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-[#172033]">
                <tr>
                  <td className="py-1 px-2 text-[#475569] font-sans">Cycles</td>
                  <td className="py-1 px-2 text-right">{forwardingComparison.disabled.totalSimulatedCycles}</td>
                  <td className="py-1 px-2 text-right font-semibold">{forwardingComparison.enabled.totalSimulatedCycles}</td>
                </tr>
                <tr>
                  <td className="py-1 px-2 text-[#475569] font-sans">RAW Stalls</td>
                  <td className="py-1 px-2 text-right">{forwardingComparison.disabled.stallCycles}</td>
                  <td className="py-1 px-2 text-right font-semibold">{forwardingComparison.enabled.stallCycles}</td>
                </tr>
                <tr>
                  <td className="py-1 px-2 text-[#475569] font-sans">Fwd Ops</td>
                  <td className="py-1 px-2 text-right">{forwardingComparison.disabled.forwardingOps}</td>
                  <td className="py-1 px-2 text-right font-semibold text-[#6D28D9]">{forwardingComparison.enabled.forwardingOps}</td>
                </tr>
                <tr>
                  <td className="py-1 px-2 text-[#475569] font-sans">CPI</td>
                  <td className="py-1 px-2 text-right">{formatMetricValue(forwardingComparison.disabled.cpi, 2)}</td>
                  <td className="py-1 px-2 text-right font-semibold">{formatMetricValue(forwardingComparison.enabled.cpi, 2)}</td>
                </tr>
                <tr>
                  <td className="py-1 px-2 text-[#475569] font-sans">IPC</td>
                  <td className="py-1 px-2 text-right">{formatMetricValue(forwardingComparison.disabled.ipc, 2)}</td>
                  <td className="py-1 px-2 text-right font-semibold text-[#15803D]">{formatMetricValue(forwardingComparison.enabled.ipc, 2)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
