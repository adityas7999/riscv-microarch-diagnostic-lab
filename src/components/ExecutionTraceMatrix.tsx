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

    const { stage, rawText, hasForwarding } = stageInfo;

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
      case 'NOP':
        badgeClasses += 'bg-[#F8FAFC] text-[#64748B] border-dashed border-[#CBD5E1] font-normal';
        badgeText = '--';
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
        <span className={`${sizes.badgeSize} ${badgeClasses}`} title={rawText}>
          {badgeText}
        </span>
        {hasForwarding && (
          <span
            className="absolute -top-1 -right-1 w-2 h-2 bg-[#7C3AED] rounded-full ring-2 ring-white cursor-help"
            title={`Forwarding Path Active: ${rawText}`}
          />
        )}
      </div>
    );
  };

  return (
    <div
      id="execution-trace-matrix"
      className="bg-white border border-[#E2E8F0] rounded-md flex-1 flex flex-col overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)] min-h-[340px]"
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

      {/* Execution Trace Table */}
      <div className="overflow-x-auto flex-1">
        <table className="w-full text-left border-collapse table-fixed sm:table-auto">
          <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
            <tr>
              <th className={`py-2.5 px-3 text-xs font-semibold text-[#475569] ${sizes.instColWidth}`}>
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
                        : 'text-[#64748B] hover:text-[#172033] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    C{c}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="font-mono-code text-xs">
            {rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="border-b border-[#F1F5F9] hover:bg-[#F8FAFC]/80 transition-colors"
              >
                {/* Instruction label column */}
                <td className={`py-2.5 px-3 text-[#172033] font-medium whitespace-nowrap overflow-hidden text-ellipsis ${sizes.instColWidth}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-[#94A3B8] text-[11px] select-none font-normal w-4 shrink-0">
                      {rIdx + 1}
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
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer Inspection Bar */}
      <div className="px-4 py-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC] min-h-[38px] flex items-center justify-between gap-3 text-xs">
        {hoveredCell ? (
          <div className="text-[#172033] font-mono-code truncate">
            <span className="text-[#2563EB] font-semibold">C{hoveredCell.cycle}</span>
            <span className="text-[#94A3B8] mx-1.5">·</span>
            <span className="font-semibold">{hoveredCell.instruction}</span>
            <span className="text-[#94A3B8] mx-1.5">—</span>
            <span className="text-[#475569]">{hoveredCell.stage}</span>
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
