/**
 * Areas overview (LuxDBDiagram).
 *
 * Purpose: the whole-diagram view when the diagram has Areas. Each Area is a literal area, a
 * labelled box holding its tables at their positions in the Area; tables in no Area sit in
 * their own box. Relationships inside a box are drawn between its tables; relationships between
 * Areas are drawn once per pair of boxes, labelled with how many there are.
 * Scope: moving a box stores its position with the Area; moving a table moves it inside its
 * Area. Tables and columns are edited inside an Area, or in the single canvas of every table
 * (the switch at the top right).
 * Operational role: shown instead of ChartDB's canvas for "All tables" (`canvas-or-overview.tsx`).
 */
import React, { useCallback, useEffect, useMemo } from 'react';
import {
    Background,
    BackgroundVariant,
    Controls,
    MiniMap,
    Panel,
    ReactFlow,
    ReactFlowProvider,
    useEdgesState,
    useNodesState,
    useReactFlow,
    type Edge,
    type NodeTypes,
    type OnNodeDrag,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useTranslation } from 'react-i18next';
import { Table2 } from 'lucide-react';
import { useChartDB } from '@/hooks/use-chartdb';
import { useAreaView } from '@/hooks/use-area-view';
import { useTheme } from '@/hooks/use-theme';
import { useBreakpoint } from '@/hooks/use-breakpoint';
import { Button } from '@/components/button/button';
import { getTableDimensions } from '@/lib/domain/db-table';
import { setInstancePositions } from '@/lib/areas/area-view-ops';
import {
    countOverviewLinks,
    layoutOverviewBoxes,
    memberToInstance,
    type OverviewBox,
} from '@/lib/areas/area-overview';
import { AreaTabs } from '../area-view/area-tabs';
import { AreaBoxNode, type AreaBoxNodeType } from './area-box-node';
import {
    OverviewTableNode,
    type OverviewTableNodeType,
} from './overview-table-node';

type OverviewNode = AreaBoxNodeType | OverviewTableNodeType;

const nodeTypes: NodeTypes = {
    'area-box': AreaBoxNode,
    'overview-table': OverviewTableNode,
};

const boxNodeId = (boxId: string) => `box:${boxId}`;
const memberNodeId = (boxId: string, tableId: string) => `${boxId}::${tableId}`;

const toNodes = (
    boxes: readonly OverviewBox[],
    tablesById: Map<string, Parameters<typeof getTableDimensions>[0]>,
    readonly: boolean
): OverviewNode[] =>
    boxes.flatMap((box): OverviewNode[] => [
        {
            id: boxNodeId(box.id),
            type: 'area-box',
            position: { x: box.x, y: box.y },
            draggable: !readonly && box.areaId !== null,
            selectable: box.areaId !== null,
            zIndex: 0,
            data: {
                areaId: box.areaId,
                name: box.name,
                color: box.color,
                fileName: box.fileName,
                tableCount: box.members.length,
                width: box.width,
                height: box.height,
            },
            style: { width: box.width, height: box.height },
        },
        ...box.members.map(
            (member): OverviewTableNodeType => ({
                id: memberNodeId(box.id, member.tableId),
                type: 'overview-table',
                parentId: boxNodeId(box.id),
                position: { x: member.x, y: member.y },
                draggable: !readonly && box.areaId !== null,
                zIndex: 1,
                data: {
                    table: tablesById.get(member.tableId)!,
                    areaId: box.areaId,
                    color: box.color,
                    areaCount: member.areaCount,
                    width: member.width,
                    height: member.height,
                },
            })
        ),
    ]);

const AreaOverviewCanvas: React.FC = () => {
    const { t } = useTranslation();
    const {
        tables,
        relationships,
        areaViews,
        readonly,
        updateAreaViews,
        mutateAreaView,
    } = useChartDB();
    const { setShowAreaBoxes } = useAreaView();
    const { effectiveTheme } = useTheme();
    const { isMd: isDesktop } = useBreakpoint('md');
    const { fitView } = useReactFlow();

    const tablesById = useMemo(
        () => new Map(tables.map((table) => [table.id, table])),
        [tables]
    );
    const boxes = useMemo(
        () =>
            layoutOverviewBoxes({
                areaViews,
                tables,
                size: getTableDimensions,
            }),
        [areaViews, tables]
    );

    const overviewEdges = useMemo((): Edge[] => {
        const inside: Edge[] = boxes.flatMap((box) => {
            const members = new Set(box.members.map((m) => m.tableId));
            return relationships
                .filter(
                    (rel) =>
                        members.has(rel.sourceTableId) &&
                        members.has(rel.targetTableId) &&
                        rel.sourceTableId !== rel.targetTableId
                )
                .map((rel) => ({
                    id: `${box.id}:${rel.id}`,
                    source: memberNodeId(box.id, rel.sourceTableId),
                    target: memberNodeId(box.id, rel.targetTableId),
                    type: 'smoothstep',
                    selectable: false,
                    zIndex: 1,
                    style: {
                        stroke: box.color,
                        strokeWidth: 1.2,
                        opacity: 0.7,
                    },
                }));
        });
        const maxCount = Math.max(
            1,
            ...countOverviewLinks({ boxes, relationships }).map((l) => l.count)
        );
        const between: Edge[] = countOverviewLinks({
            boxes,
            relationships,
        }).map((link) => ({
            id: `between:${link.from}|${link.to}`,
            source: boxNodeId(link.from),
            target: boxNodeId(link.to),
            type: 'straight',
            selectable: false,
            zIndex: 0,
            label: t('luxdb.overview.links', { count: link.count }),
            labelBgPadding: [6, 3] as [number, number],
            labelBgBorderRadius: 4,
            style: {
                strokeWidth: 1.5 + (4 * link.count) / maxCount,
                strokeDasharray: '8 6',
                opacity: 0.6,
            },
        }));
        return [...between, ...inside];
    }, [boxes, relationships, t]);

    const [nodes, setNodes, onNodesChange] = useNodesState<OverviewNode>(
        toNodes(boxes, tablesById, !!readonly)
    );
    const [edges, setEdges] = useEdgesState<Edge>(overviewEdges);

    useEffect(() => {
        setNodes(toNodes(boxes, tablesById, !!readonly));
    }, [boxes, tablesById, readonly, setNodes]);
    useEffect(() => setEdges(overviewEdges), [overviewEdges, setEdges]);

    useEffect(() => {
        const timer = window.setTimeout(
            () => fitView({ padding: 0.08, duration: 200 }),
            50
        );
        return () => window.clearTimeout(timer);
        // Only when the view opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const onNodeDragStop: OnNodeDrag<OverviewNode> = useCallback(
        (_event, node) => {
            if (readonly) return;
            if (node.type === 'area-box') {
                const areaId = node.data.areaId;
                if (!areaId) return;
                // The other boxes keep their places too: once one box is placed by hand,
                // laying the rest out again would move them.
                void updateAreaViews([
                    {
                        id: areaId,
                        attributes: {
                            box: {
                                x: Math.round(node.position.x),
                                y: Math.round(node.position.y),
                            },
                        },
                    },
                    ...boxes
                        .filter(
                            (b) => b.areaId && b.areaId !== areaId && !b.placed
                        )
                        .map((b) => ({
                            id: b.areaId as string,
                            attributes: { box: { x: b.x, y: b.y } },
                        })),
                ]);
                return;
            }
            const areaId = node.data.areaId;
            const box = boxes.find((b) => b.areaId === areaId);
            if (!areaId || !box) return;
            const tableId = node.data.table.id;
            const moved = memberToInstance(box, node.position);
            const position = {
                tableId,
                x: Math.round(moved.x),
                y: Math.round(moved.y),
            };
            void mutateAreaView(areaId, (view) => {
                const next = setInstancePositions(view, [position]);
                // Keep the box's other tables where they are on screen when the moved table
                // becomes the box's new left or top edge.
                const minOf = (list: typeof view.tables, key: 'x' | 'y') =>
                    Math.min(...list.map((i) => i[key]));
                const dx = minOf(next.tables, 'x') - minOf(view.tables, 'x');
                const dy = minOf(next.tables, 'y') - minOf(view.tables, 'y');
                return {
                    ...next,
                    box: { x: box.x + dx, y: box.y + dy },
                };
            });
        },
        [readonly, boxes, updateAreaViews, mutateAreaView]
    );

    return (
        <div className="relative flex h-full" data-testid="area-overview">
            <ReactFlow
                colorMode={effectiveTheme}
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                onNodesChange={onNodesChange}
                onNodeDragStop={onNodeDragStop}
                nodesConnectable={false}
                minZoom={0.05}
                maxZoom={2}
                proOptions={{ hideAttribution: true }}
            >
                <Panel
                    position="top-center"
                    className="!m-0"
                    style={{
                        top: isDesktop ? 10 : 60,
                        // LuxDBDiagram: the Area key wraps; keep clear of the corner buttons.
                        maxWidth: isDesktop
                            ? 'calc(100% - 340px)'
                            : 'calc(100% - 20px)',
                    }}
                >
                    <AreaTabs />
                </Panel>
                <Panel
                    position="top-right"
                    className="!m-0"
                    style={{ top: isDesktop ? 10 : 104, right: 10 }}
                >
                    <Button
                        variant="secondary"
                        className="h-8 gap-1.5 px-2 text-xs shadow-sm"
                        title={t('luxdb.overview.single_canvas_title')}
                        onClick={() => setShowAreaBoxes(false)}
                    >
                        <Table2 className="size-4" />
                        {t('luxdb.overview.single_canvas')}
                    </Button>
                </Panel>
                <Controls
                    showInteractive={false}
                    position="bottom-center"
                    orientation="horizontal"
                />
                <MiniMap
                    pannable
                    zoomable
                    nodeColor={(node) =>
                        node.type === 'area-box'
                            ? `${(node.data as AreaBoxNodeType['data']).color}55`
                            : (node.data as OverviewTableNodeType['data']).color
                    }
                />
                <Background
                    variant={BackgroundVariant.Dots}
                    gap={16}
                    size={1}
                />
            </ReactFlow>
        </div>
    );
};

export const AreaOverview: React.FC = () => (
    <ReactFlowProvider>
        <AreaOverviewCanvas />
    </ReactFlowProvider>
);
