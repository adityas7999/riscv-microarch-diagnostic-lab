export type AppPageId = 'overview' | 'pipeline' | 'scheduler' | 'experiments';

export interface NavPageDefinition {
  id: AppPageId;
  label: string;
  hash: string;
}

export const NAV_PAGES: readonly NavPageDefinition[] = [
  { id: 'overview', label: 'Overview', hash: '#overview' },
  { id: 'pipeline', label: 'Pipeline Lab', hash: '#pipeline' },
  { id: 'scheduler', label: 'Instruction Scheduler', hash: '#scheduler' },
  { id: 'experiments', label: 'Performance Experiments', hash: '#experiments' },
] as const;

export function parsePageFromHash(hash: string): AppPageId {
  const normalized = hash.trim().toLowerCase();
  const match = NAV_PAGES.find((p) => p.hash === normalized);
  return match ? match.id : 'overview';
}
