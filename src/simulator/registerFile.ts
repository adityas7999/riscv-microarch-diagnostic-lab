export const ABI_REGISTER_NAMES: readonly string[] = [
  'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2',
  's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5',
  'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7',
  's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6',
] as const;

const ABI_TO_INDEX: Record<string, number> = {
  zero: 0,
  ra: 1,
  sp: 2,
  gp: 3,
  tp: 4,
  t0: 5,
  t1: 6,
  t2: 7,
  s0: 8,
  fp: 8,
  s1: 9,
  a0: 10,
  a1: 11,
  a2: 12,
  a3: 13,
  a4: 14,
  a5: 15,
  a6: 16,
  a7: 17,
  s2: 18,
  s3: 19,
  s4: 20,
  s5: 21,
  s6: 22,
  s7: 23,
  s8: 24,
  s9: 25,
  s10: 26,
  s11: 27,
  t3: 28,
  t4: 29,
  t5: 30,
  t6: 31,
};

/**
 * Parses a RISC-V register identifier (x0-x31 or standard ABI alias) to an index 0..31.
 * Returns null if the token is not a valid register name.
 */
export function parseRegisterToken(token: string): number | null {
  const cleaned = token.trim().toLowerCase();
  if (/^x([0-9]|[12][0-9]|3[01])$/.test(cleaned)) {
    return parseInt(cleaned.slice(1), 10);
  }
  if (Object.prototype.hasOwnProperty.call(ABI_TO_INDEX, cleaned)) {
    return ABI_TO_INDEX[cleaned];
  }
  return null;
}

/**
 * 32-bit RV32I general-purpose register file (x0 - x31).
 * Register x0 is hardwired to 0 and ignores all writes.
 */
export class RegisterFile {
  private readonly regs: Int32Array;

  constructor(initial?: Record<number | string, number>) {
    this.regs = new Int32Array(32);
    if (initial) {
      for (const [key, value] of Object.entries(initial)) {
        const idx = typeof key === 'number' ? key : parseRegisterToken(key) ?? Number(key);
        if (Number.isInteger(idx) && idx >= 1 && idx <= 31) {
          this.regs[idx] = value | 0;
        }
      }
    }
    this.regs[0] = 0;
  }

  read(index: number): number {
    if (index <= 0 || index > 31) {
      return 0;
    }
    return this.regs[index] | 0;
  }

  write(index: number, value: number): void {
    if (index <= 0 || index > 31) {
      return; // x0 is hardwired to 0
    }
    this.regs[index] = value | 0;
  }

  reset(initial?: Record<number | string, number>): void {
    this.regs.fill(0);
    if (initial) {
      for (const [key, value] of Object.entries(initial)) {
        const idx = parseRegisterToken(String(key)) ?? Number(key);
        if (Number.isInteger(idx) && idx >= 1 && idx <= 31) {
          this.regs[idx] = value | 0;
        }
      }
    }
    this.regs[0] = 0;
  }

  snapshot(): Record<string, number> {
    const out: Record<string, number> = {};
    for (let i = 0; i < 32; i++) {
      out[`x${i}`] = this.regs[i] | 0;
    }
    return out;
  }
}
