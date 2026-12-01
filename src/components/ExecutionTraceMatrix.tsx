import React, { useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { Scenario, PipelineStage } from '../types';
import { computeMatrixRows } from '../utils/matrixHelper';

interface ExecutionTraceMatrixProps {
  scenario: Scenario;
  currentCycle: number;
  onSelectCycle: (cycle: number) => void;
  selectedStageFilter: string | null;
}

export const ExecutionTraceMatrix: React.FC<ExecutionTraceMatrixProps> = ({
  scenario,
  currentCycle,
  onSelectCycle,
  selectedStageFilter,
}) => {
  const [zoomLevel, setZoomLevel] = useState<'compact' | 'normal' | 'spacious'>('normal');
  const [hoveredCell, setHoveredCell] = useState<{
    instruction: string;
    cycle: number;
    stage: string;
    note?: string;
  } | null>(null);

  // Use dynamically generated engine matrix rows when available, else parse predefined scenario trace
  const rows = scenario.matrixRows ?? computeMatrixRows(scenario.code, scenario.pipelineTrace);
  const totalCycles = scenario.pipelineTrace.length;
  const cycleList = Array.from({ length: totalCycles }, (_, i) => i + 1);

  const getCellSizeClass = () => {
    switch (zoomLevel) {
      case 'compact':
        return {
          colWidth: 'min-w-[38px] w-[38px]',
          badgeSize: 'w-7 h-5 text-[10px]',
          instColWidth: 'min-w-[140px] max-w-[200px] text-xs',
        };
      case 'spacious':
        return {
          colWidth: 'min-w-[60px] w-[60px]',
          badgeSize: 'w-10 h-7 text-xs font-semibold',
          instColWidth: 'min-w-[200px] max-w-[280px] text-[13px]',
        };
      case 'normal':
      default:
        return {
          colWidth: 'min-w-[46px] w-[46px]',
          badgeSize: 'w-8 h-6 text-[11px]',
          instColWidth: 'min-w-[165px] max-w-[240px] text-xs',
        };
    }
  };

  const sizes = getCellSizeClass();

  const renderStageBadge = (stageInfo?: {
    stage: PipelineStage | 'STALL' | 'FLUSH' | 'FREEZE' | 'NOP' | '-';
    rawText: string;
    hasForwarding?: boolean;
    forwardingNote?: string;
    isStall?: boolean;
    isFlush?: boolean;
  }) => {
    if (!stageInfo || stageInfo.stage === '-') {
      return null;
    }

    const { stage, rawText, hasForwarding, forwardingNote } = stageInfo;

    // Filter check
    const isMuted =
      selectedStageFilter &&
      selectedStageFilter !== stage &&
      !((selectedStageFilter === 'EX' || selectedStageFilter === 'MEM') && hasForwarding);

    let badgeClasses =
      'inline-flex items-center justify-center font-mono-code font-semibold rounded border transition-opacity select-none ';
    let badgeText: string = stage;

    switch (stage) {
      case 'IF':
        badgeClasses += 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';
        badgeText = 'IF';
        break;
      case 'ID':
        badgeClasses += 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]';
        badgeText = 'ID';
        break;
      case 'EX':
        badgeClasses += 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
        badgeText = 'EX';
        break;
      case 'MEM':
        badgeClasses += 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]';
        badgeText = 'M';
        break;
      case 'WB':
        badgeClasses += 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]';
        badgeText = 'WB';
        break;
      case 'STALL':
        badgeClasses += 'bg-[#FFFBEB] text-[#B45309] border-dashed border-[#F59E0B]';
        badgeText = 'STL';
        break;
      case 'NOP':
        badgeClasses += 'bg-[#F8FAFC] text-[#64748B] border-dashed border-[#CBD5E1] font-normal';
        badgeText = 'NOP';
        break;
      case 'FLUSH':
        badgeClasses += 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]';
        badgeText = 'FL';
        break;
      case 'FREEZE':
        badgeClasses += 'bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]';
        badgeText = 'FRZ';
        break;
      default:
        badgeClasses += 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]';
        badgeText = stage;
    }

    if (isMuted) {
      badgeClasses += ' opacity-20';
    }

    return (
      <div className="relative inline-block">
        <span
          className={`${sizes.badgeSize} ${badgeClasses} ${
            hasForwarding ? 'ring-1 ring-[#7C3AED]/50' : ''
          }`}
          title={forwardingNote ? `${rawText} | Fwd: ${forwardingNote}` : rawText}
        >
          {badgeText}
        </span>
        {hasForwarding && (
          <span
            className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#7C3AED] rounded-full ring-2 ring-white cursor-help"
            title={`Forwarding Active: ${forwardingNote || rawText}`}
          />
        )}
      </div>
    );
  };

  return (
    <div
      id="execution-trace-matrix"
      className="bg-white border border-[#E2E8F0] rounded-md flex flex-col overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      {/* Matrix Header */}
      <div className="px-4 py-3 border-b border-[#E2E8F0] bg-white flex flex-wrap justify-between items-center gap-3">
        <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2.5 min-w-0">
          <h2 id="scenario-title" className="text-sm font-semibold text-[#172033] truncate">
            {scenario.title}
          </h2>
          <div className="flex items-center gap-1.5 text-xs text-[#64748B] whitespace-nowrap">
            <span>Pipelined</span>
            <span aria-hidden="true">·</span>
            <span>In-Order</span>
            {scenario.isLiveSimulation && (
              <>
                <span aria-hidden="true">·</span>
                <span className={scenario.forwardingEnabled ? 'text-[#6D28D9] font-medium' : 'text-[#64748B]'}>
                  {scenario.forwardingEnabled ? 'Forwarding On' : 'Forwarding Off'}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono-code">{totalCycles} cycles</span>
          </div>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center bg-[#F8FAFC] rounded-md p-0.5 border border-[#E2E8F0]">
          <button
            type="button"
            onClick={() => {
              if (zoomLevel === 'spacious') setZoomLevel('normal');
              else if (zoomLevel === 'normal') setZoomLevel('compact');
            }}
            disabled={zoomLevel === 'compact'}
            title="Zoom Out Matrix"
            aria-label="Zoom Out"
            className="p-1.5 text-[#475569] hover:text-[#172033] disabled:opacity-35 rounded hover:bg-white transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (zoomLevel === 'compact') setZoomLevel('normal');
              else if (zoomLevel === 'normal') setZoomLevel('spacious');
            }}
            disabled={zoomLevel === 'spacious'}
            title="Zoom In Matrix"
            aria-label="Zoom In"
            className="p-1.5 text-[#475569] hover:text-[#172033] disabled:opacity-35 rounded hover:bg-white transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Execution Trace Table (bounded height + sticky headers for long loop traces) */}
      <div className="overflow-auto max-h-[380px] sm:max-h-[430px] relative">
        <table className="w-max min-w-full text-left border-collapse">
          <thead className="sticky top-0 z-20 bg-[#F8FAFC] border-b border-[#E2E8F0] shadow-[0_1px_0_0_#E2E8F0]">
            <tr>
              <th className={`sticky left-0 z-30 bg-[#F8FAFC] py-2.5 px-3 text-xs font-semibold text-[#475569] shadow-[1px_0_0_0_#E2E8F0] ${sizes.instColWidth}`}>
                Instruction
              </th>
              {cycleList.map((c) => {
                const isCurrent = c === currentCycle;
                return (
                  <th
                    key={c}
                    onClick={() => onSelectCycle(c)}
                    title={`Jump to Cycle ${c}`}
                    className={`py-2.5 px-1.5 border-l border-[#E2E8F0] font-mono-code text-[11px] font-semibold text-center cursor-pointer transition-colors ${sizes.colWidth} ${
                      isCurrent
                        ? 'bg-[#EFF6FF] text-[#2563EB] border-b-2 border-b-[#2563EB]'
                        : 'bg-[#F8FAFC] text-[#64748B] hover:text-[#172033] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    C{c}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="font-mono-code text-xs">
            {(() => {
              let instCounter = 0;
              return rows.map((row, rIdx) => {
                const displayIndex = row.isBubbleRow ? '·' : ++instCounter;
                return (
              <tr
                key={rIdx}
                className={`group border-b border-[#F1F5F9] transition-colors ${
                  row.isBubbleRow
                    ? 'bg-[#FFFBEB]/35 hover:bg-[#FFFBEB]/60'
                    : 'hover:bg-[#F8FAFC]'
                }`}
              >
                {/* Sticky Instruction label column */}
                <td
                  className={`sticky left-0 z-10 py-2.5 px-3 font-medium whitespace-nowrap overflow-hidden text-ellipsis shadow-[1px_0_0_0_#F1F5F9] ${sizes.instColWidth} ${
                    row.isBubbleRow
                      ? 'bg-[#FFFDF5] group-hover:bg-[#FFF9E6] text-[#92400E] italic'
                      : 'bg-white group-hover:bg-[#F8FAFC] text-[#172033]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[#94A3B8] text-[11px] select-none font-normal w-4 shrink-0">
                      {displayIndex}
                    </span>
                    <span className="truncate" title={row.instruction}>
                      {row.instruction}
                    </span>
                  </div>
                </td>

                {/* Cycle Stage Cells */}
                {cycleList.map((c) => {
                  const stageInfo = row.stages[c];
                  const isCurrentCycleCol = c === currentCycle;

                  return (
                    <td
                      key={c}
                      onClick={() => onSelectCycle(c)}
                      onMouseEnter={() => {
                        if (stageInfo) {
                          setHoveredCell({
                            instruction: row.instruction,
                            cycle: c,
                            stage: stageInfo.rawText,
                            note: stageInfo.forwardingNote,
                          });
                        }
                      }}
                      onMouseLeave={() => setHoveredCell(null)}
                      className={`py-2.5 px-1.5 border-l border-[#F1F5F9] text-center align-middle cursor-pointer transition-colors ${sizes.colWidth} ${
                        isCurrentCycleCol ? 'bg-[#EFF6FF]/60' : ''
                      }`}
                    >
                      {renderStageBadge(stageInfo)}
                    </td>
                  );
                })}
              </tr>
                );
              });
            })()}
          </tbody>
        </table>
      </div>

      {/* Footer Inspection Bar */}
      <div className="px-4 py-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC] min-h-[38px] flex items-center justify-between gap-3 text-xs">
        {hoveredCell ? (
          <div className="text-[#172033] font-mono-code truncate flex items-center gap-1.5">
            <span className="text-[#2563EB] font-semibold">C{hoveredCell.cycle}</span>
            <span className="text-[#94A3B8]">·</span>
            <span className="font-semibold">{hoveredCell.instruction}</span>
            <span className="text-[#94A3B8]">—</span>
            <span className="text-[#475569]">{hoveredCell.stage}</span>
            {hoveredCell.note && (
              <span className="ml-1 px-1.5 py-0.5 rounded bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-[11px] font-semibold">
                Fwd: {hoveredCell.note}
              </span>
            )}
          </div>
        ) : (
          <div className="text-[#64748B]">
            Click any cycle column or cell to inspect that pipeline cycle.
          </div>
        )}
        <div className="font-mono-code text-[#475569] shrink-0 hidden sm:block">
          Cycle <span className="text-[#172033] font-semibold">{currentCycle}</span> / {totalCycles}
        </div>
      </div>
    </div>
  );
};
