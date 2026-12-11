/**
 * Area connections (LuxDBDiagram).
 *
 * Purpose: inside an Area, works out each shown column's links to tables the Area does not
 * show, and holds the temporary connections tables the user opens from columns' circled-arrow
 * buttons (several can be open at once, one per column). Each is placed beside its column's
 * table, below any open table it would cover, can be moved, and closes with its X, with its
 * column's arrow, with Escape (most recent first), or when another Area opens. They are never
 * stored.
 * Scope: replaces Float cards; off-Area tables are no longer drawn.
 * Operational role: called once by `Canvas`, which adds the node and line it returns and
 * provides the context value to the table nodes.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { NodePositionChange } from '@xyflow/react';
import { useChartDB } from '@/hooks/use-chartdb';
import type { AreaView } from '@/lib/domain/area-view';
import { getTableDimensions, MIN_TABLE_SIZE } from '@/lib/domain/db-table';
import {
    columnLinks,
    externalLinksByColumn,
    groupLinksByArea,
    type ColumnLink,
} from '@/lib/areas/external-links';
import {
    backInPanel,
    estimatePanelHeight,
    followInPanel,
    movePanel,
    PANEL_GAP,
    togglePanel,
    type ConnectionsPanel,
} from '@/lib/areas/connection-panels';
import type { FloatEdgeType } from '../float-node/float-edge';
import { RIGHT_HANDLE_ID_PREFIX } from '../table-node/table-node-field';
import type { ConnectionsContextValue } from './connections-context';
import type { ConnectionsNodeType } from './connections-node';
import {
    CONNECTIONS_HANDLE_ID,
    CONNECTIONS_NODE_PREFIX,
    connectionsNodeId,
} from './connection-ids';

export const useAreaConnections = ({
    areaView,
}: {
    areaView: AreaView | null;
}) => {
    const { tables, relationships, areaViews } = useChartDB();
    const [panels, setPanels] = useState<ConnectionsPanel[]>([]);

    const links = useMemo(
        () =>
            areaView
                ? externalLinksByColumn({
                      instances: areaView.tables,
                      tables,
                      relationships,
                  })
                : new Map<string, ColumnLink[]>(),
        [areaView, tables, relationships]
    );

    // Connections tables belong to the Area they were opened in.
    const areaViewId = areaView?.id ?? null;
    useEffect(() => setPanels([]), [areaViewId]);

    // An opened column's table may leave the Area or be deleted.
    useEffect(() => {
        if (panels.length === 0) return;
        const shown = new Set(areaView?.tables.map((i) => i.tableId) ?? []);
        if (panels.some((panel) => !shown.has(panel.root.tableId))) {
            setPanels((current) =>
                current.filter((panel) => shown.has(panel.root.tableId))
            );
        }
    }, [panels, areaView]);

    const close = useCallback(
        (panelId: string) =>
            setPanels((current) => current.filter((p) => p.id !== panelId)),
        []
    );

    // Escape closes the most recently opened table.
    const hasPanels = panels.length > 0;
    useEffect(() => {
        if (!hasPanels) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setPanels((current) => current.slice(0, -1));
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [hasPanels]);

    const open = useCallback(
        (tableId: string, fieldId: string) => {
            const instance = areaView?.tables.find(
                (i) => i.tableId === tableId
            );
            const table = tables.find((t) => t.id === tableId);
            const width = table
                ? getTableDimensions(table).width
                : MIN_TABLE_SIZE;
            const list = columnLinks({
                tableId,
                fieldId,
                tables,
                relationships,
            });
            const groups = groupLinksByArea(list, areaViews).length;
            setPanels((current) =>
                togglePanel(current, {
                    tableId,
                    fieldId,
                    wanted: {
                        x: (instance?.x ?? 0) + width + PANEL_GAP,
                        y: instance?.y ?? 0,
                    },
                    estimatedHeight: estimatePanelHeight(list.length, groups),
                })
            );
        },
        [areaView, tables, relationships, areaViews]
    );

    const follow = useCallback(
        (panelId: string, link: ColumnLink) =>
            setPanels((current) => followInPanel(current, panelId, link)),
        []
    );

    const backTo = useCallback(
        (panelId: string, index: number) =>
            setPanels((current) => backInPanel(current, panelId, index)),
        []
    );

    const contextValue: ConnectionsContextValue = useMemo(
        () => ({ links, panels, open, follow, backTo, close }),
        [links, panels, open, follow, backTo, close]
    );

    const connectionNodes: ConnectionsNodeType[] = useMemo(
        () =>
            panels.map((panel, index) => ({
                id: connectionsNodeId(panel.id),
                type: 'connections' as const,
                position: panel.position,
                data: { panelId: panel.id },
                zIndex: 20 + index,
            })),
        [panels]
    );

    const connectionEdges: FloatEdgeType[] = useMemo(
        () =>
            panels.map((panel) => ({
                id: `${connectionsNodeId(panel.id)}:line`,
                type: 'float-edge' as const,
                source: panel.root.tableId,
                sourceHandle: `${RIGHT_HANDLE_ID_PREFIX}${panel.root.fieldId}`,
                target: connectionsNodeId(panel.id),
                targetHandle: CONNECTIONS_HANDLE_ID,
                deletable: false,
                selectable: false,
                data: {
                    relationshipId: '',
                    collapsed: false,
                    highlighted: true,
                },
            })),
        [panels]
    );

    /** Keeps each connections table where the user moved it. */
    const applyConnectionPositionChanges = useCallback(
        (changes: NodePositionChange[]) => {
            const moves = new Map<string, { x: number; y: number }>();
            for (const change of changes) {
                if (
                    change.position &&
                    change.id.startsWith(CONNECTIONS_NODE_PREFIX)
                ) {
                    moves.set(
                        change.id.slice(CONNECTIONS_NODE_PREFIX.length),
                        change.position
                    );
                }
            }
            if (moves.size === 0) return;
            setPanels((current) =>
                [...moves].reduce(
                    (next, [id, position]) => movePanel(next, id, position),
                    current
                )
            );
        },
        []
    );

    return {
        contextValue,
        connectionNodes,
        connectionEdges,
        applyConnectionPositionChanges,
    };
};
