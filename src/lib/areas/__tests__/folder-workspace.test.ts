import { describe, expect, it } from 'vitest';
import { DatabaseType } from '@/lib/domain/database-type';
import type { Diagram } from '@/lib/domain/diagram';
import { analyzeRepoChanges } from '@/lib/github/repo-in-place';
import {
    asRepoSource,
    saveChangesToFolder,
    type FolderSource,
} from '../folder-source';
import {
    FolderCompositionError,
    folderChangesOnDisk,
    keepDiagramChanges,
    openFolderAsDiagram,
    planFolderSync,
    reloadFolderIntoDiagram,
} from '../folder-workspace';
import { memoryFolder } from './memory-folder';

const USERS = `// People who sign in
Table users {
  user_id bigint [pk]
  name text [not null] // as shown
}
`;
const MATCHES = `// Matches
Table matches {
  match_id bigint [pk]
  created_by bigint [ref: > users.user_id]
}
`;

const asFiles = (files: Record<string, string>) =>
    Object.entries(files).map(([path, content]) => ({ path, content }));

const openFolder = async (files: Record<string, string>) => {
    const folder = memoryFolder(files);
    const opened = await openFolderAsDiagram({
        name: 'schema',
        files: asFiles(files),
        handle: folder.handle,
        databaseType: DatabaseType.POSTGRESQL,
        now: 1000,
    });
    return { ...opened, folder };
};

const renameColumn = (
    diagram: Diagram,
    table: string,
    from: string,
    to: string
): Diagram => ({
    ...diagram,
    tables: diagram.tables?.map((t) =>
        t.name === table
            ? {
                  ...t,
                  fields: t.fields.map((f) =>
                      f.name === from ? { ...f, name: to } : f
                  ),
              }
            : t
    ),
});

const diskFiles = (store: Map<string, string>) =>
    [...store.entries()].map(([path, content]) => ({ path, content }));

const syncPlan = async (
    diagram: Diagram,
    opened: { source: FolderSource; folder: { store: Map<string, string> } }
) => {
    const analysis = await analyzeRepoChanges(
        diagram,
        asRepoSource(opened.source)
    );
    return planFolderSync(
        analysis.changes,
        folderChangesOnDisk(opened.source, diskFiles(opened.folder.store))
    );
};

describe('a diagram that manages a folder', () => {
    it('opens straight from the folder, one Area per file, named after the folder', async () => {
        const { diagram, source } = await openFolder({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        expect(diagram.name).toBe('schema');
        expect(diagram.tables?.map((t) => t.name).sort()).toEqual([
            'matches',
            'users',
        ]);
        expect(diagram.areaViews?.map((a) => a.fileName).sort()).toEqual([
            'matches.dbml',
            'users.dbml',
        ]);
        expect(source.files.every((file) => file.selected)).toBe(true);
    });

    it('opens a folder with a broken reference, as a warning', async () => {
        const { diagram, warnings } = await openFolder({
            'users.dbml': USERS,
            'matches.dbml': MATCHES.replace('users.user_id', 'user.user_id'),
        });
        expect(diagram.tables).toHaveLength(2);
        expect(diagram.relationships ?? []).toHaveLength(0);
        expect(warnings.some((w) => w.code === 'dbml_left_out')).toBe(true);
    });

    it('refuses two different definitions of one table', async () => {
        await expect(
            openFolder({
                'a.dbml': USERS,
                'b.dbml': USERS.replace('name text', 'name varchar'),
            })
        ).rejects.toBeInstanceOf(FolderCompositionError);
    });

    it('has nothing to do straight after opening', async () => {
        const opened = await openFolder({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        const plan = await syncPlan(opened.diagram, opened);
        expect(plan).toEqual({
            write: [],
            conflicts: [],
            reload: [],
            review: [],
        });
    });

    it('writes an edit into its file in place, without a Save step', async () => {
        const opened = await openFolder({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        const edited = renameColumn(
            opened.diagram,
            'users',
            'name',
            'display_name'
        );
        const plan = await syncPlan(edited, opened);
        expect(plan.write.map((c) => c.path)).toEqual(['users.dbml']);
        const saved = await saveChangesToFolder(
            edited,
            opened.source,
            plan.write
        );
        expect(saved.written).toEqual(['users.dbml']);
        expect(opened.folder.store.get('users.dbml')).toBe(
            USERS.replace('name text', 'display_name text')
        );
        const after = await syncPlan(edited, {
            ...opened,
            source: saved.source,
        });
        expect(after.write).toEqual([]);
        expect(after.reload).toEqual([]);
    });

    it('reads a file edited outside the app back in, keeping Areas and positions', async () => {
        const opened = await openFolder({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        const usersArea = opened.diagram.areaViews?.find(
            (a) => a.fileName === 'users.dbml'
        );
        const usersId = opened.diagram.tables?.find(
            (t) => t.name === 'users'
        )?.id;
        const moved: Diagram = {
            ...opened.diagram,
            areaViews: opened.diagram.areaViews?.map((a) =>
                a.id === usersArea?.id
                    ? {
                          ...a,
                          tables: a.tables.map((i) => ({
                              ...i,
                              x: 500,
                              y: 40,
                          })),
                      }
                    : a
            ),
        };
        opened.folder.store.set(
            'users.dbml',
            `${USERS}\nTable sessions {\n  session_id bigint [pk]\n  user_id bigint [ref: > users.user_id]\n}\n`
        );

        const plan = await syncPlan(moved, opened);
        expect(plan.reload).toEqual(['users.dbml']);
        expect(plan.conflicts).toEqual([]);

        const reloaded = await reloadFolderIntoDiagram({
            diagram: moved,
            source: opened.source,
            onDisk: diskFiles(opened.folder.store),
        });
        const tables = reloaded.diagram.tables ?? [];
        expect(tables.map((t) => t.name).sort()).toEqual([
            'matches',
            'sessions',
            'users',
        ]);
        // The users table keeps its id, so its Area keeps it where it was.
        expect(tables.find((t) => t.name === 'users')?.id).toBe(usersId);
        const area = reloaded.diagram.areaViews?.find(
            (a) => a.id === usersArea?.id
        );
        expect(area?.tables.find((i) => i.tableId === usersId)).toMatchObject({
            x: 500,
            y: 40,
        });
        expect(area?.tables).toHaveLength(2);
        expect(reloaded.diagram.areaViews).toHaveLength(2);

        // Nothing left to write or read afterwards.
        const after = await syncPlan(reloaded.diagram, {
            ...opened,
            source: reloaded.source,
        });
        expect(after).toEqual({
            write: [],
            conflicts: [],
            reload: [],
            review: [],
        });
    });

    it('adds an Area for a new file and drops the Area of a removed one', async () => {
        const opened = await openFolder({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        opened.folder.store.delete('matches.dbml');
        opened.folder.store.set(
            'teams.dbml',
            'Table teams {\n  team_id bigint [pk]\n}\n'
        );
        const reloaded = await reloadFolderIntoDiagram({
            diagram: opened.diagram,
            source: opened.source,
            onDisk: diskFiles(opened.folder.store),
        });
        expect(
            reloaded.diagram.areaViews?.map((a) => a.fileName).sort()
        ).toEqual(['teams.dbml', 'users.dbml']);
        expect(reloaded.diagram.tables?.map((t) => t.name).sort()).toEqual([
            'teams',
            'users',
        ]);
    });

    it('stops on a file changed on both sides, and can keep both', async () => {
        const opened = await openFolder({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        const edited = renameColumn(
            opened.diagram,
            'users',
            'name',
            'display_name'
        );
        const outside = USERS.replace(
            '// People who sign in',
            '// People who sign in (edited elsewhere)'
        );
        opened.folder.store.set('users.dbml', outside);

        const plan = await syncPlan(edited, opened);
        expect(plan.conflicts).toEqual(['users.dbml']);
        expect(plan.write).toEqual([]);
        expect(plan.reload).toEqual([]);

        // Keep the diagram's change, on top of the folder's text.
        const kept = keepDiagramChanges(
            opened.source,
            plan.conflicts,
            diskFiles(opened.folder.store)
        );
        const next = await syncPlan(edited, { ...opened, source: kept });
        expect(next.conflicts).toEqual([]);
        expect(next.write.map((c) => c.path)).toEqual(['users.dbml']);
        await saveChangesToFolder(edited, kept, next.write);
        expect(opened.folder.store.get('users.dbml')).toBe(
            outside.replace('name text', 'display_name text')
        );
    });

    it('writes a new file once its Area shows a table', async () => {
        const opened = await openFolder({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        const users = opened.diagram.tables?.find((t) => t.name === 'users');
        const withNewFile: Diagram = {
            ...opened.diagram,
            areaViews: [
                ...(opened.diagram.areaViews ?? []),
                {
                    id: 'billing-area',
                    name: 'billing',
                    color: '#22c55e',
                    order: 9,
                    tables: [{ tableId: users?.id ?? '', x: 0, y: 0 }],
                    fileName: 'billing.dbml',
                    createdAt: 1,
                },
            ],
        };
        const plan = await syncPlan(withNewFile, opened);
        expect(plan.write.map((c) => [c.path, c.kind])).toEqual([
            ['billing.dbml', 'new'],
        ]);
        await saveChangesToFolder(withNewFile, opened.source, plan.write);
        expect(opened.folder.store.get('billing.dbml')).toContain(
            'Table "public"."users"'
        );
    });
});
