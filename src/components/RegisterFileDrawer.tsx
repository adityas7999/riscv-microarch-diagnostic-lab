import React from 'react';
import { X, Layers, Terminal, Database } from 'lucide-react';
import { Scenario } from '../types';
import { ABI_REGISTER_NAMES } from '../simulator/registerFile';

interface RegisterFileDrawerProps {
  scenario: Scenario;
  currentCycle: number;
  showRegisters: boolean;
  onCloseRegisters: () => void;
  showTerminal: boolean;
  onCloseTerminal: () => void;
}

function getAbiName(regKey: string): string {
  const match = regKey.match(/^x(\d+)$/i);
  if (!match) return '';
  const idx = parseInt(match[1], 10);
  return ABI_REGISTER_NAMES[idx] ?? '';
}

function formatRegHex(val: number | string): string {
  if (typeof val !== 'number') return val;
  return `0x${(val >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

export const RegisterFileDrawer: React.FC<RegisterFileDrawerProps> = ({
  scenario,
  currentCycle,
  showRegisters,
  onCloseRegisters,
  showTerminal,
  onCloseTerminal,
}) => {
  if (!showRegisters && !showTerminal) return null;

  const currentHardwareState = scenario.hardwareStagesPerCycle?.[currentCycle];
  const registers: Record<string, number | string> = currentHardwareState?.registers || {
    x0: 0,
    x1: 0,
    x2: 0,
    x3: 0,
    x4: 0,
    x5: 0,
    x6: 0,
    x7: 0,
  };
  const memoryEntries: Array<[string, number]> = Object.entries(currentHardwareState?.memory ?? {});

  return (
    <div className="fixed bottom-5 right-5 z-40 max-w-lg w-[calc(100vw-2.5rem)] flex flex-col gap-3">
      {/* Register File & Data Memory Inspector */}
      {showRegisters && (
        <div className="bg-white rounded-md p-4 border border-[#CBD5E1] shadow-lg flex flex-col gap-3">
          <div className="flex justify-between items-center border-b border-[#E2E8F0] pb-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#2563EB]" />
              <h4 className="text-xs font-semibold text-[#172033]">
                Register File (RV32I) · <span className="font-mono-code text-[#64748B]">Cycle {currentCycle}</span>
              </h4>
            </div>
            <button
              type="button"
              onClick={onCloseRegisters}
              aria-label="Close Register File"
              className="text-[#64748B] hover:text-[#172033] p-1 rounded hover:bg-[#F1F5F9] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5 font-mono-code text-xs max-h-60 overflow-y-auto pr-1">
            {Object.entries(registers).map(([reg, val]) => {
              const isNonZero = typeof val === 'number' ? val !== 0 : val !== '0' && val !== '0x0';
              return (
                <div
                  key={reg}
                  className={`p-2 rounded border flex flex-col ${
                    isNonZero
                      ? 'bg-[#EFF6FF]/60 border-[#BFDBFE]'
                      : 'bg-[#F8FAFC] border-[#E2E8F0]'
                  }`}
                >
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#15803D] font-semibold">{reg}</span>
                    <span className="text-[#64748B]">{getAbiName(reg)}</span>
                  </div>
                  <div
                    className="text-[#172033] font-semibold truncate mt-0.5 text-[11px]"
                    title={`${val} (${formatRegHex(val)})`}
                  >
                    {typeof val === 'number' ? val : val}
                  </div>
                  {typeof val === 'number' && (
                    <div className="text-[9.5px] text-[#64748B] truncate">
                      {formatRegHex(val)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Data Memory Section (shown when words have been written/initialized) */}
          {memoryEntries.length > 0 && (
            <div className="pt-2 border-t border-[#E2E8F0] flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#172033]">
                <Database className="w-3.5 h-3.5 text-[#6D28D9]" />
                <span>Data Memory (Word-Aligned)</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono-code text-[11px] max-h-28 overflow-y-auto">
                {memoryEntries.map(([addr, val]) => (
                  <div
                    key={addr}
                    className="bg-[#F8FAFC] px-2 py-1.5 rounded border border-[#E2E8F0] flex items-center justify-between gap-2"
                  >
                    <span className="text-[#6D28D9] font-medium">{addr}</span>
                    <span className="text-[#172033] font-semibold" title={formatRegHex(val)}>
                      {val}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="text-[11px] font-mono-code text-[#64748B] flex justify-between items-center">
            <span>x0 hardwired to 0</span>
            <span>{Object.keys(registers).length} registers (32-bit)</span>
          </div>
        </div>
      )}

      {/* Hardware Bus Signals Monitor */}
      {showTerminal && (
        <div className="bg-white rounded-md p-4 border border-[#CBD5E1] shadow-lg flex flex-col gap-3">
          <div className="flex justify-between items-center border-b border-[#E2E8F0] pb-2">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#2563EB]" />
              <h4 className="text-xs font-semibold text-[#172033]">
                Pipeline Bus Signals
              </h4>
            </div>
            <button
              type="button"
              onClick={onCloseTerminal}
              aria-label="Close Bus Signals"
              className="text-[#64748B] hover:text-[#172033] p-1 rounded hover:bg-[#F1F5F9] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-[#F8FAFC] p-3 rounded border border-[#E2E8F0] font-mono-code text-[11.5px] flex flex-col gap-1.5 max-h-48 overflow-y-auto">
            <div className="text-[#1D4ED8]">[C{currentCycle}] IF: {currentHardwareState?.IF?.details || 'N/A'}</div>
            <div className="text-[#15803D]">[C{currentCycle}] ID: {currentHardwareState?.ID?.details || 'N/A'}</div>
            <div className="text-[#B45309]">[C{currentCycle}] EX: {currentHardwareState?.EX?.details || 'N/A'}</div>
            <div className="text-[#6D28D9]">[C{currentCycle}] MEM: {currentHardwareState?.MEM?.details || 'N/A'}</div>
            <div className="text-[#0F766E]">[C{currentCycle}] WB: {currentHardwareState?.WB?.details || 'N/A'}</div>
            {currentHardwareState?.detectedDependencies && currentHardwareState.detectedDependencies.length > 0 && (
              <div className="text-[#B45309] font-medium">
                [DEP] ID RAW: {currentHardwareState.detectedDependencies.join(', ')}
              </div>
            )}
            {currentHardwareState?.forwardingControl &&
              (currentHardwareState.forwardingControl.forwardA !== 'NONE' ||
                currentHardwareState.forwardingControl.forwardB !== 'NONE') && (
                <div className="text-[#6D28D9] font-medium">
                  [MUX] ForwardA={currentHardwareState.forwardingControl.forwardA}, ForwardB={currentHardwareState.forwardingControl.forwardB}
                </div>
              )}
            {currentHardwareState?.activeForwarding && currentHardwareState.activeForwarding.length > 0 && (
              <div className="text-[#7C3AED] font-semibold">
                [FWD] Active: {currentHardwareState.activeForwarding.join(', ')}
              </div>
            )}
            {currentHardwareState?.branchPredictionFetch && (
              <div className="text-[#1D4ED8]">
                [BR-PRED] IF: {currentHardwareState.branchPredictionFetch.predictedTaken ? 'Taken' : 'Not Taken'} ({currentHardwareState.branchPredictionFetch.stateLabelAtFetch})
              </div>
            )}
            {currentHardwareState?.branchResolution && (
              <div className={currentHardwareState.branchResolution.correct ? 'text-[#15803D] font-semibold' : 'text-[#DC2626] font-semibold'}>
                [BR-RES] EX: {currentHardwareState.branchResolution.instText} | Pred={currentHardwareState.branchResolution.predictedTaken ? 'T' : 'NT'}, Actual={currentHardwareState.branchResolution.actualTaken ? 'T' : 'NT'} ({currentHardwareState.branchResolution.correct ? 'HIT' : 'MISS'})
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
