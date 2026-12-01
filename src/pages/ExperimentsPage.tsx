import React from 'react';
import { ExperimentLabView } from '../components/ExperimentLabView';

export const ExperimentsPage: React.FC = () => {
  return (
    <div id="experiments-page" className="flex flex-col flex-1 min-w-0">
      <ExperimentLabView />
    </div>
  );
};
