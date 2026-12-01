import { evaluateBranch, executeAlu } from './alu';
import {
  BranchPredictor,
  formatBranchPcHex,
  normalizeInitialStateForStrategy,
} from './branchPredictor';
import { decodeInstruction } from './decoder';
import { resolveForwarding } from './forwardingUnit';
import { detectDataHazards } from './hazardUnit';
import { DataMemory, DEFAULT_BASE_PC, InstructionMemoryStore } from './memory';
import { parseAssembly } from './parser';
import { PerformanceCounterTracker } from './performanceCounters';
import { RegisterFile } from './registerFile';
import {
  BranchFetchPrediction,
  BranchPredictionStrategy,
  BranchPredictorInitialState,
  BranchResolutionEvent,
  CycleRecord,
  DecodedInstruction,
  DetectedDependency,
  EXMEMRegister,
  ExecutionStatus,
  ForwardingDecision,
  HazardType,
  IDEXRegister,
  IFIDRegister,
  MEMWBRegister,
  ParsedInstruction,
  PipelineConfig,
  PipelineRegisters,
  SimulationResult,
  StageTraceSnapshot,
} from './types';
import { buildMatrixRowsFromCycles } from './traceBuilder';

const DEFAULT_MAX_CYCLES = 256;

function formatHex32(value: number): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

function emptyIfId(kind: 'idle' | 'bubble' | 'flush' = 'idle', dynamicId: number | null = null, note?: string): IFIDRegister {
  return { kind, dynamicId, inst: null, note };
}

function emptyIdEx(kind: 'idle' | 'bubble' | 'flush' = 'idle', dynamicId: number | null = null, note?: string): IDEXRegister {
  return { kind, dynamicId, decoded: null, rs1Val: 0, rs2Val: 0, note };
}

function emptyExMem(kind: 'idle' | 'bubble' | 'flush' = 'idle', dynamicId: number | null = null, note?: string): EXMEMRegister {
  return {
    kind,
    dynamicId,
    decoded: null,
    aluResult: 0,
    rs2Val: 0,
    branchTaken: false,
    branchTargetPc: null,
    note,
  };
}

function emptyMemWb(kind: 'idle' | 'bubble' | 'flush' = 'idle', dynamicId: number | null = null, note?: string): MEMWBRegister {
  return {
    kind,
    dynamicId,
    decoded: null,
    aluResult: 0,
    memData: 0,
    branchTaken: false,
    note,
  };
}

function createInitialPipelineRegisters(): PipelineRegisters {
  return {
    ifId: emptyIfId('idle'),
    idEx: emptyIdEx('idle'),
    exMem: emptyExMem('idle'),
    memWb: emptyMemWb('idle'),
  };
}

function summarizeForwardingBadge(decision: ForwardingDecision): string | undefined {
  if (decision.events.length === 0) return undefined;
  const sources = Array.from(new Set(decision.events.map((e) => e.source)));
  if (sources.length === 2) return 'EX/MEM + MEM/WB';
  return sources[0] === 'EX_MEM' ? 'EX/MEM -> EX' : 'MEM/WB -> EX';
}

/**
 * Cycle-by-cycle, 5-stage in-order RV32I pipeline execution engine.
 *
 * Implements:
 * - Strict old-state -> new-state pipeline register transitions
 * - Split-cycle register file (WB commits first half; ID reads second half)
 * - Dedicated Hazard Detection Unit (RAW interlocking + mandatory Load-Use stall)
 * - Dedicated Forwarding Unit (EX/MEM -> EX and MEM/WB -> EX with newest-value priority)
 * - EX-stage conditional branch resolution with speculative flushing
 */
export class PipelineEngine {
  private readonly instMem: InstructionMemoryStore;
  private readonly regFile: RegisterFile;
  private readonly dataMem: DataMemory;
  private readonly counters: PerformanceCounterTracker;
  private readonly branchPredictor: BranchPredictor;
  private readonly basePc: number;
  private readonly maxCycles: number;
  private readonly forwardingEnabled: boolean;

  private pc: number;
  private regs: PipelineRegisters;
  private status: ExecutionStatus;
  private runtimeError?: string;
  private nextDynamicId: number;
  private nextBubbleId: number;
  private readonly history: CycleRecord[];
  private readonly instructions: ParsedInstruction[];

  constructor(instructions: ParsedInstruction[], config: PipelineConfig = {}) {
    this.basePc = (config.basePc ?? DEFAULT_BASE_PC) >>> 0;
    this.maxCycles = config.maxCycles ?? DEFAULT_MAX_CYCLES;
    this.forwardingEnabled = config.forwardingEnabled ?? false;
    this.instructions = instructions;
    this.instMem = new InstructionMemoryStore(instructions, this.basePc);
    this.regFile = new RegisterFile(config.initialRegisters);
    this.dataMem = new DataMemory(config.initialMemory);
    this.counters = new PerformanceCounterTracker();
    this.branchPredictor = new BranchPredictor(
      config.branchPredictionStrategy ?? 'always-not-taken',
      config.branchPredictorInitialState
    );

    this.pc = this.basePc;
    this.regs = createInitialPipelineRegisters();
    this.status = instructions.length === 0 ? 'halted' : 'ready';
    this.nextDynamicId = 1;
    this.nextBubbleId = 1;
    this.history = [];
  }

  getStatus(): ExecutionStatus {
    return this.status;
  }

  getPc(): number {
    return this.pc;
  }

  isForwardingEnabled(): boolean {
    return this.forwardingEnabled;
  }

  getPipelineRegisters(): PipelineRegisters {
    return this.regs;
  }

  getHistory(): CycleRecord[] {
    return this.history;
  }

  /**
   * Advances the pipeline by exactly one clock cycle using strict old-state -> new-state rules.
   */
  step(): CycleRecord | null {
    if (this.status === 'halted' || this.status === 'error' || this.status === 'cycle-limit') {
      return null;
    }

    this.status = 'running';
    this.counters.incrementCycle();
    const cycleNumber = this.counters.snapshot().cycles;

    // Capture immutable old-state snapshot for this cycle
    const prev = this.regs;
    const prevPc = this.pc;

    let retiredThisCycle = false;
    let retiredInstructionText: string | null = null;
    let stalled = false;
    let stallType: HazardType = 'none';
    let bubbleInserted = false;
    let flushedCount = 0;
    let detectedDependencies: DetectedDependency[] = [];
    let forwardingDecision: ForwardingDecision | null = null;
    let activeForwarding: string[] = [];
    let branchPredictionFetch: BranchFetchPrediction | null = null;
    let branchResolution: BranchResolutionEvent | null = null;

    // -------------------------------------------------------------------------
    // STAGE 5: WB (First half of cycle — register writeback commits before ID read)
    // -------------------------------------------------------------------------
    let wbSnap: StageTraceSnapshot;
    if (prev.memWb.kind === 'instruction' && prev.memWb.decoded) {
      const dec = prev.memWb.decoded;
      const { control } = dec;
      let wbStatus = 'Retired';
      let wbDetails = `${dec.inst.opcode} retired`;

      if (control.regWrite && dec.rd !== null) {
        const writeVal = control.memToReg ? prev.memWb.memData : prev.memWb.aluResult;
        this.regFile.write(dec.rd, writeVal);
        wbStatus = 'Writeback';
        wbDetails =
          dec.rd === 0
            ? 'x0 write ignored (hardwired to 0)'
            : `Regfile[x${dec.rd}] <= ${writeVal} (${formatHex32(writeVal)})`;
      } else if (control.memWrite) {
        wbStatus = 'Retired';
        wbDetails = 'Store instruction retired';
      } else if (control.branch) {
        wbStatus = 'Retired';
        wbDetails = prev.memWb.branchTaken ? 'Branch retired (Taken)' : 'Branch retired (Not Taken)';
      }

      this.counters.incrementRetired(1);
      retiredThisCycle = true;
      retiredInstructionText = dec.inst.text;

      wbSnap = {
        kind: 'instruction',
        dynamicId: prev.memWb.dynamicId,
        pc: dec.inst.pc,
        instText: dec.inst.text,
        status: wbStatus,
        details: wbDetails,
      };
    } else if (prev.memWb.kind === 'bubble') {
      wbSnap = {
        kind: 'bubble',
        dynamicId: null,
        bubbleId: prev.memWb.bubbleId ?? null,
        pc: null,
        instText: 'NOP',
        status: 'Bubble',
        details: prev.memWb.note || 'Pipeline bubble drain',
      };
    } else if (prev.memWb.kind === 'flush') {
      wbSnap = {
        kind: 'flush',
        dynamicId: prev.memWb.dynamicId,
        pc: null,
        instText: 'FLUSH (NOP)',
        status: 'Flushed',
        details: prev.memWb.note || 'Squashed instruction drain',
      };
    } else {
      wbSnap = {
        kind: 'idle',
        dynamicId: null,
        pc: null,
        instText: '-',
        status: 'Idle',
        details: 'No writeback',
      };
    }

    // -------------------------------------------------------------------------
    // STAGE 4: MEM (Reads prev.exMem -> produces nextMemWb)
    // -------------------------------------------------------------------------
    let nextMemWb: MEMWBRegister;
    let memSnap: StageTraceSnapshot;

    if (prev.exMem.kind === 'instruction' && prev.exMem.decoded) {
      const dec = prev.exMem.decoded;
      const { control } = dec;
      let memData = 0;
      let memStatus = 'Pass-through';
      let memDetails = `ALU result: ${prev.exMem.aluResult}`;

      try {
        if (control.memRead) {
          memData = this.dataMem.loadWord(prev.exMem.aluResult);
          memStatus = 'D-Cache Read';
          memDetails = `Read [${formatHex32(prev.exMem.aluResult)}] -> ${memData}`;
        } else if (control.memWrite) {
          this.dataMem.storeWord(prev.exMem.aluResult, prev.exMem.rs2Val);
          memStatus = 'Writing Data';
          memDetails = `Mem[${formatHex32(prev.exMem.aluResult)}] <= ${prev.exMem.rs2Val}`;
        } else if (control.branch) {
          memStatus = 'Branch Committed';
          memDetails = prev.exMem.branchTaken
            ? `Branch taken -> ${formatHex32(prev.exMem.branchTargetPc ?? 0)}`
            : 'Branch not taken';
        }
      } catch (err) {
        this.status = 'error';
        this.runtimeError = err instanceof Error ? err.message : String(err);
        memStatus = 'Memory Fault';
        memDetails = this.runtimeError;
      }

      nextMemWb = {
        kind: 'instruction',
        dynamicId: prev.exMem.dynamicId,
        decoded: dec,
        aluResult: prev.exMem.aluResult,
        memData,
        branchTaken: prev.exMem.branchTaken,
      };

      memSnap = {
        kind: 'instruction',
        dynamicId: prev.exMem.dynamicId,
        pc: dec.inst.pc,
        instText: dec.inst.text,
        status: memStatus,
        details: memDetails,
      };
    } else if (prev.exMem.kind === 'bubble') {
      nextMemWb = {
        ...emptyMemWb('bubble', null, prev.exMem.note),
        bubbleId: prev.exMem.bubbleId ?? null,
      };
      memSnap = {
        kind: 'bubble',
        dynamicId: null,
        bubbleId: prev.exMem.bubbleId ?? null,
        pc: null,
        instText: 'NOP',
        status: 'Bubble',
        details: prev.exMem.note || 'No memory operation',
      };
    } else if (prev.exMem.kind === 'flush') {
      nextMemWb = emptyMemWb('bubble', null, 'Flushed slot drain');
      memSnap = {
        kind: 'flush',
        dynamicId: prev.exMem.dynamicId,
        pc: null,
        instText: 'FLUSH (NOP)',
        status: 'Flushed',
        details: prev.exMem.note || 'Squashed in MEM',
      };
    } else {
      nextMemWb = emptyMemWb('idle');
      memSnap = {
        kind: 'idle',
        dynamicId: null,
        pc: null,
        instText: '-',
        status: 'Idle',
        details: 'No memory access',
      };
    }

    // -------------------------------------------------------------------------
    // STAGE 3: EX (Reads prev.idEx + Forwarding Unit -> produces nextExMem)
    // -------------------------------------------------------------------------
    let nextExMem: EXMEMRegister;
    let exSnap: StageTraceSnapshot;
    let branchMispredictedInEx = false;
    let correctBranchNextPc = 0;

    if (prev.idEx.kind === 'instruction' && prev.idEx.decoded) {
      const dec = prev.idEx.decoded;
      const { control } = dec;

      // Resolve operand forwarding from EX/MEM and MEM/WB before ALU / branch evaluation
      forwardingDecision = resolveForwarding(
        prev.idEx,
        prev.exMem,
        prev.memWb,
        this.forwardingEnabled
      );
      const effectiveRs1Val = forwardingDecision.resolvedRs1Val;
      const effectiveRs2Val = forwardingDecision.resolvedRs2Val;
      const hasFwd = forwardingDecision.events.length > 0;

      if (hasFwd) {
        this.counters.incrementForwarding(forwardingDecision.events.length);
        activeForwarding = forwardingDecision.events.map((ev) => ev.label);
      }

      const fwdRegsSummary = hasFwd
        ? Array.from(new Set(forwardingDecision.events.map((ev) => `x${ev.register}`))).join(',')
        : '';
      const fwdBadge = summarizeForwardingBadge(forwardingDecision);
      const fwdNote = hasFwd ? activeForwarding.join('; ') : undefined;

      if (control.branch) {
        const actualTaken = evaluateBranch(dec.inst.opcode, effectiveRs1Val, effectiveRs2Val);
        const targetPc = (dec.inst.branchTargetPc ?? (dec.inst.pc + dec.imm)) >>> 0;
        const fallThroughPc = (dec.inst.pc + 4) >>> 0;
        const resolvedNextPc = actualTaken ? targetPc : fallThroughPc;

        const pred: BranchFetchPrediction = prev.idEx.branchPrediction ?? {
          branchPc: dec.inst.pc,
          predictedTaken: false,
          predictedTargetPc: targetPc,
          fallThroughPc,
          predictedNextPc: fallThroughPc,
          strategy: this.branchPredictor.strategy,
          stateAtFetch: 'ALWAYS_NOT_TAKEN',
          stateLabelAtFetch: 'Static: Always Not Taken',
        };

        const isCorrect = pred.predictedTaken === actualTaken;
        const mispredicted = !isCorrect;
        const penaltyCycles = mispredicted ? 2 : 0;

        branchMispredictedInEx = mispredicted;
        correctBranchNextPc = resolvedNextPc;

        const predictorUpdate = this.branchPredictor.update(
          dec.inst.pc,
          actualTaken,
          pred.predictedTaken,
          dec.inst.text
        );
        this.counters.recordBranchOutcome(isCorrect, 2);

        const opSymbol = dec.inst.opcode === 'BEQ' ? '==' : '!=';
        const rs2Reg = dec.rs2 ?? 0;
        const comparison = `x${dec.rs1} (${effectiveRs1Val}) ${opSymbol} x${rs2Reg} (${effectiveRs2Val}) -> ${
          actualTaken ? 'True (Taken)' : 'False (Not Taken)'
        }`;

        branchResolution = {
          branchPc: dec.inst.pc,
          branchPcHex: formatBranchPcHex(dec.inst.pc),
          instText: dec.inst.text,
          strategy: this.branchPredictor.strategy,
          predictedTaken: pred.predictedTaken,
          actualTaken,
          correct: isCorrect,
          rs1: dec.rs1,
          rs2: rs2Reg,
          rs1Val: effectiveRs1Val,
          rs2Val: effectiveRs2Val,
          comparison,
          stateBefore: predictorUpdate.stateBeforeLabel,
          stateAfter: predictorUpdate.stateAfterLabel,
          predictedNextPc: pred.predictedNextPc,
          actualNextPc: resolvedNextPc,
          flushedInstructions: 0,
          penaltyCycles,
        };

        nextExMem = {
          kind: 'instruction',
          dynamicId: prev.idEx.dynamicId,
          decoded: dec,
          aluResult: 0,
          rs2Val: effectiveRs2Val,
          branchTaken: actualTaken,
          branchTargetPc: targetPc,
        };

        const fwdPrefix = hasFwd ? `[Fwd: ${activeForwarding.join(', ')}] ` : '';
        const predTag = pred.predictedTaken ? 'Pred T' : 'Pred NT';
        const actualTag = actualTaken ? 'Actual T' : 'Actual NT';

        exSnap = {
          kind: 'instruction',
          dynamicId: prev.idEx.dynamicId,
          pc: dec.inst.pc,
          instText: `${dec.inst.text}${hasFwd ? ` (fwd ${fwdRegsSummary})` : ''} ${
            actualTaken ? '(Taken)' : '(Not Taken)'
          }`,
          status: mispredicted
            ? 'Mispredicted'
            : hasFwd
            ? 'Forwarding Active'
            : actualTaken
            ? 'Pred Hit (Taken)'
            : 'Pred Hit (NT)',
          details: `${fwdPrefix}${predTag} / ${actualTag} (${effectiveRs1Val} ${opSymbol} ${effectiveRs2Val}) -> ${
            mispredicted
              ? `Mispredict! Redirect ${formatHex32(resolvedNextPc)}`
              : 'Correct Prediction'
          }`,
          extraBadge: mispredicted
            ? 'Mispredict · Flush'
            : fwdBadge ?? (actualTaken ? 'Pred Hit (T)' : 'Pred Hit (NT)'),
          hasForwarding: hasFwd,
          forwardingNote: fwdNote,
        };
      } else {
        const operandB = control.aluSrcImm ? dec.imm : effectiveRs2Val;
        const aluResult = executeAlu(control.aluOp, effectiveRs1Val, operandB);

        nextExMem = {
          kind: 'instruction',
          dynamicId: prev.idEx.dynamicId,
          decoded: dec,
          aluResult,
          rs2Val: effectiveRs2Val,
          branchTaken: false,
          branchTargetPc: null,
        };

        const isMemOp = control.memRead || control.memWrite;
        const fwdPrefix = hasFwd ? `${activeForwarding.join(', ')} | ` : '';
        const opDetail = isMemOp
          ? `Addr: ${formatHex32(effectiveRs1Val)} + ${dec.imm} = ${formatHex32(aluResult)}${
              control.memWrite ? ` (val=${effectiveRs2Val})` : ''
            }`
          : `ALU ${control.aluOp}: ${effectiveRs1Val}, ${operandB} = ${aluResult}`;

        exSnap = {
          kind: 'instruction',
          dynamicId: prev.idEx.dynamicId,
          pc: dec.inst.pc,
          instText: hasFwd ? `${dec.inst.text} (fwd ${fwdRegsSummary})` : dec.inst.text,
          status: hasFwd ? 'Forwarding Active' : isMemOp ? 'Addr Gen' : 'Computing',
          details: `${fwdPrefix}${opDetail}`,
          extraBadge: fwdBadge,
          hasForwarding: hasFwd,
          forwardingNote: fwdNote,
        };
      }
    } else if (prev.idEx.kind === 'bubble') {
      nextExMem = {
        ...emptyExMem('bubble', null, prev.idEx.note),
        bubbleId: prev.idEx.bubbleId ?? null,
      };
      exSnap = {
        kind: 'bubble',
        dynamicId: null,
        bubbleId: prev.idEx.bubbleId ?? null,
        pc: null,
        instText: 'NOP',
        status: 'Bubble',
        details: prev.idEx.note || 'Control signals zeroed',
      };
    } else if (prev.idEx.kind === 'flush') {
      nextExMem = emptyExMem('bubble', null, 'Flushed slot drain');
      exSnap = {
        kind: 'flush',
        dynamicId: prev.idEx.dynamicId,
        pc: null,
        instText: 'FLUSH (NOP)',
        status: 'Flushed',
        details: prev.idEx.note || 'Speculative instruction squashed',
      };
    } else {
      nextExMem = emptyExMem('idle');
      exSnap = {
        kind: 'idle',
        dynamicId: null,
        pc: null,
        instText: '-',
        status: 'Idle',
        details: 'ALU idle',
      };
    }

    // -------------------------------------------------------------------------
    // STAGE 2 (ID) & STAGE 1 (IF) — Branch Flush Priority, Hazard Unit, Fetch
    // -------------------------------------------------------------------------
    let nextIdEx: IDEXRegister;
    let nextIfId: IFIDRegister;
    let nextPc = prevPc;
    let idSnap: StageTraceSnapshot;
    let ifSnap: StageTraceSnapshot;

    if (branchMispredictedInEx) {
      // EX-stage branch misprediction overrides ID/IF: squash wrong-path younger instructions
      if (prev.ifId.kind === 'instruction' && prev.ifId.inst) {
        flushedCount++;
        nextIdEx = emptyIdEx('flush', prev.ifId.dynamicId, `${prev.ifId.inst.text} squashed`);
        idSnap = {
          kind: 'instruction',
          dynamicId: prev.ifId.dynamicId,
          pc: prev.ifId.inst.pc,
          instText: prev.ifId.inst.text,
          status: 'Decoding',
          details: 'Wrong-path decode (squashed next cycle)',
        };
      } else if (prev.ifId.kind === 'flush') {
        nextIdEx = emptyIdEx('bubble', null, 'Flushed slot drain');
        idSnap = {
          kind: 'flush',
          dynamicId: prev.ifId.dynamicId,
          pc: null,
          instText: 'FLUSH (NOP)',
          status: 'Flushed',
          details: prev.ifId.note || 'Speculative instruction squashed',
        };
      } else {
        nextIdEx = emptyIdEx('idle');
        idSnap = {
          kind: 'idle',
          dynamicId: null,
          pc: null,
          instText: '-',
          status: 'Idle',
          details: 'No decode',
        };
      }

      const specFetched = this.instMem.fetch(prevPc);
      if (specFetched) {
        const specDynId = this.nextDynamicId++;
        flushedCount++;
        nextIfId = emptyIfId('flush', specDynId, `${specFetched.text} squashed`);
        ifSnap = {
          kind: 'instruction',
          dynamicId: specDynId,
          pc: specFetched.pc,
          instText: specFetched.text,
          status: 'Speculative Fetch',
          details: `PC: ${formatHex32(specFetched.pc)} (wrong path squashed next cycle)`,
        };
      } else {
        nextIfId = emptyIfId('idle');
        ifSnap = {
          kind: 'idle',
          dynamicId: null,
          pc: null,
          instText: '-',
          status: 'Idle',
          details: `Redirecting PC to ${formatHex32(correctBranchNextPc)}`,
        };
      }

      if (flushedCount > 0) {
        this.counters.incrementFlushes(flushedCount);
      }
      if (branchResolution) {
        branchResolution.flushedInstructions = flushedCount;
      }

      nextPc = correctBranchNextPc;
    } else {
      // No misprediction in EX: decode prev.ifId and run Hazard Detection Unit
      let decodedInId: DecodedInstruction | null = null;
      if (prev.ifId.kind === 'instruction' && prev.ifId.inst) {
        decodedInId = decodeInstruction(prev.ifId.inst);
      }

      const hazard = detectDataHazards(
        decodedInId,
        prev.idEx,
        prev.exMem,
        this.forwardingEnabled
      );
      detectedDependencies = hazard.detectedDependencies;

      if (hazard.shouldStall && prev.ifId.inst && hazard.stallRegister !== null) {
        stalled = true;
        stallType = hazard.hazardType;
        bubbleInserted = true;
        this.counters.incrementStalls(1);

        const isLoadUse = hazard.hazardType === 'load-use';
        const hazardLabel = isLoadUse ? 'Load-Use Hazard' : 'RAW Hazard';
        const reasonText = isLoadUse
          ? `Load-use hazard on x${hazard.stallRegister} (LW in EX)`
          : `RAW hazard on x${hazard.stallRegister} (producer in ${hazard.stallProducerStage})`;

        const bId = this.nextBubbleId++;
        nextIdEx = {
          ...emptyIdEx('bubble', null, `${hazardLabel} bubble (waiting on x${hazard.stallRegister})`),
          bubbleId: bId,
        };
        nextIfId = prev.ifId;
        nextPc = prevPc;

        idSnap = {
          kind: 'stall',
          dynamicId: prev.ifId.dynamicId,
          pc: prev.ifId.inst.pc,
          instText: prev.ifId.inst.text,
          status: hazardLabel,
          details: reasonText,
          extraBadge: isLoadUse ? 'Load-Use Stall' : 'RAW Stall',
        };

        ifSnap = {
          kind: 'stall',
          dynamicId: null,
          pc: prevPc,
          instText: 'stall',
          status: 'Stalled',
          details: `PC held at ${formatHex32(prevPc)} (${reasonText})`,
        };
      } else {
        // ID proceeds normally (reading register file AFTER WB has committed in first half)
        if (decodedInId && prev.ifId.kind === 'instruction') {
          const rs1Val = this.regFile.read(decodedInId.rs1);
          const rs2Val = decodedInId.rs2 !== null ? this.regFile.read(decodedInId.rs2) : 0;

          nextIdEx = {
            kind: 'instruction',
            dynamicId: prev.ifId.dynamicId,
            decoded: decodedInId,
            rs1Val,
            rs2Val,
            branchPrediction: prev.ifId.branchPrediction,
          };

          const detailParts = [`rs1=x${decodedInId.rs1} (${rs1Val})`];
          if (decodedInId.rs2 !== null) {
            detailParts.push(`rs2=x${decodedInId.rs2} (${rs2Val})`);
          }
          if (decodedInId.rd !== null) {
            detailParts.push(`rd=x${decodedInId.rd}`);
          }
          if (decodedInId.control.aluSrcImm || decodedInId.control.branch) {
            detailParts.push(`imm=${decodedInId.imm}`);
          }

          let idExtraBadge: string | undefined;
          if (detectedDependencies.length > 0) {
            const depSummary = detectedDependencies
              .map((d) => `x${d.register}<-${d.producerStage}`)
              .join(', ');
            detailParts.push(`RAW dep: ${depSummary}`);
            idExtraBadge = 'RAW -> Fwd';
          }

          idSnap = {
            kind: 'instruction',
            dynamicId: prev.ifId.dynamicId,
            pc: decodedInId.inst.pc,
            instText: decodedInId.inst.text,
            status: 'Decoding',
            details: detailParts.join(', '),
            extraBadge: idExtraBadge,
          };
        } else if (prev.ifId.kind === 'flush') {
          nextIdEx = emptyIdEx('bubble', null, 'Flushed slot drain');
          idSnap = {
            kind: 'flush',
            dynamicId: prev.ifId.dynamicId,
            pc: null,
            instText: 'FLUSH (NOP)',
            status: 'Flushed',
            details: prev.ifId.note || 'Speculative instruction squashed',
          };
        } else if (prev.ifId.kind === 'bubble') {
          nextIdEx = emptyIdEx('bubble', null, prev.ifId.note);
          idSnap = {
            kind: 'bubble',
            dynamicId: null,
            pc: null,
            instText: 'NOP',
            status: 'Bubble',
            details: prev.ifId.note || 'No decode',
          };
        } else {
          nextIdEx = emptyIdEx('idle');
          idSnap = {
            kind: 'idle',
            dynamicId: null,
            pc: null,
            instText: '-',
            status: 'Idle',
            details: 'No instruction decoded',
          };
        }

        // IF fetches instruction at prevPc and predicts branch direction if BEQ / BNE
        const fetched = this.instMem.fetch(prevPc);
        if (fetched) {
          const dynId = this.nextDynamicId++;
          const fallThroughPc = (prevPc + 4) >>> 0;

          if (fetched.opcode === 'BEQ' || fetched.opcode === 'BNE') {
            const pred = this.branchPredictor.predict(fetched.pc, fetched.text);
            const targetPc = (fetched.branchTargetPc ?? (fetched.pc + fetched.imm)) >>> 0;
            const predictedNextPc = pred.predictedTaken ? targetPc : fallThroughPc;

            branchPredictionFetch = {
              branchPc: fetched.pc,
              predictedTaken: pred.predictedTaken,
              predictedTargetPc: targetPc,
              fallThroughPc,
              predictedNextPc,
              strategy: pred.strategy,
              stateAtFetch: pred.state,
              stateLabelAtFetch: pred.stateLabel,
            };

            nextIfId = {
              kind: 'instruction',
              dynamicId: dynId,
              inst: fetched,
              branchPrediction: branchPredictionFetch,
            };
            nextPc = predictedNextPc;

            ifSnap = {
              kind: 'instruction',
              dynamicId: dynId,
              pc: fetched.pc,
              instText: fetched.text,
              status: pred.predictedTaken ? 'Pred Taken' : 'Pred Not Taken',
              details: `PC: ${formatHex32(fetched.pc)} · ${pred.stateLabel} -> ${formatHex32(predictedNextPc)}`,
              extraBadge: pred.predictedTaken ? 'Pred: T' : 'Pred: NT',
            };
          } else {
            nextIfId = {
              kind: 'instruction',
              dynamicId: dynId,
              inst: fetched,
            };
            nextPc = fallThroughPc;

            ifSnap = {
              kind: 'instruction',
              dynamicId: dynId,
              pc: fetched.pc,
              instText: fetched.text,
              status: 'Active',
              details: `PC: ${formatHex32(fetched.pc)}`,
            };
          }
        } else {
          nextIfId = emptyIfId('idle');
          nextPc = prevPc;
          ifSnap = {
            kind: 'idle',
            dynamicId: null,
            pc: null,
            instText: '-',
            status: 'Idle',
            details: 'End of instruction stream',
          };
        }
      }
    }

    // Commit new-state atomically
    this.regs = {
      ifId: nextIfId,
      idEx: nextIdEx,
      exMem: nextExMem,
      memWb: nextMemWb,
    };
    this.pc = nextPc;

    const record: CycleRecord = {
      cycle: cycleNumber,
      pcBefore: prevPc,
      pcAfter: nextPc,
      stages: {
        IF: ifSnap,
        ID: idSnap,
        EX: exSnap,
        MEM: memSnap,
        WB: wbSnap,
      },
      stalled,
      stallType,
      bubbleInserted,
      flushedCount,
      detectedDependencies,
      forwardingDecision,
      activeForwarding,
      branchPredictionFetch,
      branchResolution,
      branchPredictorTable: this.branchPredictor.snapshotTable(),
      retiredThisCycle,
      retiredInstructionText,
      registers: this.regFile.snapshot(),
      memory: this.dataMem.snapshotHex(),
      counters: this.counters.snapshot(),
    };

    this.history.push(record);

    // Check termination conditions (do not overwrite runtime error status)
    if (this.status !== 'error') {
      const hasInFlightInstruction =
        this.regs.ifId.kind === 'instruction' ||
        this.regs.idEx.kind === 'instruction' ||
        this.regs.exMem.kind === 'instruction' ||
        this.regs.memWb.kind === 'instruction';

      if (!hasInFlightInstruction && !this.instMem.hasInstruction(this.pc)) {
        this.status = 'halted';
      } else if (cycleNumber >= this.maxCycles) {
        this.status = 'cycle-limit';
      }
    }

    return record;
  }

  /**
   * Executes the pipeline cycle-by-cycle until halt, error, or maxCycles limit.
   */
  runToCompletion(): SimulationResult {
    while (this.status === 'ready' || this.status === 'running') {
      this.step();
    }

    return {
      ok: this.status === 'halted' || this.status === 'cycle-limit',
      status: this.status,
      forwardingEnabled: this.forwardingEnabled,
      branchPredictionStrategy: this.branchPredictor.strategy,
      branchPredictorInitialState: this.branchPredictor.initialState,
      errors: [],
      runtimeError: this.runtimeError,
      instructions: this.instructions,
      cycles: this.history,
      finalRegisters: this.regFile.snapshot(),
      finalMemory: this.dataMem.snapshotNumeric(),
      finalPredictorTable: this.branchPredictor.snapshotTable(),
      counters: this.counters.snapshot(),
      matrixRows: buildMatrixRowsFromCycles(this.history),
    };
  }
}

/**
 * Convenience entry point: parses assembly text and runs the 5-stage pipeline to completion.
 */
export function simulateAssembly(source: string, config: PipelineConfig = {}): SimulationResult {
  const forwardingEnabled = config.forwardingEnabled ?? false;
  const branchPredictionStrategy: BranchPredictionStrategy =
    config.branchPredictionStrategy ?? 'always-not-taken';
  const branchPredictorInitialState: BranchPredictorInitialState = normalizeInitialStateForStrategy(
    branchPredictionStrategy,
    config.branchPredictorInitialState
  );
  const parsed = parseAssembly(source, config.basePc ?? DEFAULT_BASE_PC);
  if (!parsed.ok) {
    return {
      ok: false,
      status: 'error',
      forwardingEnabled,
      branchPredictionStrategy,
      branchPredictorInitialState,
      errors: parsed.errors,
      instructions: [],
      cycles: [],
      finalRegisters: new RegisterFile(config.initialRegisters).snapshot(),
      finalMemory: new DataMemory(config.initialMemory).snapshotNumeric(),
      finalPredictorTable: [],
      counters: {
        cycles: 0,
        instructionsRetired: 0,
        stalls: 0,
        flushes: 0,
        forwardingOps: 0,
        totalBranches: 0,
        correctPredictions: 0,
        mispredictions: 0,
        branchPenaltyCycles: 0,
      },
      matrixRows: [],
    };
  }

  const engine = new PipelineEngine(parsed.instructions, config);
  return engine.runToCompletion();
}
