/**
 * Provider for the open diagram's managed folder (LuxDBDiagram); see `folder-workspace-context.tsx`.
 */
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useChartDB } from '@/hooks/use-chartdb';
import { useToast } from '@/components/toast/use-toast';
import type { Diagram } from '@/lib/domain/diagram';
import {
    asRepoSource,
    saveChangesToFolder,
    type FolderSource,
} from '@/lib/areas/folder-source';
import {
    readDBMLFilesFromHandle,
    type FolderDirectoryHandle,
} from '@/lib/areas/folder-access';
import {
    folderChangesOnDisk,
    keepDiagramChanges,
    planFolderSync,
    reloadFolderIntoDiagram,
    type FolderFileOnDisk,
} from '@/lib/areas/folder-workspace';
import { analyzeRepoChanges } from '@/lib/github/repo-in-place';
import {
    getFolderSource,
    saveFolderSource,
} from '@/lib/github/repo-source-store';
import {
    folderWorkspaceContext,
    initialFolderWorkspaceState as initialState,
    type FolderWorkspaceContext,
    type FolderWorkspaceState,
} from './folder-workspace-context';

/** Wait after the last diagram change before writing. */
const SAVE_DELAY_MS = 1500;
/** How often the folder is read while the page is visible. */
const POLL_MS = 3000;

const readAll = (source: FolderSource): Promise<FolderFileOnDisk[]> =>
    readDBMLFilesFromHandle(source.handle as unknown as FolderDirectoryHandle);

const hasWriteAccess = async (source: FolderSource): Promise<boolean> => {
    const handle = source.handle;
    if (!handle.queryPermission) return true;
    return (await handle.queryPermission({ mode: 'readwrite' })) === 'granted';
};

export const FolderWorkspaceProvider: React.FC<React.PropsWithChildren> = ({
    children,
}) => {
    const { t } = useTranslation();
    const { toast } = useToast();
    const { diagramId, currentDiagram, updateDiagramData } = useChartDB();
    const [state, setState] = useState<FolderWorkspaceState>(initialState);

    const sourceRef = useRef<FolderSource | null>(null);
    const diagramRef = useRef<Diagram>(currentDiagram);
    diagramRef.current = currentDiagram;
    const busyRef = useRef(false);
    // The diagram object last compared with the folder; skips the work when nothing changed.
    const checkedDiagramRef = useRef<Diagram | null>(null);
    const conflictsRef = useRef<string[]>([]);

    const setSource = useCallback(async (next: FolderSource) => {
        sourceRef.current = next;
        await saveFolderSource(next);
        setState((current) => ({ ...current, source: next }));
    }, []);

    // Load the link of the diagram being opened.
    useEffect(() => {
        sourceRef.current = null;
        checkedDiagramRef.current = null;
        conflictsRef.current = [];
        setState(initialState);
        if (!diagramId) return;
        let active = true;
        getFolderSource(diagramId)
            .then((found) => {
                if (!active || !found) return;
                sourceRef.current = found;
                setState({ ...initialState, source: found });
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, [diagramId]);

    const sync = useCallback(
        async (options: { force?: boolean } = {}) => {
            const source = sourceRef.current;
            if (!source || busyRef.current) return;
            if (source.diagramId !== diagramRef.current.id) return;
            busyRef.current = true;
            try {
                if (!(await hasWriteAccess(source))) {
                    setState((current) => ({
                        ...current,
                        status: 'permission',
                    }));
                    return;
                }
                const diagram = diagramRef.current;
                const onDisk = await readAll(source);
                const diskChanges = folderChangesOnDisk(source, onDisk);
                if (
                    !options.force &&
                    diskChanges.size === 0 &&
                    checkedDiagramRef.current === diagram
                ) {
                    return;
                }

                const analysis = await analyzeRepoChanges(
                    diagram,
                    asRepoSource(source)
                );
                const plan = planFolderSync(analysis.changes, diskChanges);
                let current = source;
                const conflicts = [...plan.conflicts];

                if (plan.write.length > 0) {
                    setState((s) => ({ ...s, status: 'saving' }));
                    const saved = await saveChangesToFolder(
                        diagram,
                        current,
                        plan.write
                    );
                    conflicts.push(...saved.conflicts);
                    if (saved.written.length > 0) {
                        current = saved.source;
                        await setSource(current);
                    }
                }

                // Reading the folder back replaces the diagram's schema from the files, so it
                // waits while any of the diagram's own changes are not in the files yet.
                let reloaded = false;
                if (
                    plan.reload.length > 0 &&
                    conflicts.length === 0 &&
                    plan.review.length === 0
                ) {
                    const fresh = await readAll(current);
                    const result = await reloadFolderIntoDiagram({
                        diagram: diagramRef.current,
                        source: current,
                        onDisk: fresh,
                    });
                    await updateDiagramData(result.diagram, {
                        forceUpdateStorage: true,
                    });
                    current = result.source;
                    await setSource(current);
                    reloaded = true;
                    toast({
                        title: t('luxdb.workspace.reloaded', {
                            count: plan.reload.length,
                            files: plan.reload.join(', '),
                        }),
                    });
                }

                if (!reloaded) checkedDiagramRef.current = diagram;
                conflictsRef.current = conflicts;
                const writtenPaths = new Set(plan.write.map((c) => c.path));
                setState((s) => ({
                    ...s,
                    status: conflicts.length > 0 ? 'conflict' : 'saved',
                    error: null,
                    conflicts,
                    review: plan.review,
                    pending: analysis.changes
                        .filter(
                            (change) =>
                                change.selected &&
                                !writtenPaths.has(change.path)
                        )
                        .map((change) => change.path),
                    lastSyncedAt: Date.now(),
                }));
            } catch (error) {
                setState((s) => ({
                    ...s,
                    status: 'error',
                    error:
                        error instanceof Error ? error.message : String(error),
                }));
            } finally {
                busyRef.current = false;
            }
        },
        [setSource, updateDiagramData, toast, t]
    );

    // Write a little after the diagram stops changing.
    useEffect(() => {
        if (!state.source) return;
        const timer = window.setTimeout(() => void sync(), SAVE_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [currentDiagram, state.source, sync]);

    // Read the folder regularly while the page is visible, and when it regains focus.
    useEffect(() => {
        if (!state.source) return;
        const tick = () => {
            if (document.visibilityState === 'visible') void sync();
        };
        const timer = window.setInterval(tick, POLL_MS);
        window.addEventListener('focus', tick);
        document.addEventListener('visibilitychange', tick);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('focus', tick);
            document.removeEventListener('visibilitychange', tick);
        };
    }, [state.source, sync]);

    const allowAccess = useCallback(async () => {
        const source = sourceRef.current;
        if (!source?.handle.requestPermission) return;
        const granted =
            (await source.handle.requestPermission({ mode: 'readwrite' })) ===
            'granted';
        if (granted) await sync({ force: true });
    }, [sync]);

    const keepMine = useCallback(async () => {
        const source = sourceRef.current;
        if (!source || conflictsRef.current.length === 0) return;
        const onDisk = await readAll(source);
        await setSource(
            keepDiagramChanges(source, conflictsRef.current, onDisk)
        );
        await sync({ force: true });
    }, [setSource, sync]);

    const takeFolders = useCallback(async () => {
        const source = sourceRef.current;
        if (!source || busyRef.current) return;
        busyRef.current = true;
        try {
            const result = await reloadFolderIntoDiagram({
                diagram: diagramRef.current,
                source,
                onDisk: await readAll(source),
            });
            await updateDiagramData(result.diagram, {
                forceUpdateStorage: true,
            });
            await setSource(result.source);
            conflictsRef.current = [];
            setState((s) => ({ ...s, conflicts: [], status: 'saved' }));
        } catch (error) {
            setState((s) => ({
                ...s,
                status: 'error',
                error: error instanceof Error ? error.message : String(error),
            }));
        } finally {
            busyRef.current = false;
        }
    }, [setSource, updateDiagramData]);

    const update = useCallback(
        async (next: FolderSource) => {
            await setSource(next);
            checkedDiagramRef.current = null;
        },
        [setSource]
    );

    const syncNow = useCallback(() => sync({ force: true }), [sync]);

    const fileText = useCallback(
        (path: string) =>
            sourceRef.current?.files.find((file) => file.path === path)
                ?.content ?? null,
        []
    );

    const value = useMemo<FolderWorkspaceContext>(
        () => ({
            ...state,
            update,
            allowAccess,
            keepMine,
            takeFolders,
            syncNow,
            fileText,
        }),
        [state, update, allowAccess, keepMine, takeFolders, syncNow, fileText]
    );

    return (
        <folderWorkspaceContext.Provider value={value}>
            {children}
        </folderWorkspaceContext.Provider>
    );
};
