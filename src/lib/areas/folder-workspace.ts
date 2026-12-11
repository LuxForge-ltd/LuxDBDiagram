/**
 * A diagram that manages a folder of DBML files (LuxDBDiagram).
 *
 * Purpose: the user gives a diagram access to a folder once; from then on the diagram works on
 * the files where they are. It is created straight from the folder (no import step), its edits
 * are written back into the files on their own, and edits made to the files outside the app
 * are read back into the diagram.
 * Scope: pure functions over the diagram, the folder link (`folder-source.ts`) and the files'
 * text. Writing reuses `saveChangesToFolder`, so files are still edited in place and a file
 * changed in the folder meanwhile is never overwritten. The React side is
 * `src/context/folder-workspace-context/`.
 */
import type { Diagram } from '@/lib/domain/diagram';
import type { DatabaseType } from '@/lib/domain/database-type';
import type { AreaView, AreaViewTableInstance } from '@/lib/domain/area-view';
import type { DBTable } from '@/lib/domain/db-table';
import { importDBMLToDiagram } from '@/lib/dbml/dbml-import/dbml-import';
import { applyDBMLChanges } from '@/lib/dbml/apply-dbml/apply-dbml';
import { generateId } from '@/lib/utils';
import type { DBMLImportIssue } from './area-dbml';
import {
    composeFolderDBML,
    withDefaultSelection,
    type DBMLFolderFile,
} from './dbml-folder';
import { pickAreaColor } from './area-view-ops';
import { placeNewInstances } from './area-layout';
import { toFolderSource, type FolderSource } from './folder-source';
import type { RepoFileChange } from '@/lib/github/repo-changes';

export interface FolderFileOnDisk {
    path: string;
    content: string;
}

export interface OpenedFolderDiagram {
    diagram: Diagram;
    source: FolderSource;
    /** Problems that did not stop the diagram opening (shown as warnings). */
    warnings: DBMLImportIssue[];
}

/** Thrown when a folder's files cannot make one schema (for example two different definitions of a table). */
export class FolderCompositionError extends Error {
    constructor(public readonly issues: DBMLImportIssue[]) {
        super(
            issues
                .map((issue) =>
                    issue.file
                        ? `${issue.message} (${issue.file}${issue.line ? `, line ${issue.line}` : ''})`
                        : issue.message
                )
                .join('\n')
        );
        this.name = 'FolderCompositionError';
    }
}

const importFolderFiles = async (
    files: DBMLFolderFile[],
    databaseType: DatabaseType
): Promise<{ diagram: Diagram; warnings: DBMLImportIssue[] }> => {
    const composed = composeFolderDBML(files);
    const errors = composed.issues.filter(
        (issue) => issue.severity === 'error'
    );
    if (errors.length > 0) throw new FolderCompositionError(errors);
    const warnings = composed.issues.filter(
        (issue) => issue.severity !== 'error'
    );
    const diagram = await importDBMLToDiagram(composed.content, {
        databaseType,
        tolerant: true,
        onIssues: (issues) => warnings.push(...issues),
    });
    return { diagram, warnings };
};

/**
 * Creates a diagram from every file of a folder (combined copies left out, as the import
 * dialog does by default) and the link that lets it manage the files.
 *
 * @throws FolderCompositionError when the files conflict; the caller can fall back to the
 *         import dialog, where the files can be fixed or unticked.
 */
export const openFolderAsDiagram = async ({
    name,
    files,
    handle,
    databaseType,
    now = Date.now(),
}: {
    name: string;
    files: FolderFileOnDisk[];
    handle: FolderSource['handle'];
    databaseType: DatabaseType;
    now?: number;
}): Promise<OpenedFolderDiagram> => {
    const selected = withDefaultSelection(files);
    const { diagram, warnings } = await importFolderFiles(
        selected,
        databaseType
    );
    diagram.name = name || diagram.name;
    const source = toFolderSource(
        diagram,
        name,
        handle,
        selected.filter((file) => file.selected),
        files,
        now
    );
    return { diagram, source, warnings };
};

export type FolderFileStatus = 'changed' | 'added' | 'removed';

/** Files whose text in the folder is not what the diagram last read or wrote. */
export const folderChangesOnDisk = (
    source: FolderSource,
    onDisk: readonly FolderFileOnDisk[]
): Map<string, FolderFileStatus> => {
    const known = new Map(source.files.map((file) => [file.path, file]));
    const seen = new Set<string>();
    const changes = new Map<string, FolderFileStatus>();
    for (const file of onDisk) {
        seen.add(file.path);
        const before = known.get(file.path);
        if (!before) changes.set(file.path, 'added');
        else if (before.content !== file.content)
            changes.set(file.path, 'changed');
    }
    for (const file of source.files) {
        if (!seen.has(file.path)) changes.set(file.path, 'removed');
    }
    return changes;
};

export interface FolderSyncPlan {
    /** Changes the diagram can write now: in place, not changed in the folder meanwhile. */
    write: RepoFileChange[];
    /** Files changed both in the diagram and in the folder: nothing is written or read. */
    conflicts: string[];
    /** Files only changed in the folder: read back into the diagram. */
    reload: string[];
    /** Changes that would rewrite a file whole (comments lost): left for the user to review. */
    review: RepoFileChange[];
}

/**
 * Decides what one sync does with the diagram's changes and the folder's.
 *
 * @param changes The diagram's changes (`analyzeRepoChanges`), each ticked or not by default.
 * @param onDisk What the folder holds now, compared with what the diagram last read.
 */
export const planFolderSync = (
    changes: readonly RepoFileChange[],
    onDisk: Map<string, FolderFileStatus>
): FolderSyncPlan => {
    const plan: FolderSyncPlan = {
        write: [],
        conflicts: [],
        reload: [],
        review: [],
    };
    const pending = new Set<string>();
    for (const change of changes) {
        if (!change.selected) {
            // Rewritten files and a new layout file wait for the user.
            if (change.method === 'rewritten') plan.review.push(change);
            continue;
        }
        pending.add(change.path);
        if (onDisk.has(change.path)) plan.conflicts.push(change.path);
        else plan.write.push(change);
    }
    for (const path of onDisk.keys()) {
        if (!pending.has(path)) plan.reload.push(path);
    }
    return plan;
};

const tableKey = (table: Pick<DBTable, 'schema' | 'name'>) =>
    `${table.schema ?? ''}.${table.name}`.toLowerCase();

const sameFile = (a?: string | null, b?: string | null) =>
    !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * Brings the Areas up to date with the folder after a reload. An Area that stands for a file
 * keeps its id, colour and the positions of the tables it still shows; tables new to the file
 * are placed below them. Files new to the folder get a new Area. Areas of files that were
 * removed from the folder go. Areas that stand for no file are kept, minus deleted tables.
 */
export const mergeFolderAreas = ({
    current,
    imported,
    importedTables,
    tables,
    relationships,
    removedFiles,
}: {
    current: readonly AreaView[];
    imported: readonly AreaView[];
    /** The tables the imported Areas refer to (their ids are the import's). */
    importedTables: readonly DBTable[];
    /** The diagram's tables after the reload. */
    tables: readonly DBTable[];
    relationships: Diagram['relationships'];
    removedFiles: readonly string[];
}): AreaView[] => {
    const finalIdByKey = new Map(
        tables.map((table) => [tableKey(table), table.id])
    );
    const importedKeyById = new Map(
        importedTables.map((table) => [table.id, tableKey(table)])
    );
    const live = new Set(tables.map((table) => table.id));
    const toFinal = (importedId: string) => {
        const key = importedKeyById.get(importedId);
        return key ? finalIdByKey.get(key) : undefined;
    };

    const result: AreaView[] = [];
    const used = new Set<string>();

    for (const view of current) {
        if (
            view.fileName &&
            removedFiles.some((path) => sameFile(path, view.fileName))
        ) {
            continue;
        }
        const match = view.fileName
            ? imported.find((other) => sameFile(other.fileName, view.fileName))
            : undefined;
        if (!match) {
            result.push({
                ...view,
                tables: view.tables.filter((instance) =>
                    live.has(instance.tableId)
                ),
            });
            continue;
        }
        used.add(match.id);
        const wanted = match.tables
            .map((instance) => toFinal(instance.tableId))
            .filter((id): id is string => !!id);
        const wantedSet = new Set(wanted);
        const kept = view.tables.filter((instance) =>
            wantedSet.has(instance.tableId)
        );
        const added = placeNewInstances({
            existing: kept,
            tableIds: wanted,
            tables,
            relationships: relationships ?? [],
        });
        result.push({ ...view, tables: [...kept, ...added] });
    }

    let order = result.reduce((max, view) => Math.max(max, view.order), -1);
    for (const view of imported) {
        if (used.has(view.id)) continue;
        if (
            result.some(
                (other) =>
                    sameFile(other.fileName, view.fileName) ||
                    other.name.toLowerCase() === view.name.toLowerCase()
            )
        ) {
            continue;
        }
        const instances: AreaViewTableInstance[] = view.tables
            .map((instance) => {
                const id = toFinal(instance.tableId);
                return id ? { ...instance, tableId: id } : null;
            })
            .filter(
                (instance): instance is AreaViewTableInstance => !!instance
            );
        order += 1;
        result.push({
            ...view,
            id: generateId(),
            color: pickAreaColor(result),
            order,
            tables: instances,
            floats: [],
        });
    }
    return result;
};

/**
 * Reads the folder's files back into the diagram. Tables keep their ids (matched by schema and
 * name, as the DBML editor does), so Area membership, positions and Dupes survive; the folder
 * link is renewed so the files' text and the baseline match what was read.
 *
 * Call only when the diagram has no unsaved changes for the files being read, or when the user
 * chose the folder's version: the diagram's own unsaved changes to those files are replaced.
 *
 * @throws FolderCompositionError when the files now conflict with each other.
 */
export const reloadFolderIntoDiagram = async ({
    diagram,
    source,
    onDisk,
    now = Date.now(),
}: {
    diagram: Diagram;
    source: FolderSource;
    onDisk: FolderFileOnDisk[];
    now?: number;
}): Promise<OpenedFolderDiagram> => {
    const known = new Map(source.files.map((file) => [file.path, file]));
    const fresh = withDefaultSelection(onDisk);
    // Files the user left out stay out; new files follow the usual default.
    const files = fresh.map((file) => {
        const before = known.get(file.path);
        return before ? { ...file, selected: before.selected } : file;
    });
    const { diagram: imported, warnings } = await importFolderFiles(
        files,
        diagram.databaseType
    );

    const applied = applyDBMLChanges({
        sourceDiagram: diagram,
        targetDiagram: {
            ...diagram,
            tables: imported.tables,
            relationships: imported.relationships,
            customTypes: imported.customTypes,
        },
    });
    const onDiskPaths = new Set(onDisk.map((file) => file.path));
    const removedFiles = source.files
        .map((file) => file.path)
        .filter((path) => !onDiskPaths.has(path));
    const next: Diagram = {
        ...applied,
        areaViews: mergeFolderAreas({
            current: diagram.areaViews ?? [],
            imported: imported.areaViews ?? [],
            importedTables: imported.tables ?? [],
            tables: applied.tables ?? [],
            relationships: applied.relationships,
            removedFiles,
        }),
        updatedAt: new Date(now),
    };
    const renewed = toFolderSource(
        next,
        source.name,
        source.handle,
        files.filter((file) => file.selected),
        onDisk,
        source.linkedAt
    );
    return { diagram: next, source: renewed, warnings };
};

/**
 * Keeps the diagram's changes to files that were also changed in the folder: the folder's
 * text becomes what the diagram read, so the next save applies the diagram's changes on top
 * of it (in place, or as a rewrite to review when that is not possible).
 */
export const keepDiagramChanges = (
    source: FolderSource,
    paths: readonly string[],
    onDisk: readonly FolderFileOnDisk[]
): FolderSource => {
    const wanted = new Set(paths);
    const disk = new Map(onDisk.map((file) => [file.path, file.content]));
    const files = source.files
        .filter((file) => !wanted.has(file.path) || disk.has(file.path))
        .map((file) =>
            wanted.has(file.path)
                ? { ...file, content: disk.get(file.path) ?? file.content }
                : file
        );
    for (const path of paths) {
        if (!files.some((file) => file.path === path) && disk.has(path)) {
            files.push({
                path,
                content: disk.get(path) as string,
                selected: true,
            });
        }
    }
    return { ...source, files };
};
