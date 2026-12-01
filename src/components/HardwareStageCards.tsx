import React from 'react';
import { Scenario, StageStateDetail } from '../types';

interface HardwareStageCardsProps {
  scenario: Scenario;
  currentCycle: number;
}

interface StageStyleConfig {
  id: 'IF' | 'ID' | 'EX' | 'MEM' | 'WB';
  label: string;
  topAccent: string;
  codeColor: string;
  activeBorder: string;
  activeStatusText: string;
}

const STAGE_CONFIGS: StageStyleConfig[] = [
  {
    id: 'IF',
    label: 'Fetch',
    topAccent: 'border-t-[#2563EB]',
    codeColor: 'text-[#1D4ED8]',
    activeBorder: 'border-[#BFDBFE]',
    activeStatusText: 'text-[#1D4ED8]',
  },
  {
    id: 'ID',
    label: 'Decode',
    topAccent: 'border-t-[#15803D]',
    codeColor: 'text-[#15803D]',
    activeBorder: 'border-[#BBF7D0]',
    activeStatusText: 'text-[#15803D]',
  },
  {
    id: 'EX',
    label: 'Execute',
    topAccent: 'border-t-[#B45309]',
    codeColor: 'text-[#B45309]',
    activeBorder: 'border-[#FDE68A]',
    activeStatusText: 'text-[#B45309]',
  },
  {
    id: 'MEM',
    label: 'Memory',
    topAccent: 'border-t-[#6D28D9]',
    codeColor: 'text-[#6D28D9]',
    activeBorder: 'border-[#DDD6FE]',
    activeStatusText: 'text-[#6D28D9]',
  },
  {
    id: 'WB',
    label: 'Writeback',
    topAccent: 'border-t-[#0F766E]',
    codeColor: 'text-[#0F766E]',
    activeBorder: 'border-[#99F6E4]',
    activeStatusText: 'text-[#0F766E]',
  },
];

function getStatusPresentation(stageId: StageStyleConfig['id'], state: StageStateDetail, defaultActiveColor: string) {
  const status = state.status || 'Idle';
  const lower = status.toLowerCase();

  if (lower === 'idle') {
    return {
      cardTint: 'bg-[#FAFBFD] border-[#E2E8F0]',
      statusClass: 'text-[#64748B]',
      isStalledOrFlushed: false,
      isActive: false,
    };
  }

  if (lower.includes('flush') || lower.includes('mispredict') || lower.includes('squash')) {
    return {
      cardTint: 'bg-[#FEF2F2]/60 border-[#FECACA]',
      statusClass: 'text-[#DC2626] font-semibold',
      isStalledOrFlushed: true,
      isActive: true,
    };
  }

  if (
    lower.includes('stall') ||
    lower.includes('hazard') ||
    lower.includes('hold') ||
    lower.includes('bubble') ||
    lower.includes('miss') ||
    lower.includes('wait') ||
    lower.includes('conflict')
  ) {
    return {
      cardTint: 'bg-[#FFFBEB]/70 border-[#FDE68A]',
      statusClass: 'text-[#B45309] font-semibold',
      isStalledOrFlushed: true,
      isActive: true,
    };
  }

  if (lower.includes('frozen')) {
    return {
      cardTint: 'bg-[#F0F9FF]/70 border-[#BAE6FD]',
      statusClass: 'text-[#0369A1] font-semibold',
      isStalledOrFlushed: true,
      isActive: true,
    };
  }

  if (lower.includes('forward')) {
    return {
      cardTint: 'bg-[#F5F3FF]/60 border-[#DDD6FE]',
      statusClass: 'text-[#7C3AED] font-semibold',
      isStalledOrFlushed: false,
      isActive: true,
    };
  }

  // Active nominal execution state
  const activeMap: Record<StageStyleConfig['id'], string> = {
    IF: 'bg-white border-[#BFDBFE]',
    ID: 'bg-white border-[#BBF7D0]',
    EX: 'bg-white border-[#FDE68A]',
    MEM: 'bg-white border-[#DDD6FE]',
    WB: 'bg-white border-[#99F6E4]',
  };

  return {
    cardTint: activeMap[stageId],
    statusClass: `${defaultActiveColor} font-semibold`,
    isStalledOrFlushed: false,
    isActive: true,
  };
}

export const HardwareStageCards: React.FC<HardwareStageCardsProps> = ({
  scenario,
  currentCycle,
}) => {
  const hardwareState = scenario.hardwareStagesPerCycle?.[currentCycle] || {
    cycle: currentCycle,
    IF: { status: 'Idle', details: 'No instruction' },
    ID: { status: 'Idle', details: 'No instruction' },
    EX: { status: 'Idle', details: 'No instruction' },
    MEM: { status: 'Idle', details: 'No instruction' },
    WB: { status: 'Idle', details: 'No instruction' },
  };

  const stageValues: Record<StageStyleConfig['id'], { state: StageStateDetail; primaryText: string; secondaryText: string }> = {
    IF: {
      state: hardwareState.IF,
      primaryText: hardwareState.IF.pc
        ? `PC: ${hardwareState.IF.pc}`
        : hardwareState.IF.instText || 'PC: -',
      secondaryText: hardwareState.IF.instHex
        ? `Inst: ${hardwareState.IF.instHex}`
        : hardwareState.IF.details || '-',
    },
    ID: {
      state: hardwareState.ID,
      primaryText: hardwareState.ID.instText || 'No Decode',
      secondaryText: hardwareState.ID.details || '-',
    },
    EX: {
      state: hardwareState.EX,
      primaryText: hardwareState.EX.instText || 'ALU Idle',
      secondaryText: hardwareState.EX.details || '-',
    },
    MEM: {
      state: hardwareState.MEM,
      primaryText: hardwareState.MEM.instText || 'No Bus Op',
      secondaryText: hardwareState.MEM.details || '-',
    },
    WB: {
      state: hardwareState.WB,
      primaryText: hardwareState.WB.instText || 'No Writeback',
      secondaryText: hardwareState.WB.details || '-',
    },
  };

  const activeForwarding = hardwareState.activeForwarding ?? [];
  const detectedDependencies = hardwareState.detectedDependencies ?? [];
  const hasDatapathEvents = activeForwarding.length > 0 || detectedDependencies.length > 0;

  return (
    <div id="hardware-stage-cards" className="flex flex-col gap-2.5">
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
        {STAGE_CONFIGS.map((cfg) => {
          const { state, primaryText, secondaryText } = stageValues[cfg.id];
          const presentation = getStatusPresentation(cfg.id, state, cfg.activeStatusText);

          return (
            <div
              key={cfg.id}
              className={`rounded-md border border-t-2 p-3 flex flex-col gap-1.5 transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${cfg.topAccent} ${presentation.cardTint}`}
            >
              {/* Stage Header */}
              <div className="flex items-baseline justify-between gap-1">
                <span className={`font-mono-code text-xs font-semibold ${cfg.codeColor}`}>
                  {cfg.id}
                </span>
                <span className="text-[11px] text-[#64748B] truncate">
                  {cfg.label}
                </span>
              </div>

              {/* Instruction / Program Counter */}
              <div
                className={`font-mono-code text-xs font-semibold truncate ${
                  presentation.isActive ? 'text-[#172033]' : 'text-[#64748B]'
                }`}
                title={primaryText}
              >
                {primaryText}
              </div>

              {/* Technical Detail Line */}
              <div
                className="font-mono-code text-[11px] text-[#64748B] truncate"
                title={secondaryText}
              >
                {secondaryText}
              </div>

              {/* Stage Status Footer */}
              <div className="mt-auto pt-2 border-t border-[#E2E8F0]/70 flex items-center justify-between gap-1.5">
                <span className={`text-[11px] truncate ${presentation.statusClass}`}>
                  {state.status || 'Idle'}
                </span>
                {state.extraBadge && (
                  <span className="text-[10px] font-mono-code font-medium text-[#6D28D9] shrink-0">
                    {state.extraBadge}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Cycle Forwarding & Dependency Summary Strip */}
      {hasDatapathEvents && (
        <div
          id="cycle-datapath-events"
          className="bg-white border border-[#E2E8F0] rounded-md px-3.5 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.02)]"
        >
          {activeForwarding.length > 0 && (
            <div className="flex items-center gap-1.5 font-mono-code text-[#6D28D9]">
              <span className="font-sans font-semibold text-[#172033]">Forwarding:</span>
              <span>{activeForwarding.join(' · ')}</span>
            </div>
          )}
          {detectedDependencies.length > 0 && (
            <div className="flex items-center gap-1.5 font-mono-code text-[#B45309]">
              <span className="font-sans font-semibold text-[#172033]">ID Dependency:</span>
              <span>{detectedDependencies.join(' · ')}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
