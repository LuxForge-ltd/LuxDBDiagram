/**
 * The "Schemas" tab of the new-diagram dialog (LuxDBDiagram).
 *
 * Purpose: opens your own DBML files where they are, a local folder or a GitHub repository
 * folder, instead of a database. The diagram made from them stays linked to them, and edits are
 * saved back (Save to folder, or Save to repository).
 * Scope: picking only; the import step that follows shows the files and creates the diagram.
 */
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderGit2, FolderOpen } from 'lucide-react';
import { useToast } from '@/components/toast/use-toast';
import { cn } from '@/lib/utils';
import { canPickFolder, pickDBMLFolder } from '@/lib/areas/folder-access';
import type { OpenedFolder } from '@/lib/areas/folder-access';
import { isGitHubAvailable } from '@/lib/github/github-client';
import { GitHubRepoPicker } from '@/dialogs/common/import-database/github-repo/github-repo-picker';

export interface SchemasSourceProps {
    onOpen: (folder: OpenedFolder) => void;
}

const optionClass =
    'flex w-full items-start gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent';

export const SchemasSource: React.FC<SchemasSourceProps> = ({ onOpen }) => {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [showGitHub, setShowGitHub] = useState(false);
    const localSupported = canPickFolder();
    const githubAvailable = isGitHubAvailable();

    const openLocal = useCallback(async () => {
        try {
            const opened = await pickDBMLFolder('readwrite');
            if (!opened) return;
            if (opened.files.length === 0) {
                toast({
                    variant: 'destructive',
                    title: t('luxdb.import.folder_empty_title'),
                    description: t('luxdb.import.folder_empty_description'),
                });
                return;
            }
            onOpen(opened);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: t('luxdb.import.folder_read_failed'),
                description: error instanceof Error ? error.message : '',
            });
        }
    }, [onOpen, toast, t]);

    return (
        <div
            className="flex min-h-[280px] w-full max-w-md flex-col gap-3 md:min-h-[370px]"
            data-testid="schemas-source"
        >
            <p className="text-sm text-muted-foreground">
                {t('luxdb.schemas.description')}
            </p>
            <button
                type="button"
                className={optionClass}
                onClick={openLocal}
                disabled={!localSupported}
            >
                <FolderOpen className="mt-0.5 size-5 shrink-0" />
                <span className="flex flex-col gap-1">
                    <span className="font-medium">
                        {t('luxdb.schemas.local')}
                    </span>
                    <span className="text-xs text-muted-foreground">
                        {localSupported
                            ? t('luxdb.schemas.local_description')
                            : t('luxdb.schemas.local_unsupported')}
                    </span>
                </span>
            </button>
            <button
                type="button"
                className={cn(
                    optionClass,
                    showGitHub && 'border-pink-500 bg-accent'
                )}
                onClick={() => setShowGitHub((shown) => !shown)}
                disabled={!githubAvailable}
            >
                <FolderGit2 className="mt-0.5 size-5 shrink-0" />
                <span className="flex flex-col gap-1">
                    <span className="font-medium">
                        {t('luxdb.schemas.github')}
                    </span>
                    <span className="text-xs text-muted-foreground">
                        {githubAvailable
                            ? t('luxdb.schemas.github_description')
                            : t('luxdb.schemas.github_unavailable')}
                    </span>
                </span>
            </button>
            {showGitHub && githubAvailable ? (
                <div className="rounded-lg border p-2 text-xs">
                    <GitHubRepoPicker onOpen={onOpen} />
                </div>
            ) : null}
        </div>
    );
};
