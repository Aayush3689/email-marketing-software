import { createContext, useContext } from 'react';

export interface WorkspaceLayoutContextValue {
  fullScreen: boolean;
  setFullScreen: (full: boolean) => void;
}

export const WorkspaceLayoutContext = createContext<WorkspaceLayoutContextValue>({
  fullScreen: false,
  setFullScreen: () => undefined,
});

export function useWorkspaceLayout() {
  return useContext(WorkspaceLayoutContext);
}
