import { DEFAULT_BASE_PC } from './memory';
import { parseRegisterToken } from './registerFile';
import {
  ParseError,
  ParsedInstruction,
  ParseResult,
  SUPPORTED_OPCODES,
  SupportedOpcode,
} from './types';

const SUPPORTED_OPCODE_SET = new Set<string>(SUPPORTED_OPCODES);

function stripComments(line: string): string {
  const hashIdx = line.indexOf('#');
  const slashIdx = line.indexOf('//');
  let cut = line.length;
  if (hashIdx !== -1 && hashIdx < cut) cut = hashIdx;
  if (slashIdx !== -1 && slashIdx < cut) cut = slashIdx;
  return line.slice(0, cut).trim();
}

function parseImmediate(token: string): number | null {
  const cleaned = token.trim();
  if (!cleaned) return null;
  if (/^-?0x[0-9a-fA-F]+$/.test(cleaned)) {
    const isNeg = cleaned.startsWith('-');
    const magnitude = parseInt(isNeg ? cleaned.slice(3) : cleaned.slice(2), 16);
    if (Number.isNaN(magnitude)) return null;
    return (isNeg ? -magnitude : magnitude) | 0;
  }
  if (/^-?\d+$/.test(cleaned)) {
    const val = parseInt(cleaned, 10);
    if (Number.isNaN(val)) return null;
    return val | 0;
  }
  return null;
}

function parseMemoryOperand(token: string): { imm: number; rs1: number } | null {
  const match = token.trim().match(/^(-?(?:0x[0-9a-fA-F]+|\d+))\s*\(\s*([a-zA-Z0-9_]+)\s*\)$/);
  if (!match) return null;
  const imm = parseImmediate(match[1]);
  const rs1 = parseRegisterToken(match[2]);
  if (imm === null || rs1 === null) return null;
  return { imm, rs1 };
}

function splitOperands(operandStr: string): string[] {
  if (!operandStr.trim()) return [];
  return operandStr
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

interface RawInstructionLine {
  sourceLine: number;
  rawSource: string;
  cleaned: string;
  pc: number;
  index: number;
}

/**
 * Two-pass RISC-V RV32I subset assembler / parser.
 * Supported opcodes: ADD, SUB, ADDI, AND, OR, XOR, LW, SW, BEQ, BNE.
 * Emits line-numbered ParseErrors for unsupported instructions or malformed operands.
 */
export function parseAssembly(source: string, basePc = DEFAULT_BASE_PC): ParseResult {
  const lines = source.split(/\r?\n/);
  const labels: Record<string, number> = {};
  const rawInstructions: RawInstructionLine[] = [];
  const errors: ParseError[] = [];

  // Pass 1: strip comments, collect label addresses (including trailing labels), gather raw instructions
  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawSource = lines[i];
    let remainder = stripComments(rawSource);
    if (!remainder) continue;

    // Support one or more labels on the same line (e.g. "loop: ADD x1, x1, x2")
    while (true) {
      const labelMatch = remainder.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
      if (!labelMatch) break;

      const labelName = labelMatch[1];
      const nextPc = (basePc + rawInstructions.length * 4) >>> 0;

      if (Object.prototype.hasOwnProperty.call(labels, labelName)) {
        errors.push({
          line: lineNum,
          source: rawSource.trim(),
          message: `Duplicate label "${labelName}".`,
        });
      } else {
        labels[labelName] = nextPc;
      }

      remainder = labelMatch[2].trim();
      if (!remainder) break;
    }

    if (!remainder) continue;

    const index = rawInstructions.length;
    rawInstructions.push({
      sourceLine: lineNum,
      rawSource: rawSource.trim(),
      cleaned: remainder,
      pc: (basePc + index * 4) >>> 0,
      index,
    });
  }

  // Pass 2: validate opcodes, registers, immediates, memory operands, and branch targets
  const instructions: ParsedInstruction[] = [];

  for (const item of rawInstructions) {
    const firstSpaceIdx = item.cleaned.search(/\s/);
    const rawOpcode = (firstSpaceIdx === -1 ? item.cleaned : item.cleaned.slice(0, firstSpaceIdx)).toUpperCase();
    const operandText = firstSpaceIdx === -1 ? '' : item.cleaned.slice(firstSpaceIdx).trim();

    if (!SUPPORTED_OPCODE_SET.has(rawOpcode)) {
      errors.push({
        line: item.sourceLine,
        source: item.rawSource,
        message: `Unsupported instruction "${rawOpcode}". Supported RV32I subset: ${SUPPORTED_OPCODES.join(', ')}.`,
      });
      continue;
    }

    const opcode = rawOpcode as SupportedOpcode;
    const operands = splitOperands(operandText);

    // R-type: ADD, SUB, AND, OR, XOR -> op rd, rs1, rs2
    if (opcode === 'ADD' || opcode === 'SUB' || opcode === 'AND' || opcode === 'OR' || opcode === 'XOR') {
      if (operands.length !== 3) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `${opcode} expects 3 operands (rd, rs1, rs2), found ${operands.length}.`,
        });
        continue;
      }

      const rd = parseRegisterToken(operands[0]);
      const rs1 = parseRegisterToken(operands[1]);
      const rs2 = parseRegisterToken(operands[2]);

      if (rd === null || rs1 === null || rs2 === null) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `Invalid register operand in "${item.cleaned}". Use x0–x31 or standard ABI names.`,
        });
        continue;
      }

      instructions.push({
        pc: item.pc,
        index: item.index,
        sourceLine: item.sourceLine,
        text: `${opcode} x${rd}, x${rs1}, x${rs2}`,
        opcode,
        rd,
        rs1,
        rs2,
        imm: 0,
      });
      continue;
    }

    // I-type arithmetic: ADDI rd, rs1, imm
    if (opcode === 'ADDI') {
      if (operands.length !== 3) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `ADDI expects 3 operands (rd, rs1, imm), found ${operands.length}.`,
        });
        continue;
      }

      const rd = parseRegisterToken(operands[0]);
      const rs1 = parseRegisterToken(operands[1]);
      const imm = parseImmediate(operands[2]);

      if (rd === null || rs1 === null) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `Invalid register operand in "${item.cleaned}".`,
        });
        continue;
      }
      if (imm === null) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `Invalid immediate "${operands[2]}" in "${item.cleaned}".`,
        });
        continue;
      }
      if (imm < -2048 || imm > 2047) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `ADDI immediate ${imm} out of 12-bit signed range (-2048 to 2047).`,
        });
        continue;
      }

      instructions.push({
        pc: item.pc,
        index: item.index,
        sourceLine: item.sourceLine,
        text: `ADDI x${rd}, x${rs1}, ${imm}`,
        opcode,
        rd,
        rs1,
        rs2: null,
        imm,
      });
      continue;
    }

    // Load: LW rd, imm(rs1)
    if (opcode === 'LW') {
      if (operands.length !== 2) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `LW expects 2 operands (rd, offset(rs1)), found ${operands.length}.`,
        });
        continue;
      }

      const rd = parseRegisterToken(operands[0]);
      const memOp = parseMemoryOperand(operands[1]);

      if (rd === null) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `Invalid destination register "${operands[0]}" in LW.`,
        });
        continue;
      }
      if (!memOp) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `Invalid memory operand "${operands[1]}" in LW. Expected format: offset(rs1), e.g. 0(x2).`,
        });
        continue;
      }
      if (memOp.imm < -2048 || memOp.imm > 2047) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `LW offset ${memOp.imm} out of 12-bit signed range (-2048 to 2047).`,
        });
        continue;
      }

      instructions.push({
        pc: item.pc,
        index: item.index,
        sourceLine: item.sourceLine,
        text: `LW x${rd}, ${memOp.imm}(x${memOp.rs1})`,
        opcode,
        rd,
        rs1: memOp.rs1,
        rs2: null,
        imm: memOp.imm,
      });
      continue;
    }

    // Store: SW rs2, imm(rs1)
    if (opcode === 'SW') {
      if (operands.length !== 2) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `SW expects 2 operands (rs2, offset(rs1)), found ${operands.length}.`,
        });
        continue;
      }

      const rs2 = parseRegisterToken(operands[0]);
      const memOp = parseMemoryOperand(operands[1]);

      if (rs2 === null) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `Invalid source value register "${operands[0]}" in SW.`,
        });
        continue;
      }
      if (!memOp) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `Invalid memory operand "${operands[1]}" in SW. Expected format: offset(rs1), e.g. 0(x2).`,
        });
        continue;
      }
      if (memOp.imm < -2048 || memOp.imm > 2047) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `SW offset ${memOp.imm} out of 12-bit signed range (-2048 to 2047).`,
        });
        continue;
      }

      instructions.push({
        pc: item.pc,
        index: item.index,
        sourceLine: item.sourceLine,
        text: `SW x${rs2}, ${memOp.imm}(x${memOp.rs1})`,
        opcode,
        rd: null,
        rs1: memOp.rs1,
        rs2,
        imm: memOp.imm,
      });
      continue;
    }

    // Conditional branches: BEQ / BNE rs1, rs2, label_or_offset
    if (opcode === 'BEQ' || opcode === 'BNE') {
      if (operands.length !== 3) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `${opcode} expects 3 operands (rs1, rs2, target), found ${operands.length}.`,
        });
        continue;
      }

      const rs1 = parseRegisterToken(operands[0]);
      const rs2 = parseRegisterToken(operands[1]);
      const targetToken = operands[2];

      if (rs1 === null || rs2 === null) {
        errors.push({
          line: item.sourceLine,
          source: item.rawSource,
          message: `Invalid register operand in "${item.cleaned}".`,
        });
        continue;
      }

      let branchTargetPc: number;
      let imm: number;
      let branchLabel: string | undefined;

      if (Object.prototype.hasOwnProperty.call(labels, targetToken)) {
        branchLabel = targetToken;
        branchTargetPc = labels[targetToken] >>> 0;
        imm = (branchTargetPc - item.pc) | 0;
      } else {
        const numericOffset = parseImmediate(targetToken);
        if (numericOffset === null) {
          errors.push({
            line: item.sourceLine,
            source: item.rawSource,
            message: `Undefined branch label "${targetToken}" in "${item.cleaned}".`,
          });
          continue;
        }
        if (numericOffset % 4 !== 0) {
          errors.push({
            line: item.sourceLine,
            source: item.rawSource,
            message: `Branch offset ${numericOffset} must be a multiple of 4 bytes.`,
          });
          continue;
        }
        imm = numericOffset;
        branchTargetPc = (item.pc + imm) >>> 0;
      }

      instructions.push({
        pc: item.pc,
        index: item.index,
        sourceLine: item.sourceLine,
        text: `${opcode} x${rs1}, x${rs2}, ${branchLabel ?? imm}`,
        opcode,
        rd: null,
        rs1,
        rs2,
        imm,
        branchLabel,
        branchTargetPc,
      });
    }
  }

  return {
    ok: errors.length === 0,
    instructions,
    labels,
    errors,
  };
}
