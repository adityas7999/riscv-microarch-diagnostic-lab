import { EnginePerformanceCounters } from './types';

export interface DerivedCounterRates {
  ipc: number | null;
  cpi: number | null;
}

/**
 * Tracks cycle-accurate pipeline performance counters during simulation.
 */
export class PerformanceCounterTracker {
  private cycles = 0;
  private instructionsRetired = 0;
  private stalls = 0;
  private flushes = 0;
  private forwardingOps = 0;

  incrementCycle(): void {
    this.cycles++;
  }

  incrementRetired(count = 1): void {
    this.instructionsRetired += count;
  }

  incrementStalls(count = 1): void {
    this.stalls += count;
  }

  incrementFlushes(count = 1): void {
    this.flushes += count;
  }

  incrementForwarding(count = 1): void {
    this.forwardingOps += count;
  }

  reset(): void {
    this.cycles = 0;
    this.instructionsRetired = 0;
    this.stalls = 0;
    this.flushes = 0;
    this.forwardingOps = 0;
  }

  snapshot(): EnginePerformanceCounters {
    return {
      cycles: this.cycles,
      instructionsRetired: this.instructionsRetired,
      stalls: this.stalls,
      flushes: this.flushes,
      forwardingOps: this.forwardingOps,
    };
  }

  computeRates(): DerivedCounterRates {
    const ipc = this.cycles > 0 ? this.instructionsRetired / this.cycles : null;
    const cpi =
      this.cycles > 0 && this.instructionsRetired > 0
        ? this.cycles / this.instructionsRetired
        : null;
    return { ipc, cpi };
  }
}
