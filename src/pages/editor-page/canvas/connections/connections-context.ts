/**
 * Connections context (LuxDBDiagram).
 *
 * Purpose: shares an Area's external links and the open connections table with the table
 * nodes (which mark columns) and the connections node (which lists and follows links).
 * Scope: canvas UI state only; nothing here is stored.
 */
import { createContext, useContext } from 'react';
import type { ColumnLink } from '@/lib/areas/external-links';

/** One step of a followed chain: the table reached, and the link it was reached by. */
export interface ConnectionStep {
    tableId: string;
    /** The column of `tableId` the link arrived at. */
    fieldId: string;
    via: ColumnLink;
}

export interface ConnectionsPanel {
    /** The column the connections table was opened from. */
    root: { tableId: string; fieldId: string };
    steps: ConnectionStep[];
    position: { x: number; y: number };
}

export interface ConnectionsContextValue {
    /** Per shown column (`columnKey`), its links to tables outside the Area. */
    links: Map<string, ColumnLink[]>;
    panel: ConnectionsPanel | null;
    open: (tableId: string, fieldId: string) => void;
    follow: (link: ColumnLink) => void;
    /** Goes back to a step of the chain (-1 for the column it started from). */
    backTo: (index: number) => void;
    close: () => void;
}

const empty = new Map<string, ColumnLink[]>();
const noop = () => {};

export const connectionsContext = createContext<ConnectionsContextValue>({
    links: empty,
    panel: null,
    open: noop,
    follow: noop,
    backTo: noop,
    close: noop,
});

export const useConnections = () => useContext(connectionsContext);
