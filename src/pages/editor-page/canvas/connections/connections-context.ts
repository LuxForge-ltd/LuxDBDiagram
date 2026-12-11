/**
 * Connections context (LuxDBDiagram).
 *
 * Purpose: shares an Area's external links and the open connections tables with the table
 * nodes (which mark columns) and the connections nodes (which list and follow links).
 * Scope: canvas UI state only; nothing here is stored.
 */
import { createContext, useContext } from 'react';
import type { ColumnLink } from '@/lib/areas/external-links';
import type { ConnectionsPanel } from '@/lib/areas/connection-panels';

export type {
    ConnectionStep,
    ConnectionsPanel,
} from '@/lib/areas/connection-panels';

export interface ConnectionsContextValue {
    /** Per shown column (`columnKey`), its links to tables outside the Area. */
    links: Map<string, ColumnLink[]>;
    /** Open connections tables, oldest first. */
    panels: ConnectionsPanel[];
    /** Opens a column's connections table, or closes it when it is open. */
    open: (tableId: string, fieldId: string) => void;
    follow: (panelId: string, link: ColumnLink) => void;
    /** Goes back to a step of a table's chain (-1 for the column it started from). */
    backTo: (panelId: string, index: number) => void;
    close: (panelId: string) => void;
}

const empty = new Map<string, ColumnLink[]>();
const noop = () => {};

export const connectionsContext = createContext<ConnectionsContextValue>({
    links: empty,
    panels: [],
    open: noop,
    follow: noop,
    backTo: noop,
    close: noop,
});

export const useConnections = () => useContext(connectionsContext);
