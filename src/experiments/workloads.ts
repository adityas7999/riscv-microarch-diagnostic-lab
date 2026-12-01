import { ExperimentWorkloadPreset } from './types';

export const EXPERIMENT_WORKLOAD_PRESETS: ExperimentWorkloadPreset[] = [
  // Category A: Data Hazard and Forwarding
  {
    id: 'fwd-raw-and-load-use',
    category: 'data-hazard-forwarding',
    name: 'RAW Chain & Load-Use Hazard Program',
    objective:
      'Measure the cycle, stall, CPI, and IPC impact of EX/MEM and MEM/WB data forwarding versus pipeline interlocks on arithmetic RAW chains and a load-use hazard.',
    architecturalConcept:
      'Data Hazards, EX/MEM -> EX & MEM/WB -> EX Forwarding Paths, and Load-Use Interlocks',
    code: `# Category A: Data Hazard & Forwarding Experiment
ADDI x10, x0, 64
ADDI x1, x0, 12
ADD  x2, x1, x10
SUB  x3, x2, x1
SW   x3, 0(x10)
LW   x4, 0(x10)
ADD  x5, x4, x2`,
  },
  {
    id: 'fwd-arithmetic-chain',
    category: 'data-hazard-forwarding',
    name: 'Back-to-Back Arithmetic RAW Chain',
    objective:
      'Evaluate how EX/MEM -> EX bypass paths eliminate 2-cycle RAW interlocks on consecutive dependent ALU instructions.',
    architecturalConcept: 'ALU-to-ALU Forwarding (EX/MEM -> EX)',
    code: `# Back-to-Back Dependent ALU Chain
ADDI x1, x0, 5
ADDI x2, x1, 10
ADD  x3, x2, x1
SUB  x4, x3, x2
XOR  x5, x4, x1`,
  },

  // Category B: Branch Prediction
  {
    id: 'bp-nested-loop',
    category: 'branch-prediction',
    name: '3x3 Nested Loop (Repetitive Branch Pattern)',
    objective:
      'Compare Static Always Not Taken, Static Always Taken, Dynamic 1-Bit, and Dynamic 2-Bit saturating-counter predictors on repetitive loop branches.',
    architecturalConcept:
      'Static vs. Dynamic Branch Prediction and 2-Bit Saturating Counter Hysteresis',
    code: `# Category B: 3x3 Nested Loop Branch Prediction Experiment
ADDI x1, x0, 3
ADDI x3, x0, 0
outer:
ADDI x2, x0, 3
inner:
ADDI x3, x3, 1
ADDI x2, x2, -1
BNE  x2, x0, inner
ADDI x1, x1, -1
BNE  x1, x0, outer`,
  },
  {
    id: 'bp-single-loop',
    category: 'branch-prediction',
    name: 'Single Countdown Loop (6 Iterations)',
    objective:
      'Compare static and dynamic branch predictors on a single backward-taken loop branch followed by loop exit.',
    architecturalConcept: 'Loop-Back Branch Prediction & Misprediction Penalty',
    code: `# Single Countdown Loop (6 iterations)
ADDI x1, x0, 6
ADDI x2, x0, 0
loop:
ADD  x2, x2, x1
ADDI x1, x1, -1
BNE  x1, x0, loop
SW   x2, 0(x0)`,
  },

  // Category C: Instruction Scheduling
  {
    id: 'sched-load-use-ilp',
    category: 'instruction-scheduling',
    name: 'Load-Use Latency Hiding Workload',
    objective:
      'Measure how dependency-preserving static list scheduling fills mandatory load-use pipeline bubbles with independent instructions.',
    architecturalConcept:
      'Instruction-Level Parallelism (ILP) via Intra-Block Static List Scheduling',
    code: `# Category C: Load-Use Static Scheduling Experiment
ADDI x10, x0, 100
ADDI x1, x0, 42
ADDI x2, x0, 8
SW   x1, 0(x10)
SW   x2, 4(x10)
LW   x3, 0(x10)
ADD  x4, x3, x1
LW   x5, 4(x10)
ADD  x6, x5, x2
ADDI x7, x0, 99
SUB  x8, x7, x1`,
  },
  {
    id: 'sched-multi-block-loop',
    category: 'instruction-scheduling',
    name: 'Multi-Block Loop ILP Workload',
    objective:
      'Verify that intra-block static scheduling eliminates loop-body load-use stalls while respecting label and branch basic-block boundaries.',
    architecturalConcept: 'Basic-Block Boundary Preservation & Intra-Block ILP',
    code: `# Multi-Block Loop ILP Workload
ADDI x10, x0, 128
ADDI x1, x0, 3
ADDI x4, x0, 7
SW   x4, 0(x10)
ADDI x5, x0, 0
loop:
LW   x2, 0(x10)
ADD  x5, x5, x2
ADDI x1, x1, -1
BNE  x1, x0, loop
SW   x5, 4(x10)`,
  },
];

export interface CharacterizationWorkload {
  id: string;
  label: string;
  code: string;
}

export const WORKLOAD_CHARACTERIZATION_SUITE: CharacterizationWorkload[] = [
  {
    id: 'wc-independent',
    label: '1. Independent Arithmetic',
    code: `# Independent Arithmetic Workload (no hazards)
ADDI x1, x0, 10
ADDI x2, x0, 20
ADDI x3, x0, 30
ADDI x4, x0, 40
ADD  x5, x0, x0
SUB  x6, x0, x0
AND  x7, x0, x0
OR   x8, x0, x0`,
  },
  {
    id: 'wc-dependency-heavy',
    label: '2. Dependency-Heavy',
    code: `# Dependency-Heavy Arithmetic Workload
ADDI x1, x0, 5
ADD  x2, x1, x1
SUB  x3, x2, x1
ADDI x4, x3, 7
XOR  x5, x4, x2
ADD  x6, x5, x3
SUB  x7, x6, x4
OR   x8, x7, x1`,
  },
  {
    id: 'wc-load-use',
    label: '3. Load-Use',
    code: `# Load-Use Workload (adjacent LW -> ALU pairs)
ADDI x10, x0, 64
ADDI x1, x0, 15
ADDI x2, x0, 25
SW   x1, 0(x10)
SW   x2, 4(x10)
LW   x3, 0(x10)
ADD  x4, x3, x1
LW   x5, 4(x10)
SUB  x6, x5, x2`,
  },
  {
    id: 'wc-branch-heavy',
    label: '4. Branch-Heavy',
    code: `# Branch-Heavy Workload (nested conditional loop branches)
ADDI x1, x0, 3
ADDI x3, x0, 0
outer:
ADDI x2, x0, 3
inner:
ADDI x3, x3, 1
ADDI x2, x2, -1
BNE  x2, x0, inner
ADDI x1, x1, -1
BNE  x1, x0, outer`,
  },
  {
    id: 'wc-mixed',
    label: '5. Mixed Workload',
    code: `# Mixed Workload (arithmetic, store/load, and loop control)
ADDI x10, x0, 128
ADDI x1, x0, 3
ADDI x2, x0, 10
SW   x2, 0(x10)
ADDI x5, x0, 0
loop:
LW   x3, 0(x10)
ADD  x5, x5, x3
ADDI x1, x1, -1
BNE  x1, x0, loop
SW   x5, 4(x10)`,
  },
];
