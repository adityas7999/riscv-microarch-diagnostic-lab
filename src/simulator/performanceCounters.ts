import { EnginePerformanceCounters } from './types';

export interface DerivedCounterRates {
  ipc: number | null;
  cpi: number | null;
  branchAccuracyPercent: number | null;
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
  private totalBranches = 0;
  private correctPredictions = 0;
  private mispredictions = 0;
  private branchPenaltyCycles = 0;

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

  recordBranchOutcome(correct: boolean, penaltyCyclesOnMiss = 2): void {
    this.totalBranches += 1;
    if (correct) {
      this.correctPredictions += 1;
    } else {
      this.mispredictions += 1;
      this.branchPenaltyCycles += penaltyCyclesOnMiss;
    }
  }

  reset(): void {
    this.cycles = 0;
    this.instructionsRetired = 0;
    this.stalls = 0;
    this.flushes = 0;
    this.forwardingOps = 0;
    this.totalBranches = 0;
    this.correctPredictions = 0;
    this.mispredictions = 0;
    this.branchPenaltyCycles = 0;
  }

  snapshot(): EnginePerformanceCounters {
    return {
      cycles: this.cycles,
      instructionsRetired: this.instructionsRetired,
      stalls: this.stalls,
      flushes: this.flushes,
      forwardingOps: this.forwardingOps,
      totalBranches: this.totalBranches,
      correctPredictions: this.correctPredictions,
      mispredictions: this.mispredictions,
      branchPenaltyCycles: this.branchPenaltyCycles,
    };
  }

  computeRates(): DerivedCounterRates {
    const ipc = this.cycles > 0 ? this.instructionsRetired / this.cycles : null;
    const cpi =
      this.cycles > 0 && this.instructionsRetired > 0
        ? this.cycles / this.instructionsRetired
        : null;
    const branchAccuracyPercent =
      this.totalBranches > 0 ? (this.correctPredictions / this.totalBranches) * 100 : null;
    return { ipc, cpi, branchAccuracyPercent };
  }
}
