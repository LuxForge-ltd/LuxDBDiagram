/**
 * Connection panels (LuxDBDiagram).
 *
 * Purpose: the state of the temporary connections tables open in an Area. Several can be open
 * at once, one per column; each keeps its own position and the chain of links followed from
 * it. Opening a column that is already open closes it; a new table is placed beside its
 * column's table, below any open table it would otherwise cover.
 * Scope: pure functions over plain data; the canvas keeps the list in React state and
 * nothing here is stored.
 */
import { columnKey, type ColumnLink } from './external-links';

/** One step of a followed chain: the table reached, and the link it was reached by. */
export interface ConnectionStep {
    tableId: string;
    /** The column of `tableId` the link arrived at. */
    fieldId: string;
    via: ColumnLink;
}

export interface ConnectionsPanel {
    /** `columnKey` of the column it was opened from. */
    id: string;
    root: { tableId: string; fieldId: string };
    steps: ConnectionStep[];
    position: { x: number; y: number };
    /** Height used to keep later tables from opening on top of this one. */
    estimatedHeight: number;
}

/** Width of a connections table on the canvas. */
export const CONNECTIONS_WIDTH = 380;
/** Gap between a table and the connections table opened beside it. */
export const PANEL_GAP = 80;
/** Gap between connections tables stacked one below another. */
export const PANEL_STACK_GAP = 24;

const HEADER_HEIGHT = 40;
const ROW_HEIGHT = 28;
const GROUP_HEADER_HEIGHT = 24;
const MAX_LIST_HEIGHT = 420;

/** A connections table's height for a list of links in `groups` Areas. */
export const estimatePanelHeight = (links: number, groups: number): number =>
    HEADER_HEIGHT +
    Math.min(
        MAX_LIST_HEIGHT,
        Math.max(1, links) * ROW_HEIGHT +
            Math.max(1, groups) * GROUP_HEADER_HEIGHT
    ) +
    8;

const overlaps = (
    a: { x: number; y: number; height: number },
    b: { x: number; y: number; height: number }
) =>
    a.x < b.x + CONNECTIONS_WIDTH &&
    b.x < a.x + CONNECTIONS_WIDTH &&
    a.y < b.y + b.height + PANEL_STACK_GAP &&
    b.y < a.y + a.height + PANEL_STACK_GAP;

/** Moves `wanted` down until it covers none of the open tables. */
export const placePanel = (
    wanted: { x: number; y: number },
    height: number,
    open: readonly ConnectionsPanel[]
): { x: number; y: number } => {
    const position = { ...wanted };
    for (let guard = 0; guard <= open.length; guard++) {
        const hit = open.find((panel) =>
            overlaps(
                { ...position, height },
                { ...panel.position, height: panel.estimatedHeight }
            )
        );
        if (!hit) break;
        position.y = hit.position.y + hit.estimatedHeight + PANEL_STACK_GAP;
    }
    return position;
};

/**
 * Opens a column's connections table, or closes it when it is already open. Other open
 * tables are kept.
 */
export const togglePanel = (
    panels: readonly ConnectionsPanel[],
    input: {
        tableId: string;
        fieldId: string;
        /** Where the table would go with nothing else open. */
        wanted: { x: number; y: number };
        estimatedHeight: number;
    }
): ConnectionsPanel[] => {
    const id = columnKey(input.tableId, input.fieldId);
    if (panels.some((panel) => panel.id === id)) {
        return panels.filter((panel) => panel.id !== id);
    }
    return [
        ...panels,
        {
            id,
            root: { tableId: input.tableId, fieldId: input.fieldId },
            steps: [],
            position: placePanel(input.wanted, input.estimatedHeight, panels),
            estimatedHeight: input.estimatedHeight,
        },
    ];
};

const update = (
    panels: readonly ConnectionsPanel[],
    id: string,
    change: (panel: ConnectionsPanel) => ConnectionsPanel
): ConnectionsPanel[] =>
    panels.map((panel) => (panel.id === id ? change(panel) : panel));

/** Follows a link in one table: it then lists the linked table's links. */
export const followInPanel = (
    panels: readonly ConnectionsPanel[],
    id: string,
    link: ColumnLink
): ConnectionsPanel[] =>
    update(panels, id, (panel) => ({
        ...panel,
        steps: [
            ...panel.steps,
            { tableId: link.to.tableId, fieldId: link.to.fieldId, via: link },
        ],
    }));

/** Goes back to a step of one table's chain (-1 for the column it started from). */
export const backInPanel = (
    panels: readonly ConnectionsPanel[],
    id: string,
    index: number
): ConnectionsPanel[] =>
    update(panels, id, (panel) => ({
        ...panel,
        steps: panel.steps.slice(0, index + 1),
    }));

export const movePanel = (
    panels: readonly ConnectionsPanel[],
    id: string,
    position: { x: number; y: number }
): ConnectionsPanel[] =>
    update(panels, id, (panel) => ({ ...panel, position }));
