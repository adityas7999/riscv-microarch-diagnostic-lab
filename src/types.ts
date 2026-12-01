export type PipelineStage = 'IF' | 'ID' | 'EX' | 'MEM' | 'WB';

export interface CycleTraceEntry {
  cycle: number;
  IF: string;
  ID: string;
  EX: string;
  MEM: string;
  WB: string;
}

export interface StageStateDetail {
  pc?: string;
  instHex?: string;
  instText?: string;
  status: string; // e.g. "Active", "Stalled", "Flushed", "Bubble", "Computing", "Writing Data", "Branch Resolved"
  details?: string; // e.g. "rs1=x0, rd=x1, imm=5" or "ALU: 0 + 5 = 5"
  extraBadge?: string;
}

export interface CycleHardwareState {
  cycle: number;
  IF: StageStateDetail;
  ID: StageStateDetail;
  EX: StageStateDetail;
  MEM: StageStateDetail;
  WB: StageStateDetail;
  registers?: Record<string, number | string>;
  memory?: Record<string, number>;
  activeForwarding?: string[];
  detectedDependencies?: string[];
  forwardingControl?: {
    forwardA: 'NONE' | 'EX_MEM' | 'MEM_WB';
    forwardB: 'NONE' | 'EX_MEM' | 'MEM_WB';
    events: Array<{
      source: 'EX_MEM' | 'MEM_WB';
      operand: 'rs1' | 'rs2';
      register: number;
      value: number;
      producerText: string;
      label: string;
    }>;
  };
  dependencyDetails?: Array<{
    register: number;
    operand: 'rs1' | 'rs2';
    producerStage: 'EX' | 'MEM';
    producerText: string;
    isLoadProducer: boolean;
    resolvedByForwarding: boolean;
  }>;
  stallInfo?: {
    stalled: boolean;
    stallType: string;
    bubbleInserted: boolean;
    reason?: string;
  };
  branchPredictionFetch?: {
    branchPc: number;
    predictedTaken: boolean;
    predictedTargetPc: number;
    fallThroughPc: number;
    predictedNextPc: number;
    strategy: string;
    stateAtFetch: string;
    stateLabelAtFetch: string;
  };
  branchResolution?: {
    branchPc: number;
    branchPcHex: string;
    instText: string;
    strategy: string;
    predictedTaken: boolean;
    actualTaken: boolean;
    correct: boolean;
    rs1?: number;
    rs2?: number;
    rs1Val?: number;
    rs2Val?: number;
    comparison?: string;
    stateBefore: string;
    stateAfter: string;
    predictedNextPc: number;
    actualNextPc: number;
    flushedInstructions: number;
    penaltyCycles: number;
  };
  branchPredictorTable?: Array<{
    pc: number;
    pcHex: string;
    instText?: string;
    strategy: string;
    state: string;
    stateLabel: string;
    predictedTaken: boolean;
    executions: number;
    correctCount: number;
    mispredictCount: number;
    lastActualTaken: boolean | null;
  }>;
}

export interface InstructionMatrixRow {
  instruction: string;
  isBubbleRow?: boolean;
  stages: Record<number, {
    stage: PipelineStage | 'STALL' | 'FLUSH' | 'FREEZE' | 'NOP' | '-';
    rawText: string;
    hasForwarding?: boolean;
    forwardingNote?: string;
    isStall?: boolean;
    isFlush?: boolean;
  }>;
}

export interface Scenario {
  id: string;
  title: string;
  description: string;
  code: string;
  cycles: number;
  ipc: number;
  pipelineTrace: CycleTraceEntry[];
  aiDiagnostic: string;
  // Extra rich metadata for microarchitecture analysis
  category?: 'RAW Hazard' | 'Forwarding' | 'Control Hazard' | 'Load-Use Stall' | 'Memory / Cache' | 'Structural Hazard' | 'Loop Optimization' | 'Name Dependencies' | 'Multi-Cycle EX Hazard' | 'Live Simulation' | string;
  stalls?: number;
  flushes?: number;
  instructionCount?: number;
  hardwareStagesPerCycle?: Record<number, CycleHardwareState>;
  matrixRows?: InstructionMatrixRow[];
  isLiveSimulation?: boolean;
  forwardingEnabled?: boolean;
  branchPredictionStrategy?: string;
  branchPredictorInitialState?: string;
  executionStatus?: string;
  recommendedPatchId?: string;
  patchLabel?: string;
}

export interface PipelineMetrics {
  totalSimulatedCycles: number;
  instructionsRetired: number;
  retiredUpToCurrentCycle: number;
  ipc: number | null;
  cpi: number | null;
  stallCycles: number;
  flushedInstructions: number;
  activeStageCycles: number;
  totalStageCycles: number;
  stageUtilizationPercent: number | null;
}

