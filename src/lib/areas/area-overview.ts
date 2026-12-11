/**
 * Areas as boxes (LuxDBDiagram).
 *
 * Purpose: lays out the whole-diagram view as one labelled box per Area, each holding that
 * Area's tables at the positions they have inside the Area, plus a box for tables in no Area,
 * and counts the relationships between each pair of Areas so the view can draw one line per
 * pair instead of dozens.
 * Scope: pure and deterministic. A table shown by two Areas appears in both boxes (a Dupe);
 * there is still one definition of it.
 * Operational role: used by the Areas overview canvas
 * (`src/pages/editor-page/canvas/area-overview/`).
 */
import type { AreaView } from '@/lib/domain/area-view';
import type { DBRelationship } from '@/lib/domain/db-relationship';
import type { DBTable } from '@/lib/domain/db-table';
import { sortAreaViews } from './area-view-ops';

/** Space inside a box around its tables; the top leaves room for the label. */
export const BOX_PADDING = 40;
export const BOX_LABEL_HEIGHT = 44;
/** Gap between boxes laid out automatically. */
export const BOX_GAP = 120;
/** Boxes laid out automatically wrap onto a new row past this width. */
const ROW_WIDTH = 4200;

/** Id used for the box of tables that no Area shows. */
export const UNASSIGNED_BOX_ID = '__unassigned__';

export interface OverviewMember {
    tableId: string;
    /** Position inside the box. */
    x: number;
    y: number;
    width: number;
    height: number;
    /** How many Areas show this table (2 or more makes it a Dupe). */
    areaCount: number;
}

export interface OverviewBox {
    /** The Area's id, or `UNASSIGNED_BOX_ID`. */
    id: string;
    areaId: string | null;
    name: string;
    color: string;
    fileName?: string | null;
    x: number;
    y: number;
    width: number;
    height: number;
    /** Whether the position was stored (moved by the user) rather than laid out. */
    placed: boolean;
    /** The Area coordinates of the box's inside origin, to turn a moved member back. */
    origin: { x: number; y: number };
    members: OverviewMember[];
}

export interface OverviewLink {
    /** Box ids, in a fixed order. */
    from: string;
    to: string;
    count: number;
}

type Size = (table: DBTable) => { width: number; height: number };

const EMPTY_BOX = { width: 320, height: 160 };

const buildBox = (
    id: string,
    meta: Pick<OverviewBox, 'areaId' | 'name' | 'color' | 'fileName'>,
    instances: readonly { tableId: string; x: number; y: number }[],
    tablesById: Map<string, DBTable>,
    areaCounts: Map<string, number>,
    size: Size
): Omit<OverviewBox, 'x' | 'y' | 'placed'> => {
    const present = instances.filter((i) => tablesById.has(i.tableId));
    if (present.length === 0) {
        return {
            id,
            ...meta,
            width: EMPTY_BOX.width,
            height: EMPTY_BOX.height,
            origin: { x: 0, y: 0 },
            members: [],
        };
    }
    const minX = Math.min(...present.map((i) => i.x));
    const minY = Math.min(...present.map((i) => i.y));
    let maxX = -Infinity;
    let maxY = -Infinity;
    const members = present.map((instance) => {
        const { width, height } = size(tablesById.get(instance.tableId)!);
        const x = instance.x - minX + BOX_PADDING;
        const y = instance.y - minY + BOX_PADDING + BOX_LABEL_HEIGHT;
        maxX = Math.max(maxX, x + width);
        maxY = Math.max(maxY, y + height);
        return {
            tableId: instance.tableId,
            x,
            y,
            width,
            height,
            areaCount: areaCounts.get(instance.tableId) ?? 0,
        };
    });
    return {
        id,
        ...meta,
        width: Math.max(maxX + BOX_PADDING, EMPTY_BOX.width),
        height: maxY + BOX_PADDING,
        origin: {
            x: minX - BOX_PADDING,
            y: minY - BOX_PADDING - BOX_LABEL_HEIGHT,
        },
        members,
    };
};

/**
 * The boxes of the whole-diagram view.
 *
 * @param input The Areas, the canonical tables (their own x/y place tables in no Area) and a
 *        size function (ChartDB's table dimensions).
 * @returns One box per Area in Area order, then the box of tables in no Area if there are any.
 */
export const layoutOverviewBoxes = ({
    areaViews,
    tables,
    size,
}: {
    areaViews: readonly AreaView[];
    tables: readonly DBTable[];
    size: Size;
}): OverviewBox[] => {
    const tablesById = new Map(tables.map((table) => [table.id, table]));
    const areaCounts = new Map<string, number>();
    for (const view of areaViews) {
        for (const id of new Set(view.tables.map((i) => i.tableId))) {
            areaCounts.set(id, (areaCounts.get(id) ?? 0) + 1);
        }
    }

    const built = sortAreaViews(areaViews).map((view) => ({
        stored: view.box ?? null,
        box: buildBox(
            view.id,
            {
                areaId: view.id,
                name: view.name,
                color: view.color,
                fileName: view.fileName,
            },
            view.tables,
            tablesById,
            areaCounts,
            size
        ),
    }));
    const unassigned = tables.filter((t) => !areaCounts.has(t.id));
    if (unassigned.length > 0) {
        built.push({
            stored: null,
            box: buildBox(
                UNASSIGNED_BOX_ID,
                {
                    areaId: null,
                    name: '',
                    color: '#94a3b8',
                    fileName: null,
                },
                unassigned.map((t) => ({ tableId: t.id, x: t.x, y: t.y })),
                tablesById,
                areaCounts,
                size
            ),
        });
    }

    // Boxes without a stored position go in rows below the stored ones (so a box the user
    // placed never moves).
    const storedBottom = built.reduce(
        (bottom, { stored, box }) =>
            stored ? Math.max(bottom, stored.y + box.height + BOX_GAP) : bottom,
        0
    );
    let cursorX = 0;
    let cursorY = storedBottom;
    let rowHeight = 0;
    return built.map(({ stored, box }) => {
        if (stored) return { ...box, x: stored.x, y: stored.y, placed: true };
        if (cursorX > 0 && cursorX + box.width > ROW_WIDTH) {
            cursorX = 0;
            cursorY += rowHeight + BOX_GAP;
            rowHeight = 0;
        }
        const placed = { ...box, x: cursorX, y: cursorY, placed: false };
        cursorX += box.width + BOX_GAP;
        rowHeight = Math.max(rowHeight, box.height);
        return placed;
    });
};

/** Turns a member's new position inside its box back into the Area instance position. */
export const memberToInstance = (
    box: Pick<OverviewBox, 'origin'>,
    position: { x: number; y: number }
) => ({ x: box.origin.x + position.x, y: box.origin.y + position.y });

/**
 * Relationships between Areas: for each relationship whose ends no single box holds together,
 * one count for each pair of boxes holding its two ends.
 */
export const countOverviewLinks = ({
    boxes,
    relationships,
}: {
    boxes: readonly OverviewBox[];
    relationships: readonly DBRelationship[];
}): OverviewLink[] => {
    const boxesOf = new Map<string, string[]>();
    for (const box of boxes) {
        for (const member of box.members) {
            const list = boxesOf.get(member.tableId) ?? [];
            list.push(box.id);
            boxesOf.set(member.tableId, list);
        }
    }
    const order = new Map(boxes.map((box, index) => [box.id, index]));
    const counts = new Map<string, OverviewLink>();
    for (const rel of relationships) {
        const a = boxesOf.get(rel.sourceTableId) ?? [];
        const b = boxesOf.get(rel.targetTableId) ?? [];
        if (a.some((id) => b.includes(id))) continue; // drawn inside a box
        for (const from of a) {
            for (const to of b) {
                const [first, second] =
                    (order.get(from) ?? 0) <= (order.get(to) ?? 0)
                        ? [from, to]
                        : [to, from];
                const key = `${first}|${second}`;
                const link = counts.get(key) ?? {
                    from: first,
                    to: second,
                    count: 0,
                };
                link.count += 1;
                counts.set(key, link);
            }
        }
    }
    return [...counts.values()].sort(
        (x, y) =>
            (order.get(x.from) ?? 0) - (order.get(y.from) ?? 0) ||
            (order.get(x.to) ?? 0) - (order.get(y.to) ?? 0)
    );
};
