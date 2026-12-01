import React from 'react';

interface PipelineLegendProps {
  selectedStageFilter: string | null;
  onSelectStageFilter: (stage: string | null) => void;
}

export const PipelineLegend: React.FC<PipelineLegendProps> = ({
  selectedStageFilter,
  onSelectStageFilter,
}) => {
  const stages = [
    {
      id: 'IF',
      code: 'IF',
      label: 'Fetch',
      desc: 'Instruction Fetch (PC)',
      swatchBg: 'bg-[#2563EB]',
      codeText: 'text-[#1D4ED8]',
      activeClasses: 'bg-[#EFF6FF] border-[#BFDBFE] text-[#172033]',
    },
    {
      id: 'ID',
      code: 'ID',
      label: 'Decode',
      desc: 'Instruction Decode & Register Read',
      swatchBg: 'bg-[#15803D]',
      codeText: 'text-[#15803D]',
      activeClasses: 'bg-[#F0FDF4] border-[#BBF7D0] text-[#172033]',
    },
    {
      id: 'EX',
      code: 'EX',
      label: 'Execute',
      desc: 'ALU Operation & Branch Target',
      swatchBg: 'bg-[#B45309]',
      codeText: 'text-[#B45309]',
      activeClasses: 'bg-[#FFFBEB] border-[#FDE68A] text-[#172033]',
    },
    {
      id: 'MEM',
      code: 'MEM',
      label: 'Memory',
      desc: 'Data Cache Read / Write',
      swatchBg: 'bg-[#6D28D9]',
      codeText: 'text-[#6D28D9]',
      activeClasses: 'bg-[#F5F3FF] border-[#DDD6FE] text-[#172033]',
    },
    {
      id: 'WB',
      code: 'WB',
      label: 'Writeback',
      desc: 'Register File Commit',
      swatchBg: 'bg-[#0F766E]',
      codeText: 'text-[#0F766E]',
      activeClasses: 'bg-[#F0FDFA] border-[#99F6E4] text-[#172033]',
    },
  ];

  return (
    <div
      id="pipeline-legend"
      className="bg-white border border-[#E2E8F0] rounded-md p-4 flex flex-col gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="flex justify-between items-center">
        <h2 className="text-[13px] font-semibold text-[#172033]">
          Pipeline Legend
        </h2>
        {selectedStageFilter && (
          <button
            type="button"
            onClick={() => onSelectStageFilter(null)}
            className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] hover:underline cursor-pointer"
          >
            Clear filter
          </button>
        )}
      </div>

      {/* Interactive Stage Filter List */}
      <div className="flex flex-col gap-1">
        {stages.map((stg) => {
          const isSelected = selectedStageFilter === stg.id;
          return (
            <button
              key={stg.id}
              type="button"
              onClick={() => onSelectStageFilter(isSelected ? null : stg.id)}
              aria-pressed={isSelected}
              className={`flex items-center gap-2.5 text-left rounded px-2.5 py-2 transition-colors border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30 ${
                isSelected
                  ? stg.activeClasses
                  : 'bg-transparent border-transparent hover:bg-[#F8FAFC] text-[#172033]'
              }`}
            >
              <span className={`w-2.5 h-2.5 rounded-[2px] shrink-0 ${stg.swatchBg}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-1.5">
                  <span className={`font-mono-code text-xs font-semibold w-8 shrink-0 ${stg.codeText}`}>
                    {stg.code}
                  </span>
                  <span className="text-xs font-medium text-[#172033]">
                    {stg.label}
                  </span>
                </div>
                <div className="text-[11px] text-[#64748B] leading-snug mt-0.5">
                  {stg.desc}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Hazard & Control Symbols */}
      <div className="pt-3 border-t border-[#E2E8F0] flex flex-col gap-2">
        <div className="text-xs font-medium text-[#64748B]">
          Hazard Signals
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[#334155]">
          <span className="w-7 h-5 rounded bg-[#FFFBEB] text-[#B45309] border border-dashed border-[#F59E0B] flex items-center justify-center font-mono-code text-[10px] font-semibold shrink-0">
            STL
          </span>
          <span>Stalled Instruction (Interlock)</span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[#334155]">
          <span className="w-7 h-5 rounded bg-[#F8FAFC] text-[#64748B] border border-dashed border-[#CBD5E1] flex items-center justify-center font-mono-code text-[10px] shrink-0">
            NOP
          </span>
          <span>Inserted Bubble (NOP)</span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[#334155]">
          <span className="w-7 h-5 rounded bg-[#F5F3FF] border border-[#DDD6FE] flex items-center justify-center shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#7C3AED]" />
          </span>
          <span>Forwarding Path Active</span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[#334155]">
          <span className="w-7 h-5 rounded bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] flex items-center justify-center font-mono-code text-[10px] font-semibold shrink-0">
            FL
          </span>
          <span>Branch Flush (Squash)</span>
        </div>
      </div>
    </div>
  );
};
