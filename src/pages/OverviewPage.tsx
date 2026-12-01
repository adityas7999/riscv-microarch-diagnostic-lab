import React from 'react';
import { ArrowRight, Cpu, FlaskConical, GitFork } from 'lucide-react';
import { AppPageId } from '../navigation/routes';
import { SUPPORTED_OPCODES } from '../simulator/types';

interface OverviewPageProps {
  onNavigate: (page: AppPageId) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({ onNavigate }) => {
  return (
    <main id="overview-page" className="max-w-[1280px] mx-auto w-full px-4 sm:px-6 py-6 flex flex-col gap-5">
      {/* Header Card */}
      <section className="bg-white border border-[#E2E8F0] rounded-md p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <h1 className="text-lg font-semibold text-[#172033]">
          CPU Microarchitecture Simulator
        </h1>
        <p className="text-sm text-[#475569] mt-1.5 leading-relaxed max-w-3xl">
          Interactive RISC-V RV32I five-stage in-order pipeline simulator for studying data hazards, hardware forwarding, pipeline interlocks, static and dynamic branch prediction, instruction-level parallelism, and controlled architectural performance experiments.
        </p>
      </section>

      {/* Independent Workspace Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2 text-[#172033] font-semibold text-sm">
            <Cpu className="w-4 h-4 text-[#2563EB]" />
            <span>Pipeline Lab</span>
          </div>
          <p className="text-xs text-[#475569] leading-relaxed flex-1">
            Execute predefined scenarios or custom RV32I assembly cycle-by-cycle across IF, ID, EX, MEM, and WB stages with configurable forwarding, hazard interlocks, and branch predictors.
          </p>
          <button
            id="overview-open-pipeline"
            type="button"
            onClick={() => onNavigate('pipeline')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer transition-colors"
          >
            <span>Open Pipeline Lab</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2 text-[#172033] font-semibold text-sm">
            <GitFork className="w-4 h-4 text-[#2563EB]" />
            <span>Instruction Scheduler</span>
          </div>
          <p className="text-xs text-[#475569] leading-relaxed flex-1">
            Analyze basic blocks, RAW/WAR/WAW/Memory/Control dependencies, directed acyclic dependency graphs, and intra-block static list scheduling in an isolated workspace.
          </p>
          <button
            id="overview-open-scheduler"
            type="button"
            onClick={() => onNavigate('scheduler')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-xs font-medium cursor-pointer transition-colors"
          >
            <span>Open Instruction Scheduler</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2 text-[#172033] font-semibold text-sm">
            <FlaskConical className="w-4 h-4 text-[#2563EB]" />
            <span>Performance Experiments</span>
          </div>
          <p className="text-xs text-[#475569] leading-relaxed flex-1">
            Run controlled benchmark comparisons across forwarding, branch prediction strategies, static instruction scheduling, and workload classes with CSV and JSON report export.
          </p>
          <button
            id="overview-open-experiments"
            type="button"
            onClick={() => onNavigate('experiments')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-[#172033] text-xs font-medium cursor-pointer transition-colors"
          >
            <span>Open Performance Experiments</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* Architectural Specification Summary */}
      <section className="bg-white border border-[#E2E8F0] rounded-md p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="flex flex-col gap-2">
          <h2 className="text-[13px] font-semibold text-[#172033]">
            Supported RV32I Subset
          </h2>
          <div className="flex flex-wrap gap-1.5 font-mono-code text-xs">
            {SUPPORTED_OPCODES.map((op) => (
              <span
                key={op}
                className="px-2 py-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] text-[#172033]"
              >
                {op}
              </span>
            ))}
          </div>
          <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
            32-bit two&apos;s-complement arithmetic, word-aligned 32-bit data memory (LW/SW), and 32 general-purpose registers (x0–x31, x0 hardwired to 0).
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h2 className="text-[13px] font-semibold text-[#172033]">
            Simulated Microarchitecture
          </h2>
          <ul className="text-xs text-[#475569] space-y-1.5 list-disc pl-4">
            <li>5-stage in-order pipeline (IF, ID, EX, MEM, WB) with split-cycle WB write-before-read.</li>
            <li>EX/MEM → EX and MEM/WB → EX forwarding with mandatory 1-cycle load-use interlocks.</li>
            <li>EX-stage branch resolution with Static Always Not Taken, Always Taken, 1-Bit, and 2-Bit predictors.</li>
            <li>Intra-basic-block DAG dependency analyzer and static list scheduler with equivalence verification.</li>
          </ul>
        </div>
      </section>
    </main>
  );
};
