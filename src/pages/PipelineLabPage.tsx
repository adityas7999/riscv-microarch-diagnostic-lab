import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { SCENARIOS } from '../data/scenarios';
import { Scenario } from '../types';
import { Navbar } from '../components/Navbar';
import { InstructionMemory } from '../components/InstructionMemory';
import { PipelineLegend } from '../components/PipelineLegend';
import { HardwareStageCards } from '../components/HardwareStageCards';
import { ExecutionTraceMatrix } from '../components/ExecutionTraceMatrix';
import { TelemetryPanel, ForwardingComparisonSummary } from '../components/TelemetryPanel';
import { AIDiagnosticCard } from '../components/AIDiagnosticCard';
import { RegisterFileDrawer } from '../components/RegisterFileDrawer';
import {
  BranchPredictionPanel,
  BranchStrategyComparisonRow,
} from '../components/BranchPredictionPanel';
import { computePipelineMetrics, computeTotalSimulatedCycles } from '../utils/metrics';
import {
  BranchPredictionStrategy,
  BranchPredictorInitialState,
  buildScenarioFromSimulation,
  normalizeInitialStateForStrategy,
  ParseError,
  PipelineConfig,
  simulateAssembly,
} from '../simulator';

const DEFAULT_CUSTOM_ASSEMBLY = `# Custom RV32I Pipeline Program
ADDI x1, x0, 10
ADDI x2, x0, 20
ADD x3, x1, x2
SW x3, 0(x0)
LW x4, 0(x0)
SUB x5, x4, x1`;

const LIVE_COMPATIBLE_PREDEFINED_IDS = new Set([
  'raw-hazard',
  'forwarding-resolved',
  'branch-mispredict',
  'load-use-stall',
  'loop-unrolling',
]);

function getInitialForwardingForScenario(scenario: Scenario): boolean {
  if (typeof scenario.forwardingEnabled === 'boolean') {
    return scenario.forwardingEnabled;
  }
  return (
    scenario.id === 'forwarding-resolved' ||
    scenario.id === 'load-use-stall' ||
    scenario.id === 'loop-unrolling'
  );
}

function extractScenarioSeed(scenario: Scenario): Pick<PipelineConfig, 'initialRegisters' | 'initialMemory'> {
  const c1Regs = scenario.hardwareStagesPerCycle?.[1]?.registers;
  const initialRegisters: Record<string, number> = {};
  if (c1Regs) {
    for (const [reg, val] of Object.entries(c1Regs)) {
      if (typeof val === 'number') {
        initialRegisters[reg] = val;
      } else if (typeof val === 'string') {
        const parsed = val.startsWith('0x') || val.startsWith('0X') ? parseInt(val, 16) : Number(val);
        if (Number.isFinite(parsed)) {
          initialRegisters[reg] = parsed | 0;
        }
      }
    }
  }

  const initialMemory: Record<number, number> = {};
  if (scenario.hardwareStagesPerCycle) {
    for (const state of Object.values(scenario.hardwareStagesPerCycle)) {
      const memDetail = state.MEM?.details ?? '';
      const readMatch = memDetail.match(/Read \[(0x[0-9a-fA-F]+)\]\s*->\s*Data:\s*(-?\d+)/);
      if (readMatch) {
        const addr = parseInt(readMatch[1], 16) >>> 0;
        const val = parseInt(readMatch[2], 10) | 0;
        initialMemory[addr] = val;
      }
    }
  }

  return { initialRegisters, initialMemory };
}

interface PipelineLabPageProps {
  isActive: boolean;
}

export const PipelineLabPage: React.FC<PipelineLabPageProps> = ({ isActive }) => {
  const [currentScenario, setCurrentScenario] = useState<Scenario>(SCENARIOS[0]);
  const [currentCycle, setCurrentCycle] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [selectedStageFilter, setSelectedStageFilter] = useState<string | null>(null);
  const [showRegisters, setShowRegisters] = useState<boolean>(false);
  const [showTerminal, setShowTerminal] = useState<boolean>(false);

  // Isolated Pipeline Lab configuration & editor state
  const [forwardingEnabled, setForwardingEnabled] = useState<boolean>(
    getInitialForwardingForScenario(SCENARIOS[0])
  );
  const [branchStrategy, setBranchStrategy] = useState<BranchPredictionStrategy>('always-not-taken');
  const [branchInitialState, setBranchInitialState] =
    useState<BranchPredictorInitialState>('WEAKLY_NOT_TAKEN');
  const [liveSeed, setLiveSeed] = useState<Pick<PipelineConfig, 'initialRegisters' | 'initialMemory'>>({});
  const [isEditingCode, setIsEditingCode] = useState<boolean>(false);
  const [draftCode, setDraftCode] = useState<string>(DEFAULT_CUSTOM_ASSEMBLY);
  const [parseErrors, setParseErrors] = useState<ParseError[]>([]);
  const [runtimeError, setRuntimeError] = useState<string | undefined>(undefined);

  const maxCycles = computeTotalSimulatedCycles(currentScenario);

  // Pause playback automatically when navigating away from Pipeline Lab
  useEffect(() => {
    if (!isActive && isPlaying) {
      setIsPlaying(false);
    }
  }, [isActive, isPlaying]);

  // Same-program comparison (Forwarding Enabled vs Disabled)
  const forwardingComparison = useMemo<ForwardingComparisonSummary | null>(() => {
    if (!currentScenario.isLiveSimulation && !LIVE_COMPATIBLE_PREDEFINED_IDS.has(currentScenario.id)) {
      return null;
    }
    const seed = currentScenario.isLiveSimulation
      ? liveSeed
      : extractScenarioSeed(currentScenario);

    const offRes = simulateAssembly(currentScenario.code, {
      forwardingEnabled: false,
      branchPredictionStrategy: branchStrategy,
      branchPredictorInitialState: branchInitialState,
      initialRegisters: seed.initialRegisters,
      initialMemory: seed.initialMemory,
    });
    const onRes = simulateAssembly(currentScenario.code, {
      forwardingEnabled: true,
      branchPredictionStrategy: branchStrategy,
      branchPredictorInitialState: branchInitialState,
      initialRegisters: seed.initialRegisters,
      initialMemory: seed.initialMemory,
    });

    if (!offRes.ok || !onRes.ok) {
      return null;
    }

    const offScenario = buildScenarioFromSimulation(currentScenario.code, offRes);
    const onScenario = buildScenarioFromSimulation(currentScenario.code, onRes);

    const registersMatch = Object.keys(onRes.finalRegisters).every(
      (reg) => onRes.finalRegisters[reg] === offRes.finalRegisters[reg]
    );

    return {
      disabled: computePipelineMetrics(offScenario, offScenario.pipelineTrace.length),
      enabled: computePipelineMetrics(onScenario, onScenario.pipelineTrace.length),
      registersMatch,
    };
  }, [currentScenario, liveSeed, branchStrategy, branchInitialState]);

  // Same-program comparison across all 4 branch prediction strategies
  const branchComparison = useMemo<BranchStrategyComparisonRow[] | null>(() => {
    if (!currentScenario.isLiveSimulation && !LIVE_COMPATIBLE_PREDEFINED_IDS.has(currentScenario.id)) {
      return null;
    }
    const seed = currentScenario.isLiveSimulation
      ? liveSeed
      : extractScenarioSeed(currentScenario);

    const strategies: Array<{
      strategy: BranchPredictionStrategy;
      label: string;
      initLabel: string;
      initState?: BranchPredictorInitialState;
    }> = [
      { strategy: 'always-not-taken', label: 'Always Not Taken', initLabel: 'Static' },
      { strategy: 'always-taken', label: 'Always Taken', initLabel: 'Static' },
      {
        strategy: '1-bit',
        label: 'Dynamic 1-Bit',
        initLabel: normalizeInitialStateForStrategy('1-bit', branchInitialState),
        initState: branchInitialState,
      },
      {
        strategy: '2-bit',
        label: 'Dynamic 2-Bit',
        initLabel: normalizeInitialStateForStrategy('2-bit', branchInitialState),
        initState: branchInitialState,
      },
    ];

    const baselineRes = simulateAssembly(currentScenario.code, {
      forwardingEnabled,
      branchPredictionStrategy: 'always-not-taken',
      initialRegisters: seed.initialRegisters,
      initialMemory: seed.initialMemory,
    });
    if (!baselineRes.ok) return null;

    const rows: BranchStrategyComparisonRow[] = [];
    for (const item of strategies) {
      const res = simulateAssembly(currentScenario.code, {
        forwardingEnabled,
        branchPredictionStrategy: item.strategy,
        branchPredictorInitialState: item.initState,
        initialRegisters: seed.initialRegisters,
        initialMemory: seed.initialMemory,
      });
      if (!res.ok) return null;
      const sc = buildScenarioFromSimulation(currentScenario.code, res);
      const metrics = computePipelineMetrics(sc, sc.pipelineTrace.length);
      const registersMatch = Object.keys(baselineRes.finalRegisters).every(
        (reg) => res.finalRegisters[reg] === baselineRes.finalRegisters[reg]
      );
      rows.push({
        strategy: item.strategy,
        label: item.label,
        initialStateLabel: item.initLabel,
        metrics,
        registersMatch,
      });
    }

    return rows;
  }, [currentScenario, liveSeed, forwardingEnabled, branchInitialState]);

  const handleSelectScenario = useCallback((scenario: Scenario) => {
    setCurrentScenario(scenario);
    setForwardingEnabled(getInitialForwardingForScenario(scenario));
    setBranchStrategy('always-not-taken');
    setLiveSeed({});
    setCurrentCycle(1);
    setIsPlaying(false);
    setIsEditingCode(false);
    setParseErrors([]);
    setRuntimeError(undefined);
  }, []);

  const runCustomSimulation = useCallback(
    (
      sourceCode: string,
      autoCloseEditor = true,
      fwdOverride?: boolean,
      seedOverride?: Pick<PipelineConfig, 'initialRegisters' | 'initialMemory'>,
      strategyOverride?: BranchPredictionStrategy,
      initStateOverride?: BranchPredictorInitialState
    ) => {
      const effectiveFwd = fwdOverride ?? forwardingEnabled;
      const effectiveSeed = seedOverride ?? liveSeed;
      const effectiveStrategy = strategyOverride ?? branchStrategy;
      const effectiveInitState = initStateOverride ?? branchInitialState;
      const result = simulateAssembly(sourceCode, {
        forwardingEnabled: effectiveFwd,
        branchPredictionStrategy: effectiveStrategy,
        branchPredictorInitialState: effectiveInitState,
        initialRegisters: effectiveSeed.initialRegisters,
        initialMemory: effectiveSeed.initialMemory,
      });
      if (!result.ok && result.errors.length > 0) {
        setParseErrors(result.errors);
        setRuntimeError(undefined);
        setCurrentScenario(buildScenarioFromSimulation(sourceCode, result));
        setCurrentCycle(1);
        setIsPlaying(false);
        return;
      }

      setParseErrors([]);
      setRuntimeError(result.runtimeError);
      const liveScenario = buildScenarioFromSimulation(sourceCode, result);
      setCurrentScenario(liveScenario);
      setCurrentCycle(1);
      setIsPlaying(false);
      if (autoCloseEditor) {
        setIsEditingCode(false);
      }
    },
    [forwardingEnabled, liveSeed, branchStrategy, branchInitialState]
  );

  const applyConfigAndResimulate = useCallback(
    (
      nextFwd: boolean,
      nextStrategy: BranchPredictionStrategy,
      nextInitState: BranchPredictorInitialState
    ) => {
      if (isEditingCode) {
        runCustomSimulation(draftCode, false, nextFwd, liveSeed, nextStrategy, nextInitState);
        return;
      }

      if (currentScenario.isLiveSimulation) {
        runCustomSimulation(
          currentScenario.code,
          false,
          nextFwd,
          liveSeed,
          nextStrategy,
          nextInitState
        );
        return;
      }

      if (LIVE_COMPATIBLE_PREDEFINED_IDS.has(currentScenario.id)) {
        const seed = extractScenarioSeed(currentScenario);
        setLiveSeed(seed);
        setDraftCode(currentScenario.code);
        runCustomSimulation(
          currentScenario.code,
          false,
          nextFwd,
          seed,
          nextStrategy,
          nextInitState
        );
        return;
      }

      const emptySeed = {};
      setLiveSeed(emptySeed);
      setDraftCode(DEFAULT_CUSTOM_ASSEMBLY);
      runCustomSimulation(
        DEFAULT_CUSTOM_ASSEMBLY,
        false,
        nextFwd,
        emptySeed,
        nextStrategy,
        nextInitState
      );
    },
    [isEditingCode, draftCode, currentScenario, liveSeed, runCustomSimulation]
  );

  const handleChangeForwarding = useCallback(
    (enabled: boolean) => {
      setForwardingEnabled(enabled);
      applyConfigAndResimulate(enabled, branchStrategy, branchInitialState);
    },
    [branchStrategy, branchInitialState, applyConfigAndResimulate]
  );

  const handleChangeBranchStrategy = useCallback(
    (nextStrategy: BranchPredictionStrategy) => {
      const normalizedInit = normalizeInitialStateForStrategy(nextStrategy, branchInitialState);
      setBranchStrategy(nextStrategy);
      if (nextStrategy === '1-bit' || nextStrategy === '2-bit') {
        setBranchInitialState(normalizedInit);
      }
      applyConfigAndResimulate(forwardingEnabled, nextStrategy, normalizedInit);
    },
    [branchInitialState, forwardingEnabled, applyConfigAndResimulate]
  );

  const handleChangeBranchInitialState = useCallback(
    (nextInitState: BranchPredictorInitialState) => {
      setBranchInitialState(nextInitState);
      applyConfigAndResimulate(forwardingEnabled, branchStrategy, nextInitState);
    },
    [forwardingEnabled, branchStrategy, applyConfigAndResimulate]
  );

  const handleLoadBranchExample = useCallback(
    (code: string) => {
      const emptySeed = {};
      setLiveSeed(emptySeed);
      setDraftCode(code);
      setIsEditingCode(false);
      setParseErrors([]);
      runCustomSimulation(
        code,
        true,
        true,
        emptySeed,
        branchStrategy,
        branchInitialState
      );
      setForwardingEnabled(true);
    },
    [branchStrategy, branchInitialState, runCustomSimulation]
  );

  const handleSelectCustomMode = useCallback(() => {
    const emptySeed = {};
    setLiveSeed(emptySeed);
    setIsEditingCode(true);
    setIsPlaying(false);
    runCustomSimulation(draftCode, false, forwardingEnabled, emptySeed);
  }, [draftCode, forwardingEnabled, runCustomSimulation]);

  const handleStartEdit = useCallback(() => {
    const initialSource = currentScenario.isLiveSimulation ? draftCode : currentScenario.code;
    if (!currentScenario.isLiveSimulation) {
      const seed = LIVE_COMPATIBLE_PREDEFINED_IDS.has(currentScenario.id)
        ? extractScenarioSeed(currentScenario)
        : {};
      setLiveSeed(seed);
    }
    setDraftCode(initialSource);
    setParseErrors([]);
    setRuntimeError(undefined);
    setIsEditingCode(true);
    setIsPlaying(false);
  }, [currentScenario, draftCode]);

  const handleStepForward = useCallback(() => {
    setCurrentCycle((prev) => (prev < maxCycles ? prev + 1 : prev));
  }, [maxCycles]);

  const handleStepBack = useCallback(() => {
    setCurrentCycle((prev) => (prev > 1 ? prev - 1 : prev));
  }, []);

  const handleReset = useCallback(() => {
    setCurrentCycle(1);
    setIsPlaying(false);
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (maxCycles === 0) return;
    if (currentCycle >= maxCycles) {
      setCurrentCycle(1);
      setIsPlaying(true);
    } else {
      setIsPlaying((prev) => !prev);
    }
  }, [currentCycle, maxCycles]);

  useEffect(() => {
    if (!isPlaying || maxCycles === 0) return;

    const intervalMs = 1200 / simSpeed;
    const timer = setInterval(() => {
      setCurrentCycle((prev) => {
        if (prev >= maxCycles) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);

    return () => clearInterval(timer);
  }, [isPlaying, simSpeed, maxCycles]);

  useEffect(() => {
    if (!isActive) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepForward();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepBack();
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, handleStepForward, handleStepBack, handleTogglePlay]);

  const handleApplyPatch = (patchId: string) => {
    const targetScenario = SCENARIOS.find((s) => s.id === patchId);
    if (targetScenario) {
      handleSelectScenario(targetScenario);
      setTimeout(() => {
        setIsPlaying(true);
      }, 300);
    }
  };

  return (
    <div id="pipeline-lab-page" className="flex flex-col flex-1 min-w-0">
      <Navbar
        scenarios={SCENARIOS}
        currentScenario={currentScenario}
        onSelectScenario={handleSelectScenario}
        onSelectCustomMode={handleSelectCustomMode}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        currentCycle={currentCycle}
        maxCycles={maxCycles}
        onStepForward={handleStepForward}
        onStepBack={handleStepBack}
        onReset={handleReset}
        simSpeed={simSpeed}
        onChangeSpeed={setSimSpeed}
        showRegisters={showRegisters}
        onToggleRegisters={() => setShowRegisters((prev) => !prev)}
        showTerminal={showTerminal}
        onToggleTerminal={() => setShowTerminal((prev) => !prev)}
      />

      <main className="max-w-[1640px] mx-auto w-full px-4 sm:px-6 py-5 grid grid-cols-1 md:grid-cols-12 gap-5 flex-1">
        {/* Left Column: Assembly Editor & Pipeline Legend */}
        <aside className="col-span-1 md:col-span-4 lg:col-span-3 flex flex-col gap-5">
          <InstructionMemory
            scenario={currentScenario}
            currentCycle={currentCycle}
            isEditing={isEditingCode}
            draftCode={draftCode}
            forwardingEnabled={forwardingEnabled}
            onChangeForwarding={handleChangeForwarding}
            parseErrors={parseErrors}
            runtimeError={runtimeError}
            onStartEdit={handleStartEdit}
            onCancelEdit={() => {
              setIsEditingCode(false);
              setParseErrors([]);
            }}
            onChangeDraft={(code) => {
              setDraftCode(code);
              if (parseErrors.length > 0) setParseErrors([]);
            }}
            onSelectPreset={(code) => {
              setLiveSeed({});
              setDraftCode(code);
              setParseErrors([]);
              runCustomSimulation(code, false, forwardingEnabled, {});
            }}
            onAssembleAndSimulate={() => runCustomSimulation(draftCode, true)}
          />

          <PipelineLegend
            selectedStageFilter={selectedStageFilter}
            onSelectStageFilter={setSelectedStageFilter}
          />
        </aside>

        {/* Center Column: Hardware Stages, Trace Matrix & Branch Prediction */}
        <section className="col-span-1 md:col-span-8 lg:col-span-6 flex flex-col gap-5 min-w-0">
          <HardwareStageCards
            scenario={currentScenario}
            currentCycle={currentCycle}
          />

          <ExecutionTraceMatrix
            scenario={currentScenario}
            currentCycle={currentCycle}
            onSelectCycle={(c) => {
              setCurrentCycle(c);
              setIsPlaying(false);
            }}
            selectedStageFilter={selectedStageFilter}
          />

          <BranchPredictionPanel
            scenario={currentScenario}
            currentCycle={currentCycle}
            strategy={branchStrategy}
            initialState={branchInitialState}
            onChangeStrategy={handleChangeBranchStrategy}
            onChangeInitialState={handleChangeBranchInitialState}
            onLoadBranchExample={handleLoadBranchExample}
            comparisonRows={branchComparison}
          />
        </section>

        {/* Right Column: Run Summary / Selected Cycle & Diagnostic Analysis */}
        <aside className="col-span-1 md:col-span-12 lg:col-span-3 flex flex-col gap-5">
          <TelemetryPanel
            scenario={currentScenario}
            currentCycle={currentCycle}
            onSelectCycle={(c) => {
              setCurrentCycle(c);
              setIsPlaying(false);
            }}
            forwardingComparison={forwardingComparison}
          />

          <AIDiagnosticCard
            scenario={currentScenario}
            onApplyPatch={handleApplyPatch}
          />
        </aside>
      </main>

      <RegisterFileDrawer
        scenario={currentScenario}
        currentCycle={currentCycle}
        showRegisters={showRegisters}
        onCloseRegisters={() => setShowRegisters(false)}
        showTerminal={showTerminal}
        onCloseTerminal={() => setShowTerminal(false)}
      />
    </div>
  );
};
