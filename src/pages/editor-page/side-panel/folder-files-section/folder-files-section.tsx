/**
 * Files panel (LuxDBDiagram).
 *
 * Purpose: for a diagram that manages a folder, lists the folder's `.dbml` files with the Area
 * each one is and its state, says whether everything is saved, and is where a file changed both
 * here and in the folder is settled. New files are added here too: a new file is a new Area,
 * written into the folder once it shows a table.
 * Scope: shows and settles; the saving and reading itself is the folder workspace's
 * (`src/context/folder-workspace-context/`).
 */
import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AlertTriangle,
    CheckCircle2,
    FileCode2,
    FilePlus2,
    Loader2,
    Lock,
    RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/button/button';
import { Input } from '@/components/input/input';
import { CodeSnippet } from '@/components/code-snippet/code-snippet';
import { setupDBMLLanguage } from '@/components/code-snippet/languages/dbml-language';
import { EmptyState } from '@/components/empty-state/empty-state';
import { useChartDB } from '@/hooks/use-chartdb';
import { useAreaView } from '@/hooks/use-area-view';
import { useTheme } from '@/hooks/use-theme';
import { useFolderWorkspace } from '@/hooks/use-folder-workspace';
import { cn } from '@/lib/utils';
import { fileStem } from '@/lib/areas/dbml-folder';

type FileState =
    | 'saved'
    | 'pending'
    | 'conflict'
    | 'review'
    | 'left_out'
    | 'not_written';

interface FileRow {
    path: string;
    state: FileState;
    areaId?: string;
    areaName?: string;
    color?: string;
    tableCount: number;
}

const normalizeFileName = (value: string): string | null => {
    const trimmed = value.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!trimmed || trimmed.split('/').some((part) => part === '..'))
        return null;
    return /\.dbml$/i.test(trimmed) ? trimmed : `${trimmed}.dbml`;
};

export const FolderFilesSection: React.FC = () => {
    const { t } = useTranslation();
    const { areaViews, createAreaView, readonly } = useChartDB();
    const { selectAreaView } = useAreaView();
    const { effectiveTheme } = useTheme();
    const workspace = useFolderWorkspace();
    const { source } = workspace;
    const [viewing, setViewing] = useState<string | null>(null);
    const [newName, setNewName] = useState<string | null>(null);

    const rows = useMemo((): FileRow[] => {
        if (!source) return [];
        const conflicts = new Set(workspace.conflicts);
        const review = new Set(workspace.review.map((change) => change.path));
        const pending = new Set(workspace.pending);
        const areaFor = (path: string) =>
            areaViews.find(
                (view) => view.fileName?.toLowerCase() === path.toLowerCase()
            );
        const stateFor = (path: string, onDisk: boolean, selected = true) =>
            conflicts.has(path)
                ? 'conflict'
                : review.has(path)
                  ? 'review'
                  : pending.has(path)
                    ? 'pending'
                    : !onDisk
                      ? 'not_written'
                      : selected
                        ? 'saved'
                        : 'left_out';
        const result: FileRow[] = source.files.map((file) => {
            const area = areaFor(file.path);
            return {
                path: file.path,
                state: stateFor(file.path, true, file.selected),
                areaId: area?.id,
                areaName: area?.name,
                color: area?.color,
                tableCount: area?.tables.length ?? 0,
            };
        });
        // Areas whose file is not in the folder yet.
        for (const view of areaViews) {
            if (
                !view.fileName ||
                result.some(
                    (row) =>
                        row.path.toLowerCase() === view.fileName?.toLowerCase()
                )
            ) {
                continue;
            }
            result.push({
                path: view.fileName,
                state: stateFor(view.fileName, false),
                areaId: view.id,
                areaName: view.name,
                color: view.color,
                tableCount: view.tables.length,
            });
        }
        return result.sort((a, b) => a.path.localeCompare(b.path));
    }, [
        source,
        areaViews,
        workspace.conflicts,
        workspace.review,
        workspace.pending,
    ]);

    const addFile = useCallback(async () => {
        const fileName = normalizeFileName(newName ?? '');
        if (!fileName) return;
        const exists = rows.some(
            (row) => row.path.toLowerCase() === fileName.toLowerCase()
        );
        if (!exists) {
            const area = await createAreaView({
                name: fileStem(fileName),
                fileName,
            });
            selectAreaView(area.id);
        }
        setNewName(null);
    }, [newName, rows, createAreaView, selectAreaView]);

    if (!source) {
        return (
            <section className="flex flex-1 flex-col px-2">
                <div className="py-1 text-sm font-semibold">
                    {t('luxdb.workspace.title')}
                </div>
                <EmptyState
                    title={t('luxdb.workspace.not_linked_title')}
                    description={t('luxdb.workspace.not_linked_description')}
                    className="mt-12"
                />
            </section>
        );
    }

    const viewingText = viewing ? workspace.fileText(viewing) : null;

    return (
        <section
            className="flex flex-1 flex-col overflow-hidden px-2"
            data-testid="folder-files-section"
        >
            <div className="flex items-center justify-between gap-2 py-1">
                <div className="min-w-0 truncate text-sm font-semibold">
                    {source.name}
                </div>
                <div className="flex gap-1">
                    <Button
                        variant="ghost"
                        className="size-8 p-0"
                        title={t('luxdb.workspace.sync_now')}
                        onClick={() => void workspace.syncNow()}
                    >
                        <RefreshCw className="size-4" />
                    </Button>
                    {!readonly ? (
                        <Button
                            variant="secondary"
                            className="h-8 p-2 text-xs"
                            onClick={() => setNewName('')}
                        >
                            <FilePlus2 className="h-4" />
                            {t('luxdb.workspace.new_file')}
                        </Button>
                    ) : null}
                </div>
            </div>

            <StatusLine />

            {newName !== null ? (
                <form
                    className="flex gap-1 py-1"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void addFile();
                    }}
                >
                    <Input
                        autoFocus
                        className="h-8 text-xs"
                        placeholder={t('luxdb.workspace.new_file_placeholder')}
                        value={newName}
                        onChange={(event) => setNewName(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Escape') setNewName(null);
                        }}
                    />
                    <Button
                        type="submit"
                        className="h-8 text-xs"
                        disabled={!normalizeFileName(newName)}
                    >
                        {t('luxdb.workspace.add')}
                    </Button>
                </form>
            ) : null}

            <div
                className={cn(
                    'flex flex-col gap-1 overflow-y-auto py-1',
                    viewing ? 'max-h-[45%] shrink-0' : 'flex-1'
                )}
            >
                {rows.map((row) => (
                    <div
                        key={row.path}
                        className={cn(
                            'flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs',
                            viewing === row.path && 'bg-accent/60'
                        )}
                    >
                        <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{
                                backgroundColor: row.color ?? 'transparent',
                                border: row.color
                                    ? undefined
                                    : '1px solid currentColor',
                            }}
                        />
                        <button
                            type="button"
                            className="flex min-w-0 flex-1 flex-col text-left"
                            onClick={() =>
                                row.areaId
                                    ? selectAreaView(row.areaId)
                                    : undefined
                            }
                            title={
                                row.areaId
                                    ? t('luxdb.workspace.open_area')
                                    : undefined
                            }
                        >
                            <span className="truncate font-medium">
                                {row.path}
                            </span>
                            <span className="truncate text-muted-foreground">
                                {row.areaName
                                    ? t('luxdb.workspace.area_tables', {
                                          name: row.areaName,
                                          count: row.tableCount,
                                      })
                                    : t('luxdb.workspace.no_area')}
                            </span>
                        </button>
                        <FileStateBadge state={row.state} />
                        {row.state !== 'not_written' ? (
                            <Button
                                variant="ghost"
                                className="size-7 shrink-0 p-0"
                                title={t('luxdb.workspace.show_text')}
                                onClick={() =>
                                    setViewing((current) =>
                                        current === row.path ? null : row.path
                                    )
                                }
                            >
                                <FileCode2 className="size-4" />
                            </Button>
                        ) : null}
                    </div>
                ))}
            </div>

            {viewing && viewingText !== null ? (
                <div className="flex flex-1 flex-col overflow-hidden pb-2">
                    <p className="pb-1 text-xs text-muted-foreground">
                        {t('luxdb.workspace.text_hint', { file: viewing })}
                    </p>
                    <CodeSnippet
                        code={viewingText}
                        language="dbml"
                        className="my-0.5 flex-1"
                        editorProps={{
                            height: '100%',
                            defaultLanguage: 'dbml',
                            beforeMount: setupDBMLLanguage,
                            theme:
                                effectiveTheme === 'dark'
                                    ? 'dbml-dark'
                                    : 'dbml-light',
                            options: {
                                wordWrap: 'off',
                                mouseWheelZoom: false,
                                readOnly: true,
                            },
                        }}
                    />
                </div>
            ) : null}
        </section>
    );
};

const FileStateBadge: React.FC<{ state: FileState }> = ({ state }) => {
    const { t } = useTranslation();
    return (
        <span
            className={cn(
                'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                state === 'saved' &&
                    'bg-green-500/10 text-green-700 dark:text-green-400',
                state === 'pending' &&
                    'bg-sky-500/10 text-sky-700 dark:text-sky-400',
                (state === 'conflict' || state === 'review') &&
                    'bg-amber-500/15 text-amber-700 dark:text-amber-400',
                (state === 'left_out' || state === 'not_written') &&
                    'bg-muted text-muted-foreground'
            )}
        >
            {t(`luxdb.workspace.state.${state}`)}
        </span>
    );
};

const StatusLine: React.FC = () => {
    const { t } = useTranslation();
    const workspace = useFolderWorkspace();

    if (workspace.status === 'permission') {
        return (
            <div className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
                <span className="flex items-center gap-1.5">
                    <Lock className="size-3.5" />
                    {t('luxdb.workspace.permission')}
                </span>
                <Button
                    className="h-7 text-xs"
                    onClick={() => void workspace.allowAccess()}
                >
                    {t('luxdb.workspace.allow_access')}
                </Button>
            </div>
        );
    }
    if (workspace.status === 'conflict') {
        return (
            <div className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
                <span className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    {t('luxdb.workspace.conflict', {
                        count: workspace.conflicts.length,
                        files: workspace.conflicts.join(', '),
                    })}
                </span>
                <div className="flex gap-1">
                    <Button
                        className="h-7 flex-1 text-xs"
                        onClick={() => void workspace.keepMine()}
                    >
                        {t('luxdb.workspace.keep_mine')}
                    </Button>
                    <Button
                        variant="outline"
                        className="h-7 flex-1 text-xs"
                        onClick={() => void workspace.takeFolders()}
                    >
                        {t('luxdb.workspace.take_folders')}
                    </Button>
                </div>
            </div>
        );
    }
    if (workspace.status === 'error') {
        return (
            <div className="flex items-start gap-1.5 rounded-md border border-red-500/40 bg-red-500/10 p-2 text-xs">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">
                    {t('luxdb.workspace.error', { error: workspace.error })}
                </span>
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
                {workspace.status === 'saving' ? (
                    <Loader2 className="size-3.5 animate-spin" />
                ) : (
                    <CheckCircle2 className="size-3.5 text-green-600" />
                )}
                {workspace.status === 'saving'
                    ? t('luxdb.workspace.saving')
                    : workspace.pending.length > 0
                      ? t('luxdb.workspace.pending')
                      : t('luxdb.workspace.saved')}
            </span>
            {workspace.review.length > 0 ? (
                <span className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    {t('luxdb.workspace.review', {
                        count: workspace.review.length,
                        files: workspace.review
                            .map((change) => change.path)
                            .join(', '),
                    })}
                </span>
            ) : null}
        </div>
    );
};
