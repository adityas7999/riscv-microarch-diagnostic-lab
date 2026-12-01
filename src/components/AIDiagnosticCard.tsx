import React from 'react';
import { ArrowRight, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { Scenario } from '../types';

interface AIDiagnosticCardProps {
  scenario: Scenario;
  onApplyPatch?: (patchId: string) => void;
}

export const AIDiagnosticCard: React.FC<AIDiagnosticCardProps> = ({
  scenario,
  onApplyPatch,
}) => {
  const isError = scenario.executionStatus === 'error';
  const isCycleLimit = scenario.executionStatus === 'cycle-limit';
  const isResolved =
    scenario.id === 'forwarding-resolved' ||
    (scenario.isLiveSimulation &&
      scenario.executionStatus === 'halted' &&
      (scenario.stalls ?? 0) === 0 &&
      (scenario.flushes ?? 0) === 0);

  let statusLabel = 'Hazard Note';
  let statusColor = 'text-[#B45309]';
  let StatusIcon = AlertTriangle;

  if (isError) {
    statusLabel = 'Runtime Fault';
    statusColor = 'text-[#DC2626]';
    StatusIcon = XCircle;
  } else if (isCycleLimit) {
    statusLabel = 'Cycle Limit';
    statusColor = 'text-[#B45309]';
    StatusIcon = AlertTriangle;
  } else if (isResolved) {
    statusLabel = scenario.isLiveSimulation ? 'Halted Cleanly' : 'Optimal';
    statusColor = 'text-[#15803D]';
    StatusIcon = CheckCircle2;
  }

  return (
    <div
      id="ai-diagnostic-card"
      className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
        <h2 className="text-[13px] font-semibold text-[#172033]">
          Pipeline Diagnostic
        </h2>
        <span className={`inline-flex items-center gap-1 text-xs font-medium ${statusColor}`}>
          <StatusIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{statusLabel}</span>
        </span>
      </div>

      {/* Diagnostic Subject */}
      <div className="text-xs font-medium text-[#172033]">
        {scenario.title}
      </div>

      {/* Diagnostic Explanation */}
      <p
        id="diagnostic-text"
        className="text-[13px] leading-relaxed text-[#334155] bg-[#F8FAFC] p-3 rounded border border-[#E2E8F0]"
      >
        {scenario.aiDiagnostic}
      </p>

      {/* Recommended Architecture Action */}
      {scenario.recommendedPatchId && onApplyPatch && (
        <button
          id="btn-apply-patch"
          type="button"
          onClick={() => onApplyPatch(scenario.recommendedPatchId!)}
          className="w-full flex items-center justify-center gap-1.5 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE] py-2 px-3 rounded-md transition-colors text-xs font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30"
        >
          <span>{scenario.patchLabel || 'Apply Patch & Simulate'}</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      )}
    </div>
  );
};
