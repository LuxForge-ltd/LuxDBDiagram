import { describe, expect, it } from 'vitest';
import type { ColumnLink } from '../external-links';
import {
    backInPanel,
    CONNECTIONS_WIDTH,
    estimatePanelHeight,
    followInPanel,
    movePanel,
    PANEL_STACK_GAP,
    placePanel,
    togglePanel,
} from '../connection-panels';

const link = (to: string, id = `rel-${to}`): ColumnLink =>
    ({
        relationshipId: id,
        direction: 'incoming',
        from: {
            tableId: 'users',
            fieldId: 'users.id',
            tableName: 'users',
            fieldName: 'id',
        },
        to: {
            tableId: to,
            fieldId: `${to}.user_id`,
            tableName: to,
            fieldName: 'user_id',
        },
    }) as unknown as ColumnLink;

const open = (
    panels: Parameters<typeof togglePanel>[0],
    fieldId: string,
    wanted = { x: 400, y: 0 },
    estimatedHeight = 200
) =>
    togglePanel(panels, { tableId: 'users', fieldId, wanted, estimatedHeight });

describe('connection panels', () => {
    it('keeps an open table when another column is opened', () => {
        const one = open([], 'users.id');
        const two = open(one, 'users.team_id');
        expect(two.map((p) => p.root.fieldId)).toEqual([
            'users.id',
            'users.team_id',
        ]);
    });

    it('closes only the column that is opened again', () => {
        const two = open(open([], 'users.id'), 'users.team_id');
        const one = open(two, 'users.id');
        expect(one.map((p) => p.root.fieldId)).toEqual(['users.team_id']);
    });

    it('places a new table below an open table it would cover', () => {
        const one = open([], 'users.id');
        const two = open(one, 'users.team_id', { x: 420, y: 40 });
        expect(two[1].position).toEqual({ x: 420, y: 200 + PANEL_STACK_GAP });
        const three = open(two, 'users.org_id', { x: 400, y: 0 });
        expect(three[2].position.y).toBe(2 * (200 + PANEL_STACK_GAP));
    });

    it('leaves a table where it was wanted when nothing is in the way', () => {
        const one = open([], 'users.id');
        expect(
            placePanel({ x: 400 + CONNECTIONS_WIDTH + 10, y: 0 }, 200, one)
        ).toEqual({ x: 400 + CONNECTIONS_WIDTH + 10, y: 0 });
    });

    it('follows, goes back and moves within one table only', () => {
        const two = open(open([], 'users.id'), 'users.team_id');
        const [a, b] = two.map((p) => p.id);
        let next = followInPanel(two, a, link('team_player'));
        next = followInPanel(next, a, link('teams'));
        expect(next[0].steps.map((s) => s.tableId)).toEqual([
            'team_player',
            'teams',
        ]);
        expect(next[1].steps).toEqual([]);
        next = backInPanel(next, a, 0);
        expect(next[0].steps.map((s) => s.tableId)).toEqual(['team_player']);
        next = movePanel(next, b, { x: 1, y: 2 });
        expect(next[1].position).toEqual({ x: 1, y: 2 });
        expect(next[0].position).toEqual(two[0].position);
    });

    it('caps the estimated height of a long list', () => {
        expect(estimatePanelHeight(3, 1)).toBeLessThan(
            estimatePanelHeight(10, 2)
        );
        expect(estimatePanelHeight(500, 5)).toBe(estimatePanelHeight(900, 9));
    });
});
