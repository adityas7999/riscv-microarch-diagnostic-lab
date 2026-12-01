export interface SchedulingPreset {
  id: string;
  label: string;
  description: string;
  code: string;
  initialRegisters?: Record<string, number>;
  initialMemory?: Record<number, number>;
}

export const SCHEDULING_PRESETS: SchedulingPreset[] = [
  {
    id: 'load-use-ilp',
    label: 'Load-Use Latency Hiding (With Forwarding)',
    description:
      'Independent instructions fill mandatory 1-cycle load-use delay slots after LW instructions without changing architectural results.',
    code: `# Load-Use ILP Scheduling Example
ADDI x10, x0, 100
ADDI x1, x0, 42
ADDI x2, x0, 8
SW x1, 0(x10)
SW x2, 4(x10)
LW x3, 0(x10)
ADD x4, x3, x1
LW x5, 4(x10)
ADD x6, x5, x2
ADDI x7, x0, 99
SUB x8, x7, x1`,
  },
  {
    id: 'raw-no-fwd-ilp',
    label: 'RAW Hazard Hiding (Forwarding Disabled)',
    description:
      'Independent setup operations move into RAW interlock gaps when hardware forwarding is disabled.',
    code: `# RAW Hazard Hiding Example
ADDI x1, x0, 10
ADD x2, x1, x0
ADDI x3, x0, 20
ADDI x4, x0, 30
ADD x5, x3, x4`,
  },
  {
    id: 'war-waw-constraints',
    label: 'WAR / WAW Name Dependency Constraints',
    description:
      'Demonstrates how WAR and WAW constraints block unsafe reordering while still allowing truly independent instructions to fill load-use gaps.',
    code: `# WAR & WAW Ordering Constraints
ADDI x10, x0, 64
ADDI x1, x0, 5
SW x1, 0(x10)
LW x2, 0(x10)
ADD x3, x2, x1
ADDI x1, x0, 77
ADDI x1, x0, 88`,
  },
  {
    id: 'multi-block-loop',
    label: 'Multi-Block Loop Scheduling',
    description:
      'Basic blocks are bounded by labels and branches; scheduling happens strictly inside each block without crossing loop labels or branches.',
    code: `# Multi-Block Loop ILP Example
ADDI x10, x0, 128
ADDI x1, x0, 2
ADDI x4, x0, 5
SW x4, 0(x10)
ADDI x5, x0, 0
loop:
LW x2, 0(x10)
ADD x5, x5, x2
ADDI x1, x1, -1
BNE x1, x0, loop
SW x5, 4(x10)`,
  },
  {
    id: 'serial-chain',
    label: 'Strictly Serial Chain (No Safe Reordering)',
    description:
      'Every instruction depends directly on the previous instruction; the scheduler preserves the original order.',
    code: `# Strictly Serial RAW Chain
ADDI x1, x0, 5
ADDI x2, x1, 10
ADD x3, x2, x1
SUB x4, x3, x2`,
  },
];
