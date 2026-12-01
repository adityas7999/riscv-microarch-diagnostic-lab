import React from 'react';
import { Scenario } from '../types';
import { computePipelineMetrics, formatMetricValue } from '../utils/metrics';

interface TelemetryPanelProps {
  scenario: Scenario;
  currentCycle: number;
  onSelectCycle: (cycle: number) => void;
}

export const TelemetryPanel: React.FC<TelemetryPanelProps> = ({
  scenario,
  currentCycle,
  onSelectCycle,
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
    activeStageCycles,
    totalStageCycles,
    stageUtilizationPercent,
  } = metrics;

  const formattedIpc = formatMetricValue(ipc, 2);
  const formattedCpi = formatMetricValue(cpi, 2);
  const formattedUtilization =
    stageUtilizationPercent !== null ? `${stageUtilizationPercent.toFixed(1)}%` : 'N/A';
  const clampedUtilizationWidth =
    stageUtilizationPercent !== null
      ? Math.max(0, Math.min(100, stageUtilizationPercent))
      : 0;

  return (
    <div
      id="telemetry-panel"
      className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      {/* Header */}
      <div className="flex items-baseline justify-between border-b border-[#E2E8F0] pb-2.5">
        <h2 className="text-[13px] font-semibold text-[#172033]">
          Performance Metrics
        </h2>
        <span className="text-[11px] font-mono-code text-[#64748B]">
          {totalSimulatedCycles > 0
            ? `Inspecting C${currentCycle} / C${totalSimulatedCycles}`
            : 'No trace'}
        </span>
      </div>

      {/* Primary Measurements: IPC & Simulated Cycles */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-[#F8FAFC] px-3 py-2.5 rounded border border-[#E2E8F0]">
          <p className="text-[11px] font-medium text-[#64748B]">IPC (Retired / Cycle)</p>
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
          <p className="text-[11px] font-medium text-[#64748B]">Simulated Cycles</p>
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
            title="Active non-stalled stage-cycles divided by total 5-stage pipeline slots (5 × Simulated Cycles)"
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

      {/* Engineering Measurement Table */}
      <dl className="divide-y divide-[#F1F5F9] border-t border-[#E2E8F0] text-xs">
        <div className="py-2 flex items-center justify-between">
          <dt className="text-[#64748B]">CPI (Cycles / Retired)</dt>
          <dd id="metric-cpi" className="font-mono-code font-semibold text-[#172033]">
            {formattedCpi}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between">
          <dt className="text-[#64748B]">Instructions Retired</dt>
          <dd id="metric-retired" className="font-mono-code font-semibold text-[#172033]">
            {instructionsRetired}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between">
          <dt className="text-[#64748B]">RAW Stall Cycles</dt>
          <dd id="metric-stalls" className={`font-mono-code font-semibold ${stallCycles > 0 ? 'text-[#B45309]' : 'text-[#172033]'}`}>
            {stallCycles}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between">
          <dt className="text-[#64748B]">Forwarding Operations</dt>
          <dd id="metric-forwarding" className={`font-mono-code font-semibold ${forwardingOps > 0 ? 'text-[#6D28D9]' : 'text-[#172033]'}`}>
            {forwardingOps}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between">
          <dt className="text-[#64748B]">Flushed Slots</dt>
          <dd id="metric-flushes" className={`font-mono-code font-semibold ${flushedSlots > 0 ? 'text-[#DC2626]' : 'text-[#172033]'}`}>
            {flushedSlots}
          </dd>
        </div>
      </dl>

      {/* Interactive Cycle Timeline Scrubber */}
      <div className="flex flex-col gap-2 pt-3 border-t border-[#E2E8F0]">
        <div className="flex justify-between items-center text-xs">
          <label htmlFor="timeline-scrubber" className="font-medium text-[#172033]">
            Timeline Scrubber
          </label>
          <span className="font-mono-code font-semibold text-[#2563EB]">
            {totalSimulatedCycles > 0 ? `C${currentCycle} / C${totalSimulatedCycles}` : 'N/A'}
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
          <span>Retired by C{currentCycle}: {retiredAtCurrentCycle}</span>
          <span>C{totalSimulatedCycles}</span>
        </div>
      </div>
    </div>
  );
};
