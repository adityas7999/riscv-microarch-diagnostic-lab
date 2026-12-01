import { formatMetricValue } from '../utils/metrics';
import { ExperimentComparison, ExperimentReport, ExperimentRunMeasurement } from './types';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes the full reproducible ExperimentReport to formatted JSON.
 */
export function exportReportToJson(report: ExperimentReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * Serializes the ExperimentReport into RFC-4180 CSV matching displayed UI metrics.
 */
export function exportReportToCsv(report: ExperimentReport): string {
  const lines: string[] = [];

  lines.push(`# Experiment,${escapeCsvCell(report.experimentName)}`);
  lines.push(`# Category,${escapeCsvCell(report.category)}`);
  lines.push(`# Objective,${escapeCsvCell(report.objective)}`);
  lines.push(`# Concept,${escapeCsvCell(report.architecturalConcept)}`);
  lines.push(`# Workload,${escapeCsvCell(report.workloadName)}`);
  lines.push(
    `# Controlled Constants,${escapeCsvCell(JSON.stringify(report.sharedInitialConditions.controlledConstants))}`
  );
  lines.push(
    `# Reproducibility,${escapeCsvCell(JSON.stringify(report.reproducibility))}`
  );

  const headers = [
    'Run',
    'Role',
    'Status',
    'Total_Simulated_Cycles',
    'Instructions_Retired',
    'CPI',
    'IPC',
    'RAW_Stall_Cycles',
    'Control_Penalty_Cycles',
    'Forwarding_Operations',
    'Branch_Mispredictions',
    'Flushes',
    'Total_Branches',
    'Correct_Predictions',
    'Branch_Accuracy_Pct',
    'Speedup',
    'Cycle_Reduction_Pct',
    'CPI_Improvement_Pct',
    'Architectural_Equivalence',
  ];
  lines.push(headers.join(','));

  const cmpById = new Map<string, ExperimentComparison>();
  for (const c of report.comparisons) {
    cmpById.set(c.runId, c);
  }

  const allRuns: ExperimentRunMeasurement[] = [report.baseline, ...report.variants];
  for (const run of allRuns) {
    const cmp = cmpById.get(run.runId);
    const m = run.metrics;
    const eqText = run.isBaseline
      ? 'Baseline'
      : !cmp?.equivalenceRequired
      ? 'N/A (Distinct Workload)'
      : cmp.equivalence?.valid
      ? 'PASS'
      : 'FAIL';

    const row = [
      run.label,
      run.isBaseline ? 'Baseline' : 'Modified / Variant',
      run.status,
      m.totalSimulatedCycles,
      m.instructionsRetired,
      formatMetricValue(m.cpi, 2),
      formatMetricValue(m.ipc, 2),
      m.stallCycles,
      m.branchPenaltyCycles,
      m.forwardingOps,
      m.mispredictions,
      m.flushedSlots,
      m.totalBranches,
      m.correctPredictions,
      m.branchAccuracyPercent !== null ? m.branchAccuracyPercent.toFixed(1) : 'N/A',
      run.isBaseline ? '1.00' : formatMetricValue(cmp?.speedup ?? null, 2),
      run.isBaseline ? '0.0' : formatMetricValue(cmp?.cycleReductionPercent ?? null, 1),
      run.isBaseline ? '0.0' : formatMetricValue(cmp?.cpiImprovementPercent ?? null, 1),
      eqText,
    ].map(escapeCsvCell);

    lines.push(row.join(','));
  }

  return lines.join('\n');
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
