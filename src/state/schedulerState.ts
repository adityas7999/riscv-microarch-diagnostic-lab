import {
  runSchedulingExperiment,
  SCHEDULING_PRESETS,
  SchedulingExperimentReport,
} from '../scheduling';
import { ParseError, PipelineConfig } from '../simulator/types';

export interface SchedulerWorkspaceState {
  editorCode: string;
  selectedExampleId: string;
  forwardingEnabled: boolean;
  seedConfig: Pick<PipelineConfig, 'initialRegisters' | 'initialMemory'>;
  report: SchedulingExperimentReport | null;
  errors: ParseError[];
  isDirtySinceLastAnalyze: boolean;
}

export function createInitialSchedulerState(): SchedulerWorkspaceState {
  return {
    editorCode: '',
    selectedExampleId: '',
    forwardingEnabled: true,
    seedConfig: {},
    report: null,
    errors: [],
    isDirtySinceLastAnalyze: false,
  };
}

export type SchedulerAction =
  | { type: 'SET_CODE'; code: string }
  | { type: 'LOAD_EXAMPLE'; exampleId: string }
  | { type: 'SET_FORWARDING'; forwardingEnabled: boolean }
  | { type: 'ANALYZE' }
  | { type: 'CLEAR' };

export function schedulerReducer(
  state: SchedulerWorkspaceState,
  action: SchedulerAction
): SchedulerWorkspaceState {
  switch (action.type) {
    case 'SET_CODE':
      return {
        ...state,
        editorCode: action.code,
        errors: [],
        isDirtySinceLastAnalyze: state.report !== null,
      };

    case 'LOAD_EXAMPLE': {
      const preset = SCHEDULING_PRESETS.find((p) => p.id === action.exampleId);
      if (!preset) return state;
      return {
        ...state,
        editorCode: preset.code,
        selectedExampleId: preset.id,
        seedConfig: {
          initialRegisters: preset.initialRegisters,
          initialMemory: preset.initialMemory,
        },
        report: null,
        errors: [],
        isDirtySinceLastAnalyze: false,
      };
    }

    case 'SET_FORWARDING':
      return {
        ...state,
        forwardingEnabled: action.forwardingEnabled,
        isDirtySinceLastAnalyze: state.report !== null,
      };

    case 'ANALYZE': {
      const trimmed = state.editorCode.trim();
      if (!trimmed) {
        return {
          ...state,
          report: null,
          errors: [
            {
              line: 1,
              source: '',
              message: 'Enter assembly code before running dependency and scheduling analysis.',
            },
          ],
          isDirtySinceLastAnalyze: false,
        };
      }

      const result = runSchedulingExperiment(state.editorCode, {
        forwardingEnabled: state.forwardingEnabled,
        initialRegisters: state.seedConfig.initialRegisters,
        initialMemory: state.seedConfig.initialMemory,
      });

      if (!result.ok && result.errors.length > 0) {
        return {
          ...state,
          report: null,
          errors: result.errors,
          isDirtySinceLastAnalyze: false,
        };
      }

      if (result.schedule.graph.allInstructions.length === 0) {
        return {
          ...state,
          report: null,
          errors: [
            {
              line: 1,
              source: '',
              message: 'No executable instructions found. Enter at least one supported RV32I instruction.',
            },
          ],
          isDirtySinceLastAnalyze: false,
        };
      }

      return {
        ...state,
        report: result,
        errors: [],
        isDirtySinceLastAnalyze: false,
      };
    }

    case 'CLEAR':
      return createInitialSchedulerState();
  }
}
