import { describe, expect, it } from 'vitest';
import { importDBMLToDiagram } from '@/lib/dbml/dbml-import/dbml-import';
import { DatabaseType } from '@/lib/domain/database-type';
import type { Diagram } from '@/lib/domain/diagram';
import { composeFolderDBML, withDefaultSelection } from '../dbml-folder';
import { analyzeRepoChanges } from '@/lib/github/repo-in-place';
import {
    asRepoSource,
    ensureWritePermission,
    readFolderFile,
    saveChangesToFolder,
    toFolderSource,
    type LinkedFolderHandle,
} from '../folder-source';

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

/** An in-memory folder with the File System Access API calls the link uses. */
const memoryFolder = (
    files: Record<string, string>,
    permission: PermissionState = 'granted'
) => {
    const store = new Map(Object.entries(files));
    const notFound = () => {
        const error = new Error('not found');
        error.name = 'NotFoundError';
        return error;
    };
    const directory = (prefix: string): LinkedFolderHandle => ({
        kind: 'directory',
        name: prefix || 'schema',
        getDirectoryHandle: async (name, options) => {
            const path = prefix ? `${prefix}/${name}` : name;
            const exists = [...store.keys()].some((key) =>
                key.startsWith(`${path}/`)
            );
            if (!exists && !options?.create) throw notFound();
            return directory(path);
        },
        getFileHandle: async (name, options) => {
            const path = prefix ? `${prefix}/${name}` : name;
            if (!store.has(path) && !options?.create) throw notFound();
            return {
                getFile: async () =>
                    ({ text: async () => store.get(path) ?? '' }) as File,
                createWritable: async () => {
                    let text = '';
                    return {
                        write: async (data: string) => {
                            text += data;
                        },
                        close: async () => {
                            store.set(path, text);
                        },
                    };
                },
            };
        },
        queryPermission: async () => permission,
        requestPermission: async () => permission,
    });
    return { handle: directory(''), store };
};

const open = async (files: Record<string, string>) => {
    const folder = memoryFolder(files);
    const onDisk = Object.entries(files).map(([path, content]) => ({
        path,
        content,
    }));
    const selected = withDefaultSelection(onDisk);
    const diagram = await importDBMLToDiagram(
        composeFolderDBML(selected).content,
        { databaseType: DatabaseType.POSTGRESQL }
    );
    const imported = selected.filter((file) => file.selected);
    const source = toFolderSource(
        diagram,
        'schema',
        folder.handle,
        imported,
        onDisk,
        1000
    );
    return { diagram, source, folder };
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

describe('folder links', () => {
    it('finds nothing to save straight after opening', async () => {
        const { diagram, source } = await open({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        const analysis = await analyzeRepoChanges(
            diagram,
            asRepoSource(source)
        );
        expect(analysis.changes.filter((c) => c.role !== 'layout')).toEqual([]);
    });

    it('writes an edit back into the file in place, keeping comments', async () => {
        const { diagram, source, folder } = await open({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        const edited = renameColumn(diagram, 'users', 'name', 'display_name');
        const analysis = await analyzeRepoChanges(edited, asRepoSource(source));
        const changes = analysis.changes.filter((c) => c.selected);
        expect(changes.map((c) => c.path)).toEqual(['users.dbml']);

        const result = await saveChangesToFolder(edited, source, changes);
        expect(result.written).toEqual(['users.dbml']);
        expect(result.conflicts).toEqual([]);
        expect(folder.store.get('users.dbml')).toBe(
            USERS.replace('  name text', '  display_name text')
        );
        expect(folder.store.get('matches.dbml')).toBe(MATCHES);

        // Saved: nothing is left to save.
        const after = await analyzeRepoChanges(
            edited,
            asRepoSource(result.source)
        );
        expect(after.changes.filter((c) => c.role !== 'layout')).toEqual([]);
    });

    it('does not overwrite a file changed in the folder meanwhile', async () => {
        const { diagram, source, folder } = await open({
            'users.dbml': USERS,
            'matches.dbml': MATCHES,
        });
        folder.store.set('users.dbml', `${USERS}// someone else's edit\n`);
        const edited = renameColumn(diagram, 'users', 'name', 'display_name');
        const analysis = await analyzeRepoChanges(edited, asRepoSource(source));
        const result = await saveChangesToFolder(
            edited,
            source,
            analysis.changes.filter((c) => c.selected)
        );
        expect(result.written).toEqual([]);
        expect(result.conflicts).toEqual(['users.dbml']);
        expect(folder.store.get('users.dbml')).toContain("someone else's edit");
        expect(result.source).toBe(source);
    });

    it('reads files in subfolders and reports missing ones', async () => {
        const { handle } = memoryFolder({ 'a/b.dbml': 'x' });
        expect(await readFolderFile(handle, 'a/b.dbml')).toBe('x');
        expect(await readFolderFile(handle, 'a/c.dbml')).toBeNull();
        expect(await readFolderFile(handle, 'z/c.dbml')).toBeNull();
    });

    it('asks for write permission and reports a refusal', async () => {
        expect(
            await ensureWritePermission(memoryFolder({}, 'granted').handle)
        ).toBe(true);
        expect(
            await ensureWritePermission(memoryFolder({}, 'denied').handle)
        ).toBe(false);
    });
});
