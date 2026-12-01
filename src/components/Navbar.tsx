import React from 'react';
import { Play, Pause, RotateCcw, StepForward, StepBack, Terminal, Layers } from 'lucide-react';
import { Scenario } from '../types';

export const CUSTOM_SCENARIO_OPTION_ID = 'custom-live-simulation';

interface NavbarProps {
  scenarios: Scenario[];
  currentScenario: Scenario;
  onSelectScenario: (scenario: Scenario) => void;
  onSelectCustomMode: () => void;
  forwardingEnabled: boolean;
  onChangeForwarding: (enabled: boolean) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  currentCycle: number;
  maxCycles: number;
  onStepForward: () => void;
  onStepBack: () => void;
  onReset: () => void;
  simSpeed: number;
  onChangeSpeed: (speed: number) => void;
  showRegisters: boolean;
  onToggleRegisters: () => void;
  showTerminal: boolean;
  onToggleTerminal: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  scenarios,
  currentScenario,
  onSelectScenario,
  onSelectCustomMode,
  forwardingEnabled,
  onChangeForwarding,
  isPlaying,
  onTogglePlay,
  currentCycle,
  maxCycles,
  onStepForward,
  onStepBack,
  onReset,
  simSpeed,
  onChangeSpeed,
  showRegisters,
  onToggleRegisters,
  showTerminal,
  onToggleTerminal,
}) => {
  return (
    <header
      id="top-navbar"
      className="bg-white border-b border-[#E2E8F0] sticky top-0 z-50 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="max-w-[1640px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between flex-wrap gap-3">
        {/* Project Identification */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 bg-[#EFF6FF] border border-[#BFDBFE] rounded-md flex items-center justify-center shrink-0 text-[#2563EB]">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
              <rect x="4" y="4" width="16" height="16" rx="2" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              <rect x="9" y="9" width="6" height="6" rx="1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 15h3M1 9h3M1 15h3" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="text-[15px] sm:text-base font-semibold tracking-tight text-[#172033] leading-tight truncate">
              CPU Microarchitecture Pipeline Simulator
            </h1>
            <p className="text-xs text-[#64748B] leading-tight mt-0.5 truncate">
              Interactive RISC-V RV32I Five-Stage Pipeline Laboratory
            </p>
          </div>
        </div>

        {/* Scenario Selector & Simulation Controls */}
        <div className="flex items-center flex-wrap gap-2 sm:gap-2.5">
          {/* Scenario Selector */}
          <div className="flex items-center gap-2">
            <label
              htmlFor="scenario-select"
              className="text-xs font-medium text-[#64748B] hidden sm:inline-block whitespace-nowrap"
            >
              Scenario
            </label>
            <select
              id="scenario-select"
              aria-label="Pipeline Scenario"
              value={currentScenario.isLiveSimulation ? CUSTOM_SCENARIO_OPTION_ID : currentScenario.id}
              onChange={(e) => {
                if (e.target.value === CUSTOM_SCENARIO_OPTION_ID) {
                  onSelectCustomMode();
                  return;
                }
                const selected = scenarios.find((s) => s.id === e.target.value);
                if (selected) onSelectScenario(selected);
              }}
              className="bg-white border border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 text-xs sm:text-[13px] rounded-md py-1.5 pl-3 pr-8 outline-none text-[#172033] cursor-pointer transition-colors appearance-none max-w-[240px] sm:max-w-[290px] truncate font-medium"
              style={{
                backgroundImage: `url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2214%22%20height%3D%2214%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%2364748B%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22%2F%3E%3C%2Fsvg%3E")`,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 8px center',
              }}
            >
              <optgroup label="Live Pipeline Engine">
                <option value={CUSTOM_SCENARIO_OPTION_ID} className="bg-white text-[#172033]">
                  Custom Assembly (Live Engine)
                </option>
              </optgroup>
              <optgroup label="Predefined Scenarios">
                {scenarios.map((scenario) => (
                  <option key={scenario.id} value={scenario.id} className="bg-white text-[#172033]">
                    {scenario.title}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* Step & Reset Controls */}
          <div className="flex items-center bg-[#F8FAFC] border border-[#E2E8F0] rounded-md p-0.5 gap-0.5">
            <button
              id="btn-step-back"
              type="button"
              onClick={onStepBack}
              disabled={currentCycle <= 1}
              title="Step Previous Cycle (Left Arrow)"
              aria-label="Step Previous Cycle"
              className="p-1.5 text-[#475569] hover:text-[#172033] hover:bg-white disabled:opacity-35 disabled:hover:bg-transparent rounded transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30"
            >
              <StepBack className="w-3.5 h-3.5" />
            </button>

            <button
              id="btn-step-forward"
              type="button"
              onClick={onStepForward}
              disabled={maxCycles === 0 || currentCycle >= maxCycles}
              title="Step Next Cycle (Right Arrow)"
              aria-label="Step Next Cycle"
              className="p-1.5 text-[#475569] hover:text-[#172033] hover:bg-white disabled:opacity-35 disabled:hover:bg-transparent rounded transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30"
            >
              <StepForward className="w-3.5 h-3.5" />
            </button>

            <button
              id="btn-reset-sim"
              type="button"
              onClick={onReset}
              title="Reset Simulation to Cycle 1"
              aria-label="Reset Simulation"
              className="p-1.5 text-[#475569] hover:text-[#172033] hover:bg-white rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Speed Selector */}
          <div
            className="hidden sm:flex items-center bg-[#F8FAFC] border border-[#E2E8F0] rounded-md p-0.5 gap-0.5 font-mono-code"
            role="group"
            aria-label="Simulation Speed"
          >
            {[0.5, 1, 2].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => onChangeSpeed(spd)}
                className={`px-2 py-1 rounded text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                  simSpeed === spd
                    ? 'bg-white text-[#2563EB] font-semibold border border-[#E2E8F0] shadow-[0_1px_1px_rgba(15,23,42,0.04)]'
                    : 'text-[#64748B] hover:text-[#172033] border border-transparent'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          {/* Auxiliary Inspector Toggles (Registers & Bus Signals) */}
          <div className="flex items-center gap-1">
            <button
              id="toggle-registers-btn"
              type="button"
              onClick={onToggleRegisters}
              aria-label="Toggle Register File Viewer"
              aria-pressed={showRegisters}
              title="Toggle Register File & Data Memory"
              className={`px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30 ${
                showRegisters
                  ? 'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]'
                  : 'bg-white text-[#475569] border-[#E2E8F0] hover:bg-[#F8FAFC] hover:text-[#172033]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Registers</span>
            </button>

            <button
              id="toggle-terminal-btn"
              type="button"
              onClick={onToggleTerminal}
              aria-label="Toggle Hardware Signals Terminal"
              aria-pressed={showTerminal}
              title="Toggle Hardware Signals Monitor"
              className={`px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30 ${
                showTerminal
                  ? 'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]'
                  : 'bg-white text-[#475569] border-[#E2E8F0] hover:bg-[#F8FAFC] hover:text-[#172033]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Signals</span>
            </button>
          </div>

          {/* Primary Simulation Action */}
          <button
            id="btn-run-simulation"
            type="button"
            disabled={maxCycles === 0}
            onClick={onTogglePlay}
            className="flex items-center gap-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-white px-3.5 py-1.5 rounded-md text-xs sm:text-[13px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:ring-offset-1"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Simulation</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
