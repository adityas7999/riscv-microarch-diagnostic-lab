import { decodeInstruction } from '../simulator/decoder';
import { DEFAULT_BASE_PC } from '../simulator/memory';
import { parseAssembly } from '../simulator/parser';
import { ParseError, ParsedInstruction } from '../simulator/types';
import { AnalyzedInstruction, BasicBlock } from './types';

export interface BasicBlockPartitionResult {
  ok: boolean;
  errors: ParseError[];
  blocks: BasicBlock[];
  allInstructions: AnalyzedInstruction[];
  labelsByPc: Map<number, string[]>;
  trailingLabels: string[];
}

function buildAnalyzedInstruction(
  parsed: ParsedInstruction,
  programIndex: number,
  blockId: number,
  localIndex: number,
  leadingLabels: string[]
): AnalyzedInstruction {
  const decoded = decodeInstruction(parsed);
  const { control } = decoded;

  const sources: number[] = [];
  if (control.usesRs1 && decoded.rs1 !== 0) {
    sources.push(decoded.rs1);
  }
  if (control.usesRs2 && decoded.rs2 !== null && decoded.rs2 !== 0 && !sources.includes(decoded.rs2)) {
    sources.push(decoded.rs2);
  }

  const destination =
    control.regWrite && decoded.rd !== null && decoded.rd !== 0 ? decoded.rd : null;

  return {
    programIndex,
    blockId,
    localIndex,
    parsed,
    decoded,
    sources,
    destination,
    readsMemory: control.memRead,
    writesMemory: control.memWrite,
    isBranch: control.branch,
    leadingLabels,
  };
}

/**
 * Partitions an RV32I assembly program into single-entry, single-exit basic blocks.
 *
 * Leaders are:
 * 1. The first instruction in the program.
 * 2. Any instruction targeted by a label.
 * 3. Any instruction immediately following a conditional branch (BEQ / BNE).
 *
 * Instructions are never moved across basic block boundaries (labels or branches).
 */
export function identifyBasicBlocks(
  source: string,
  basePc = DEFAULT_BASE_PC
): BasicBlockPartitionResult {
  const parsed = parseAssembly(source, basePc);
  if (!parsed.ok) {
    return {
      ok: false,
      errors: parsed.errors,
      blocks: [],
      allInstructions: [],
      labelsByPc: new Map(),
      trailingLabels: [],
    };
  }

  const labelsByPc = new Map<number, string[]>();
  for (const [labelName, pc] of Object.entries(parsed.labels)) {
    const unsignedPc = pc >>> 0;
    const list = labelsByPc.get(unsignedPc) ?? [];
    list.push(labelName);
    labelsByPc.set(unsignedPc, list);
  }

  const { instructions } = parsed;
  if (instructions.length === 0) {
    const endPc = basePc >>> 0;
    return {
      ok: true,
      errors: [],
      blocks: [],
      allInstructions: [],
      labelsByPc,
      trailingLabels: labelsByPc.get(endPc) ?? [],
    };
  }

  // Determine leader indices
  const leaderSet = new Set<number>([0]);
  for (let i = 0; i < instructions.length; i++) {
    const inst = instructions[i];
    if (labelsByPc.has(inst.pc >>> 0)) {
      leaderSet.add(i);
    }
    const decoded = decodeInstruction(inst);
    if (decoded.control.branch && i + 1 < instructions.length) {
      leaderSet.add(i + 1);
    }
  }

  const sortedLeaders = Array.from(leaderSet).sort((a, b) => a - b);
  const blocks: BasicBlock[] = [];
  const allInstructions: AnalyzedInstruction[] = [];

  for (let b = 0; b < sortedLeaders.length; b++) {
    const startIdx = sortedLeaders[b];
    const endIdx =
      b + 1 < sortedLeaders.length ? sortedLeaders[b + 1] - 1 : instructions.length - 1;
    const blockId = b + 1;

    const firstInstLabels = labelsByPc.get(instructions[startIdx].pc >>> 0) ?? [];
    const blockName =
      firstInstLabels.length > 0 ? `BB${blockId} (${firstInstLabels[0]})` : `BB${blockId}`;

    const blockInsts: AnalyzedInstruction[] = [];
    for (let idx = startIdx; idx <= endIdx; idx++) {
      const localIndex = idx - startIdx;
      const instLabels = labelsByPc.get(instructions[idx].pc >>> 0) ?? [];
      const analyzed = buildAnalyzedInstruction(
        instructions[idx],
        idx,
        blockId,
        localIndex,
        instLabels
      );
      blockInsts.push(analyzed);
      allInstructions.push(analyzed);
    }

    const lastInst = blockInsts[blockInsts.length - 1];
    blocks.push({
      id: blockId,
      name: blockName,
      leadingLabels: firstInstLabels,
      startProgramIndex: startIdx,
      endProgramIndex: endIdx,
      instructions: blockInsts,
      edges: [],
      hasTerminatingBranch: Boolean(lastInst?.isBranch),
    });
  }

  const endPc = (basePc + instructions.length * 4) >>> 0;
  const trailingLabels = labelsByPc.get(endPc) ?? [];

  return {
    ok: true,
    errors: [],
    blocks,
    allInstructions,
    labelsByPc,
    trailingLabels,
  };
}
