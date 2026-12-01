import React, { useEffect, useState, useCallback } from 'react';
import { Sidebar } from './components/Sidebar';
import { AppPageId, NAV_PAGES, parsePageFromHash } from './navigation/routes';
import { OverviewPage } from './pages/OverviewPage';
import { PipelineLabPage } from './pages/PipelineLabPage';
import { SchedulerPage } from './pages/SchedulerPage';
import { ExperimentsPage } from './pages/ExperimentsPage';

export default function App() {
  const [activePage, setActivePage] = useState<AppPageId>(() =>
    typeof window !== 'undefined' ? parsePageFromHash(window.location.hash) : 'overview'
  );
  const [visitedPages, setVisitedPages] = useState<Set<AppPageId>>(
    () => new Set([typeof window !== 'undefined' ? parsePageFromHash(window.location.hash) : 'overview'])
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const navigateTo = useCallback((page: AppPageId) => {
    setActivePage(page);
    setVisitedPages((prev) => {
      if (prev.has(page)) return prev;
      const next = new Set(prev);
      next.add(page);
      return next;
    });

    if (typeof window !== 'undefined') {
      const targetHash = NAV_PAGES.find((p) => p.id === page)?.hash ?? '#overview';
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      const nextPage = parsePageFromHash(window.location.hash);
      setActivePage(nextPage);
      setVisitedPages((prev) => {
        if (prev.has(nextPage)) return prev;
        const next = new Set(prev);
        next.add(nextPage);
        return next;
      });
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  return (
    <div className="min-h-screen bg-[#F6F8FA] text-[#172033] flex flex-col lg:flex-row font-sans selection:bg-[#DBEAFE] selection:text-[#172033]">
      <Sidebar
        activePage={activePage}
        onSelectPage={navigateTo}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onSetMobileOpen={setMobileMenuOpen}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {activePage === 'overview' && <OverviewPage onNavigate={navigateTo} />}

        {visitedPages.has('pipeline') && (
          <div className={activePage === 'pipeline' ? 'flex flex-col flex-1 min-w-0' : 'hidden'}>
            <PipelineLabPage isActive={activePage === 'pipeline'} />
          </div>
        )}

        {visitedPages.has('scheduler') && (
          <div className={activePage === 'scheduler' ? 'flex flex-col flex-1 min-w-0' : 'hidden'}>
            <SchedulerPage />
          </div>
        )}

        {visitedPages.has('experiments') && (
          <div className={activePage === 'experiments' ? 'flex flex-col flex-1 min-w-0' : 'hidden'}>
            <ExperimentsPage />
          </div>
        )}
      </div>
    </div>
  );
}
