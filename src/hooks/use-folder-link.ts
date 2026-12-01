/**
 * The current diagram's link to a local folder, if it has one (LuxDBDiagram).
 *
 * Purpose: lets the menu offer "Save to folder…" and the dialog update the link after saving.
 */
import { useCallback, useEffect, useState } from 'react';
import { useChartDB } from './use-chartdb';
import type { FolderSource } from '@/lib/areas/folder-source';
import {
    getFolderSource,
    saveFolderSource,
} from '@/lib/github/repo-source-store';

export const useFolderLink = () => {
    const { diagramId } = useChartDB();
    const [source, setSource] = useState<FolderSource | null>(null);

    useEffect(() => {
        setSource(null);
        if (!diagramId) return;
        let current = true;
        getFolderSource(diagramId)
            .then((found) => current && setSource(found))
            .catch(() => current && setSource(null));
        return () => {
            current = false;
        };
    }, [diagramId]);

    const update = useCallback(async (next: FolderSource) => {
        await saveFolderSource(next);
        setSource(next);
    }, []);

    return { source, update };
};
