/**
 * External links (LuxDBDiagram).
 *
 * Purpose: an Area does not draw tables it does not show. Instead each shown column that has
 * relationships with tables outside the Area carries a short list of those links, and any
 * column or table can be followed link by link ("users.user_id -> team_player.updated_by,
 * then team_player.team_id -> teams.team_id") in a temporary connections table.
 * Scope: pure and deterministic, derived from the canonical relationships every time; nothing
 * here creates or changes a table, column or relationship, and nothing is stored.
 * Operational role: the canvas marks columns with `externalLinksByColumn` and fills the
 * connections table with `columnLinks` and `tableLinks`.
 */
import type { DBRelationship } from '@/lib/domain/db-relationship';
import type { DBTable } from '@/lib/domain/db-table';
import type { AreaView } from '@/lib/domain/area-view';
import { resolveFloatCards, type FloatRow, type FloatRowEnd } from './floats';
import { getAreaViewsContainingTable } from './area-view-ops';

/** One relationship seen from one of its columns. */
export interface ColumnLink {
    relationshipId: string;
    /** Whether `from` holds the foreign key (outgoing) or is referenced by `to` (incoming). */
    direction: 'outgoing' | 'incoming';
    /** The end the link is seen from. */
    from: FloatRowEnd;
    /** The other end. */
    to: FloatRowEnd;
}

/** Key of a column in maps: `tableId:fieldId`. */
export const columnKey = (tableId: string, fieldId: string) =>
    `${tableId}:${fieldId}`;

const toLink = (row: FloatRow): ColumnLink => ({
    relationshipId: row.relationshipId,
    direction: row.direction,
    from: row.local,
    to: row.external,
});

const byOtherEnd = (a: ColumnLink, b: ColumnLink) =>
    a.to.tableName.localeCompare(b.to.tableName) ||
    a.to.fieldName.localeCompare(b.to.fieldName) ||
    a.relationshipId.localeCompare(b.relationshipId);

/** Relationships with exactly one end among the given tables (self-references excluded). */
const crossing = (
    relationships: readonly DBRelationship[],
    inside: ReadonlySet<string>
) =>
    relationships.filter(
        (rel) => inside.has(rel.sourceTableId) !== inside.has(rel.targetTableId)
    );

/**
 * The links that leave an Area, grouped by the shown column they start from.
 *
 * @param input The Area's instances, the canonical tables and all relationships.
 * @returns Per column (`columnKey`), its links to tables the Area does not show, sorted by
 *          the other end.
 */
export const externalLinksByColumn = ({
    instances,
    tables,
    relationships,
}: {
    instances: AreaView['tables'];
    tables: readonly DBTable[];
    relationships: readonly DBRelationship[];
}): Map<string, ColumnLink[]> => {
    const shown = new Set(instances.map((instance) => instance.tableId));
    const cards = resolveFloatCards({
        crossRelationships: crossing(relationships, shown),
        tables,
        instances,
    });
    const result = new Map<string, ColumnLink[]>();
    for (const card of cards) {
        for (const row of card.rows) {
            const key = columnKey(row.local.tableId, row.local.fieldId);
            const list = result.get(key) ?? [];
            list.push(toLink(row));
            result.set(key, list);
        }
    }
    for (const list of result.values()) list.sort(byOtherEnd);
    return result;
};

/** Every link of one table, seen from its own columns (in column order). */
export const tableLinks = ({
    tableId,
    tables,
    relationships,
}: {
    tableId: string;
    tables: readonly DBTable[];
    relationships: readonly DBRelationship[];
}): ColumnLink[] => {
    const table = tables.find((t) => t.id === tableId);
    if (!table) return [];
    const cards = resolveFloatCards({
        crossRelationships: crossing(relationships, new Set([tableId])),
        tables,
        instances: [{ tableId, x: 0, y: 0 }],
    });
    const fieldOrder = new Map(
        table.fields.map((field, index) => [field.id, index])
    );
    return cards
        .flatMap((card) => card.rows.map(toLink))
        .sort(
            (a, b) =>
                (fieldOrder.get(a.from.fieldId) ?? 0) -
                    (fieldOrder.get(b.from.fieldId) ?? 0) || byOtherEnd(a, b)
        );
};

/** Every link of one column. */
export const columnLinks = (input: {
    tableId: string;
    fieldId: string;
    tables: readonly DBTable[];
    relationships: readonly DBRelationship[];
}): ColumnLink[] =>
    tableLinks(input).filter((link) => link.from.fieldId === input.fieldId);

/** A short label for a column's external links, for the marker beside it. */
export const shortLinkLabel = (links: readonly ColumnLink[]): string => {
    if (links.length === 1) {
        const [link] = links;
        return `${link.to.tableName}.${link.to.fieldName}`;
    }
    const tablesLinked = new Set(links.map((link) => link.to.tableId)).size;
    return tablesLinked === links.length
        ? `${links.length} tables`
        : `${links.length} links`;
};

export interface LinkGroup {
    /** The Area that shows the other tables first, or null for tables in no Area. */
    areaId: string | null;
    areaName: string | null;
    color: string | null;
    links: ColumnLink[];
}

/**
 * Groups links by the first Area (in Area order) that shows the other end's table, so a long
 * list reads as "Matches: …, Finances: …, In no Area: …".
 */
export const groupLinksByArea = (
    links: readonly ColumnLink[],
    areaViews: readonly AreaView[]
): LinkGroup[] => {
    const groups = new Map<string, LinkGroup>();
    const none: LinkGroup = {
        areaId: null,
        areaName: null,
        color: null,
        links: [],
    };
    const order: string[] = [];
    for (const link of links) {
        const home = getAreaViewsContainingTable(areaViews, link.to.tableId)[0];
        if (!home) {
            none.links.push(link);
            continue;
        }
        let group = groups.get(home.id);
        if (!group) {
            group = {
                areaId: home.id,
                areaName: home.name,
                color: home.color,
                links: [],
            };
            groups.set(home.id, group);
            order.push(home.id);
        }
        group.links.push(link);
    }
    const sorted = [...groups.values()].sort(
        (a, b) =>
            (areaViews.find((v) => v.id === a.areaId)?.order ?? 0) -
            (areaViews.find((v) => v.id === b.areaId)?.order ?? 0)
    );
    return none.links.length > 0 ? [...sorted, none] : sorted;
};
