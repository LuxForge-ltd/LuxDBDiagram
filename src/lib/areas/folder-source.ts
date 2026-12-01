/**
 * A diagram's link to a local folder of DBML files (LuxDBDiagram).
 *
 * Purpose: a diagram opened from a folder in Edge or Chrome keeps the folder's handle, so its
 * changes can be written straight back into the files ("Save to folder"), the way a repository
 * folder's changes are committed back (`src/lib/github/repo-source.ts`).
 * Scope: kept in this browser (IndexedDB, next to repository links), per diagram. Deciding what
 * changed and editing files in place reuse the repository code (`repo-changes.ts`,
 * `repo-in-place.ts`), through a repository-shaped view of the link.
 * Operational role: created by the new-diagram dialog; used by the Save to folder dialog.
 */
import type { Diagram } from '@/lib/domain/diagram';
import type { RepoSource } from '@/lib/github/repo-source';
import {
    afterCommit,
    repoBaseline,
    repoEditedFiles,
    type RepoFileChange,
} from '@/lib/github/repo-changes';

/** The parts of a File System Access API folder handle that reading and writing back use. */
export interface LinkedFolderHandle {
    kind: 'directory';
    name: string;
    getFileHandle: (
        name: string,
        options?: { create?: boolean }
    ) => Promise<{
        getFile: () => Promise<File>;
        createWritable: () => Promise<{
            write: (data: string) => Promise<void>;
            close: () => Promise<void>;
        }>;
    }>;
    getDirectoryHandle: (
        name: string,
        options?: { create?: boolean }
    ) => Promise<LinkedFolderHandle>;
    queryPermission?: (options: {
        mode: 'read' | 'readwrite';
    }) => Promise<PermissionState>;
    requestPermission?: (options: {
        mode: 'read' | 'readwrite';
    }) => Promise<PermissionState>;
}

export interface FolderSourceFile {
    /** Path relative to the folder. */
    path: string;
    /** The file's text as last read from or written to the folder. */
    content: string;
    /** Whether the file was imported (each imported file is an Area). */
    selected: boolean;
}

export interface FolderSource {
    diagramId: string;
    /** The folder's own name, for display. */
    name: string;
    handle: LinkedFolderHandle;
    linkedAt: number;
    files: FolderSourceFile[];
    /** As `RepoSource.generated`: what LuxDBDiag wrote for each file when linked or last saved. */
    generated?: Record<string, string | null>;
    /** As `RepoSource.editedFiles`: files edited in the import editor, until saved. */
    editedFiles?: Record<string, { text: string; generated: string }>;
}

/**
 * Creates the link for a diagram just created from a folder.
 *
 * @param imported The ticked files as imported (possibly edited in the import editor).
 * @param onDisk Every `.dbml` file of the folder, as read from it.
 */
export const toFolderSource = (
    diagram: Diagram,
    name: string,
    handle: LinkedFolderHandle,
    imported: { path: string; content: string }[],
    onDisk: { path: string; content: string }[],
    linkedAt: number
): FolderSource => {
    const selected = new Set(imported.map((file) => file.path));
    let generated: Record<string, string | null> | undefined;
    let editedFiles: FolderSource['editedFiles'];
    try {
        generated = repoBaseline(diagram, imported, onDisk);
        editedFiles = repoEditedFiles(diagram, imported, onDisk);
    } catch {
        // Without a baseline, saving compares with the folder's text instead.
    }
    return {
        diagramId: diagram.id,
        name,
        handle,
        linkedAt,
        files: onDisk.map((file) => ({
            path: file.path,
            content: file.content,
            selected: selected.has(file.path),
        })),
        generated,
        editedFiles,
    };
};

/** The link seen as a repository link, so the repository's change and in-place code applies. */
export const asRepoSource = (source: FolderSource): RepoSource => ({
    diagramId: source.diagramId,
    repo: source.name,
    branch: '',
    folder: '',
    commit: '',
    baseBranch: '',
    workingBranch: '',
    files: source.files.map((file) => ({ ...file, sha: '' })),
    linkedAt: source.linkedAt,
    pullRequestUrl: null,
    generated: source.generated,
    editedFiles: source.editedFiles,
});

/**
 * Asks for permission to write to the folder if the browser has not kept it. Must be called
 * from a click.
 *
 * @returns Whether writing is allowed.
 */
export const ensureWritePermission = async (
    handle: LinkedFolderHandle
): Promise<boolean> => {
    if (!handle.queryPermission || !handle.requestPermission) return true;
    if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') {
        return true;
    }
    return (
        (await handle.requestPermission({ mode: 'readwrite' })) === 'granted'
    );
};

const isNotFound = (error: unknown) =>
    error instanceof DOMException
        ? error.name === 'NotFoundError' || error.name === 'TypeMismatchError'
        : (error as { name?: string } | null)?.name === 'NotFoundError';

const splitPath = (path: string) => {
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop() ?? '';
    return { parts, name };
};

/** A file's text in the folder now, or null when it does not exist. */
export const readFolderFile = async (
    handle: LinkedFolderHandle,
    path: string
): Promise<string | null> => {
    const { parts, name } = splitPath(path);
    try {
        let directory = handle;
        for (const part of parts) {
            directory = await directory.getDirectoryHandle(part);
        }
        const file = await (await directory.getFileHandle(name)).getFile();
        return await file.text();
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
};

const writeFolderFile = async (
    handle: LinkedFolderHandle,
    path: string,
    content: string
): Promise<void> => {
    const { parts, name } = splitPath(path);
    let directory = handle;
    for (const part of parts) {
        directory = await directory.getDirectoryHandle(part, { create: true });
    }
    const writable = await (
        await directory.getFileHandle(name, { create: true })
    ).createWritable();
    await writable.write(content);
    await writable.close();
};

export interface FolderSaveResult {
    /** The link after saving; unchanged when nothing was written. */
    source: FolderSource;
    written: string[];
    /** Files changed in the folder since this diagram read them: not written. */
    conflicts: string[];
}

/**
 * Writes the ticked changes into the folder. A file whose text in the folder is no longer what
 * this diagram read (or a new file that now exists) is not written, and is named instead.
 *
 * @param changes The ticked changes, as `analyzeRepoChanges` worked them out.
 */
export const saveChangesToFolder = async (
    diagram: Diagram,
    source: FolderSource,
    changes: RepoFileChange[]
): Promise<FolderSaveResult> => {
    const written: Parameters<typeof afterCommit>[2] = [];
    const conflicts: string[] = [];

    for (const change of changes) {
        const now = await readFolderFile(source.handle, change.path);
        if (now !== change.before) {
            conflicts.push(change.path);
            continue;
        }
        await writeFolderFile(source.handle, change.path, change.after);
        written.push({
            path: change.path,
            content: change.after,
            sha: '',
            kind: change.kind,
            ...(change.method === 'rewritten' ? { rewritten: true } : {}),
        });
    }

    if (written.length === 0) {
        return { source, written: [], conflicts };
    }
    const next = afterCommit(asRepoSource(source), diagram, written, {
        kind: 'committed',
        branch: '',
        commit: '',
    });
    return {
        source: {
            ...source,
            files: next.files.map(({ path, content, selected }) => ({
                path,
                content,
                selected,
            })),
            generated: next.generated,
            editedFiles: next.editedFiles,
        },
        written: written.map((file) => file.path),
        conflicts,
    };
};
