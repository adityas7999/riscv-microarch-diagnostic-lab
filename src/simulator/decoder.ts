import { ControlSignals, DecodedInstruction, InstructionFormat, ParsedInstruction } from './types';

/**
 * Decodes a parsed RV32I subset instruction into its datapath format and control signals.
 */
export function decodeInstruction(inst: ParsedInstruction): DecodedInstruction {
  let format: InstructionFormat;
  let control: ControlSignals;

  switch (inst.opcode) {
    case 'ADD':
    case 'SUB':
    case 'AND':
    case 'OR':
    case 'XOR':
      format = 'R';
      control = {
        regWrite: true,
        memRead: false,
        memWrite: false,
        memToReg: false,
        aluSrcImm: false,
        branch: false,
        usesRs1: true,
        usesRs2: true,
        aluOp: inst.opcode,
      };
      break;

    case 'ADDI':
      format = 'I';
      control = {
        regWrite: true,
        memRead: false,
        memWrite: false,
        memToReg: false,
        aluSrcImm: true,
        branch: false,
        usesRs1: true,
        usesRs2: false,
        aluOp: 'ADD',
      };
      break;

    case 'LW':
      format = 'I';
      control = {
        regWrite: true,
        memRead: true,
        memWrite: false,
        memToReg: true,
        aluSrcImm: true,
        branch: false,
        usesRs1: true,
        usesRs2: false,
        aluOp: 'ADD',
      };
      break;

    case 'SW':
      format = 'S';
      control = {
        regWrite: false,
        memRead: false,
        memWrite: true,
        memToReg: false,
        aluSrcImm: true,
        branch: false,
        usesRs1: true,
        usesRs2: true,
        aluOp: 'ADD',
      };
      break;

    case 'BEQ':
    case 'BNE':
      format = 'B';
      control = {
        regWrite: false,
        memRead: false,
        memWrite: false,
        memToReg: false,
        aluSrcImm: false,
        branch: true,
        usesRs1: true,
        usesRs2: true,
        aluOp: 'SUB',
      };
      break;
  }

  return {
    inst,
    format,
    rd: inst.rd,
    rs1: inst.rs1,
    rs2: inst.rs2,
    imm: inst.imm,
    control,
  };
}
