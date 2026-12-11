/**
 * The current diagram's link to a local folder, if it has one (LuxDBDiagram).
 *
 * Purpose: lets the menu offer "Save to folder…" and the dialog update the link after saving.
 * The link itself is kept by the folder workspace (`src/context/folder-workspace-context/`),
 * which also saves changes into the folder on its own.
 */
import { useFolderWorkspace } from './use-folder-workspace';

export const useFolderLink = () => {
    const { source, update } = useFolderWorkspace();
    return { source, update };
};
