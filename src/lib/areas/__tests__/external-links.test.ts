import { describe, expect, it } from 'vitest';
import type { DBTable } from '@/lib/domain/db-table';
import type { DBField } from '@/lib/domain/db-field';
import type { DBRelationship } from '@/lib/domain/db-relationship';
import type { AreaView } from '@/lib/domain/area-view';
import {
    columnKey,
    columnLinks,
    externalLinksByColumn,
    groupLinksByArea,
    shortLinkLabel,
    tableLinks,
} from '../external-links';

const field = (
    tableId: string,
    name: string,
    options: Partial<DBField> = {}
): DBField => ({
    id: `${tableId}.${name}`,
    name,
    type: { id: 'bigint', name: 'bigint' },
    primaryKey: false,
    unique: false,
    nullable: true,
    createdAt: 0,
    ...options,
});
const pk = (tableId: string, name = 'id') =>
    field(tableId, name, { primaryKey: true, unique: true, nullable: false });
const table = (id: string, fields: DBField[]): DBTable => ({
    id,
    name: id,
    x: 0,
    y: 0,
    fields,
    indexes: [],
    color: '#8eb7ff',
    isView: false,
    createdAt: 0,
});
/** `child.fk > parent.pk`, as ChartDB imports it. */
const ref = (
    child: string,
    fk: string,
    parent: string,
    key: string
): DBRelationship => ({
    id: `${child}.${fk}->${parent}.${key}`,
    name: `${child}_${fk}`,
    sourceTableId: parent,
    sourceFieldId: `${parent}.${key}`,
    targetTableId: child,
    targetFieldId: `${child}.${fk}`,
    sourceCardinality: 'one',
    targetCardinality: 'many',
    createdAt: 0,
});

const users = table('users', [pk('users', 'user_id'), field('users', 'email')]);
const sessions = table('sessions', [
    pk('sessions'),
    field('sessions', 'user_id'),
]);
const teamPlayer = table('team_player', [
    pk('team_player'),
    field('team_player', 'updated_by'),
    field('team_player', 'team_id'),
]);
const teams = table('teams', [pk('teams'), field('teams', 'updated_by')]);
const tables = [users, sessions, teamPlayer, teams];
const relationships = [
    ref('sessions', 'user_id', 'users', 'user_id'),
    ref('team_player', 'updated_by', 'users', 'user_id'),
    ref('teams', 'updated_by', 'users', 'user_id'),
    ref('team_player', 'team_id', 'teams', 'id'),
];
const area = (id: string, order: number, tableIds: string[]): AreaView => ({
    id,
    name: id,
    color: `#${order}${order}${order}`,
    order,
    tables: tableIds.map((tableId) => ({ tableId, x: 0, y: 0 })),
    createdAt: 0,
});

describe('external links', () => {
    it("marks a shown column with its links to tables the Area doesn't show", () => {
        const links = externalLinksByColumn({
            instances: area('Users', 0, ['users', 'sessions']).tables,
            tables,
            relationships,
        });
        // sessions.user_id is inside the Area, so it is not external.
        expect([...links.keys()]).toEqual([
            columnKey('users', 'users.user_id'),
        ]);
        const userId = links.get(columnKey('users', 'users.user_id'))!;
        expect(
            userId.map((l) => `${l.to.tableName}.${l.to.fieldName}`)
        ).toEqual(['team_player.updated_by', 'teams.updated_by']);
        expect(userId.every((l) => l.direction === 'incoming')).toBe(true);
        expect(shortLinkLabel(userId)).toBe('2 tables');
        expect(shortLinkLabel(userId.slice(0, 1))).toBe(
            'team_player.updated_by'
        );
    });

    it('follows a column and then a table, link by link', () => {
        const fromUserId = columnLinks({
            tableId: 'users',
            fieldId: 'users.user_id',
            tables,
            relationships,
        });
        expect(fromUserId).toHaveLength(3);
        const next = tableLinks({
            tableId: 'team_player',
            tables,
            relationships,
        });
        expect(
            next.map(
                (l) =>
                    `${l.from.fieldName} ${l.direction} ${l.to.tableName}.${l.to.fieldName}`
            )
        ).toEqual([
            'updated_by outgoing users.user_id',
            'team_id outgoing teams.id',
        ]);
    });

    it('groups links by the Area that shows the other table', () => {
        const links = columnLinks({
            tableId: 'users',
            fieldId: 'users.user_id',
            tables,
            relationships,
        });
        const groups = groupLinksByArea(links, [
            area('Users', 0, ['users', 'sessions']),
            area('Teams', 1, ['teams', 'team_player']),
        ]);
        expect(
            groups.map((g) => [g.areaName, g.links.map((l) => l.to.tableName)])
        ).toEqual([
            ['Users', ['sessions']],
            ['Teams', ['team_player', 'teams']],
        ]);
        const noArea = groupLinksByArea(links, []);
        expect(noArea).toHaveLength(1);
        expect(noArea[0].areaId).toBeNull();
    });
});
