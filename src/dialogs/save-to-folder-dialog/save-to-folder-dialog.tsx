/**
 * Save to folder (LuxDBDiagram).
 *
 * Purpose: for a diagram opened from a local folder (Edge and Chrome), shows which of its files
 * changed, each as a side-by-side diff with the folder's copy, and writes the ticked files
 * straight back into the folder. Changed files are edited in place, as Save to repository does.
 * Scope: unchanged files are never written; files of deleted Areas are listed, never deleted. A
 * file changed in the folder since the diagram read it is not written, and is named.
 */
import React, {
    Suspense,
    useCallback,
    useEffect,
    useMemo,
    useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/dialog/dialog';
import { Button } from '@/components/button/button';
import { Checkbox } from '@/components/checkbox/checkbox';
import { Spinner } from '@/components/spinner/spinner';
import { DiffEditor } from '@/components/code-snippet/code-snippet';
import { setupDBMLLanguage } from '@/components/code-snippet/languages/dbml-language';
import { useChartDB } from '@/hooks/use-chartdb';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import type { RepoChanges } from '@/lib/github/repo-changes';
import { analyzeRepoChanges } from '@/lib/github/repo-in-place';
import {
    asRepoSource,
    ensureWritePermission,
    saveChangesToFolder,
    type FolderSource,
} from '@/lib/areas/folder-source';

export interface SaveToFolderDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    source: FolderSource;
    onSourceChange: (source: FolderSource) => Promise<void>;
}

type Outcome = { written: string[]; conflicts: string[] };

const selection = (analysis: RepoChanges) =>
    Object.fromEntries(
        analysis.changes.map((change) => [change.path, change.selected])
    );

export const SaveToFolderDialog: React.FC<SaveToFolderDialogProps> = ({
    open,
    onOpenChange,
    source,
    onSourceChange,
}) => {
    const { t } = useTranslation();
    const { currentDiagram } = useChartDB();
    const { effectiveTheme } = useTheme();
    const [analysis, setAnalysis] = useState<RepoChanges | null>(null);
    const [analysisError, setAnalysisError] = useState<string | null>(null);
    const [selected, setSelected] = useState<Record<string, boolean>>({});
    const [activePath, setActivePath] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [outcome, setOutcome] = useState<Outcome | null>(null);

    // Work out the changes each time the dialog opens.
    useEffect(() => {
        if (!open) return;
        setOutcome(null);
        setError(null);
        setAnalysis(null);
        setAnalysisError(null);
        let cancelled = false;
        analyzeRepoChanges(currentDiagram, asRepoSource(source))
            .then((result) => {
                if (cancelled) return;
                setAnalysis(result);
                setSelected(selection(result));
                setActivePath(result.changes[0]?.path ?? null);
            })
            .catch((caught: unknown) => {
                if (cancelled) return;
                setAnalysisError(
                    caught instanceof Error ? caught.message : String(caught)
                );
            });
        return () => {
            cancelled = true;
        };
        // Only when the dialog opens: the diagram does not change while it is open.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const ticked = useMemo(
        () => analysis?.changes.filter((change) => selected[change.path]) ?? [],
        [analysis, selected]
    );
    const active = analysis?.changes.find(
        (change) => change.path === activePath
    );

    const save = useCallback(async () => {
        if (ticked.length === 0) return;
        setBusy(true);
        setError(null);
        setOutcome(null);
        try {
            if (!(await ensureWritePermission(source.handle))) {
                setError(t('luxdb.folder.save.permission_denied'));
                return;
            }
            const result = await saveChangesToFolder(
                currentDiagram,
                source,
                ticked
            );
            if (result.written.length > 0) {
                await onSourceChange(result.source);
            }
            setOutcome({
                written: result.written,
                conflicts: result.conflicts,
            });
            const remaining = await analyzeRepoChanges(
                currentDiagram,
                asRepoSource(result.source)
            );
            setAnalysis(remaining);
            setSelected(selection(remaining));
            setActivePath(remaining.changes[0]?.path ?? null);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : String(caught));
        } finally {
            setBusy(false);
        }
    }, [currentDiagram, onSourceChange, source, t, ticked]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="flex max-h-dvh w-full flex-col gap-3 md:max-w-[1100px]"
                showClose
            >
                <DialogHeader>
                    <DialogTitle>{t('luxdb.folder.save.title')}</DialogTitle>
                    <DialogDescription>
                        {t('luxdb.folder.save.description', {
                            folder: source.name,
                        })}
                    </DialogDescription>
                </DialogHeader>

                {analysisError ? (
                    <p className="text-sm text-red-700 dark:text-red-400">
                        {t('luxdb.github.save.analysis_failed', {
                            error: analysisError,
                        })}
                    </p>
                ) : !analysis ? (
                    <Spinner />
                ) : analysis.changes.length === 0 ? (
                    <p className="text-sm">
                        {t('luxdb.folder.save.nothing_to_save')}
                    </p>
                ) : (
                    <div className="flex min-h-0 flex-1 gap-2 overflow-hidden text-xs">
                        <div
                            className="flex w-64 shrink-0 flex-col gap-0.5 overflow-y-auto border-r pr-1"
                            data-testid="save-to-folder-files"
                        >
                            {analysis.changes.map((change) => (
                                <div
                                    key={change.path}
                                    className={cn(
                                        'flex items-center gap-1 rounded px-1 py-1 hover:bg-accent',
                                        activePath === change.path &&
                                            'bg-pink-100 text-pink-900 dark:bg-pink-950 dark:text-pink-100'
                                    )}
                                >
                                    <Checkbox
                                        checked={Boolean(selected[change.path])}
                                        onCheckedChange={(checked) =>
                                            setSelected((current) => ({
                                                ...current,
                                                [change.path]: checked === true,
                                            }))
                                        }
                                        aria-label={t(
                                            'luxdb.folder.save.include',
                                            { file: change.path }
                                        )}
                                    />
                                    <button
                                        type="button"
                                        className="flex min-w-0 flex-1 items-center gap-1 text-left"
                                        onClick={() =>
                                            setActivePath(change.path)
                                        }
                                    >
                                        <span className="flex-1 truncate">
                                            {change.path}
                                        </span>
                                        <span
                                            className={cn(
                                                'shrink-0 text-muted-foreground',
                                                change.method === 'rewritten' &&
                                                    'text-amber-700 dark:text-amber-400'
                                            )}
                                        >
                                            {change.kind === 'new'
                                                ? t('luxdb.github.save.new')
                                                : change.method === 'rewritten'
                                                  ? t(
                                                        'luxdb.github.save.rewritten'
                                                    )
                                                  : t(
                                                        'luxdb.github.save.changed'
                                                    )}
                                        </span>
                                    </button>
                                </div>
                            ))}
                            <div className="mt-2 flex flex-col gap-1 px-1 text-muted-foreground">
                                {analysis.unchanged.length > 0 ? (
                                    <p>
                                        {t('luxdb.github.save.unchanged', {
                                            count: analysis.unchanged.length,
                                        })}
                                    </p>
                                ) : null}
                                {analysis.removed.length > 0 ? (
                                    <p>
                                        {t('luxdb.folder.save.removed', {
                                            files: analysis.removed.join(', '),
                                        })}
                                    </p>
                                ) : null}
                                {analysis.untouched.length > 0 ? (
                                    <p className="text-amber-700 dark:text-amber-400">
                                        {t('luxdb.github.save.untouched', {
                                            files: analysis.untouched.join(
                                                ', '
                                            ),
                                        })}
                                    </p>
                                ) : null}
                            </div>
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                            {active ? (
                                <>
                                    {active.method === 'rewritten' ? (
                                        <p className="text-amber-700 dark:text-amber-400">
                                            {t(
                                                'luxdb.github.save.rewritten_warning',
                                                {
                                                    count:
                                                        active.lostCommentLines ??
                                                        0,
                                                    reason:
                                                        active.rewriteReason ??
                                                        '',
                                                }
                                            )}
                                        </p>
                                    ) : null}
                                    <div className="flex justify-between text-muted-foreground">
                                        <span>
                                            {active.kind === 'new'
                                                ? t(
                                                      'luxdb.github.save.diff_new'
                                                  )
                                                : t(
                                                      'luxdb.folder.save.diff_folder'
                                                  )}
                                        </span>
                                        <span>
                                            {t('luxdb.github.save.diff_mine')}
                                        </span>
                                    </div>
                                    <div className="h-[50vh] min-h-48 rounded border">
                                        <Suspense fallback={<Spinner />}>
                                            <DiffEditor
                                                key={active.path}
                                                original={active.before ?? ''}
                                                modified={active.after}
                                                language="dbml"
                                                beforeMount={setupDBMLLanguage}
                                                theme={
                                                    effectiveTheme === 'dark'
                                                        ? 'dbml-dark'
                                                        : 'dbml-light'
                                                }
                                                options={{
                                                    readOnly: true,
                                                    originalEditable: false,
                                                    renderSideBySide: true,
                                                    minimap: {
                                                        enabled: false,
                                                    },
                                                    scrollBeyondLastLine: false,
                                                    automaticLayout: true,
                                                    fontSize: 12,
                                                }}
                                            />
                                        </Suspense>
                                    </div>
                                </>
                            ) : null}
                        </div>
                    </div>
                )}

                {outcome ? (
                    <div className="flex flex-col gap-1 text-sm">
                        {outcome.written.length > 0 ? (
                            <p className="flex items-center gap-1 text-green-700 dark:text-green-400">
                                <CheckCircle2 className="size-4" />
                                {t('luxdb.folder.save.saved', {
                                    count: outcome.written.length,
                                    folder: source.name,
                                })}
                            </p>
                        ) : null}
                        {outcome.conflicts.length > 0 ? (
                            <p
                                className="flex items-center gap-1 text-amber-700 dark:text-amber-400"
                                data-testid="save-to-folder-conflicts"
                            >
                                <AlertTriangle className="size-4 shrink-0" />
                                {t('luxdb.folder.save.conflict', {
                                    count: outcome.conflicts.length,
                                    files: outcome.conflicts.join(', '),
                                })}
                            </p>
                        ) : null}
                    </div>
                ) : null}
                {error ? (
                    <p className="text-sm text-red-700 dark:text-red-400">
                        {error}
                    </p>
                ) : null}

                <DialogFooter>
                    <Button
                        type="button"
                        variant="secondary"
                        onClick={() => onOpenChange(false)}
                    >
                        {t('luxdb.folder.save.close')}
                    </Button>
                    <Button
                        type="button"
                        onClick={save}
                        disabled={busy || ticked.length === 0}
                    >
                        {busy ? (
                            <Loader2 className="size-4 animate-spin" />
                        ) : (
                            t('luxdb.folder.save.save', {
                                count: ticked.length,
                            })
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
