import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent } from '@/components/dialog/dialog';
import { DatabaseType } from '@/lib/domain/database-type';
import { useStorage } from '@/hooks/use-storage';
import type { Diagram } from '@/lib/domain/diagram';
import { loadFromDatabaseMetadata } from '@/lib/data/import-metadata/import';
import { useNavigate } from 'react-router-dom';
import { useConfig } from '@/hooks/use-config';
import type { DatabaseMetadata } from '@/lib/data/import-metadata/metadata-types/database-metadata';
import { loadDatabaseMetadata } from '@/lib/data/import-metadata/metadata-types/database-metadata';
import { generateDiagramId } from '@/lib/utils';
import { useChartDB } from '@/hooks/use-chartdb';
import { useDialog } from '@/hooks/use-dialog';
import type { DatabaseEdition } from '@/lib/domain/database-edition';
import { SelectDatabase } from './select-database/select-database';
import { CreateDiagramDialogStep } from './create-diagram-dialog-step';
import { ImportDatabase } from '../common/import-database/import-database';
import { SelectTables } from '../common/select-tables/select-tables';
import { useTranslation } from 'react-i18next';
import type { BaseDialogProps } from '../common/base-dialog-props';
import { sqlImportToDiagram } from '@/lib/data/sql-import';
import type { SelectedTable } from '@/lib/data/import-metadata/filter-metadata';
import { filterMetadataByTables } from '@/lib/data/import-metadata/filter-metadata';
import { MAX_TABLES_WITHOUT_SHOWING_FILTER } from '../common/select-tables/constants';
import {
    defaultDBMLDiagramName,
    importDBMLToDiagram,
} from '@/lib/dbml/dbml-import/dbml-import';
import type { ImportMethod } from '@/lib/import-method/import-method';
import type { DBMLFolderState } from '../common/import-database/dbml-folder/use-dbml-folder';
import type { OpenedFolder } from '@/lib/areas/folder-access';
import { repoDiagramName, toRepoSource } from '@/lib/github/repo-source';
import {
    saveFolderSource,
    saveRepoSource,
} from '@/lib/github/repo-source-store';
import {
    toFolderSource,
    type LinkedFolderHandle,
} from '@/lib/areas/folder-source';
import { repoBaseline, repoEditedFiles } from '@/lib/github/repo-changes';
import {
    FolderCompositionError,
    openFolderAsDiagram,
} from '@/lib/areas/folder-workspace';
import { useToast } from '@/components/toast/use-toast';

export interface CreateDiagramDialogProps extends BaseDialogProps {}

export const CreateDiagramDialog: React.FC<CreateDiagramDialogProps> = ({
    dialog,
}) => {
    const { diagramId } = useChartDB();
    const { t } = useTranslation();
    const { toast } = useToast();
    const [importMethod, setImportMethod] = useState<ImportMethod>('query');
    const [databaseType, setDatabaseType] = useState<DatabaseType>(
        DatabaseType.GENERIC
    );
    const { closeCreateDiagramDialog } = useDialog();
    const { updateConfig } = useConfig();
    const [scriptResult, setScriptResult] = useState('');
    const [databaseEdition, setDatabaseEdition] = useState<
        DatabaseEdition | undefined
    >();
    const [step, setStep] = useState<CreateDiagramDialogStep>(
        CreateDiagramDialogStep.SELECT_DATABASE
    );
    const { listDiagrams, addDiagram } = useStorage();
    const [diagramNumber, setDiagramNumber] = useState<number>(1);
    const navigate = useNavigate();
    const [parsedMetadata, setParsedMetadata] = useState<DatabaseMetadata>();
    const [isParsingMetadata, setIsParsingMetadata] = useState(false);
    // LuxDBDiagram: the opened DBML folder, which may be a GitHub repository folder.
    const [dbmlFolder, setDBMLFolder] = useState<DBMLFolderState | null>(null);

    // LuxDBDiagram: a folder opened from the Schemas tab, handed to the import step.
    const [schemasFolder, setSchemasFolder] = useState<OpenedFolder | null>(
        null
    );
    // Set while the Schemas tab picks the database type, so its import method is kept.
    const keepImportMethod = useRef(false);

    useEffect(() => {
        setDatabaseEdition(undefined);
        if (keepImportMethod.current) {
            keepImportMethod.current = false;
            return;
        }
        setImportMethod('query');
    }, [databaseType]);

    useEffect(() => {
        const fetchDiagrams = async () => {
            const diagrams = await listDiagrams();
            setDiagramNumber(diagrams.length + 1);
        };
        fetchDiagrams();
    }, [listDiagrams, setDiagramNumber, dialog.open]);

    useEffect(() => {
        setStep(CreateDiagramDialogStep.SELECT_DATABASE);
        setDatabaseType(DatabaseType.GENERIC);
        setDatabaseEdition(undefined);
        setScriptResult('');
        setImportMethod('query');
        setParsedMetadata(undefined);
        setDBMLFolder(null);
        setSchemasFolder(null);
    }, [dialog.open]);

    // LuxDBDiagram: a local folder given from the Schemas tab opens straight away as a diagram
    // that manages its files; there is no import step.
    const openManagedFolder = useCallback(
        async (folder: OpenedFolder): Promise<boolean> => {
            if (!folder.handle) return false;
            try {
                const opened = await openFolderAsDiagram({
                    name: folder.name,
                    files: folder.files,
                    handle: folder.handle as unknown as LinkedFolderHandle,
                    databaseType: DatabaseType.POSTGRESQL,
                });
                await addDiagram({ diagram: opened.diagram });
                await saveFolderSource(opened.source);
                await updateConfig({
                    config: { defaultDiagramId: opened.diagram.id },
                });
                const warnings = opened.warnings.filter(
                    (issue) => issue.code !== 'comments_not_kept'
                );
                toast({
                    title: t('luxdb.workspace.opened_title', {
                        folder: folder.name,
                    }),
                    description:
                        warnings.length > 0
                            ? t('luxdb.workspace.opened_warnings', {
                                  count: warnings.length,
                                  first: warnings[0].file
                                      ? `${warnings[0].message} (${warnings[0].file}${warnings[0].line ? `, line ${warnings[0].line}` : ''})`
                                      : warnings[0].message,
                              })
                            : undefined,
                });
                closeCreateDiagramDialog();
                navigate(`/diagrams/${opened.diagram.id}`);
                return true;
            } catch (error) {
                if (!(error instanceof FolderCompositionError)) throw error;
                // The files conflict: show them in the import step, where they can be fixed.
                toast({
                    variant: 'destructive',
                    title: t('luxdb.workspace.open_failed_title'),
                    description: error.message,
                });
                return false;
            }
        },
        [addDiagram, updateConfig, toast, t, closeCreateDiagramDialog, navigate]
    );

    const openSchemas = useCallback(
        async (folder: OpenedFolder) => {
            if (folder.handle && !folder.repo) {
                if (await openManagedFolder(folder)) return;
            }
            // Schema files are DBML; PostgreSQL keeps their types as written.
            if (databaseType !== DatabaseType.POSTGRESQL) {
                keepImportMethod.current = true;
                setDatabaseType(DatabaseType.POSTGRESQL);
            }
            setImportMethod('dbml');
            setSchemasFolder(folder);
            setStep(CreateDiagramDialogStep.IMPORT_DATABASE);
        },
        [databaseType, openManagedFolder]
    );

    const hasExistingDiagram = (diagramId ?? '').trim().length !== 0;

    const importNewDiagram = useCallback(
        async ({
            selectedTables,
            databaseMetadata,
        }: {
            selectedTables?: SelectedTable[];
            databaseMetadata?: DatabaseMetadata;
        } = {}) => {
            let diagram: Diagram | undefined;

            if (importMethod === 'ddl') {
                diagram = await sqlImportToDiagram({
                    sqlContent: scriptResult,
                    sourceDatabaseType: databaseType,
                    targetDatabaseType: databaseType,
                });
            } else if (importMethod === 'dbml') {
                diagram = await importDBMLToDiagram(scriptResult, {
                    databaseType,
                    // LuxDBDiagram: problems shown as warnings do not stop the import.
                    tolerant: true,
                });
                // Update the diagram name if it's the default
                if (diagram.name === defaultDBMLDiagramName) {
                    diagram.name = dbmlFolder?.repo
                        ? repoDiagramName(
                              dbmlFolder.repo.repo,
                              dbmlFolder.repo.folder
                          )
                        : `Diagram ${diagramNumber}`;
                }
            } else {
                let metadata: DatabaseMetadata | undefined = databaseMetadata;

                if (!metadata) {
                    metadata = loadDatabaseMetadata(scriptResult);
                }

                if (selectedTables && selectedTables.length > 0) {
                    metadata = filterMetadataByTables({
                        metadata,
                        selectedTables,
                    });
                }

                diagram = await loadFromDatabaseMetadata({
                    databaseType,
                    databaseMetadata: metadata,
                    diagramNumber,
                    databaseEdition:
                        databaseEdition?.trim().length === 0
                            ? undefined
                            : databaseEdition,
                });
            }

            await addDiagram({ diagram });
            // LuxDBDiagram: remember the repository folder, so changes can be saved back.
            if (importMethod === 'dbml' && dbmlFolder?.repo) {
                const imported = dbmlFolder.files.filter(
                    (file) => file.selected
                );
                let generated: Record<string, string | null> | undefined;
                let editedFiles: ReturnType<typeof repoEditedFiles> | undefined;
                try {
                    generated = repoBaseline(
                        diagram,
                        imported,
                        dbmlFolder.repo.files
                    );
                    editedFiles = repoEditedFiles(
                        diagram,
                        imported,
                        dbmlFolder.repo.files
                    );
                } catch {
                    // Without a baseline, saving compares with GitHub's text instead.
                }
                await saveRepoSource(
                    toRepoSource(
                        diagram.id,
                        dbmlFolder.repo,
                        imported.map((file) => file.path),
                        Date.now(),
                        generated,
                        editedFiles
                    )
                );
            }
            // LuxDBDiagram: remember a local folder (Edge and Chrome), so changes can be
            // saved back into its files.
            if (
                importMethod === 'dbml' &&
                dbmlFolder?.handle &&
                !dbmlFolder.repo
            ) {
                await saveFolderSource(
                    toFolderSource(
                        diagram,
                        dbmlFolder.name,
                        dbmlFolder.handle as unknown as LinkedFolderHandle,
                        dbmlFolder.files.filter((file) => file.selected),
                        dbmlFolder.original,
                        Date.now()
                    )
                );
            }
            await updateConfig({
                config: { defaultDiagramId: diagram.id },
            });

            closeCreateDiagramDialog();
            navigate(`/diagrams/${diagram.id}`);
        },
        [
            dbmlFolder,
            importMethod,
            databaseType,
            addDiagram,
            databaseEdition,
            closeCreateDiagramDialog,
            navigate,
            updateConfig,
            scriptResult,
            diagramNumber,
        ]
    );

    const createEmptyDiagram = useCallback(async () => {
        const diagram: Diagram = {
            id: generateDiagramId(),
            name: `Diagram ${diagramNumber}`,
            databaseType: databaseType ?? DatabaseType.GENERIC,
            databaseEdition:
                databaseEdition?.trim().length === 0
                    ? undefined
                    : databaseEdition,
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        await addDiagram({ diagram });
        await updateConfig({ config: { defaultDiagramId: diagram.id } });
        closeCreateDiagramDialog();
        navigate(`/diagrams/${diagram.id}`);
    }, [
        databaseType,
        addDiagram,
        databaseEdition,
        closeCreateDiagramDialog,
        navigate,
        updateConfig,
        diagramNumber,
    ]);

    const importNewDiagramOrFilterTables = useCallback(async () => {
        try {
            setIsParsingMetadata(true);

            if (importMethod === 'ddl' || importMethod === 'dbml') {
                await importNewDiagram();
            } else {
                // Parse metadata asynchronously to avoid blocking the UI
                const metadata = await new Promise<DatabaseMetadata>(
                    (resolve, reject) => {
                        setTimeout(() => {
                            try {
                                const result =
                                    loadDatabaseMetadata(scriptResult);
                                resolve(result);
                            } catch (err) {
                                reject(err);
                            }
                        }, 0);
                    }
                );

                const totalTablesAndViews =
                    metadata.tables.length + (metadata.views?.length || 0);

                setParsedMetadata(metadata);

                // Check if it's a large database that needs table selection
                if (totalTablesAndViews > MAX_TABLES_WITHOUT_SHOWING_FILTER) {
                    setStep(CreateDiagramDialogStep.SELECT_TABLES);
                } else {
                    await importNewDiagram({
                        databaseMetadata: metadata,
                    });
                }
            }
        } finally {
            setIsParsingMetadata(false);
        }
    }, [importMethod, scriptResult, importNewDiagram]);

    return (
        <Dialog
            {...dialog}
            onOpenChange={(open) => {
                // Don't allow closing while parsing metadata
                if (isParsingMetadata) {
                    return;
                }

                if (!hasExistingDiagram) {
                    return;
                }

                if (!open) {
                    closeCreateDiagramDialog();
                }
            }}
        >
            <DialogContent
                className="flex max-h-dvh w-full flex-col md:max-w-[900px]"
                showClose={hasExistingDiagram}
                onInteractOutside={(e) => e.preventDefault()}
                onEscapeKeyDown={(e) => e.preventDefault()}
            >
                {step === CreateDiagramDialogStep.SELECT_DATABASE ? (
                    <SelectDatabase
                        createNewDiagram={createEmptyDiagram}
                        databaseType={databaseType}
                        hasExistingDiagram={hasExistingDiagram}
                        setDatabaseType={setDatabaseType}
                        onContinue={() =>
                            setStep(CreateDiagramDialogStep.IMPORT_DATABASE)
                        }
                        onOpenSchemas={openSchemas}
                    />
                ) : step === CreateDiagramDialogStep.IMPORT_DATABASE ? (
                    <ImportDatabase
                        onImport={importNewDiagramOrFilterTables}
                        onCreateEmptyDiagram={createEmptyDiagram}
                        databaseEdition={databaseEdition}
                        databaseType={databaseType}
                        scriptResult={scriptResult}
                        setDatabaseEdition={setDatabaseEdition}
                        goBack={() => {
                            setSchemasFolder(null);
                            setStep(CreateDiagramDialogStep.SELECT_DATABASE);
                        }}
                        setScriptResult={setScriptResult}
                        title={t('new_diagram_dialog.import_database.title')}
                        importMethod={importMethod}
                        setImportMethod={setImportMethod}
                        keepDialogAfterImport={true}
                        onDBMLFolderChange={setDBMLFolder}
                        initialFolder={schemasFolder}
                    />
                ) : step === CreateDiagramDialogStep.SELECT_TABLES ? (
                    <SelectTables
                        isLoading={isParsingMetadata || !parsedMetadata}
                        databaseMetadata={parsedMetadata}
                        onImport={importNewDiagram}
                        onBack={() =>
                            setStep(CreateDiagramDialogStep.IMPORT_DATABASE)
                        }
                    />
                ) : null}
            </DialogContent>
        </Dialog>
    );
};
