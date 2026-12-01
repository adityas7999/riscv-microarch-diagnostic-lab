import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FlaskConical,
  Play,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  BranchPredictionStrategy,
  BranchPredictorInitialState,
  normalizeInitialStateForStrategy,
} from '../simulator';
import { formatMetricValue } from '../utils/metrics';
import {
  EXPERIMENT_WORKLOAD_PRESETS,
  ExperimentCategoryId,
  ExperimentRunMeasurement,
  exportReportToCsv,
  exportReportToJson,
  runControlledExperiment,
  triggerFileDownload,
} from '../experiments';

interface ExperimentLabViewProps {
  onBackToPipeline?: () => void;
}

const CATEGORIES: Array<{ id: ExperimentCategoryId; label: string }> = [
  { id: 'data-hazard-forwarding', label: 'A. Data Hazard & Forwarding' },
  { id: 'branch-prediction', label: 'B. Branch Prediction' },
  { id: 'instruction-scheduling', label: 'C. Instruction Scheduling' },
  { id: 'workload-characterization', label: 'D. Workload Characterization' },
];

export const ExperimentLabView: React.FC<ExperimentLabViewProps> = ({
  onBackToPipeline,
}) => {
  const [category, setCategory] = useState<ExperimentCategoryId>('data-hazard-forwarding');
  const categoryPresets = useMemo(
    () => EXPERIMENT_WORKLOAD_PRESETS.filter((p) => p.category === category),
    [category]
  );

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    EXPERIMENT_WORKLOAD_PRESETS[0].id
  );
  const [draftCode, setDraftCode] = useState<string>(EXPERIMENT_WORKLOAD_PRESETS[0].code);
  const [submittedCustomCode, setSubmittedCustomCode] = useState<string | undefined>(undefined);

  // Controlled hardware parameters
  const [forwardingEnabled, setForwardingEnabled] = useState<boolean>(true);
  const [branchStrategy, setBranchStrategy] =
    useState<BranchPredictionStrategy>('always-not-taken');
  const [branchInitialState, setBranchInitialState] =
    useState<BranchPredictorInitialState>('WEAKLY_NOT_TAKEN');

  // Switch category and reset stale experiment state cleanly
  const handleSelectCategory = (nextCat: ExperimentCategoryId) => {
    setCategory(nextCat);
    const firstPreset = EXPERIMENT_WORKLOAD_PRESETS.find((p) => p.category === nextCat);
    setSelectedPresetId(firstPreset?.id ?? '');
    setDraftCode(firstPreset?.code ?? '');
    setSubmittedCustomCode(undefined);
  };

  // Switch preset and reset stale custom overrides
  const handleSelectPreset = (presetId: string) => {
    const found = categoryPresets.find((p) => p.id === presetId);
    setSelectedPresetId(presetId);
    setDraftCode(found?.code ?? '');
    setSubmittedCustomCode(undefined);
  };

  const report = useMemo(
    () =>
      runControlledExperiment(category, {
        forwardingEnabled,
        branchPredictionStrategy: branchStrategy,
        branchPredictorInitialState: branchInitialState,
        workloadPresetId: selectedPresetId,
        customCode: category === 'workload-characterization' ? undefined : submittedCustomCode,
      }),
    [
      category,
      forwardingEnabled,
      branchStrategy,
      branchInitialState,
      selectedPresetId,
      submittedCustomCode,
    ]
  );

  const allRuns: ExperimentRunMeasurement[] = [report.baseline, ...report.variants];
  const maxCycles = Math.max(1, ...allRuns.map((r) => r.metrics.totalSimulatedCycles));
  const maxCpi = Math.max(1, ...allRuns.map((r) => r.metrics.cpi ?? 0));
  const maxIpc = Math.max(0.5, ...allRuns.map((r) => r.metrics.ipc ?? 0));
  const maxStallAndPenalty = Math.max(
    1,
    ...allRuns.map((r) => r.metrics.stallCycles + r.metrics.branchPenaltyCycles)
  );
  const anyBranches = allRuns.some((r) => r.metrics.totalBranches > 0);

  return (
    <main
      id="experiment-lab-view"
      className="max-w-[1640px] mx-auto w-full px-4 sm:px-6 py-5 flex flex-col gap-5 flex-1"
    >
      {/* Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-wrap items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-center gap-3 min-w-0">
          {onBackToPipeline && (
            <button
              id="btn-exp-back-pipeline"
              type="button"
              onClick={onBackToPipeline}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-xs font-medium text-[#172033] cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Pipeline</span>
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-[#172033] flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>ACA Performance Experiment Lab</span>
            </h2>
            <p className="text-xs text-[#64748B]">
              Controlled microarchitecture experiments powered directly by the 5-stage RV32I pipeline engine.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            id="btn-export-csv"
            type="button"
            onClick={() =>
              triggerFileDownload(
                `${report.experimentId}.csv`,
                exportReportToCsv(report),
                'text/csv;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#172033] cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#475569]" />
            <span>Export CSV</span>
          </button>
          <button
            id="btn-export-json"
            type="button"
            onClick={() =>
              triggerFileDownload(
                `${report.experimentId}.json`,
                exportReportToJson(report),
                'application/json;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div
        id="exp-category-tabs"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
        role="tablist"
        aria-label="Experiment Categories"
      >
        {CATEGORIES.map((cat) => {
          const active = cat.id === category;
          return (
            <button
              key={cat.id}
              id={`tab-${cat.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectCategory(cat.id)}
              className={`px-3.5 py-2.5 rounded-md border text-left text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8] font-semibold'
                  : 'bg-white border-[#E2E8F0] text-[#334155] hover:bg-[#F8FAFC]'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Controlled Configuration & Workload Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Controls + Assembly */}
        <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <h3 className="text-[13px] font-semibold text-[#172033]">
              Controlled Parameters &amp; Workload
            </h3>
            <span className="text-[11px] font-mono-code text-[#64748B]">
              Reset Before Every Run
            </span>
          </div>

          {/* Workload Preset Selector (for A, B, C) */}
          {category !== 'workload-characterization' && categoryPresets.length > 0 && (
            <div className="flex flex-col gap-1">
              <label htmlFor="exp-workload-select" className="text-[11px] font-medium text-[#475569]">
                Benchmark Workload
              </label>
              <select
                id="exp-workload-select"
                value={selectedPresetId}
                onChange={(e) => handleSelectPreset(e.target.value)}
                className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2.5 py-1.5 text-xs text-[#172033] outline-none cursor-pointer"
              >
                {categoryPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Controlled Hardware Knobs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {category !== 'data-hazard-forwarding' && (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-[#475569]">
                  Constant: Data Forwarding
                </span>
                <div className="inline-flex rounded border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 gap-0.5">
                  <button
                    type="button"
                    onClick={() => setForwardingEnabled(false)}
                    className={`flex-1 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      !forwardingEnabled
                        ? 'bg-white text-[#B45309] border border-[#E2E8F0] font-semibold'
                        : 'text-[#64748B]'
                    }`}
                  >
                    Disabled
                  </button>
                  <button
                    type="button"
                    onClick={() => setForwardingEnabled(true)}
                    className={`flex-1 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      forwardingEnabled
                        ? 'bg-white text-[#6D28D9] border border-[#E2E8F0] font-semibold'
                        : 'text-[#64748B]'
                    }`}
                  >
                    Enabled
                  </button>
                </div>
              </div>
            )}

            {category !== 'branch-prediction' ? (
              <div className="flex flex-col gap-1">
                <label htmlFor="exp-bp-select" className="text-[11px] font-medium text-[#475569]">
                  Constant: Branch Predictor
                </label>
                <select
                  id="exp-bp-select"
                  value={branchStrategy}
                  onChange={(e) =>
                    setBranchStrategy(e.target.value as BranchPredictionStrategy)
                  }
                  className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2 py-1.5 text-xs text-[#172033] outline-none cursor-pointer"
                >
                  <option value="always-not-taken">Always Not Taken</option>
                  <option value="always-taken">Always Taken</option>
                  <option value="1-bit">1-Bit Predictor</option>
                  <option value="2-bit">2-Bit Predictor</option>
                </select>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <label htmlFor="exp-init-bp-state" className="text-[11px] font-medium text-[#475569]">
                  Initial Dynamic State (1-bit / 2-bit)
                </label>
                <select
                  id="exp-init-bp-state"
                  value={normalizeInitialStateForStrategy('2-bit', branchInitialState)}
                  onChange={(e) =>
                    setBranchInitialState(e.target.value as BranchPredictorInitialState)
                  }
                  className="bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2 py-1.5 text-xs text-[#172033] outline-none cursor-pointer"
                >
                  <option value="STRONGLY_NOT_TAKEN">Strongly Not Taken (00) / NT (0)</option>
                  <option value="WEAKLY_NOT_TAKEN">Weakly Not Taken (01) / NT (0)</option>
                  <option value="WEAKLY_TAKEN">Weakly Taken (10) / T (1)</option>
                  <option value="STRONGLY_TAKEN">Strongly Taken (11) / T (1)</option>
                </select>
              </div>
            )}
          </div>

          {/* Assembly Editor (editable for A, B, C; suite preview for D) */}
          {category !== 'workload-characterization' ? (
            <>
              <textarea
                id="exp-assembly-input"
                value={draftCode}
                onChange={(e) => setDraftCode(e.target.value)}
                rows={8}
                spellCheck={false}
                className="w-full p-2.5 rounded border border-[#E2E8F0] bg-[#F8FAFC] font-mono-code text-xs text-[#172033] leading-5 outline-none focus:border-[#2563EB] resize-y"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  id="btn-exp-reset-preset"
                  type="button"
                  onClick={() => handleSelectPreset(selectedPresetId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs text-[#475569] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Preset</span>
                </button>
                <button
                  id="btn-exp-run-custom"
                  type="button"
                  onClick={() => setSubmittedCustomCode(draftCode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Run Controlled Experiment</span>
                </button>
              </div>
            </>
          ) : (
            <pre className="p-2.5 rounded border border-[#E2E8F0] bg-[#F8FAFC] font-mono-code text-[11px] text-[#334155] max-h-[220px] overflow-y-auto whitespace-pre-wrap">
              {report.assemblyCode}
            </pre>
          )}

          {/* Controlled Constants Strip */}
          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#E2E8F0] text-[10px] font-mono-code text-[#475569]">
            {Object.entries(report.sharedInitialConditions.controlledConstants).map(([k, v]) => (
              <span key={k} className="px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0]">
                {k}={String(v)}
              </span>
            ))}
          </div>
        </div>

        {/* Performance Metrics & Comparison Table */}
        <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <h3 className="text-[13px] font-semibold text-[#172033]">
              Measured Pipeline Metrics &amp; Comparison
            </h3>
            <span className="text-[11px] font-mono-code text-[#64748B]">
              {allRuns.length} configurations executed
            </span>
          </div>

          <div className="overflow-x-auto rounded border border-[#E2E8F0]">
            <table id="exp-metrics-table" className="w-full text-left border-collapse text-[11px] font-mono-code">
              <thead className="bg-[#F8FAFC] text-[#475569] border-b border-[#E2E8F0]">
                <tr>
                  <th className="py-2 px-2.5 font-semibold font-sans">Configuration</th>
                  <th className="py-2 px-2 font-semibold text-right">Cyc</th>
                  <th className="py-2 px-2 font-semibold text-right">Ret</th>
                  <th className="py-2 px-2 font-semibold text-right">CPI</th>
                  <th className="py-2 px-2 font-semibold text-right">IPC</th>
                  <th className="py-2 px-2 font-semibold text-right">RAW</th>
                  <th className="py-2 px-2 font-semibold text-right">CtrlPen</th>
                  <th className="py-2 px-2 font-semibold text-right">Fwd</th>
                  <th className="py-2 px-2 font-semibold text-right">Miss</th>
                  <th className="py-2 px-2 font-semibold text-right">Flush</th>
                  <th className="py-2 px-2 font-semibold text-right">Speedup</th>
                  <th className="py-2 px-2 font-semibold text-right">CycRed%</th>
                  <th className="py-2 px-2 font-semibold text-right">CPIRed%</th>
                  <th className="py-2 px-2 font-semibold text-center">Equiv</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-[#172033]">
                {allRuns.map((run) => {
                  const cmp = report.comparisons.find((c) => c.runId === run.runId);
                  const m = run.metrics;
                  return (
                    <tr key={run.runId} className={run.isBaseline ? 'bg-[#F8FAFC]/70' : 'hover:bg-[#F8FAFC]'}>
                      <td className="py-2 px-2.5 font-sans font-medium whitespace-nowrap">
                        {run.label}
                      </td>
                      <td className="py-2 px-2 text-right font-semibold">{m.totalSimulatedCycles}</td>
                      <td className="py-2 px-2 text-right">{m.instructionsRetired}</td>
                      <td className="py-2 px-2 text-right">{formatMetricValue(m.cpi, 2)}</td>
                      <td className="py-2 px-2 text-right text-[#15803D] font-semibold">{formatMetricValue(m.ipc, 2)}</td>
                      <td className="py-2 px-2 text-right text-[#B45309]">{m.stallCycles}</td>
                      <td className="py-2 px-2 text-right text-[#DC2626]">{m.branchPenaltyCycles}</td>
                      <td className="py-2 px-2 text-right text-[#6D28D9]">{m.forwardingOps}</td>
                      <td className="py-2 px-2 text-right">{m.mispredictions}</td>
                      <td className="py-2 px-2 text-right">{m.flushedSlots}</td>
                      <td className="py-2 px-2 text-right font-semibold">
                        {run.isBaseline ? '1.00x' : cmp?.speedup !== null ? `${cmp!.speedup.toFixed(2)}x` : 'N/A'}
                      </td>
                      <td className="py-2 px-2 text-right">
                        {run.isBaseline ? '0.0%' : cmp?.cycleReductionPercent !== null ? `${cmp!.cycleReductionPercent.toFixed(1)}%` : 'N/A'}
                      </td>
                      <td className="py-2 px-2 text-right">
                        {run.isBaseline ? '0.0%' : cmp?.cpiImprovementPercent !== null ? `${cmp!.cpiImprovementPercent.toFixed(1)}%` : 'N/A'}
                      </td>
                      <td className="py-2 px-2 text-center">
                        {run.isBaseline ? (
                          <span className="text-[#64748B]">Base</span>
                        ) : !cmp?.equivalenceRequired ? (
                          <span className="text-[#64748B]">N/A</span>
                        ) : cmp.equivalence?.valid ? (
                          <span className="inline-flex items-center gap-0.5 text-[#15803D] font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            PASS
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-[#DC2626] font-semibold">
                            <XCircle className="w-3 h-3" />
                            FAIL
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Engineering-Oriented Bar Visualizations (strictly from real measurements) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {/* Execution Cycle Comparison */}
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3 flex flex-col gap-2">
              <span className="text-xs font-semibold text-[#172033]">Execution Cycle Comparison</span>
              {allRuns.map((r) => {
                const pct = (r.metrics.totalSimulatedCycles / maxCycles) * 100;
                return (
                  <div key={r.runId} className="flex flex-col gap-0.5 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-[#334155] truncate">{r.label}</span>
                      <span className="font-mono-code font-semibold text-[#172033]">
                        {r.metrics.totalSimulatedCycles} cyc
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#E2E8F0] rounded overflow-hidden">
                      <div
                        className={`h-full rounded ${r.isBaseline ? 'bg-[#64748B]' : 'bg-[#2563EB]'}`}
                        style={{ width: `${Math.max(2, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Stall-Cycle Breakdown (RAW vs Control-Hazard Penalty) */}
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#172033]">Stall-Cycle Breakdown</span>
                <span className="text-[10px] font-mono-code text-[#64748B]">
                  <span className="text-[#B45309]">■ RAW</span> · <span className="text-[#DC2626]">■ Ctrl</span>
                </span>
              </div>
              {allRuns.map((r) => {
                const rawPct = (r.metrics.stallCycles / maxStallAndPenalty) * 100;
                const ctrlPct = (r.metrics.branchPenaltyCycles / maxStallAndPenalty) * 100;
                return (
                  <div key={r.runId} className="flex flex-col gap-0.5 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-[#334155] truncate">{r.label}</span>
                      <span className="font-mono-code text-[#475569]">
                        {r.metrics.stallCycles} RAW + {r.metrics.branchPenaltyCycles} Ctrl
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#E2E8F0] rounded overflow-hidden flex">
                      <div className="h-full bg-[#D97706]" style={{ width: `${rawPct}%` }} />
                      <div className="h-full bg-[#DC2626]" style={{ width: `${ctrlPct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* CPI & IPC Comparison */}
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3 flex flex-col gap-2">
              <span className="text-xs font-semibold text-[#172033]">CPI &amp; IPC Comparison</span>
              {allRuns.map((r) => {
                const cpiPct = r.metrics.cpi !== null ? (r.metrics.cpi / maxCpi) * 100 : 0;
                const ipcPct = r.metrics.ipc !== null ? (r.metrics.ipc / maxIpc) * 100 : 0;
                return (
                  <div key={r.runId} className="flex flex-col gap-1 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-[#334155] truncate">{r.label}</span>
                      <span className="font-mono-code text-[#172033]">
                        CPI {formatMetricValue(r.metrics.cpi, 2)} · IPC {formatMetricValue(r.metrics.ipc, 2)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="h-1.5 bg-[#E2E8F0] rounded overflow-hidden" title="CPI">
                        <div className="h-full bg-[#475569]" style={{ width: `${cpiPct}%` }} />
                      </div>
                      <div className="h-1.5 bg-[#E2E8F0] rounded overflow-hidden" title="IPC">
                        <div className="h-full bg-[#15803D]" style={{ width: `${ipcPct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Branch Prediction Accuracy Comparison */}
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3 flex flex-col gap-2">
              <span className="text-xs font-semibold text-[#172033]">Branch Prediction Accuracy</span>
              {anyBranches ? (
                allRuns.map((r) => {
                  const acc = r.metrics.branchAccuracyPercent;
                  return (
                    <div key={r.runId} className="flex flex-col gap-0.5 text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-[#334155] truncate">{r.label}</span>
                        <span className="font-mono-code font-semibold text-[#2563EB]">
                          {acc !== null
                            ? `${acc.toFixed(1)}% (${r.metrics.correctPredictions}/${r.metrics.totalBranches})`
                            : 'N/A (0 branches)'}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-[#E2E8F0] rounded overflow-hidden">
                        <div
                          className="h-full bg-[#2563EB] rounded"
                          style={{ width: `${acc !== null ? acc : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-xs text-[#64748B] my-auto">
                  No conditional branch instructions were executed in this workload (accuracy: N/A).
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Experimental Report Section */}
      <div
        id="exp-report-card"
        className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
          <h3 className="text-[13px] font-semibold text-[#172033]">
            Experimental Report: {report.experimentName}
          </h3>
          <span className="text-[11px] font-mono-code text-[#64748B]">
            Workload: {report.workloadName}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="flex flex-col gap-2">
            <div>
              <span className="font-semibold text-[#172033]">Objective: </span>
              <span className="text-[#334155]">{report.objective}</span>
            </div>
            <div>
              <span className="font-semibold text-[#172033]">Architectural Concept: </span>
              <span className="text-[#334155]">{report.architecturalConcept}</span>
            </div>
            <div>
              <span className="font-semibold text-[#172033]">Interpretation of Observed Results:</span>
              <ul id="exp-interpretation-list" className="list-disc pl-5 mt-1 space-y-1 text-[#334155]">
                {report.interpretation.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div>
              <span className="font-semibold text-[#172033]">Limitations:</span>
              <ul className="list-disc pl-5 mt-1 space-y-1 text-[#475569]">
                {report.limitations.map((lim, i) => (
                  <li key={i}>{lim}</li>
                ))}
              </ul>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2.5 text-[11px] font-mono-code text-[#475569]">
              Reproducibility: {report.reproducibility.engine} · BasePC=0x
              {(report.sharedInitialConditions.basePc >>> 0).toString(16).toUpperCase().padStart(8, '0')} · MaxCycles=
              {report.sharedInitialConditions.maxCycles}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
};
