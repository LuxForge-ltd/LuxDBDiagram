/**
 * Area box (LuxDBDiagram).
 *
 * Purpose: in the whole-diagram view, an Area drawn as a literal area: a labelled, coloured box
 * with the Area's tables inside it. Dragging the box moves it with its tables; clicking the
 * label opens the Area.
 * Scope: display; the box position is stored with the Area by the overview canvas.
 */
import React from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { Handle, Position } from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight } from 'lucide-react';
import { useAreaView } from '@/hooks/use-area-view';

export type AreaBoxNodeType = Node<
    {
        areaId: string | null;
        name: string;
        color: string;
        fileName?: string | null;
        tableCount: number;
        width: number;
        height: number;
    },
    'area-box'
>;

const hidden = '!pointer-events-none !invisible';

export const AreaBoxNode: React.FC<NodeProps<AreaBoxNodeType>> = React.memo(
    ({ data, selected }) => {
        const { t } = useTranslation();
        const { selectAreaView } = useAreaView();
        const unassigned = data.areaId === null;

        return (
            <div
                className="relative rounded-2xl border-2"
                style={{
                    width: data.width,
                    height: data.height,
                    borderColor: data.color,
                    borderStyle: unassigned ? 'dashed' : 'solid',
                    backgroundColor: `${data.color}14`,
                    boxShadow: selected
                        ? `0 0 0 3px ${data.color}55`
                        : undefined,
                }}
                data-testid={`area-box-${data.areaId ?? 'unassigned'}`}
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
                    className="absolute inset-x-0 top-0 flex h-11 items-center gap-2 rounded-t-[14px] px-4"
                    style={{ backgroundColor: `${data.color}2e` }}
                >
                    <span
                        className="size-3 shrink-0 rounded-full"
                        style={{ backgroundColor: data.color }}
                    />
                    {unassigned ? (
                        <span className="truncate text-base font-semibold text-muted-foreground">
                            {t('luxdb.overview.unassigned')}
                        </span>
                    ) : (
                        <button
                            type="button"
                            className="nodrag flex min-w-0 items-center gap-1 truncate text-base font-semibold hover:underline"
                            onClick={() => selectAreaView(data.areaId)}
                            title={t('luxdb.overview.open_area')}
                        >
                            <span className="truncate">{data.name}</span>
                            <ArrowUpRight className="size-4 shrink-0" />
                        </button>
                    )}
                    <span className="shrink-0 text-xs text-muted-foreground">
                        {t('luxdb.areas.table_count', {
                            count: data.tableCount,
                        })}
                    </span>
                    {data.fileName ? (
                        <span className="ml-auto truncate text-xs text-muted-foreground">
                            {data.fileName}
                        </span>
                    ) : null}
                </div>
            </div>
        );
    }
);

AreaBoxNode.displayName = 'AreaBoxNode';
