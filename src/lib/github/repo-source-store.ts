/**
 * Where diagrams' repository and folder links are kept (LuxDBDiagram).
 *
 * Purpose: one record per diagram linked to a GitHub repository folder (see `repo-source.ts`)
 * or to a local folder (see `src/lib/areas/folder-source.ts`).
 * Scope: a separate IndexedDB database (`LuxDBDiag`), so ChartDB's own database and its
 * versions are untouched. A record outlives a deleted diagram harmlessly; it is never read again.
 */
import Dexie, { type EntityTable } from 'dexie';
import type { RepoSource } from './repo-source';
import type { FolderSource } from '@/lib/areas/folder-source';

const db = new Dexie('LuxDBDiag') as Dexie & {
    repoSources: EntityTable<RepoSource, 'diagramId'>;
    folderSources: EntityTable<FolderSource, 'diagramId'>;
};

db.version(1).stores({
    repoSources: 'diagramId',
});

// Local folder links (`src/lib/areas/folder-source.ts`); the folder handle is stored as is.
db.version(2).stores({
    repoSources: 'diagramId',
    folderSources: 'diagramId',
});

export const getRepoSource = async (
    diagramId: string
): Promise<RepoSource | null> => (await db.repoSources.get(diagramId)) ?? null;

export const saveRepoSource = async (source: RepoSource): Promise<void> => {
    await db.repoSources.put(source);
};

export const deleteRepoSource = async (diagramId: string): Promise<void> => {
    await db.repoSources.delete(diagramId);
};

export const getFolderSource = async (
    diagramId: string
): Promise<FolderSource | null> =>
    (await db.folderSources.get(diagramId)) ?? null;

export const saveFolderSource = async (source: FolderSource): Promise<void> => {
    await db.folderSources.put(source);
};
