export * from './types';
export { parseAssembly } from './parser';
export { decodeInstruction } from './decoder';
export { detectDataHazards } from './hazardUnit';
export { resolveForwarding } from './forwardingUnit';
export {
  BranchPredictor,
  formatBranchPcHex,
  formatPredictorStateLabel,
  normalizeInitialStateForStrategy,
} from './branchPredictor';
export { RegisterFile, ABI_REGISTER_NAMES, parseRegisterToken } from './registerFile';
export { executeAlu, evaluateBranch } from './alu';
export { DataMemory, InstructionMemoryStore, DEFAULT_BASE_PC } from './memory';
export { PerformanceCounterTracker } from './performanceCounters';
export { PipelineEngine, simulateAssembly } from './pipelineEngine';
export { buildMatrixRowsFromCycles, buildScenarioFromSimulation } from './traceBuilder';
