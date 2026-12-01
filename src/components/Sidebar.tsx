import React from 'react';
import {
  BookOpen,
  Cpu,
  FlaskConical,
  GitFork,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { AppPageId, NAV_PAGES } from '../navigation/routes';

interface SidebarProps {
  activePage: AppPageId;
  onSelectPage: (page: AppPageId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onSetMobileOpen: (open: boolean) => void;
}

const PAGE_ICONS: Record<AppPageId, React.ComponentType<{ className?: string }>> = {
  overview: BookOpen,
  pipeline: Cpu,
  scheduler: GitFork,
  experiments: FlaskConical,
};

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onSelectPage,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onSetMobileOpen,
}) => {
  const renderNavLinks = (isCollapsed: boolean, onAfterSelect?: () => void) => (
    <nav aria-label="Primary Navigation" className="flex flex-col gap-1 p-2.5 flex-1">
      {NAV_PAGES.map((page) => {
        const Icon = PAGE_ICONS[page.id];
        const isActive = activePage === page.id;

        return (
          <button
            key={page.id}
            id={`nav-${page.id}`}
            type="button"
            onClick={() => {
              onSelectPage(page.id);
              onAfterSelect?.();
            }}
            aria-current={isActive ? 'page' : undefined}
            title={isCollapsed ? page.label : undefined}
            className={`w-full flex items-center gap-2.5 rounded-md border text-xs transition-colors cursor-pointer ${
              isCollapsed ? 'justify-center px-2 py-2.5' : 'px-3 py-2 text-left'
            } ${
              isActive
                ? 'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE] font-semibold'
                : 'bg-transparent text-[#334155] border-transparent hover:bg-[#F8FAFC] hover:text-[#172033]'
            }`}
          >
            <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#2563EB]' : 'text-[#64748B]'}`} />
            {!isCollapsed && <span className="truncate">{page.label}</span>}
          </button>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Mobile Top Bar (< lg) */}
      <div className="lg:hidden bg-white border-b border-[#E2E8F0] px-4 py-2.5 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 bg-[#EFF6FF] border border-[#BFDBFE] rounded-md flex items-center justify-center shrink-0 text-[#2563EB]">
            <Cpu className="w-4 h-4" />
          </div>
          <span className="text-sm font-semibold text-[#172033] truncate">
            CPU Microarchitecture Simulator
          </span>
        </div>
        <button
          id="btn-mobile-menu"
          type="button"
          onClick={() => onSetMobileOpen(!mobileOpen)}
          aria-label="Toggle Navigation Menu"
          aria-expanded={mobileOpen}
          className="p-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:text-[#172033] cursor-pointer"
        >
          {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#0F172A]/25"
            onClick={() => onSetMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] bg-white border-r border-[#E2E8F0] h-full flex flex-col z-10">
            <div className="px-4 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#172033] truncate">
                CPU Microarchitecture Simulator
              </span>
              <button
                type="button"
                onClick={() => onSetMobileOpen(false)}
                aria-label="Close Navigation Menu"
                className="p-1 rounded text-[#64748B] hover:text-[#172033] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderNavLinks(false, () => onSetMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Desktop Persistent Collapsible Left Sidebar */}
      <aside
        id="app-sidebar"
        className={`hidden lg:flex flex-col bg-white border-r border-[#E2E8F0] shrink-0 sticky top-0 h-screen transition-[width] duration-150 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        {/* Sidebar Header with Project Title & Collapse Button */}
        <div
          className={`border-b border-[#E2E8F0] flex items-center ${
            collapsed ? 'justify-center px-2 py-3.5' : 'justify-between px-3.5 py-3.5 gap-2'
          }`}
        >
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 bg-[#EFF6FF] border border-[#BFDBFE] rounded-md flex items-center justify-center shrink-0 text-[#2563EB]">
                <Cpu className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-[#172033] leading-snug">
                  CPU Microarchitecture Simulator
                </div>
              </div>
            </div>
          )}

          <button
            id="btn-collapse-sidebar"
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            aria-label={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            className="p-1.5 rounded-md text-[#64748B] hover:text-[#172033] hover:bg-[#F8FAFC] transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {renderNavLinks(collapsed)}

        {!collapsed && (
          <div className="px-4 py-3 border-t border-[#E2E8F0] text-[11px] text-[#64748B] font-mono-code">
            RV32I · 5-Stage In-Order
          </div>
        )}
      </aside>
    </>
  );
};
