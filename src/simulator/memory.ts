import { ParsedInstruction } from './types';

export const DEFAULT_BASE_PC = 0x00400000;

/**
 * Read-only instruction memory indexed by 4-byte aligned PC addresses.
 */
export class InstructionMemoryStore {
  private readonly byPc: Map<number, ParsedInstruction>;
  public readonly basePc: number;
  public readonly endPc: number;

  constructor(instructions: ParsedInstruction[], basePc = DEFAULT_BASE_PC) {
    this.basePc = basePc >>> 0;
    this.byPc = new Map();
    for (const inst of instructions) {
      this.byPc.set(inst.pc >>> 0, inst);
    }
    this.endPc = (this.basePc + instructions.length * 4) >>> 0;
  }

  fetch(pc: number): ParsedInstruction | null {
    const unsignedPc = pc >>> 0;
    return this.byPc.get(unsignedPc) ?? null;
  }

  hasInstruction(pc: number): boolean {
    return this.byPc.has(pc >>> 0);
  }
}

/**
 * Word-addressable 32-bit Data Memory enforcing 4-byte alignment for LW/SW.
 */
export class DataMemory {
  private readonly words: Map<number, number>;

  constructor(initial?: Record<number, number>) {
    this.words = new Map();
    if (initial) {
      for (const [addrKey, value] of Object.entries(initial)) {
        const addr = Number(addrKey) >>> 0;
        if (addr % 4 !== 0) {
          throw new Error(`Unaligned initial memory address 0x${addr.toString(16).toUpperCase()}`);
        }
        this.words.set(addr, value | 0);
      }
    }
  }

  loadWord(address: number): number {
    const addr = address >>> 0;
    if (addr % 4 !== 0) {
      throw new Error(`LW alignment fault at address 0x${addr.toString(16).toUpperCase()} (must be 4-byte aligned)`);
    }
    return (this.words.get(addr) ?? 0) | 0;
  }

  storeWord(address: number, value: number): void {
    const addr = address >>> 0;
    if (addr % 4 !== 0) {
      throw new Error(`SW alignment fault at address 0x${addr.toString(16).toUpperCase()} (must be 4-byte aligned)`);
    }
    this.words.set(addr, value | 0);
  }

  snapshotHex(): Record<string, number> {
    const result: Record<string, number> = {};
    const sortedAddrs = Array.from(this.words.keys()).sort((a, b) => a - b);
    for (const addr of sortedAddrs) {
      const hex = `0x${addr.toString(16).toUpperCase().padStart(8, '0')}`;
      result[hex] = this.words.get(addr)! | 0;
    }
    return result;
  }

  snapshotNumeric(): Record<number, number> {
    const result: Record<number, number> = {};
    const sortedAddrs = Array.from(this.words.keys()).sort((a, b) => a - b);
    for (const addr of sortedAddrs) {
      result[addr] = this.words.get(addr)! | 0;
    }
    return result;
  }
}
