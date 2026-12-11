/**
 * Table inside an Area box (LuxDBDiagram).
 *
 * Purpose: a read-only table card in the whole-diagram view, drawn at its position in the
 * Area, in the Area's colour, with its columns. A table shown by several Areas appears in each
 * of their boxes with a Dupe badge. Double-clicking opens the Area with the table in view.
 * Scope: display; editing happens inside an Area or in the single-canvas view.
 */
import React from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { Handle, Position } from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { KeyRound } from 'lucide-react';
import type { DBTable } from '@/lib/domain/db-table';
import { useAreaView } from '@/hooks/use-area-view';

export type OverviewTableNodeType = Node<
    {
        table: DBTable;
        areaId: string | null;
        color: string;
        areaCount: number;
        width: number;
        height: number;
    },
    'overview-table'
>;

const hidden = '!pointer-events-none !invisible';

export const OverviewTableNode: React.FC<NodeProps<OverviewTableNodeType>> =
    React.memo(({ data, selected }) => {
        const { t } = useTranslation();
        const { selectAreaView } = useAreaView();
        const { table } = data;

        return (
            <div
                className="flex flex-col overflow-hidden rounded-lg border-2 bg-background shadow-sm"
                style={{
                    width: data.width,
                    height: data.height,
                    borderColor: selected ? '#db2777' : data.color,
                }}
                onDoubleClick={() =>
                    selectAreaView(data.areaId, {
                        focus: { tableId: table.id },
                    })
                }
                data-testid={`overview-table-${table.name}`}
            >
                <Handle
                    type="source"
                    position={Position.Right}
                    className={hidden}
                />
                <Handle
                    type="target"
                    position={Position.Left}
                    className={hidden}
                />
                <div
                    className="flex h-[42px] shrink-0 items-center gap-2 px-3"
                    style={{ backgroundColor: `${data.color}33` }}
                >
                    <span className="min-w-0 flex-1 truncate text-sm font-bold">
                        {table.name}
                    </span>
                    {data.areaCount > 1 ? (
                        <span
                            className="shrink-0 rounded bg-background/80 px-1 text-[10px] font-medium"
                            title={t('luxdb.overview.dupe_title', {
                                count: data.areaCount,
                            })}
                        >
                            {t('luxdb.overview.dupe', {
                                count: data.areaCount,
                            })}
                        </span>
                    ) : null}
                </div>
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    {table.fields.map((field) => (
                        <div
                            key={field.id}
                            className="flex h-8 shrink-0 items-center gap-1 border-t px-3 text-xs"
                        >
                            {field.primaryKey ? (
                                <KeyRound className="size-3 shrink-0 text-muted-foreground" />
                            ) : null}
                            <span className="min-w-0 flex-1 truncate">
                                {field.name}
                            </span>
                            <span className="shrink-0 truncate text-[10px] text-muted-foreground">
                                {field.type.name}
                            </span>
                        </div>
                    ))}
                </div>
            </div>
        );
    });

OverviewTableNode.displayName = 'OverviewTableNode';
