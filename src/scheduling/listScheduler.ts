import { DEFAULT_BASE_PC } from '../simulator/memory';
import { analyzeProgramDependencies } from './dependencyAnalyzer';
import {
  AnalyzedInstruction,
  BasicBlock,
  DependencyEdge,
  ReorderingDecision,
  ScheduledBlockResult,
  ScheduleResult,
} from './types';

export interface ScheduleOptions {
  basePc?: number;
  forwardingEnabled?: boolean;
}

function computeBlockScheduleCost(
  order: AnalyzedInstruction[],
  edges: DependencyEdge[]
): number {
  if (order.length === 0) return 0;

  const edgesByTarget = new Map<number, DependencyEdge[]>();
  for (const e of edges) {
    const list = edgesByTarget.get(e.toIndex) ?? [];
    list.push(e);
    edgesByTarget.set(e.toIndex, list);
  }

  const issueCycleOfLocal = new Map<number, number>();
  let currentCycle = 0;

  for (const inst of order) {
    const incoming = edgesByTarget.get(inst.localIndex) ?? [];
    let readyCycle = currentCycle;
    for (const edge of incoming) {
      const predCycle = issueCycleOfLocal.get(edge.fromIndex);
      if (predCycle !== undefined) {
        readyCycle = Math.max(readyCycle, predCycle + edge.latencyCycles);
      }
    }
    issueCycleOfLocal.set(inst.localIndex, readyCycle);
    currentCycle = readyCycle + 1;
  }

  return currentCycle;
}

function computeCriticalPathPriorities(
  n: number,
  outgoingEdges: Map<number, DependencyEdge[]>
): number[] {
  const priority = new Array<number>(n).fill(0);
  // Since all edges go from i -> j with i < j, iterating backwards computes exact longest path
  for (let i = n - 1; i >= 0; i--) {
    let maxWeight = 0;
    for (const edge of outgoingEdges.get(i) ?? []) {
      maxWeight = Math.max(maxWeight, edge.latencyCycles + priority[edge.toIndex]);
    }
    priority[i] = maxWeight;
  }
  return priority;
}

function scheduleSingleBasicBlock(block: BasicBlock): ScheduledBlockResult {
  const insts = block.instructions;
  const n = insts.length;

  if (n <= 1) {
    return {
      blockId: block.id,
      blockName: block.name,
      originalOrder: [...insts],
      scheduledOrder: [...insts],
      wasReordered: false,
      decisions: [],
    };
  }

  const outgoingEdges = new Map<number, DependencyEdge[]>();
  const incomingEdges = new Map<number, DependencyEdge[]>();
  const remainingInDegree = new Array<number>(n).fill(0);

  for (const edge of block.edges) {
    const outList = outgoingEdges.get(edge.fromIndex) ?? [];
    outList.push(edge);
    outgoingEdges.set(edge.fromIndex, outList);

    const inList = incomingEdges.get(edge.toIndex) ?? [];
    inList.push(edge);
    incomingEdges.set(edge.toIndex, inList);

    remainingInDegree[edge.toIndex] += 1;
  }

  const priority = computeCriticalPathPriorities(n, outgoingEdges);
  const earliestReady = new Array<number>(n).fill(0);
  const scheduled = new Array<boolean>(n).fill(false);
  const candidateOrder: AnalyzedInstruction[] = [];

  let currentCycle = 0;
  for (let step = 0; step < n; step++) {
    const readyNodes: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!scheduled[i] && remainingInDegree[i] === 0) {
        readyNodes.push(i);
      }
    }

    // Separate instructions that can issue at currentCycle with zero stall from those still waiting
    const stallFreeNodes = readyNodes.filter((idx) => earliestReady[idx] <= currentCycle);

    let chosenIdx: number;
    if (stallFreeNodes.length > 0) {
      stallFreeNodes.sort((a, b) => {
        if (priority[b] !== priority[a]) return priority[b] - priority[a];
        return a - b;
      });
      chosenIdx = stallFreeNodes[0];
    } else {
      readyNodes.sort((a, b) => {
        if (earliestReady[a] !== earliestReady[b]) return earliestReady[a] - earliestReady[b];
        if (priority[b] !== priority[a]) return priority[b] - priority[a];
        return a - b;
      });
      chosenIdx = readyNodes[0];
    }

    scheduled[chosenIdx] = true;
    candidateOrder.push(insts[chosenIdx]);

    const issueCycle = Math.max(currentCycle, earliestReady[chosenIdx]);
    for (const edge of outgoingEdges.get(chosenIdx) ?? []) {
      remainingInDegree[edge.toIndex] -= 1;
      earliestReady[edge.toIndex] = Math.max(
        earliestReady[edge.toIndex],
        issueCycle + edge.latencyCycles
      );
    }
    currentCycle = issueCycle + 1;
  }

  // Requirement: If no safe improvement is possible, retain the original instruction order
  const originalCost = computeBlockScheduleCost(insts, block.edges);
  const candidateCost = computeBlockScheduleCost(candidateOrder, block.edges);

  const orderChanged = candidateOrder.some((inst, idx) => inst.localIndex !== idx);
  const keepCandidate = orderChanged && candidateCost < originalCost;
  const finalOrder = keepCandidate ? candidateOrder : [...insts];

  const decisions: ReorderingDecision[] = [];
  if (keepCandidate) {
    for (let newPos = 0; newPos < finalOrder.length; newPos++) {
      const inst = finalOrder[newPos];
      const movedBy = newPos - inst.localIndex;
      if (movedBy !== 0) {
        const direction = movedBy < 0 ? `moved earlier by ${-movedBy}` : `moved later by ${movedBy}`;
        const outLatency = (outgoingEdges.get(inst.localIndex) ?? []).some(
          (e) => e.kind === 'RAW' && e.latencyCycles > 1
        );
        const inLatency = (incomingEdges.get(inst.localIndex) ?? []).some(
          (e) => e.kind === 'RAW' && e.latencyCycles > 1
        );

        let reason: string;
        if (movedBy < 0 && outLatency) {
          reason = `Issued earlier (${direction} slot${Math.abs(movedBy) === 1 ? '' : 's'}) so its multi-cycle RAW latency overlaps with independent work`;
        } else if (movedBy < 0) {
          reason = `Independent instruction ${direction} slot${Math.abs(movedBy) === 1 ? '' : 's'} to fill a pipeline hazard gap`;
        } else if (inLatency) {
          reason = `Dependent consumer ${direction} slot${Math.abs(movedBy) === 1 ? '' : 's'} after an independent instruction filled its hazard gap`;
        } else {
          reason = `Shifted later (${direction} slot${Math.abs(movedBy) === 1 ? '' : 's'}) while higher-priority latency producer issued earlier`;
        }

        decisions.push({
          programIndex: inst.programIndex,
          blockId: block.id,
          blockName: block.name,
          instructionText: inst.parsed.text,
          originalLocalIndex: inst.localIndex,
          scheduledLocalIndex: newPos,
          movedBy,
          reason,
        });
      }
    }
  }

  return {
    blockId: block.id,
    blockName: block.name,
    originalOrder: [...insts],
    scheduledOrder: finalOrder,
    wasReordered: keepCandidate,
    decisions,
  };
}

function renderScheduledAssembly(
  blocks: BasicBlock[],
  blockResults: ScheduledBlockResult[],
  trailingLabels: string[]
): string {
  const lines: string[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const result = blockResults[i];
    for (const label of block.leadingLabels) {
      lines.push(`${label}:`);
    }
    for (const inst of result.scheduledOrder) {
      lines.push(inst.parsed.text);
    }
  }

  for (const label of trailingLabels) {
    lines.push(`${label}:`);
  }

  return lines.join('\n');
}

/**
 * Performs intra-basic-block dependency-preserving static list scheduling.
 */
export function scheduleAssemblyProgram(
  source: string,
  options: ScheduleOptions = {}
): ScheduleResult {
  const basePc = options.basePc ?? DEFAULT_BASE_PC;
  const forwardingEnabled = options.forwardingEnabled ?? false;

  const analysis = analyzeProgramDependencies(source, {
    basePc,
    forwardingEnabled,
  });

  if (!analysis.ok) {
    return {
      ok: false,
      errors: analysis.errors,
      originalAssembly: source,
      scheduledAssembly: source,
      graph: analysis.graph,
      tableRows: [],
      blockResults: [],
      decisions: [],
      explanations: [],
      wasReordered: false,
    };
  }

  const blockResults = analysis.graph.blocks.map(scheduleSingleBasicBlock);
  const decisions = blockResults.flatMap((br) => br.decisions);
  const wasReordered = blockResults.some((br) => br.wasReordered);

  const normalizedOriginal = renderScheduledAssembly(
    analysis.graph.blocks,
    blockResults.map((br) => ({ ...br, scheduledOrder: br.originalOrder })),
    analysis.graph.trailingLabels
  );

  const scheduledAssembly = wasReordered
    ? renderScheduledAssembly(
        analysis.graph.blocks,
        blockResults,
        analysis.graph.trailingLabels
      )
    : normalizedOriginal;

  const explanations: string[] = [];
  if (!wasReordered) {
    explanations.push(
      'No safe intra-block reordering could reduce pipeline latency under the current forwarding configuration; original instruction order was preserved.'
    );
  } else {
    for (const br of blockResults) {
      if (!br.wasReordered) {
        if (br.originalOrder.length > 1) {
          explanations.push(
            `${br.blockName}: No beneficial safe reordering available; kept original order.`
          );
        }
        continue;
      }
      for (const dec of br.decisions) {
        explanations.push(`[${br.blockName}] ${dec.instructionText}: ${dec.reason}.`);
      }
    }
  }

  return {
    ok: true,
    errors: [],
    originalAssembly: normalizedOriginal,
    scheduledAssembly,
    graph: analysis.graph,
    tableRows: analysis.tableRows,
    blockResults,
    decisions,
    explanations,
    wasReordered,
  };
}
