import {
  DecodedInstruction,
  ParsedInstruction,
  PipelineConfig,
  SimulationResult,
} from '../simulator/types';
import { PipelineMetrics } from '../utils/metrics';

export type DependencyKind = 'RAW' | 'WAR' | 'WAW' | 'MEM' | 'CONTROL';

export interface AnalyzedInstruction {
  /** 0-based index in the full program's parsed instruction array. */
  programIndex: number;
  /** Basic block id to which this instruction belongs. */
  blockId: number;
  /** 0-based index within its basic block. */
  localIndex: number;
  parsed: ParsedInstruction;
  decoded: DecodedInstruction;
  /** Architectural source registers excluding x0. */
  sources: number[];
  /** Architectural destination register excluding x0 (null if none or x0). */
  destination: number | null;
  readsMemory: boolean;
  writesMemory: boolean;
  isBranch: boolean;
  /** Labels attached directly before this instruction in the source assembly. */
  leadingLabels: string[];
}

export interface DependencyEdge {
  id: string;
  blockId: number;
  /** 0-based local index within block (or programIndex for cross-block control edges). */
  fromIndex: number;
  toIndex: number;
  fromProgramIndex: number;
  toProgramIndex: number;
  fromText: string;
  toText: string;
  kind: DependencyKind;
  resource: string;
  /** Minimum issue-cycle separation required in the current pipeline configuration. */
  latencyCycles: number;
  reason: string;
}

export interface BasicBlock {
  id: number;
  name: string;
  leadingLabels: string[];
  startProgramIndex: number;
  endProgramIndex: number;
  instructions: AnalyzedInstruction[];
  edges: DependencyEdge[];
  hasTerminatingBranch: boolean;
}

export interface DependencyGraph {
  blocks: BasicBlock[];
  allInstructions: AnalyzedInstruction[];
  intraBlockEdges: DependencyEdge[];
  crossBlockControlEdges: DependencyEdge[];
  trailingLabels: string[];
}

export interface DependencyAnalysisTableRow {
  programIndex: number;
  blockId: number;
  blockName: string;
  instruction: string;
  sourceRegisters: string;
  destinationRegister: string;
  dependencies: string;
  schedulingConstraints: string;
}

export interface ReorderingDecision {
  programIndex: number;
  blockId: number;
  blockName: string;
  instructionText: string;
  originalLocalIndex: number;
  scheduledLocalIndex: number;
  movedBy: number;
  reason: string;
}

export interface ScheduledBlockResult {
  blockId: number;
  blockName: string;
  originalOrder: AnalyzedInstruction[];
  scheduledOrder: AnalyzedInstruction[];
  wasReordered: boolean;
  decisions: ReorderingDecision[];
}

export interface ScheduleResult {
  ok: boolean;
  errors: Array<{ line: number; source: string; message: string }>;
  originalAssembly: string;
  scheduledAssembly: string;
  graph: DependencyGraph;
  tableRows: DependencyAnalysisTableRow[];
  blockResults: ScheduledBlockResult[];
  decisions: ReorderingDecision[];
  explanations: string[];
  wasReordered: boolean;
}

export interface CorrectnessValidationResult {
  valid: boolean;
  registersMatch: boolean;
  memoryMatch: boolean;
  statusMatch: boolean;
  mismatchDetails: string[];
}

export interface PerformanceComparisonResult {
  original: PipelineMetrics;
  scheduled: PipelineMetrics;
  originalRuntimeError?: string;
  scheduledRuntimeError?: string;
  speedup: number | null;
  cycleReductionPercent: number | null;
  improved: boolean;
  summaryNote: string;
}

export interface SchedulingExperimentReport {
  ok: boolean;
  errors: Array<{ line: number; source: string; message: string }>;
  configUsed: PipelineConfig;
  schedule: ScheduleResult;
  effectiveScheduledAssembly: string;
  rejectedForIncorrectness: boolean;
  rejectionReason?: string;
  correctness: CorrectnessValidationResult;
  performance: PerformanceComparisonResult;
  originalSimulation: SimulationResult;
  scheduledSimulation: SimulationResult;
}
