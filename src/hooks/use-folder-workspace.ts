import { useContext } from 'react';
import { folderWorkspaceContext } from '@/context/folder-workspace-context/folder-workspace-context';

/** The open diagram's managed folder (LuxDBDiagram). */
export const useFolderWorkspace = () => useContext(folderWorkspaceContext);
