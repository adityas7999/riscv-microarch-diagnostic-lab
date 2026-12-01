import { DEFAULT_BASE_PC } from '../simulator/memory';
import { ParseError } from '../simulator/types';
import { identifyBasicBlocks } from './basicBlocks';
import {
  AnalyzedInstruction,
  BasicBlock,
  DependencyAnalysisTableRow,
  DependencyEdge,
  DependencyGraph,
  DependencyKind,
} from './types';

export interface DependencyAnalysisOptions {
  basePc?: number;
  forwardingEnabled?: boolean;
}

export interface DependencyAnalysisResult {
  ok: boolean;
  errors: ParseError[];
  graph: DependencyGraph;
  tableRows: DependencyAnalysisTableRow[];
}

function formatRegList(regs: number[]): string {
  if (regs.length === 0) return 'None';
  return regs.map((r) => `x${r}`).join(', ');
}

function areWordMemoryAccessesProvablyDisjoint(
  blockInsts: AnalyzedInstruction[],
  i: number,
  j: number
): boolean {
  const a = blockInsts[i];
  const b = blockInsts[j];

  // Different base registers: aliasing cannot be disproved statically
  if (a.parsed.rs1 !== b.parsed.rs1) {
    return false;
  }

  const baseReg = a.parsed.rs1;
  // If base register is x0, it is hardwired to 0 and never modified.
  if (baseReg !== 0) {
    for (let k = i + 1; k < j; k++) {
      if (blockInsts[k].destination === baseReg) {
        return false;
      }
    }
  }

  // All RV32I LW/SW accesses in this simulator are 4-byte word aligned.
  // Disjoint 4-byte aligned offsets from the same unmodified base cannot overlap.
  return Math.abs(a.parsed.imm - b.parsed.imm) >= 4;
}

function analyzeBlockDependencies(
  block: BasicBlock,
  forwardingEnabled: boolean
): DependencyEdge[] {
  const insts = block.instructions;
  const edges: DependencyEdge[] = [];
  const edgeKeys = new Set<string>();

  const pushEdge = (
    fromIdx: number,
    toIdx: number,
    kind: DependencyKind,
    resource: string,
    latencyCycles: number,
    reason: string
  ) => {
    if (fromIdx === toIdx) return;
    const key = `${fromIdx}->${toIdx}:${kind}:${resource}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);

    edges.push({
      id: `bb${block.id}-${fromIdx}-${toIdx}-${kind}-${edges.length + 1}`,
      blockId: block.id,
      fromIndex: fromIdx,
      toIndex: toIdx,
      fromProgramIndex: insts[fromIdx].programIndex,
      toProgramIndex: insts[toIdx].programIndex,
      fromText: insts[fromIdx].parsed.text,
      toText: insts[toIdx].parsed.text,
      kind,
      resource,
      latencyCycles,
      reason,
    });
  };

  const lastWriter = new Map<number, number>();
  const readersSinceWrite = new Map<number, number[]>();
  const memoryIndices: number[] = [];

  for (let j = 0; j < insts.length; j++) {
    const curr = insts[j];

    // A. RAW (Read After Write) on source registers
    for (const srcReg of curr.sources) {
      const writerIdx = lastWriter.get(srcReg);
      if (writerIdx !== undefined) {
        const writer = insts[writerIdx];
        const latency = forwardingEnabled
          ? writer.readsMemory
            ? 2
            : 1
          : 3;
        const latencyDesc = forwardingEnabled
          ? writer.readsMemory
            ? 'Load-Use: needs 1 gap instruction'
            : 'EX/MEM fwd ready'
          : 'No forwarding: needs 2 gap instructions';

        pushEdge(
          writerIdx,
          j,
          'RAW',
          `x${srcReg}`,
          latency,
          `${curr.parsed.text} reads x${srcReg} written by ${writer.parsed.text} (${latencyDesc})`
        );
      }
    }

    // B. WAR (Write After Read) & C. WAW (Write After Write) on destination register
    if (curr.destination !== null) {
      const dstReg = curr.destination;
      const readers = readersSinceWrite.get(dstReg) ?? [];
      for (const readerIdx of readers) {
        if (readerIdx !== j) {
          pushEdge(
            readerIdx,
            j,
            'WAR',
            `x${dstReg}`,
            1,
            `${curr.parsed.text} overwrites x${dstReg} read earlier by ${insts[readerIdx].parsed.text}`
          );
        }
      }

      const prevWriterIdx = lastWriter.get(dstReg);
      if (prevWriterIdx !== undefined && prevWriterIdx !== j) {
        pushEdge(
          prevWriterIdx,
          j,
          'WAW',
          `x${dstReg}`,
          1,
          `${curr.parsed.text} overwrites x${dstReg} written earlier by ${insts[prevWriterIdx].parsed.text}`
        );
      }

      lastWriter.set(dstReg, j);
      readersSinceWrite.set(dstReg, []);
    }

    // Record reads for future WAR detection (exclude dstReg already reset above if same instruction)
    for (const srcReg of curr.sources) {
      if (srcReg === curr.destination) continue;
      const list = readersSinceWrite.get(srcReg) ?? [];
      list.push(j);
      readersSinceWrite.set(srcReg, list);
    }

    // E. Memory Dependencies (Conservative aliasing preservation)
    if (curr.readsMemory || curr.writesMemory) {
      for (const prevMemIdx of memoryIndices) {
        const prevMem = insts[prevMemIdx];
        // Two loads with no intervening store are independent in memory
        if (prevMem.readsMemory && curr.readsMemory) {
          continue;
        }
        if (areWordMemoryAccessesProvablyDisjoint(insts, prevMemIdx, j)) {
          continue;
        }

        const memRelation =
          prevMem.writesMemory && curr.readsMemory
            ? 'Store-to-Load'
            : prevMem.readsMemory && curr.writesMemory
            ? 'Load-to-Store'
            : 'Store-to-Store';
        const sameBase = prevMem.parsed.rs1 === curr.parsed.rs1;
        const reason = sameBase
          ? `${memRelation} memory ordering (${prevMem.parsed.text} -> ${curr.parsed.text})`
          : `Conservative ${memRelation} memory ordering (cannot prove x${prevMem.parsed.rs1} and x${curr.parsed.rs1} are disjoint)`;

        pushEdge(prevMemIdx, j, 'MEM', 'Memory', 1, reason);
      }
      memoryIndices.push(j);
    }
  }

  // D. Control Dependencies: keep every instruction in the block before its terminating branch
  if (block.hasTerminatingBranch && insts.length > 1) {
    const branchIdx = insts.length - 1;
    const branchInst = insts[branchIdx];
    for (let i = 0; i < branchIdx; i++) {
      const hasAnyEdgeToBranch = edges.some(
        (e) => e.fromIndex === i && e.toIndex === branchIdx
      );
      if (!hasAnyEdgeToBranch) {
        pushEdge(
          i,
          branchIdx,
          'CONTROL',
          'Branch Terminator',
          1,
          `${insts[i].parsed.text} cannot move past branch ${branchInst.parsed.text}`
        );
      }
    }
  }

  return edges;
}

function buildCrossBlockControlEdges(blocks: BasicBlock[]): DependencyEdge[] {
  const crossEdges: DependencyEdge[] = [];
  if (blocks.length <= 1) return crossEdges;

  const blockByFirstPc = new Map<number, BasicBlock>();
  for (const b of blocks) {
    if (b.instructions.length > 0) {
      blockByFirstPc.set(b.instructions[0].parsed.pc >>> 0, b);
    }
  }

  for (let b = 0; b < blocks.length; b++) {
    const currBlock = blocks[b];
    if (currBlock.instructions.length === 0) continue;
    const lastInst = currBlock.instructions[currBlock.instructions.length - 1];

    // Fall-through control edge to next sequential basic block
    if (b + 1 < blocks.length && blocks[b + 1].instructions.length > 0) {
      const nextFirst = blocks[b + 1].instructions[0];
      crossEdges.push({
        id: `cross-ft-${currBlock.id}-${blocks[b + 1].id}`,
        blockId: currBlock.id,
        fromIndex: lastInst.programIndex,
        toIndex: nextFirst.programIndex,
        fromProgramIndex: lastInst.programIndex,
        toProgramIndex: nextFirst.programIndex,
        fromText: lastInst.parsed.text,
        toText: nextFirst.parsed.text,
        kind: 'CONTROL',
        resource: currBlock.hasTerminatingBranch ? 'Branch Fall-Through' : 'Label Boundary',
        latencyCycles: 1,
        reason: currBlock.hasTerminatingBranch
          ? `Control fall-through from ${lastInst.parsed.text} to ${blocks[b + 1].name}`
          : `Label boundary separates ${currBlock.name} from ${blocks[b + 1].name}`,
      });
    }

    // Branch target control edge
    if (currBlock.hasTerminatingBranch && lastInst.parsed.branchTargetPc !== undefined) {
      const targetBlock = blockByFirstPc.get(lastInst.parsed.branchTargetPc >>> 0);
      if (targetBlock && targetBlock.instructions.length > 0) {
        const targetFirst = targetBlock.instructions[0];
        crossEdges.push({
          id: `cross-br-${currBlock.id}-${targetBlock.id}-${lastInst.programIndex}`,
          blockId: currBlock.id,
          fromIndex: lastInst.programIndex,
          toIndex: targetFirst.programIndex,
          fromProgramIndex: lastInst.programIndex,
          toProgramIndex: targetFirst.programIndex,
          fromText: lastInst.parsed.text,
          toText: targetFirst.parsed.text,
          kind: 'CONTROL',
          resource: `Target (${lastInst.parsed.branchLabel ?? 'PC'})`,
          latencyCycles: 1,
          reason: `Branch target control edge from ${lastInst.parsed.text} to ${targetBlock.name}`,
        });
      }
    }
  }

  return crossEdges;
}

export function buildDependencyAnalysisTable(
  blocks: BasicBlock[]
): DependencyAnalysisTableRow[] {
  const rows: DependencyAnalysisTableRow[] = [];

  for (const block of blocks) {
    for (const inst of block.instructions) {
      const incoming = block.edges.filter((e) => e.toIndex === inst.localIndex);
      const outgoing = block.edges.filter((e) => e.fromIndex === inst.localIndex);

      const depStrings = incoming.map(
        (e) => `${e.kind} (${e.resource}) <- #${e.fromProgramIndex + 1} ${e.fromText}`
      );

      const constraintParts: string[] = [];
      if (inst.isBranch) {
        constraintParts.push(`Pinned at end of ${block.name} (control terminator)`);
      } else if (incoming.length === 0) {
        constraintParts.push(`Ready immediately in ${block.name} (no predecessors)`);
      } else {
        const blockingList = incoming.map((e) => {
          const gapNote =
            e.kind === 'RAW' && e.latencyCycles > 1
              ? `, ${e.latencyCycles - 1}-cycle gap needed`
              : '';
          return `#${e.fromProgramIndex + 1} (${e.kind} ${e.resource}${gapNote})`;
        });
        constraintParts.push(`Must follow ${blockingList.join('; ')}`);
      }

      if (outgoing.some((e) => e.kind === 'RAW' && e.latencyCycles > 1)) {
        constraintParts.push('Latency producer (schedule early to hide stall)');
      }
      if (inst.readsMemory || inst.writesMemory) {
        constraintParts.push(inst.readsMemory ? 'Reads memory' : 'Writes memory');
      }

      rows.push({
        programIndex: inst.programIndex,
        blockId: block.id,
        blockName: block.name,
        instruction: inst.parsed.text,
        sourceRegisters: formatRegList(inst.sources),
        destinationRegister: inst.destination !== null ? `x${inst.destination}` : 'None',
        dependencies: depStrings.length > 0 ? depStrings.join(' | ') : 'Independent',
        schedulingConstraints: constraintParts.join(' · '),
      });
    }
  }

  return rows;
}

/**
 * Analyzes an RV32I assembly program into basic blocks and builds a per-block
 * Directed Acyclic Dependency Graph (RAW, WAR, WAW, MEM, CONTROL).
 */
export function analyzeProgramDependencies(
  source: string,
  options: DependencyAnalysisOptions = {}
): DependencyAnalysisResult {
  const basePc = options.basePc ?? DEFAULT_BASE_PC;
  const forwardingEnabled = options.forwardingEnabled ?? false;

  const partition = identifyBasicBlocks(source, basePc);
  if (!partition.ok) {
    return {
      ok: false,
      errors: partition.errors,
      graph: {
        blocks: [],
        allInstructions: [],
        intraBlockEdges: [],
        crossBlockControlEdges: [],
        trailingLabels: [],
      },
      tableRows: [],
    };
  }

  const intraBlockEdges: DependencyEdge[] = [];
  for (const block of partition.blocks) {
    block.edges = analyzeBlockDependencies(block, forwardingEnabled);
    intraBlockEdges.push(...block.edges);
  }

  const crossBlockControlEdges = buildCrossBlockControlEdges(partition.blocks);
  const tableRows = buildDependencyAnalysisTable(partition.blocks);

  return {
    ok: true,
    errors: [],
    graph: {
      blocks: partition.blocks,
      allInstructions: partition.allInstructions,
      intraBlockEdges,
      crossBlockControlEdges,
      trailingLabels: partition.trailingLabels,
    },
    tableRows,
  };
}
