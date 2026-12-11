import { describe, expect, it } from 'vitest';
import type { DBTable } from '@/lib/domain/db-table';
import type { DBRelationship } from '@/lib/domain/db-relationship';
import type { AreaView } from '@/lib/domain/area-view';
import {
    BOX_LABEL_HEIGHT,
    BOX_PADDING,
    countOverviewLinks,
    layoutOverviewBoxes,
    memberToInstance,
    UNASSIGNED_BOX_ID,
} from '../area-overview';
import { extractAreaBlocks, serializeAreaViews } from '../area-dbml';

const table = (id: string, x = 0, y = 0): DBTable => ({
    id,
    name: id,
    x,
    y,
    fields: [],
    indexes: [],
    color: '#8eb7ff',
    isView: false,
    createdAt: 0,
});
const rel = (id: string, a: string, b: string): DBRelationship => ({
    id,
    name: id,
    sourceTableId: a,
    sourceFieldId: `${a}.id`,
    targetTableId: b,
    targetFieldId: `${b}.fk`,
    sourceCardinality: 'one',
    targetCardinality: 'many',
    createdAt: 0,
});
const area = (
    id: string,
    order: number,
    instances: [string, number, number][],
    box?: { x: number; y: number }
): AreaView => ({
    id,
    name: id,
    color: '#123456',
    order,
    tables: instances.map(([tableId, x, y]) => ({ tableId, x, y })),
    createdAt: 0,
    ...(box ? { box } : {}),
});
const size = () => ({ width: 200, height: 100 });
const tables = ['users', 'sessions', 'teams', 'team_player', 'loose'].map(
    (id) => table(id, 1000, 1000)
);

describe('Areas as boxes', () => {
    const areas = [
        area('Users', 0, [
            ['users', 100, 50],
            ['sessions', 400, 50],
        ]),
        area('Teams', 1, [
            ['teams', 0, 0],
            ['team_player', 0, 300],
            ['users', 300, 0],
        ]),
    ];

    it('draws one box per Area around its tables, and a box for tables in no Area', () => {
        const boxes = layoutOverviewBoxes({ areaViews: areas, tables, size });
        expect(boxes.map((b) => b.id)).toEqual([
            'Users',
            'Teams',
            UNASSIGNED_BOX_ID,
        ]);
        const [users, teams, loose] = boxes;
        // Positions inside the box keep the Area's layout, shifted to the box's corner.
        expect(users.members.map((m) => [m.tableId, m.x, m.y])).toEqual([
            ['users', BOX_PADDING, BOX_PADDING + BOX_LABEL_HEIGHT],
            ['sessions', BOX_PADDING + 300, BOX_PADDING + BOX_LABEL_HEIGHT],
        ]);
        expect(users.width).toBe(BOX_PADDING + 300 + 200 + BOX_PADDING);
        // Boxes never overlap when laid out automatically.
        expect(teams.x).toBeGreaterThanOrEqual(users.x + users.width);
        // users is in both Areas: a Dupe in both boxes.
        expect(
            teams.members.find((m) => m.tableId === 'users')?.areaCount
        ).toBe(2);
        expect(loose.members.map((m) => m.tableId)).toEqual(['loose']);
    });

    it('keeps a stored box where it was put, and turns a moved table back into Area coordinates', () => {
        const moved = [{ ...areas[0], box: { x: 5000, y: 3000 } }, areas[1]];
        const [users, teams] = layoutOverviewBoxes({
            areaViews: moved,
            tables,
            size,
        });
        expect([users.x, users.y, users.placed]).toEqual([5000, 3000, true]);
        expect(teams.placed).toBe(false);
        expect(
            memberToInstance(users, {
                x: BOX_PADDING + 10,
                y: BOX_PADDING + BOX_LABEL_HEIGHT + 20,
            })
        ).toEqual({ x: 110, y: 70 });
    });

    it('counts relationships between boxes, not those inside one', () => {
        const boxes = layoutOverviewBoxes({ areaViews: areas, tables, size });
        const links = countOverviewLinks({
            boxes,
            relationships: [
                rel('a', 'users', 'sessions'), // inside Users
                rel('b', 'users', 'team_player'), // users is also in Teams: inside Teams
                rel('c', 'teams', 'team_player'), // inside Teams
                rel('d', 'sessions', 'team_player'), // Users <-> Teams
                rel('e', 'sessions', 'loose'), // Users <-> no Area
                rel('f', 'teams', 'sessions'), // Teams <-> Users
            ],
        });
        expect(links).toEqual([
            { from: 'Users', to: 'Teams', count: 2 },
            { from: 'Users', to: UNASSIGNED_BOX_ID, count: 1 },
        ]);
    });

    it('writes and reads a box position on the Area block', () => {
        const text = serializeAreaViews(
            [area('Users', 0, [['users', 1, 2]], { x: 640, y: -80 })],
            { tables }
        );
        expect(text.split('\n')[0]).toBe(
            'Area "Users" [color: #123456, x: 640, y: -80] {'
        );
        const parsed = extractAreaBlocks(text);
        expect(parsed.issues).toEqual([]);
        expect(parsed.areas[0].box).toEqual({ x: 640, y: -80 });
    });
});
