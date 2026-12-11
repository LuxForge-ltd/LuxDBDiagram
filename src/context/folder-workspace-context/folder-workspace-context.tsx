/**
 * The open diagram's managed folder (LuxDBDiagram).
 *
 * Purpose: when the open diagram is linked to a local folder, keeps the two in step without a
 * Save step. A couple of seconds after the diagram changes, its changes are written into the
 * files in place; every few seconds while the page is visible, and when it regains focus, the
 * folder is read and files changed outside the app are read back into the diagram.
 * Scope: a file changed on both sides is never written or read until the user picks a side.
 * A change that would rewrite a file whole (losing comments) is not written on its own; it is
 * listed for review in Save to folder. The pure logic is `src/lib/areas/folder-workspace.ts`.
 * Operational role: mounted by the editor page; read by the Files panel and the Actions menu.
 */
import { createContext } from 'react';
import type { FolderSource } from '@/lib/areas/folder-source';
import type { RepoFileChange } from '@/lib/github/repo-changes';

export type FolderSyncStatus =
    | 'idle'
    | 'saving'
    | 'saved'
    | 'permission'
    | 'conflict'
    | 'error';

export interface FolderWorkspaceState {
    /** The link, or null when the open diagram is not linked to a folder. */
    source: FolderSource | null;
    status: FolderSyncStatus;
    /** Error text for `error`. */
    error: string | null;
    /** Files changed both here and in the folder. */
    conflicts: string[];
    /** Changes that would rewrite a file whole: left for review in Save to folder. */
    review: RepoFileChange[];
    /** Files the diagram has changes for that are not written yet. */
    pending: string[];
    lastSyncedAt: number | null;
}

export interface FolderWorkspaceContext extends FolderWorkspaceState {
    /** Replaces the link (after Save to folder, for example). */
    update: (source: FolderSource) => Promise<void>;
    /** Asks the browser for write access again (must be called from a click). */
    allowAccess: () => Promise<void>;
    /** Keeps the diagram's changes to the conflicting files, applied on top of the folder's text. */
    keepMine: () => Promise<void>;
    /** Reads the folder's version of the conflicting files, dropping the diagram's changes to them. */
    takeFolders: () => Promise<void>;
    /** Runs a sync now. */
    syncNow: () => Promise<void>;
    /** Reads a file's text in the folder as last read or written. */
    fileText: (path: string) => string | null;
}

export const initialFolderWorkspaceState: FolderWorkspaceState = {
    source: null,
    status: 'idle',
    error: null,
    conflicts: [],
    review: [],
    pending: [],
    lastSyncedAt: null,
};

const noop = async () => {};

export const folderWorkspaceContext = createContext<FolderWorkspaceContext>({
    ...initialFolderWorkspaceState,
    update: noop,
    allowAccess: noop,
    keepMine: noop,
    takeFolders: noop,
    syncNow: noop,
    fileText: () => null,
});
