import { InstructionMatrixRow } from '../types';

export type SupportedOpcode =
  | 'ADD'
  | 'SUB'
  | 'ADDI'
  | 'AND'
  | 'OR'
  | 'XOR'
  | 'LW'
  | 'SW'
  | 'BEQ'
  | 'BNE';

export const SUPPORTED_OPCODES: readonly SupportedOpcode[] = [
  'ADD',
  'SUB',
  'ADDI',
  'AND',
  'OR',
  'XOR',
  'LW',
  'SW',
  'BEQ',
  'BNE',
] as const;

export type InstructionFormat = 'R' | 'I' | 'S' | 'B';

export type AluOperation = 'ADD' | 'SUB' | 'AND' | 'OR' | 'XOR';

export type ForwardingSource = 'NONE' | 'EX_MEM' | 'MEM_WB';

export interface ForwardingEvent {
  source: 'EX_MEM' | 'MEM_WB';
  operand: 'rs1' | 'rs2';
  register: number;
  value: number;
  producerText: string;
  label: string;
}

export interface ForwardingDecision {
  forwardA: ForwardingSource;
  forwardB: ForwardingSource;
  resolvedRs1Val: number;
  resolvedRs2Val: number;
  events: ForwardingEvent[];
}

export interface DetectedDependency {
  register: number;
  operand: 'rs1' | 'rs2';
  producerStage: 'EX' | 'MEM';
  producerText: string;
  isLoadProducer: boolean;
  resolvedByForwarding: boolean;
}

export type HazardType = 'none' | 'raw-stall' | 'load-use';

export type BranchPredictionStrategy =
  | 'always-not-taken'
  | 'always-taken'
  | '1-bit'
  | '2-bit';

export type OneBitPredictorState = 'NOT_TAKEN' | 'TAKEN';

export type TwoBitPredictorState =
  | 'STRONGLY_NOT_TAKEN'
  | 'WEAKLY_NOT_TAKEN'
  | 'WEAKLY_TAKEN'
  | 'STRONGLY_TAKEN';

export type BranchPredictorInitialState = OneBitPredictorState | TwoBitPredictorState;

export interface BranchFetchPrediction {
  branchPc: number;
  predictedTaken: boolean;
  predictedTargetPc: number;
  fallThroughPc: number;
  predictedNextPc: number;
  strategy: BranchPredictionStrategy;
  stateAtFetch: string;
  stateLabelAtFetch: string;
}

export interface BranchPredictorTableEntry {
  pc: number;
  pcHex: string;
  instText?: string;
  strategy: BranchPredictionStrategy;
  state: string;
  stateLabel: string;
  predictedTaken: boolean;
  executions: number;
  correctCount: number;
  mispredictCount: number;
  lastActualTaken: boolean | null;
}

export interface BranchResolutionEvent {
  branchPc: number;
  branchPcHex: string;
  instText: string;
  strategy: BranchPredictionStrategy;
  predictedTaken: boolean;
  actualTaken: boolean;
  correct: boolean;
  rs1: number;
  rs2: number;
  rs1Val: number;
  rs2Val: number;
  comparison: string;
  stateBefore: string;
  stateAfter: string;
  predictedNextPc: number;
  actualNextPc: number;
  flushedInstructions: number;
  penaltyCycles: number;
}

export interface HazardDetectionResult {
  shouldStall: boolean;
  hazardType: HazardType;
  stallRegister: number | null;
  stallProducerStage: 'EX' | 'MEM' | null;
  stallProducerText: string | null;
  detectedDependencies: DetectedDependency[];
}

export interface ParseError {
  line: number;
  source: string;
  message: string;
}

export interface ParsedInstruction {
  /** Byte address in instruction memory (0x00400000 + index * 4). */
  pc: number;
  /** 0-based index in the assembled instruction list. */
  index: number;
  /** 1-based line number in the user's source assembly. */
  sourceLine: number;
  /** Normalized assembly text (e.g. "ADD x2, x1, x3"). */
  text: string;
  opcode: SupportedOpcode;
  rd: number | null;
  rs1: number;
  rs2: number | null;
  imm: number;
  /** Optional target label for BEQ / BNE instructions. */
  branchLabel?: string;
  /** Resolved byte PC for branch target (only set for BEQ / BNE). */
  branchTargetPc?: number;
}

export interface ParseResult {
  ok: boolean;
  instructions: ParsedInstruction[];
  labels: Record<string, number>;
  errors: ParseError[];
}

export interface ControlSignals {
  regWrite: boolean;
  memRead: boolean;
  memWrite: boolean;
  memToReg: boolean;
  aluSrcImm: boolean;
  branch: boolean;
  usesRs1: boolean;
  usesRs2: boolean;
  aluOp: AluOperation;
}

export interface DecodedInstruction {
  inst: ParsedInstruction;
  format: InstructionFormat;
  rd: number | null;
  rs1: number;
  rs2: number | null;
  imm: number;
  control: ControlSignals;
}

export type SlotKind = 'instruction' | 'idle' | 'bubble' | 'flush';

/** Pipeline register between IF and ID stages. */
export interface IFIDRegister {
  kind: SlotKind;
  dynamicId: number | null;
  inst: ParsedInstruction | null;
  branchPrediction?: BranchFetchPrediction;
  note?: string;
}

/** Pipeline register between ID and EX stages. */
export interface IDEXRegister {
  kind: SlotKind;
  dynamicId: number | null;
  bubbleId?: number | null;
  decoded: DecodedInstruction | null;
  rs1Val: number;
  rs2Val: number;
  branchPrediction?: BranchFetchPrediction;
  note?: string;
}

/** Pipeline register between EX and MEM stages. */
export interface EXMEMRegister {
  kind: SlotKind;
  dynamicId: number | null;
  bubbleId?: number | null;
  decoded: DecodedInstruction | null;
  aluResult: number;
  rs2Val: number;
  branchTaken: boolean;
  branchTargetPc: number | null;
  note?: string;
}

/** Pipeline register between MEM and WB stages. */
export interface MEMWBRegister {
  kind: SlotKind;
  dynamicId: number | null;
  bubbleId?: number | null;
  decoded: DecodedInstruction | null;
  aluResult: number;
  memData: number;
  branchTaken: boolean;
  note?: string;
}

export interface PipelineRegisters {
  ifId: IFIDRegister;
  idEx: IDEXRegister;
  exMem: EXMEMRegister;
  memWb: MEMWBRegister;
}

export type ExecutionStatus = 'ready' | 'running' | 'halted' | 'error' | 'cycle-limit';

export interface EnginePerformanceCounters {
  cycles: number;
  instructionsRetired: number;
  stalls: number;
  flushes: number;
  forwardingOps: number;
  totalBranches: number;
  correctPredictions: number;
  mispredictions: number;
  branchPenaltyCycles: number;
}

export interface StageTraceSnapshot {
  kind: SlotKind | 'stall';
  dynamicId: number | null;
  bubbleId?: number | null;
  pc: number | null;
  instText: string;
  status: string;
  details: string;
  extraBadge?: string;
  hasForwarding?: boolean;
  forwardingNote?: string;
}

export interface CycleRecord {
  cycle: number;
  pcBefore: number;
  pcAfter: number;
  stages: {
    IF: StageTraceSnapshot;
    ID: StageTraceSnapshot;
    EX: StageTraceSnapshot;
    MEM: StageTraceSnapshot;
    WB: StageTraceSnapshot;
  };
  stalled: boolean;
  stallType: HazardType;
  bubbleInserted: boolean;
  flushedCount: number;
  detectedDependencies: DetectedDependency[];
  forwardingDecision: ForwardingDecision | null;
  activeForwarding: string[];
  branchPredictionFetch: BranchFetchPrediction | null;
  branchResolution: BranchResolutionEvent | null;
  branchPredictorTable: BranchPredictorTableEntry[];
  retiredThisCycle: boolean;
  retiredInstructionText: string | null;
  registers: Record<string, number>;
  memory: Record<string, number>;
  counters: EnginePerformanceCounters;
}

export interface PipelineConfig {
  /** Base instruction address (defaults to 0x00400000). */
  basePc?: number;
  /** Maximum cycles before halting to protect against infinite loops (default 256). */
  maxCycles?: number;
  /** Enable EX/MEM -> EX and MEM/WB -> EX hardware data forwarding paths (default false). */
  forwardingEnabled?: boolean;
  /** Branch prediction strategy (default 'always-not-taken'). */
  branchPredictionStrategy?: BranchPredictionStrategy;
  /** Initial state for dynamic 1-bit or 2-bit branch predictors. */
  branchPredictorInitialState?: BranchPredictorInitialState;
  /** Optional initial register values (x0 is always forced to 0). */
  initialRegisters?: Record<number | string, number>;
  /** Optional initial word-aligned data memory values (keyed by byte address). */
  initialMemory?: Record<number, number>;
}

export interface SimulationResult {
  ok: boolean;
  status: ExecutionStatus;
  forwardingEnabled: boolean;
  branchPredictionStrategy: BranchPredictionStrategy;
  branchPredictorInitialState: BranchPredictorInitialState;
  errors: ParseError[];
  runtimeError?: string;
  instructions: ParsedInstruction[];
  cycles: CycleRecord[];
  finalRegisters: Record<string, number>;
  finalMemory: Record<number, number>;
  finalPredictorTable: BranchPredictorTableEntry[];
  counters: EnginePerformanceCounters;
  matrixRows: InstructionMatrixRow[];
}
