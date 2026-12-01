import {
  DecodedInstruction,
  DetectedDependency,
  EXMEMRegister,
  HazardDetectionResult,
  HazardType,
  IDEXRegister,
} from './types';

/**
 * Hardware Hazard Detection Unit.
 *
 * Compares source registers (rs1, rs2) of the instruction in ID against destination
 * registers of in-flight instructions ahead in EX (prev.idEx) and MEM (prev.exMem).
 *
 * Rules:
 * - Register x0 is hardwired to 0 and never causes a RAW hazard.
 * - When forwardingEnabled === false: any RAW dependency on ID/EX or EX/MEM requires a stall
 *   until the producer reaches WB (where split-cycle write-before-read makes the value visible).
 * - When forwardingEnabled === true:
 *   - ALU results in ID/EX and EX/MEM will be forwarded via EX/MEM -> EX and MEM/WB -> EX
 *     (recorded in detectedDependencies with resolvedByForwarding = true, no stall).
 *   - A Load-Use dependency (LW in ID/EX writing a register read by ID) CANNOT be satisfied
 *     by EX-stage forwarding alone and forces a mandatory 1-cycle stall + bubble insertion.
 */
export function detectDataHazards(
  idDecoded: DecodedInstruction | null,
  prevIdEx: IDEXRegister,
  prevExMem: EXMEMRegister,
  forwardingEnabled: boolean
): HazardDetectionResult {
  if (!idDecoded) {
    return {
      shouldStall: false,
      hazardType: 'none',
      stallRegister: null,
      stallProducerStage: null,
      stallProducerText: null,
      detectedDependencies: [],
    };
  }

  const detectedDependencies: DetectedDependency[] = [];
  const sourceOperands: Array<{ operand: 'rs1' | 'rs2'; reg: number }> = [];

  if (idDecoded.control.usesRs1 && idDecoded.rs1 !== 0) {
    sourceOperands.push({ operand: 'rs1', reg: idDecoded.rs1 });
  }
  if (idDecoded.control.usesRs2 && idDecoded.rs2 !== null && idDecoded.rs2 !== 0) {
    sourceOperands.push({ operand: 'rs2', reg: idDecoded.rs2 });
  }

  if (sourceOperands.length === 0) {
    return {
      shouldStall: false,
      hazardType: 'none',
      stallRegister: null,
      stallProducerStage: null,
      stallProducerText: null,
      detectedDependencies: [],
    };
  }

  let shouldStall = false;
  let hazardType: HazardType = 'none';
  let stallRegister: number | null = null;
  let stallProducerStage: 'EX' | 'MEM' | null = null;
  let stallProducerText: string | null = null;

  const exProducer =
    prevIdEx.kind === 'instruction' &&
    prevIdEx.decoded &&
    prevIdEx.decoded.control.regWrite &&
    prevIdEx.decoded.rd !== null &&
    prevIdEx.decoded.rd !== 0
      ? prevIdEx.decoded
      : null;

  const memProducer =
    prevExMem.kind === 'instruction' &&
    prevExMem.decoded &&
    prevExMem.decoded.control.regWrite &&
    prevExMem.decoded.rd !== null &&
    prevExMem.decoded.rd !== 0
      ? prevExMem.decoded
      : null;

  for (const { operand, reg } of sourceOperands) {
    // Check EX stage producer first (newest producer takes priority if both EX and MEM write the same rd)
    if (exProducer && exProducer.rd === reg) {
      const isLoad = exProducer.control.memRead;
      const mustStall = !forwardingEnabled || isLoad;

      detectedDependencies.push({
        register: reg,
        operand,
        producerStage: 'EX',
        producerText: exProducer.inst.text,
        isLoadProducer: isLoad,
        resolvedByForwarding: !mustStall,
      });

      if (mustStall && !shouldStall) {
        shouldStall = true;
        hazardType = isLoad ? 'load-use' : 'raw-stall';
        stallRegister = reg;
        stallProducerStage = 'EX';
        stallProducerText = exProducer.inst.text;
      }
      continue;
    }

    // Check MEM stage producer if EX did not overwrite the same register
    if (memProducer && memProducer.rd === reg) {
      const isLoad = memProducer.control.memRead;
      // With forwarding enabled, a producer currently in MEM (EX/MEM) will be in MEM/WB next cycle
      // when this ID instruction enters EX -> satisfiable by MEM/WB -> EX forwarding!
      const mustStall = !forwardingEnabled;

      detectedDependencies.push({
        register: reg,
        operand,
        producerStage: 'MEM',
        producerText: memProducer.inst.text,
        isLoadProducer: isLoad,
        resolvedByForwarding: !mustStall,
      });

      if (mustStall && !shouldStall) {
        shouldStall = true;
        hazardType = 'raw-stall';
        stallRegister = reg;
        stallProducerStage = 'MEM';
        stallProducerText = memProducer.inst.text;
      }
    }
  }

  return {
    shouldStall,
    hazardType,
    stallRegister,
    stallProducerStage,
    stallProducerText,
    detectedDependencies,
  };
}
