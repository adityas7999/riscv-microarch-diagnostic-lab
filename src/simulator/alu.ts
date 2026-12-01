import { AluOperation, SupportedOpcode } from './types';

/**
 * Executes a 32-bit two's-complement ALU operation.
 */
export function executeAlu(op: AluOperation, operandA: number, operandB: number): number {
  const a = operandA | 0;
  const b = operandB | 0;

  switch (op) {
    case 'ADD':
      return (a + b) | 0;
    case 'SUB':
      return (a - b) | 0;
    case 'AND':
      return (a & b) | 0;
    case 'OR':
      return (a | b) | 0;
    case 'XOR':
      return (a ^ b) | 0;
  }
}

/**
 * Evaluates branch condition for supported RV32I conditional branch instructions.
 */
export function evaluateBranch(opcode: SupportedOpcode, operandA: number, operandB: number): boolean {
  const a = operandA | 0;
  const b = operandB | 0;

  if (opcode === 'BEQ') {
    return a === b;
  }
  if (opcode === 'BNE') {
    return a !== b;
  }
  return false;
}
