import React, { useMemo, useReducer } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eraser,
  GitFork,
  Play,
  XCircle,
} from 'lucide-react';
import {
  BasicBlock,
  DependencyEdge,
  DependencyKind,
  SCHEDULING_PRESETS,
} from '../scheduling';
import {
  createInitialSchedulerState,
  schedulerReducer,
} from '../state/schedulerState';
import { formatMetricValue } from '../utils/metrics';

const EDGE_COLORS: Record<
  DependencyKind,
  { stroke: string; badgeBg: string; badgeText: string; border: string }
> = {
  RAW: {
    stroke: '#D97706',
    badgeBg: 'bg-[#FFFBEB]',
    badgeText: 'text-[#B45309]',
    border: 'border-[#FDE68A]',
  },
  WAR: {
    stroke: '#2563EB',
    badgeBg: 'bg-[#EFF6FF]',
    badgeText: 'text-[#1D4ED8]',
    border: 'border-[#BFDBFE]',
  },
  WAW: {
    stroke: '#7C3AED',
    badgeBg: 'bg-[#F5F3FF]',
    badgeText: 'text-[#6D28D9]',
    border: 'border-[#DDD6FE]',
  },
  MEM: {
    stroke: '#0F766E',
    badgeBg: 'bg-[#F0FDFA]',
    badgeText: 'text-[#0F766E]',
    border: 'border-[#99F6E4]',
  },
  CONTROL: {
    stroke: '#DC2626',
    badgeBg: 'bg-[#FEF2F2]',
    badgeText: 'text-[#DC2626]',
    border: 'border-[#FECACA]',
  },
};

const BlockDependencySvg: React.FC<{ block: BasicBlock }> = ({ block }) => {
  const n = block.instructions.length;
  const nodeW = 220;
  const nodeH = 34;
  const gapY = 16;
  const padX = 24;
  const padY = 18;
  const totalHeight = Math.max(80, padY * 2 + n * nodeH + Math.max(0, n - 1) * gapY);
  const maxArcOffset = Math.min(180, Math.max(60, block.edges.length * 22));
  const totalWidth = padX * 2 + nodeW + maxArcOffset;

  const getNodeY = (idx: number) => padY + idx * (nodeH + gapY) + nodeH / 2;

  return (
    <div className="border border-[#E2E8F0] rounded bg-[#F8FAFC] p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-[#172033]">{block.name}</span>
        <span className="font-mono-code text-[11px] text-[#64748B]">
          {block.instructions.length} {block.instructions.length === 1 ? 'instruction' : 'instructions'} ·{' '}
          {block.edges.length} {block.edges.length === 1 ? 'edge' : 'edges'}
        </span>
      </div>

      <div className="overflow-x-auto">
        <svg
          width={totalWidth}
          height={totalHeight}
          viewBox={`0 0 ${totalWidth} ${totalHeight}`}
          className="block"
          role="img"
          aria-label={`Dependency DAG for ${block.name}`}
        >
          <defs>
            {(['RAW', 'WAR', 'WAW', 'MEM', 'CONTROL'] as DependencyKind[]).map((kind) => (
              <marker
                key={kind}
                id={`sched-arrow-${block.id}-${kind}`}
                markerWidth="7"
                markerHeight="7"
                refX="6"
                refY="3.5"
                orient="auto"
              >
                <polygon points="0 0, 7 3.5, 0 7" fill={EDGE_COLORS[kind].stroke} />
              </marker>
            ))}
          </defs>

          {block.edges.map((edge, idx) => {
            const y1 = getNodeY(edge.fromIndex);
            const y2 = getNodeY(edge.toIndex);
            const xStart = padX + nodeW;
            const span = Math.max(1, edge.toIndex - edge.fromIndex);
            const curveDepth = 26 + (idx % 5) * 14 + (span - 1) * 14;
            const ctrlX = Math.min(totalWidth - 18, xStart + curveDepth);
            const color = EDGE_COLORS[edge.kind].stroke;
            const labelX = Math.min(totalWidth - 28, xStart + curveDepth * 0.72);
            const labelY = (y1 + y2) / 2;

            return (
              <g key={edge.id}>
                <path
                  d={`M ${xStart} ${y1} C ${ctrlX} ${y1}, ${ctrlX} ${y2}, ${xStart + 3} ${y2}`}
                  fill="none"
                  stroke={color}
                  strokeWidth="1.6"
                  markerEnd={`url(#sched-arrow-${block.id}-${edge.kind})`}
                />
                <text
                  x={labelX}
                  y={labelY - 3}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                  fill={color}
                >
                  {edge.kind}
                </text>
              </g>
            );
          })}

          {block.instructions.map((inst, idx) => {
            const y = padY + idx * (nodeH + gapY);
            return (
              <g key={inst.programIndex}>
                <rect
                  x={padX}
                  y={y}
                  width={nodeW}
                  height={nodeH}
                  rx="4"
                  fill="#FFFFFF"
                  stroke={inst.isBranch ? '#FECACA' : '#CBD5E1'}
                  strokeWidth="1.2"
                />
                <text
                  x={padX + 10}
                  y={y + 21}
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                  fill="#172033"
                >
                  #{inst.programIndex + 1} {inst.parsed.text}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

export const SchedulerPage: React.FC = () => {
  const [state, dispatch] = useReducer(schedulerReducer, undefined, createInitialSchedulerState);
  const { editorCode, selectedExampleId, forwardingEnabled, report, errors, isDirtySinceLastAnalyze } =
    state;

  const canAnalyze = editorCode.trim().length > 0;

  const movedProgramIndices = useMemo(() => {
    const set = new Set<number>();
    if (!report) return set;
    for (const d of report.schedule.decisions) {
      set.add(d.programIndex);
    }
    return set;
  }, [report]);

  const allDirectedEdges: DependencyEdge[] = useMemo(() => {
    if (!report) return [];
    return [
      ...report.schedule.graph.intraBlockEdges,
      ...report.schedule.graph.crossBlockControlEdges,
    ];
  }, [report]);

  const dependencyCounts = useMemo(() => {
    const counts: Record<DependencyKind, number> = {
      RAW: 0,
      WAR: 0,
      WAW: 0,
      MEM: 0,
      CONTROL: 0,
    };
    for (const e of allDirectedEdges) {
      counts[e.kind] += 1;
    }
    return counts;
  }, [allDirectedEdges]);

  const speedupText =
    report && report.performance.speedup !== null
      ? `${report.performance.speedup.toFixed(2)}x`
      : 'N/A';
  const reductionText =
    report && report.performance.cycleReductionPercent !== null
      ? `${report.performance.cycleReductionPercent.toFixed(1)}%`
      : 'N/A';

  return (
    <main
      id="scheduler-page"
      className="max-w-[1640px] mx-auto w-full px-4 sm:px-6 py-5 flex flex-col gap-5 flex-1"
    >
      {/* Page Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-wrap items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="min-w-0">
          <h1 className="text-base font-semibold text-[#172033] flex items-center gap-2">
            <GitFork className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span>Instruction Scheduler</span>
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Enter assembly code to analyze instruction dependencies and scheduling opportunities.
          </p>
        </div>

        {/* Independent Scheduler Forwarding Setting */}
        <div
          className="inline-flex rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 gap-0.5"
          role="group"
          aria-label="Scheduler Target Forwarding Configuration"
        >
          <button
            id="btn-sched-fwd-disabled"
            type="button"
            onClick={() => dispatch({ type: 'SET_FORWARDING', forwardingEnabled: false })}
            aria-pressed={!forwardingEnabled}
            className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              !forwardingEnabled
                ? 'bg-white text-[#B45309] border border-[#E2E8F0] font-semibold'
                : 'text-[#64748B] hover:text-[#172033] border border-transparent'
            }`}
          >
            Forwarding Disabled
          </button>
          <button
            id="btn-sched-fwd-enabled"
            type="button"
            onClick={() => dispatch({ type: 'SET_FORWARDING', forwardingEnabled: true })}
            aria-pressed={forwardingEnabled}
            className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              forwardingEnabled
                ? 'bg-white text-[#6D28D9] border border-[#E2E8F0] font-semibold'
                : 'text-[#64748B] hover:text-[#172033] border border-transparent'
            }`}
          >
            Forwarding Enabled
          </button>
        </div>
      </div>

      {/* Input Workspace (Always Visible; Initial State Blank) */}
      <section className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
          <label htmlFor="sched-assembly-input" className="text-[13px] font-semibold text-[#172033]">
            Assembly Input
          </label>
          <div className="flex items-center gap-2">
            <select
              id="sched-preset-select"
              aria-label="Load Example Assembly"
              value={selectedExampleId}
              onChange={(e) => {
                if (e.target.value) {
                  dispatch({ type: 'LOAD_EXAMPLE', exampleId: e.target.value });
                }
              }}
              className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-2.5 py-1.5 text-xs text-[#172033] outline-none focus:border-[#2563EB] cursor-pointer"
            >
              <option value="">Load Example...</option>
              {SCHEDULING_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <button
              id="btn-clear-scheduler"
              type="button"
              onClick={() => dispatch({ type: 'CLEAR' })}
              disabled={!editorCode && !report && errors.length === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] disabled:opacity-40 text-xs font-medium text-[#334155] cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>

            <button
              id="btn-analyze-schedule"
              type="button"
              disabled={!canAnalyze}
              onClick={() => dispatch({ type: 'ANALYZE' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-white text-xs font-medium cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Analyze</span>
            </button>
          </div>
        </div>

        <textarea
          id="sched-assembly-input"
          value={editorCode}
          onChange={(e) => dispatch({ type: 'SET_CODE', code: e.target.value })}
          rows={8}
          spellCheck={false}
          placeholder="Enter assembly code to analyze instruction dependencies and scheduling opportunities."
          className="w-full p-3 rounded border border-[#E2E8F0] bg-[#F8FAFC] font-mono-code text-xs text-[#172033] leading-6 outline-none focus:border-[#2563EB] resize-y"
        />

        {errors.length > 0 && (
          <div
            id="sched-error-panel"
            role="alert"
            className="rounded border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] font-mono-code flex flex-col gap-1"
          >
            {errors.map((err, i) => (
              <div key={i}>
                Line {err.line}: {err.message}
              </div>
            ))}
          </div>
        )}

        {report && isDirtySinceLastAnalyze && (
          <div className="text-xs text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded px-3 py-2">
            Input or configuration changed since last analysis. Click Analyze to refresh results.
          </div>
        )}
      </section>

      {/* Blank State Guidance (Before Analyze) */}
      {!report ? (
        <section
          id="sched-empty-state"
          className="bg-white border border-[#E2E8F0] rounded-md p-6 text-center text-xs text-[#64748B] shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          No analysis results yet. Enter RV32I assembly code (or select an optional example) and click{' '}
          <strong className="text-[#172033]">Analyze</strong> to inspect dependencies, the basic-block DAG, and static scheduling performance.
        </section>
      ) : (
        <div id="sched-results-container" className="flex flex-col gap-5">
          {/* Performance Comparison & Architectural Equivalence */}
          <section className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
              <h2 className="text-[13px] font-semibold text-[#172033]">
                Performance Comparison &amp; Correctness Validation
              </h2>
              <span
                id="sched-correctness-badge"
                className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded border ${
                  report.correctness.valid && !report.rejectedForIncorrectness
                    ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                    : 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]'
                }`}
              >
                {report.correctness.valid ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Architectural State Verified</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Schedule Rejected</span>
                  </>
                )}
              </span>
            </div>

            {report.rejectedForIncorrectness && report.rejectionReason && (
              <div className="rounded border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{report.rejectionReason}</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2.5">
                <div className="text-[11px] text-[#64748B]">Speedup</div>
                <div
                  id="sched-metric-speedup"
                  className={`text-lg font-mono-code font-semibold mt-0.5 ${
                    report.performance.improved ? 'text-[#15803D]' : 'text-[#172033]'
                  }`}
                >
                  {speedupText}
                </div>
              </div>
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2.5">
                <div className="text-[11px] text-[#64748B]">Cycle Reduction</div>
                <div
                  id="sched-metric-reduction"
                  className={`text-lg font-mono-code font-semibold mt-0.5 ${
                    report.performance.improved ? 'text-[#15803D]' : 'text-[#172033]'
                  }`}
                >
                  {reductionText}
                </div>
              </div>
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2.5">
                <div className="text-[11px] text-[#64748B]">Detected Edges</div>
                <div className="text-xs font-mono-code font-semibold mt-1.5 text-[#172033]">
                  RAW {dependencyCounts.RAW} · WAR {dependencyCounts.WAR} · WAW {dependencyCounts.WAW} · MEM{' '}
                  {dependencyCounts.MEM} · CTRL {dependencyCounts.CONTROL}
                </div>
              </div>
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2.5">
                <div className="text-[11px] text-[#64748B]">Equivalence Check</div>
                <div className="text-xs font-mono-code font-semibold mt-1.5 text-[#172033]">
                  {report.correctness.registersMatch &&
                  report.correctness.memoryMatch &&
                  report.correctness.statusMatch
                    ? 'Registers, Memory & Status Match'
                    : 'Mismatch Detected'}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded border border-[#E2E8F0]">
              <table id="sched-comparison-table" className="w-full text-left border-collapse text-xs font-mono-code">
                <thead className="bg-[#F8FAFC] text-[#475569] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="py-2 px-3 font-semibold font-sans">Pipeline Metric</th>
                    <th className="py-2 px-3 font-semibold text-right">Original</th>
                    <th className="py-2 px-3 font-semibold text-right">Scheduled</th>
                    <th className="py-2 px-3 font-semibold text-right">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-[#172033]">
                  <tr>
                    <td className="py-1.5 px-3 font-sans text-[#475569]">Total Simulated Cycles</td>
                    <td className="py-1.5 px-3 text-right">{report.performance.original.totalSimulatedCycles}</td>
                    <td className="py-1.5 px-3 text-right font-semibold">{report.performance.scheduled.totalSimulatedCycles}</td>
                    <td className="py-1.5 px-3 text-right text-[#64748B]">
                      {report.performance.scheduled.totalSimulatedCycles - report.performance.original.totalSimulatedCycles}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-sans text-[#475569]">Instructions Retired</td>
                    <td className="py-1.5 px-3 text-right">{report.performance.original.instructionsRetired}</td>
                    <td className="py-1.5 px-3 text-right font-semibold">{report.performance.scheduled.instructionsRetired}</td>
                    <td className="py-1.5 px-3 text-right text-[#64748B]">
                      {report.performance.scheduled.instructionsRetired - report.performance.original.instructionsRetired}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-sans text-[#475569]">RAW Stall Cycles</td>
                    <td className="py-1.5 px-3 text-right">{report.performance.original.stallCycles}</td>
                    <td className="py-1.5 px-3 text-right font-semibold">{report.performance.scheduled.stallCycles}</td>
                    <td className="py-1.5 px-3 text-right text-[#64748B]">
                      {report.performance.scheduled.stallCycles - report.performance.original.stallCycles}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-sans text-[#475569]">Forwarding Operations</td>
                    <td className="py-1.5 px-3 text-right">{report.performance.original.forwardingOps}</td>
                    <td className="py-1.5 px-3 text-right font-semibold">{report.performance.scheduled.forwardingOps}</td>
                    <td className="py-1.5 px-3 text-right text-[#64748B]">
                      {report.performance.scheduled.forwardingOps - report.performance.original.forwardingOps}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-sans text-[#475569]">CPI</td>
                    <td className="py-1.5 px-3 text-right">{formatMetricValue(report.performance.original.cpi, 2)}</td>
                    <td className="py-1.5 px-3 text-right font-semibold">{formatMetricValue(report.performance.scheduled.cpi, 2)}</td>
                    <td className="py-1.5 px-3 text-right text-[#64748B]">-</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-sans text-[#475569]">IPC</td>
                    <td className="py-1.5 px-3 text-right">{formatMetricValue(report.performance.original.ipc, 2)}</td>
                    <td className="py-1.5 px-3 text-right font-semibold text-[#15803D]">{formatMetricValue(report.performance.scheduled.ipc, 2)}</td>
                    <td className="py-1.5 px-3 text-right text-[#64748B]">-</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p id="sched-performance-note" className="text-xs text-[#334155] bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-2">
              {report.performance.summaryNote}
            </p>
          </section>

          {/* Original Assembly, Scheduled Assembly, Explanations */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                <h2 className="text-[13px] font-semibold text-[#172033]">Original Assembly</h2>
                <span className="text-[11px] font-mono-code text-[#64748B]">
                  {report.schedule.graph.allInstructions.length} insts
                </span>
              </div>
              <div id="sched-original-code" className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3 font-mono-code text-xs flex flex-col gap-1 max-h-[280px] overflow-y-auto">
                {report.schedule.blockResults.map((br) => (
                  <React.Fragment key={br.blockId}>
                    <div className="text-[10px] font-sans font-semibold text-[#64748B] mt-1 first:mt-0">
                      {br.blockName}
                    </div>
                    {br.originalOrder.map((inst) => (
                      <div
                        key={inst.programIndex}
                        className={`px-2 py-0.5 rounded flex items-center justify-between gap-2 ${
                          movedProgramIndices.has(inst.programIndex)
                            ? 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
                            : 'text-[#172033]'
                        }`}
                      >
                        <span>
                          <span className="text-[#94A3B8] mr-2">#{inst.programIndex + 1}</span>
                          {inst.parsed.text}
                        </span>
                        {movedProgramIndices.has(inst.programIndex) && (
                          <span className="text-[10px] font-sans font-medium text-[#B45309]">Moved</span>
                        )}
                      </div>
                    ))}
                  </React.Fragment>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                <h2 className="text-[13px] font-semibold text-[#172033]">Scheduled Assembly</h2>
                <span className="text-[11px] font-mono-code text-[#64748B]">
                  {report.schedule.wasReordered && !report.rejectedForIncorrectness ? 'Reordered' : 'Original Order'}
                </span>
              </div>
              <div id="sched-scheduled-code" className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3 font-mono-code text-xs flex flex-col gap-1 max-h-[280px] overflow-y-auto">
                {report.schedule.blockResults.map((br) => {
                  const displayOrder = report.rejectedForIncorrectness ? br.originalOrder : br.scheduledOrder;
                  return (
                    <React.Fragment key={br.blockId}>
                      <div className="text-[10px] font-sans font-semibold text-[#64748B] mt-1 first:mt-0">
                        {br.blockName}
                      </div>
                      {displayOrder.map((inst, newIdx) => {
                        const delta = newIdx - inst.localIndex;
                        return (
                          <div
                            key={inst.programIndex}
                            className={`px-2 py-0.5 rounded flex items-center justify-between gap-2 ${
                              delta !== 0 && !report.rejectedForIncorrectness
                                ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] font-medium'
                                : 'text-[#172033]'
                            }`}
                          >
                            <span>
                              <span className="text-[#94A3B8] mr-2">#{inst.programIndex + 1}</span>
                              {inst.parsed.text}
                            </span>
                            {delta !== 0 && !report.rejectedForIncorrectness && (
                              <span className="text-[10px] font-mono-code text-[#2563EB]">
                                {delta < 0 ? `${delta}` : `+${delta}`} slot
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                <h2 className="text-[13px] font-semibold text-[#172033]">Scheduling Decisions</h2>
                <span className="text-[11px] font-mono-code text-[#64748B]">
                  {report.schedule.decisions.length} moved
                </span>
              </div>
              <ul id="sched-explanations" className="flex flex-col gap-2 text-xs text-[#334155] max-h-[280px] overflow-y-auto">
                {report.schedule.explanations.map((line, idx) => (
                  <li
                    key={idx}
                    className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-2 leading-relaxed"
                  >
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Dependency Graph */}
          <section className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
              <h2 className="text-[13px] font-semibold text-[#172033]">
                Dependency Graph (Per-Basic-Block DAG)
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-code">
                {(['RAW', 'WAR', 'WAW', 'MEM', 'CONTROL'] as DependencyKind[]).map((kind) => (
                  <span
                    key={kind}
                    className={`px-1.5 py-0.5 rounded border ${EDGE_COLORS[kind].badgeBg} ${EDGE_COLORS[kind].badgeText} ${EDGE_COLORS[kind].border}`}
                  >
                    {kind}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {report.schedule.graph.blocks.map((block) => (
                <BlockDependencySvg key={block.id} block={block} />
              ))}
            </div>

            {allDirectedEdges.length > 0 && (
              <div className="flex flex-col gap-1.5 pt-2 border-t border-[#E2E8F0]">
                <span className="text-xs font-semibold text-[#172033]">
                  Detected Dependencies ({allDirectedEdges.length})
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-[200px] overflow-y-auto text-[11px]">
                  {allDirectedEdges.map((edge) => (
                    <div
                      key={edge.id}
                      className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2.5 py-1.5 flex items-center gap-2"
                    >
                      <span
                        className={`px-1.5 py-0.5 rounded border font-mono-code text-[10px] font-semibold shrink-0 ${EDGE_COLORS[edge.kind].badgeBg} ${EDGE_COLORS[edge.kind].badgeText} ${EDGE_COLORS[edge.kind].border}`}
                      >
                        {edge.kind}
                      </span>
                      <span className="font-mono-code text-[#172033] truncate" title={edge.reason}>
                        #{edge.fromProgramIndex + 1} {edge.fromText} {'->'} #{edge.toProgramIndex + 1}{' '}
                        {edge.toText} ({edge.resource})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Dependency Analysis Table */}
          <section className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
              <h2 className="text-[13px] font-semibold text-[#172033]">
                Scheduling Analysis Table
              </h2>
              <span className="text-[11px] font-mono-code text-[#64748B]">
                {report.schedule.tableRows.length} rows
              </span>
            </div>
            <div className="overflow-x-auto rounded border border-[#E2E8F0]">
              <table id="sched-dependency-table" className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#F8FAFC] text-[#475569] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Instruction</th>
                    <th className="py-2 px-3 font-semibold">Source Registers</th>
                    <th className="py-2 px-3 font-semibold">Destination Register</th>
                    <th className="py-2 px-3 font-semibold">Dependency</th>
                    <th className="py-2 px-3 font-semibold">Scheduling Constraints</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-[#172033]">
                  {report.schedule.tableRows.map((row) => (
                    <tr key={row.programIndex} className="hover:bg-[#F8FAFC]">
                      <td className="py-2 px-3 font-mono-code font-medium whitespace-nowrap">
                        <span className="text-[#94A3B8] mr-1.5">#{row.programIndex + 1}</span>
                        {row.instruction}
                      </td>
                      <td className="py-2 px-3 font-mono-code text-[#15803D]">{row.sourceRegisters}</td>
                      <td className="py-2 px-3 font-mono-code text-[#1D4ED8]">{row.destinationRegister}</td>
                      <td className="py-2 px-3 font-mono-code text-[11px] text-[#334155]">
                        {row.dependencies}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[#475569]">
                        {row.schedulingConstraints}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </main>
  );
};
