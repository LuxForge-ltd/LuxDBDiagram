/**
 * Area connections (LuxDBDiagram).
 *
 * Purpose: inside an Area, works out each shown column's links to tables the Area does not
 * show, and holds the one temporary connections table the user can open from a column's
 * circled-arrow button. The table is placed beside the column's table, can be moved, and
 * closes with its X, with Escape, or when another Area opens. It is never stored.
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
    externalLinksByColumn,
    type ColumnLink,
} from '@/lib/areas/external-links';
import type { FloatEdgeType } from '../float-node/float-edge';
import { RIGHT_HANDLE_ID_PREFIX } from '../table-node/table-node-field';
import type {
    ConnectionsContextValue,
    ConnectionsPanel,
} from './connections-context';
import type { ConnectionsNodeType } from './connections-node';
import { CONNECTIONS_HANDLE_ID, CONNECTIONS_NODE_ID } from './connection-ids';

/** Gap between a table and the connections table opened beside it. */
const PANEL_GAP = 80;

export const useAreaConnections = ({
    areaView,
}: {
    areaView: AreaView | null;
}) => {
    const { tables, relationships } = useChartDB();
    const [panel, setPanel] = useState<ConnectionsPanel | null>(null);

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

    // A connections table belongs to the Area it was opened in.
    const areaViewId = areaView?.id ?? null;
    useEffect(() => setPanel(null), [areaViewId]);

    // The opened column's table may leave the Area or be deleted.
    useEffect(() => {
        if (
            panel &&
            !areaView?.tables.some((i) => i.tableId === panel.root.tableId)
        ) {
            setPanel(null);
        }
    }, [panel, areaView]);

    const close = useCallback(() => setPanel(null), []);

    useEffect(() => {
        if (!panel) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setPanel(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [panel]);

    const open = useCallback(
        (tableId: string, fieldId: string) => {
            const instance = areaView?.tables.find(
                (i) => i.tableId === tableId
            );
            const table = tables.find((t) => t.id === tableId);
            const width = table
                ? getTableDimensions(table).width
                : MIN_TABLE_SIZE;
            setPanel((current) =>
                current?.root.tableId === tableId &&
                current.root.fieldId === fieldId
                    ? null
                    : {
                          root: { tableId, fieldId },
                          steps: [],
                          position: {
                              x: (instance?.x ?? 0) + width + PANEL_GAP,
                              y: instance?.y ?? 0,
                          },
                      }
            );
        },
        [areaView, tables]
    );

    const follow = useCallback(
        (link: ColumnLink) =>
            setPanel((current) =>
                current
                    ? {
                          ...current,
                          steps: [
                              ...current.steps,
                              {
                                  tableId: link.to.tableId,
                                  fieldId: link.to.fieldId,
                                  via: link,
                              },
                          ],
                      }
                    : current
            ),
        []
    );

    const backTo = useCallback(
        (index: number) =>
            setPanel((current) =>
                current
                    ? { ...current, steps: current.steps.slice(0, index + 1) }
                    : current
            ),
        []
    );

    const contextValue: ConnectionsContextValue = useMemo(
        () => ({ links, panel, open, follow, backTo, close }),
        [links, panel, open, follow, backTo, close]
    );

    const connectionNodes: ConnectionsNodeType[] = useMemo(
        () =>
            panel
                ? [
                      {
                          id: CONNECTIONS_NODE_ID,
                          type: 'connections',
                          position: panel.position,
                          data: {},
                          zIndex: 20,
                      },
                  ]
                : [],
        [panel]
    );

    const connectionEdges: FloatEdgeType[] = useMemo(
        () =>
            panel
                ? [
                      {
                          id: `${CONNECTIONS_NODE_ID}:line`,
                          type: 'float-edge',
                          source: panel.root.tableId,
                          sourceHandle: `${RIGHT_HANDLE_ID_PREFIX}${panel.root.fieldId}`,
                          target: CONNECTIONS_NODE_ID,
                          targetHandle: CONNECTIONS_HANDLE_ID,
                          deletable: false,
                          selectable: false,
                          data: {
                              relationshipId: '',
                              collapsed: false,
                              highlighted: true,
                          },
                      },
                  ]
                : [],
        [panel]
    );

    /** Keeps the connections table where the user moved it. */
    const applyConnectionPositionChanges = useCallback(
        (changes: NodePositionChange[]) => {
            const last = [...changes]
                .reverse()
                .find(
                    (change) =>
                        change.id === CONNECTIONS_NODE_ID && change.position
                );
            if (!last?.position) return;
            const position = last.position;
            setPanel((current) =>
                current ? { ...current, position } : current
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
