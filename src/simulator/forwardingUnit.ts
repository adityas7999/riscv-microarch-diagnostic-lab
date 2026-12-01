import {
  EXMEMRegister,
  ForwardingDecision,
  ForwardingEvent,
  ForwardingSource,
  IDEXRegister,
  MEMWBRegister,
} from './types';

/**
 * Hardware Forwarding Unit for EX-stage ALU, branch comparator, and store-data inputs.
 *
 * Supports explicit control selections:
 * - 'NONE'   : Use operand value read from Register File in ID
 * - 'EX_MEM' : Forward newest ALU result from EX/MEM pipeline register
 * - 'MEM_WB' : Forward ALU or loaded memory value from MEM/WB pipeline register
 *
 * Priority & Correctness:
 * - EX/MEM always takes priority over MEM/WB when both write the same non-zero rd,
 *   guaranteeing the newest architectural value is selected.
 * - Register x0 (rd === 0) is never forwarded.
 * - A load in EX/MEM (memRead === true) does not have valid memory data yet and is
 *   never forwarded from EX/MEM; the Hazard Detection Unit stalls 1 cycle so the load
 *   forwards from MEM/WB instead.
 */
export function resolveForwarding(
  prevIdEx: IDEXRegister,
  prevExMem: EXMEMRegister,
  prevMemWb: MEMWBRegister,
  forwardingEnabled: boolean
): ForwardingDecision {
  const baseRs1 = prevIdEx.rs1Val | 0;
  const baseRs2 = prevIdEx.rs2Val | 0;

  if (!forwardingEnabled || prevIdEx.kind !== 'instruction' || !prevIdEx.decoded) {
    return {
      forwardA: 'NONE',
      forwardB: 'NONE',
      resolvedRs1Val: baseRs1,
      resolvedRs2Val: baseRs2,
      events: [],
    };
  }

  const consumer = prevIdEx.decoded;
  const events: ForwardingEvent[] = [];

  const exMemValidProducer =
    prevExMem.kind === 'instruction' &&
    prevExMem.decoded !== null &&
    prevExMem.decoded.control.regWrite &&
    !prevExMem.decoded.control.memRead &&
    prevExMem.decoded.rd !== null &&
    prevExMem.decoded.rd !== 0;

  const memWbValidProducer =
    prevMemWb.kind === 'instruction' &&
    prevMemWb.decoded !== null &&
    prevMemWb.decoded.control.regWrite &&
    prevMemWb.decoded.rd !== null &&
    prevMemWb.decoded.rd !== 0;

  const memWbValue =
    prevMemWb.decoded && prevMemWb.decoded.control.memToReg
      ? prevMemWb.memData | 0
      : prevMemWb.aluResult | 0;

  const selectOperand = (
    operand: 'rs1' | 'rs2',
    reg: number | null,
    usesOperand: boolean,
    fallbackValue: number
  ): { source: ForwardingSource; value: number } => {
    if (!usesOperand || reg === null || reg === 0) {
      return { source: 'NONE', value: fallbackValue };
    }

    // Priority 1: EX/MEM -> EX (newest available producer)
    if (exMemValidProducer && prevExMem.decoded!.rd === reg) {
      const value = prevExMem.aluResult | 0;
      events.push({
        source: 'EX_MEM',
        operand,
        register: reg,
        value,
        producerText: prevExMem.decoded!.inst.text,
        label: `EX/MEM -> EX (x${reg} = ${value})`,
      });
      return { source: 'EX_MEM', value };
    }

    // Priority 2: MEM/WB -> EX (older producer or load result)
    if (memWbValidProducer && prevMemWb.decoded!.rd === reg) {
      const value = memWbValue;
      events.push({
        source: 'MEM_WB',
        operand,
        register: reg,
        value,
        producerText: prevMemWb.decoded!.inst.text,
        label: `MEM/WB -> EX (x${reg} = ${value})`,
      });
      return { source: 'MEM_WB', value };
    }

    return { source: 'NONE', value: fallbackValue };
  };

  const selA = selectOperand('rs1', consumer.rs1, consumer.control.usesRs1, baseRs1);
  const selB = selectOperand('rs2', consumer.rs2, consumer.control.usesRs2, baseRs2);

  return {
    forwardA: selA.source,
    forwardB: selB.source,
    resolvedRs1Val: selA.value,
    resolvedRs2Val: selB.value,
    events,
  };
}
