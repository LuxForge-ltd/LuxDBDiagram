import type { LinkedFolderHandle } from '../folder-source';

/** An in-memory folder with the File System Access API calls the link uses. */
export const memoryFolder = (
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
