import React, { useState, useEffect, useCallback } from 'react';
import { SCENARIOS } from './data/scenarios';
import { Scenario } from './types';
import { Navbar } from './components/Navbar';
import { InstructionMemory } from './components/InstructionMemory';
import { PipelineLegend } from './components/PipelineLegend';
import { HardwareStageCards } from './components/HardwareStageCards';
import { ExecutionTraceMatrix } from './components/ExecutionTraceMatrix';
import { TelemetryPanel } from './components/TelemetryPanel';
import { AIDiagnosticCard } from './components/AIDiagnosticCard';
import { RegisterFileDrawer } from './components/RegisterFileDrawer';
import { computeTotalSimulatedCycles } from './utils/metrics';
import {
  buildScenarioFromSimulation,
  ParseError,
  simulateAssembly,
} from './simulator';

const DEFAULT_CUSTOM_ASSEMBLY = `# Custom RV32I Pipeline Program
ADDI x1, x0, 10
ADDI x2, x0, 20
ADD x3, x1, x2
SW x3, 0(x0)
LW x4, 0(x0)
SUB x5, x4, x1`;

export default function App() {
  const [currentScenario, setCurrentScenario] = useState<Scenario>(SCENARIOS[0]);
  const [currentCycle, setCurrentCycle] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [simSpeed, setSimSpeed] = useState<number>(1); // 0.5x, 1x, 2x
  const [selectedStageFilter, setSelectedStageFilter] = useState<string | null>(null);
  const [showRegisters, setShowRegisters] = useState<boolean>(false);
  const [showTerminal, setShowTerminal] = useState<boolean>(false);

  // Live pipeline engine editor state
  const [isEditingCode, setIsEditingCode] = useState<boolean>(false);
  const [draftCode, setDraftCode] = useState<string>(DEFAULT_CUSTOM_ASSEMBLY);
  const [parseErrors, setParseErrors] = useState<ParseError[]>([]);
  const [runtimeError, setRuntimeError] = useState<string | undefined>(undefined);

  const maxCycles = computeTotalSimulatedCycles(currentScenario);

  // Select one of the 9 predefined scenarios
  const handleSelectScenario = useCallback((scenario: Scenario) => {
    setCurrentScenario(scenario);
    setCurrentCycle(1);
    setIsPlaying(false);
    setIsEditingCode(false);
    setParseErrors([]);
    setRuntimeError(undefined);
  }, []);

  // Assemble and execute custom assembly on the real 5-stage pipeline engine
  const runCustomSimulation = useCallback((sourceCode: string, autoCloseEditor = true) => {
    const result = simulateAssembly(sourceCode);
    if (!result.ok && result.errors.length > 0) {
      setParseErrors(result.errors);
      setRuntimeError(undefined);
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
  }, []);

  // Switch to Custom Assembly mode from Navbar dropdown
  const handleSelectCustomMode = useCallback(() => {
    setIsEditingCode(true);
    setIsPlaying(false);
    runCustomSimulation(draftCode, false);
  }, [draftCode, runCustomSimulation]);

  // Open editor pre-populated with current scenario's code (or current custom draft)
  const handleStartEdit = useCallback(() => {
    const initialSource = currentScenario.isLiveSimulation ? draftCode : currentScenario.code;
    setDraftCode(initialSource);
    setParseErrors([]);
    setRuntimeError(undefined);
    setIsEditingCode(true);
    setIsPlaying(false);
  }, [currentScenario, draftCode]);

  // Step Forward
  const handleStepForward = useCallback(() => {
    setCurrentCycle((prev) => (prev < maxCycles ? prev + 1 : prev));
  }, [maxCycles]);

  // Step Back
  const handleStepBack = useCallback(() => {
    setCurrentCycle((prev) => (prev > 1 ? prev - 1 : prev));
  }, []);

  // Reset
  const handleReset = useCallback(() => {
    setCurrentCycle(1);
    setIsPlaying(false);
  }, []);

  // Toggle Play / Pause
  const handleTogglePlay = useCallback(() => {
    if (maxCycles === 0) return;
    if (currentCycle >= maxCycles) {
      setCurrentCycle(1);
      setIsPlaying(true);
    } else {
      setIsPlaying((prev) => !prev);
    }
  }, [currentCycle, maxCycles]);

  // Playback timer effect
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

  // Keyboard navigation shortcuts
  useEffect(() => {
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
  }, [handleStepForward, handleStepBack, handleTogglePlay]);

  // Handle Patch Action for predefined scenarios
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
    <div className="min-h-screen bg-[#F6F8FA] text-[#172033] flex flex-col font-sans selection:bg-[#DBEAFE] selection:text-[#172033]">
      {/* Top Navigation Bar */}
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

      {/* Main Microarchitecture Laboratory Layout */}
      <main className="max-w-[1640px] mx-auto w-full px-4 sm:px-6 py-5 grid grid-cols-1 md:grid-cols-12 gap-5 flex-1">
        {/* Left Column: Assembly Editor & Pipeline Legend */}
        <aside className="col-span-1 md:col-span-4 lg:col-span-3 flex flex-col gap-5">
          <InstructionMemory
            scenario={currentScenario}
            currentCycle={currentCycle}
            isEditing={isEditingCode}
            draftCode={draftCode}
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
            onAssembleAndSimulate={() => runCustomSimulation(draftCode, true)}
          />

          <PipelineLegend
            selectedStageFilter={selectedStageFilter}
            onSelectStageFilter={setSelectedStageFilter}
          />
        </aside>

        {/* Center Column: Hardware Stages & Execution Trace Matrix */}
        <section className="col-span-1 md:col-span-8 lg:col-span-6 flex flex-col gap-5 min-w-0">
          {/* Hardware Stage State Cards */}
          <HardwareStageCards
            scenario={currentScenario}
            currentCycle={currentCycle}
          />

          {/* Dynamic Execution Trace Matrix */}
          <ExecutionTraceMatrix
            scenario={currentScenario}
            currentCycle={currentCycle}
            onSelectCycle={(c) => {
              setCurrentCycle(c);
              setIsPlaying(false);
            }}
            selectedStageFilter={selectedStageFilter}
          />
        </section>

        {/* Right Column: Performance Metrics & Diagnostic Analysis */}
        <aside className="col-span-1 md:col-span-12 lg:col-span-3 flex flex-col gap-5">
          <TelemetryPanel
            scenario={currentScenario}
            currentCycle={currentCycle}
            onSelectCycle={(c) => {
              setCurrentCycle(c);
              setIsPlaying(false);
            }}
          />

          <AIDiagnosticCard
            scenario={currentScenario}
            onApplyPatch={handleApplyPatch}
          />
        </aside>
      </main>

      {/* Auxiliary Floating Drawers (RF/Memory & Hardware Bus Monitor) */}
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
}
