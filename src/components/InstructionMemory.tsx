import React, { useState } from 'react';
import { Copy, Check, Pencil, Play, Eye, AlertCircle } from 'lucide-react';
import { Scenario } from '../types';
import { ParseError, SUPPORTED_OPCODES } from '../simulator/types';

export const PROMPT4_TEST_PRESETS: Array<{ id: string; label: string; code: string }> = [
  {
    id: 'immediate-raw',
    label: '1. Immediate Arithmetic RAW',
    code: `# Immediate RAW dependency (EX/MEM -> EX)
ADDI x3, x0, 5
ADDI x1, x0, 10
ADD x2, x1, x3`,
  },
  {
    id: 'one-gap-raw',
    label: '2. 1-Instruction Gap RAW',
    code: `# Dependency with 1 independent instruction in between (MEM/WB -> EX)
ADDI x1, x0, 10
ADDI x3, x0, 5
ADD x2, x1, x3`,
  },
  {
    id: 'multi-gap-raw',
    label: '3. Multiple Independent Gap',
    code: `# Dependency resolved via WB write-before-read (0 stalls/fwd)
ADDI x1, x0, 10
ADDI x3, x0, 5
ADDI x4, x0, 20
ADDI x5, x0, 30
ADD x2, x1, x3`,
  },
  {
    id: 'load-use-raw',
    label: '4. Load-Use Dependency',
    code: `# Load-use hazard: 1 mandatory stall even with forwarding
ADDI x10, x0, 42
ADDI x4, x0, 7
SW x10, 0(x0)
LW x1, 0(x0)
ADD x3, x1, x4`,
  },
  {
    id: 'multi-write-rd',
    label: '5. Multi-Write Same rd (Priority)',
    code: `# Multiple writes to x1: newest value (25) must forward from EX/MEM
ADDI x3, x0, 5
ADDI x1, x0, 10
ADDI x1, x0, 25
ADD x2, x1, x3`,
  },
  {
    id: 'x0-dependency',
    label: '6. x0 Hardwired Zero Dependency',
    code: `# Writes to x0 are ignored; x0 never triggers stalls or forwarding
ADDI x2, x0, 7
ADDI x0, x0, 50
ADD x1, x0, x2`,
  },
  {
    id: 'branch-taken-example',
    label: '7. Branch Taken (Explicit Init)',
    code: `# Branch Taken Example (explicit register initialization)
ADDI x1, x0, 5
ADDI x2, x0, 5
BEQ x1, x2, target
ADDI x3, x0, 1
ADDI x4, x0, 2
target:
ADDI x5, x0, 20`,
  },
  {
    id: 'branch-not-taken-example',
    label: '8. Branch Not Taken (Explicit Init)',
    code: `# Branch Not Taken Example (explicit register initialization)
ADDI x1, x0, 5
ADDI x2, x0, 8
BEQ x1, x2, skip
ADDI x3, x0, 11
ADDI x4, x0, 22
skip:
ADD x5, x3, x4`,
  },
  {
    id: 'loop-branch-experiment',
    label: '9. Loop Branch Prediction Experiment',
    code: `# Repetitive Loop Branch Experiment (3x3 Nested Loop)
ADDI x1, x0, 3
ADDI x3, x0, 0
outer:
ADDI x2, x0, 3
inner:
ADDI x3, x3, 1
ADDI x2, x2, -1
BNE x2, x0, inner
ADDI x1, x1, -1
BNE x1, x0, outer`,
  },
];

interface InstructionMemoryProps {
  scenario: Scenario;
  currentCycle: number;
  isEditing: boolean;
  draftCode: string;
  forwardingEnabled: boolean;
  onChangeForwarding: (enabled: boolean) => void;
  parseErrors: ParseError[];
  runtimeError?: string;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onChangeDraft: (code: string) => void;
  onSelectPreset?: (code: string) => void;
  onAssembleAndSimulate: () => void;
}

export const InstructionMemory: React.FC<InstructionMemoryProps> = ({
  scenario,
  currentCycle,
  isEditing,
  draftCode,
  forwardingEnabled,
  onChangeForwarding,
  parseErrors,
  runtimeError,
  onStartEdit,
  onCancelEdit,
  onChangeDraft,
  onSelectPreset,
  onAssembleAndSimulate,
}) => {
  const [copied, setCopied] = useState(false);

  const displayedCode = isEditing ? draftCode : scenario.code;

  const handleCopy = () => {
    navigator.clipboard.writeText(displayedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Get current active instruction text in IF / ID / EX
  const currentStageState = scenario.hardwareStagesPerCycle?.[currentCycle];
  const normalizeStageInst = (raw?: string): string =>
    (raw || '')
      .replace(/\s*\(fwd[^)]*\)/gi, '')
      .replace(/\s*\((?:Taken|Not Taken|Freeze|Hold)\)/gi, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  const activeIFText = normalizeStageInst(currentStageState?.IF?.instText);
  const activeIDText = normalizeStageInst(currentStageState?.ID?.instText);
  const activeEXText = normalizeStageInst(currentStageState?.EX?.instText);

  const matchesActiveStage = (lineInst: string, stageInst: string): boolean => {
    if (!lineInst || !stageInst) return false;
    if (lineInst === stageInst) return true;
    // Handle predefined scenario shorthand like "BEQ (Taken)" -> "beq"
    if (!stageInst.includes(' ') && lineInst.startsWith(`${stageInst} `)) return true;
    return false;
  };

  const lines = displayedCode.split('\n');

  const highlightLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return <span>&nbsp;</span>;

    // Full comment line
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      return <span className="text-[#64748B] italic font-mono-code">{trimmed}</span>;
    }

    // Branch/Jump label
    if (trimmed.endsWith(':')) {
      return <span className="text-[#B45309] font-semibold">{trimmed}</span>;
    }

    // Split inline comment if present
    const commentMatch = line.match(/^([^#]*)(#.*)$/);
    const codePart = commentMatch ? commentMatch[1] : line;
    const commentPart = commentMatch ? commentMatch[2] : '';

    // Split opcode and operands
    const parts = codePart.split(/(\s+|,|\(|\))/);
    return (
      <>
        {parts.map((part, idx) => {
          const lower = part.toLowerCase();
          if (['addi', 'add', 'sub', 'and', 'or', 'xor', 'sll', 'srl', 'sra', 'slt', 'div', 'divu', 'mul', 'mulh', 'rem', 'remu'].includes(lower)) {
            return <span key={idx} className="text-[#2563EB] font-semibold">{part}</span>;
          }
          if (['lw', 'sw', 'lb', 'sb', 'lh', 'sh'].includes(lower)) {
            return <span key={idx} className="text-[#6D28D9] font-semibold">{part}</span>;
          }
          if (['beq', 'bne', 'blt', 'bge', 'jal', 'jalr'].includes(lower)) {
            return <span key={idx} className="text-[#DC2626] font-semibold">{part}</span>;
          }
          if (['nop'].includes(lower)) {
            return <span key={idx} className="text-[#64748B] italic">{part}</span>;
          }
          if (/^x\d+$/i.test(part) || ['sp', 'ra', 'gp', 'tp', 'zero', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 's0', 's1', 'fp'].includes(lower)) {
            return <span key={idx} className="text-[#15803D] font-medium font-mono-code">{part}</span>;
          }
          if (/^-?\d+$/.test(part) || /^-?0x[0-9a-f]+$/i.test(part)) {
            return <span key={idx} className="text-[#B45309] font-mono-code">{part}</span>;
          }
          return <span key={idx} className="text-[#172033]">{part}</span>;
        })}
        {commentPart && <span className="text-[#64748B] italic ml-1.5">{commentPart}</span>}
      </>
    );
  };

  const executableLineCount = lines.filter((l) => {
    const cleaned = l.split('#')[0].split('//')[0].trim();
    return cleaned.length > 0 && !cleaned.endsWith(':');
  }).length;

  return (
    <div
      id="instruction-memory-panel"
      className="bg-white border border-[#E2E8F0] rounded-md flex flex-col overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      {/* Editor Header */}
      <div className="px-4 py-3 border-b border-[#E2E8F0] bg-white flex justify-between items-center gap-2">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[13px] font-semibold text-[#172033] whitespace-nowrap">
            Assembly Editor
          </h2>
          <span className="text-[11px] text-[#64748B] font-mono-code truncate">
            {isEditing || scenario.isLiveSimulation ? 'custom.s' : 'instruction_memory.s'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isEditing ? (
            <button
              id="btn-view-trace-code"
              type="button"
              onClick={onCancelEdit}
              className="px-2 py-1 text-xs font-medium text-[#475569] hover:text-[#172033] hover:bg-[#F1F5F9] rounded border border-[#E2E8F0] transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3 h-3" />
              <span>Trace View</span>
            </button>
          ) : (
            <button
              id="btn-edit-assembly"
              type="button"
              onClick={onStartEdit}
              className="px-2 py-1 text-xs font-medium text-[#2563EB] hover:bg-[#EFF6FF] rounded border border-[#BFDBFE] transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Pencil className="w-3 h-3" />
              <span>Edit</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy Assembly Code"
            title="Copy Assembly Code"
            className="p-1.5 text-[#64748B] hover:text-[#172033] hover:bg-[#F1F5F9] rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/30"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Forwarding Configuration Bar */}
      <div className="px-4 py-2 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[#475569]">
          Data Forwarding
        </span>
        <div
          id="editor-forwarding-toggle"
          className="inline-flex rounded-md border border-[#E2E8F0] bg-white p-0.5 gap-0.5"
          role="group"
          aria-label="Pipeline Forwarding Configuration"
        >
          <button
            id="btn-fwd-disabled"
            type="button"
            onClick={() => onChangeForwarding(false)}
            aria-pressed={!forwardingEnabled}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              !forwardingEnabled
                ? 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] font-semibold'
                : 'text-[#64748B] hover:text-[#172033] border border-transparent'
            }`}
          >
            Forwarding Disabled
          </button>
          <button
            id="btn-fwd-enabled"
            type="button"
            onClick={() => onChangeForwarding(true)}
            aria-pressed={forwardingEnabled}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              forwardingEnabled
                ? 'bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE] font-semibold'
                : 'text-[#64748B] hover:text-[#172033] border border-transparent'
            }`}
          >
            Forwarding Enabled
          </button>
        </div>
      </div>

      {/* Editable Code Input OR Syntax-Highlighted Live Trace View */}
      {isEditing ? (
        <div className="flex flex-col bg-[#F8FAFC]">
          {/* Hazard Test Case Quick-Load */}
          <div className="px-3.5 py-2 border-b border-[#E2E8F0] bg-white flex items-center justify-between gap-2">
            <label htmlFor="hazard-preset-select" className="text-[11px] font-medium text-[#64748B] whitespace-nowrap">
              Load Test:
            </label>
            <select
              id="hazard-preset-select"
              defaultValue=""
              onChange={(e) => {
                const preset = PROMPT4_TEST_PRESETS.find((p) => p.id === e.target.value);
                if (preset) {
                  if (onSelectPreset) {
                    onSelectPreset(preset.code);
                  } else {
                    onChangeDraft(preset.code);
                  }
                }
                e.target.value = '';
              }}
              className="flex-1 min-w-0 bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2 py-1 text-[11px] text-[#172033] outline-none focus:border-[#2563EB] cursor-pointer"
            >
              <option value="" disabled>
                Select hazard test case...
              </option>
              {PROMPT4_TEST_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex font-mono-code text-xs sm:text-[13px] min-h-[200px] max-h-[280px] overflow-y-auto">
            {/* Line Number Gutter */}
            <div className="py-3 pl-3 pr-2.5 text-[#94A3B8] select-none text-right border-r border-[#E2E8F0] bg-[#F1F5F9]/60 flex flex-col min-w-[36px]">
              {lines.map((_, idx) => (
                <span key={idx} className="text-[11px] leading-6">
                  {idx + 1}
                </span>
              ))}
            </div>

            {/* Monospace Editor Textarea */}
            <textarea
              id="assembly-code-input"
              aria-label="RISC-V Assembly Code Editor"
              value={draftCode}
              onChange={(e) => onChangeDraft(e.target.value)}
              spellCheck={false}
              rows={Math.max(8, lines.length)}
              placeholder={"ADDI x1, x0, 10\nADDI x2, x0, 20\nADD x3, x1, x2"}
              className="flex-1 p-3 bg-transparent text-[#172033] leading-6 outline-none resize-none whitespace-pre overflow-x-auto font-mono-code"
            />
          </div>

          {/* Supported ISA Subset & Assemble Action */}
          <div className="px-3.5 py-2.5 border-t border-[#E2E8F0] bg-white flex flex-col gap-2">
            <div className="text-[11px] text-[#64748B] leading-snug">
              Supported RV32I subset:{' '}
              <span className="font-mono-code text-[#334155]">
                {SUPPORTED_OPCODES.join(', ')}
              </span>
            </div>
            <button
              id="btn-assemble-simulate"
              type="button"
              onClick={onAssembleAndSimulate}
              className="w-full flex items-center justify-center gap-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Assemble &amp; Simulate</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="p-3.5 font-mono-code text-xs sm:text-[13px] text-[#172033] overflow-y-auto max-h-[290px] flex select-text bg-[#F8FAFC]">
          {/* Line Numbers Gutter */}
          <div className="text-[#94A3B8] pr-3 select-none text-right border-r border-[#E2E8F0] mr-3 flex flex-col gap-1 min-w-[24px]">
            {lines.map((_, idx) => (
              <span key={idx} className="text-[11px] leading-6">
                {idx + 1}
              </span>
            ))}
          </div>

          {/* Code Lines */}
          <div className="flex flex-col gap-1 flex-1 overflow-x-auto whitespace-pre">
            {lines.map((line, idx) => {
              const codeWithoutComment = line
                .split('#')[0]
                .split('//')[0]
                .replace(/^[A-Za-z_][A-Za-z0-9_]*\s*:\s*/, '')
                .replace(/\s+/g, ' ')
                .trim()
                .toLowerCase();
              const isMatchable = codeWithoutComment.length > 0 && !codeWithoutComment.endsWith(':');
              const isIF = isMatchable && matchesActiveStage(codeWithoutComment, activeIFText);
              const isID = isMatchable && matchesActiveStage(codeWithoutComment, activeIDText);
              const isEX = isMatchable && matchesActiveStage(codeWithoutComment, activeEXText);

              const isIDStalled =
                isID &&
                ((currentStageState?.ID?.status || '').toLowerCase().includes('hazard') ||
                  (currentStageState?.ID?.status || '').toLowerCase().includes('stall'));
              const isEXForwarding =
                isEX && (currentStageState?.activeForwarding?.length ?? 0) > 0;

              let rowBg = 'px-1.5';
              let stageTag = null;

              if (isIF) {
                rowBg = 'bg-[#EFF6FF] ring-1 ring-inset ring-[#BFDBFE] px-1.5 rounded';
                stageTag = (
                  <span className="text-[10px] font-semibold text-[#1D4ED8] ml-2 font-mono-code shrink-0">
                    IF
                  </span>
                );
              } else if (isIDStalled) {
                rowBg = 'bg-[#FFFBEB] ring-1 ring-inset ring-[#F59E0B] px-1.5 rounded';
                stageTag = (
                  <span className="text-[10px] font-semibold text-[#B45309] ml-2 font-mono-code shrink-0">
                    STALL
                  </span>
                );
              } else if (isID) {
                rowBg = 'bg-[#F0FDF4] ring-1 ring-inset ring-[#BBF7D0] px-1.5 rounded';
                stageTag = (
                  <span className="text-[10px] font-semibold text-[#15803D] ml-2 font-mono-code shrink-0">
                    ID
                  </span>
                );
              } else if (isEXForwarding) {
                rowBg = 'bg-[#F5F3FF] ring-1 ring-inset ring-[#C4B5FD] px-1.5 rounded';
                stageTag = (
                  <span className="text-[10px] font-semibold text-[#6D28D9] ml-2 font-mono-code shrink-0">
                    EX·FWD
                  </span>
                );
              } else if (isEX) {
                rowBg = 'bg-[#FFFBEB] ring-1 ring-inset ring-[#FDE68A] px-1.5 rounded';
                stageTag = (
                  <span className="text-[10px] font-semibold text-[#B45309] ml-2 font-mono-code shrink-0">
                    EX
                  </span>
                );
              }

              return (
                <div
                  key={idx}
                  className={`flex items-center justify-between transition-colors leading-6 ${rowBg}`}
                >
                  <div className="flex items-center">
                    {highlightLine(line)}
                  </div>
                  {stageTag}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Parse / Runtime Error Feedback */}
      {(parseErrors.length > 0 || runtimeError) && (
        <div
          id="assembly-error-panel"
          role="alert"
          className="px-3.5 py-2.5 border-t border-[#FECACA] bg-[#FEF2F2] text-xs text-[#DC2626] flex flex-col gap-1.5"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{parseErrors.length > 0 ? 'Assembly Error' : 'Execution Fault'}</span>
          </div>
          {parseErrors.map((err, i) => (
            <div key={i} className="font-mono-code text-[11px] leading-snug text-[#991B1B]">
              Line {err.line}: {err.message}
            </div>
          ))}
          {runtimeError && (
            <div className="font-mono-code text-[11px] leading-snug text-[#991B1B]">
              {runtimeError}
            </div>
          )}
        </div>
      )}

      {/* Editor Status Footer */}
      <div className="px-4 py-2 border-t border-[#E2E8F0] bg-white text-[11px] font-mono-code text-[#64748B] flex justify-between items-center">
        <span>{scenario.isLiveSimulation ? 'Engine: Live RV32I' : 'ISA: RV32I'}</span>
        <span>{executableLineCount} {executableLineCount === 1 ? 'instruction' : 'instructions'}</span>
      </div>
    </div>
  );
};
