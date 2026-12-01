import { CorrectnessValidationResult } from '../scheduling/types';
import {
  BranchPredictionStrategy,
  BranchPredictorInitialState,
  ExecutionStatus,
  PipelineConfig,
} from '../simulator/types';
import { PipelineMetrics } from '../utils/metrics';

export type ExperimentCategoryId =
  | 'data-hazard-forwarding'
  | 'branch-prediction'
  | 'instruction-scheduling'
  | 'workload-characterization';

export interface ExperimentWorkloadPreset {
  id: string;
  category: ExperimentCategoryId;
  name: string;
  objective: string;
  architecturalConcept: string;
  code: string;
  initialRegisters?: Record<string, number>;
  initialMemory?: Record<number, number>;
}

export interface ExperimentControlOptions {
  forwardingEnabled: boolean;
  branchPredictionStrategy: BranchPredictionStrategy;
  branchPredictorInitialState: BranchPredictorInitialState;
  customCode?: string;
  workloadPresetId?: string;
}

export interface ExperimentRunMeasurement {
  runId: string;
  label: string;
  isBaseline: boolean;
  assembly: string;
  config: PipelineConfig;
  status: ExecutionStatus;
  runtimeError?: string;
  metrics: PipelineMetrics;
  finalRegisters: Record<string, number>;
  finalMemory: Record<number, number>;
}

export interface ExperimentComparison {
  runId: string;
  label: string;
  speedup: number | null;
  cycleReductionPercent: number | null;
  cpiImprovementPercent: number | null;
  equivalenceRequired: boolean;
  equivalence: CorrectnessValidationResult | null;
}

export interface ExperimentReport {
  experimentId: string;
  category: ExperimentCategoryId;
  experimentName: string;
  objective: string;
  architecturalConcept: string;
  workloadName: string;
  assemblyCode: string;
  equivalenceRequired: boolean;
  sharedInitialConditions: {
    basePc: number;
    maxCycles: number;
    initialRegisters: Record<string, number>;
    initialMemory: Record<number, number>;
    controlledConstants: Record<string, string | boolean | number>;
  };
  baseline: ExperimentRunMeasurement;
  variants: ExperimentRunMeasurement[];
  comparisons: ExperimentComparison[];
  interpretation: string[];
  limitations: string[];
  reproducibility: {
    engine: string;
    timestampIso: string;
    forwardingEnabled: boolean;
    branchPredictionStrategy: BranchPredictionStrategy;
    branchPredictorInitialState: BranchPredictorInitialState;
  };
}
