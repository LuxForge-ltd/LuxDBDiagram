import { describe, expect, it } from 'vitest';
import { DatabaseType } from '@/lib/domain/database-type';
import { repairDBML, describeRepairProblem } from '../dbml-repair';
import { importDBMLToDiagram } from '../dbml-import';
import { verifyDBML } from '../verify-dbml';

const opts = { databaseType: DatabaseType.POSTGRESQL };

describe('repairDBML', () => {
    it('returns the text unchanged when it has no problems', () => {
        const dbml = 'Table a {\n  id int [pk]\n}\n';
        expect(repairDBML(dbml, opts)).toEqual({
            ok: true,
            content: dbml,
            problems: [],
        });
    });

    it('leaves out an inline ref to a missing table, keeping the column and its other settings', () => {
        const dbml = [
            'Table a {',
            '  id int [pk]',
            "  b_id bigint [not null, ref: > match_team_players.id, note: 'x, y']",
            '}',
        ].join('\n');
        const result = repairDBML(dbml, opts);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.content.split('\n')).toHaveLength(4);
        expect(result.content.split('\n')[2]).toBe(
            "  b_id bigint [not null, note: 'x, y']"
        );
        expect(result.problems).toHaveLength(1);
        expect(result.problems[0].line).toBe(3);
        expect(result.problems[0].message).toMatch(/match_team_players/);
        expect(result.problems[0].action).toBe('relationship_left_out');
    });

    it('leaves out a Ref line to a missing table', () => {
        const dbml = [
            'Table a {',
            '  id int [pk]',
            '}',
            'Ref: a.id > missing.id',
            '',
        ].join('\n');
        const result = repairDBML(dbml, opts);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.content.split('\n')[3]).toBe('');
        expect(result.problems[0].line).toBe(4);
    });

    it('names the source file and line in merged folder text', () => {
        const dbml = [
            '// ==== file: users.dbml ====',
            'Table users {',
            '  id int [pk]',
            '}',
            '// ==== file: finances.dbml ====',
            'Table entries {',
            '  id int [pk]',
            '  player_id int [ref: > match_team_players.id]',
            '  user_id int [ref: > users.id]',
            '}',
        ].join('\n');
        const result = repairDBML(dbml, opts);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.problems).toHaveLength(1);
        expect(result.problems[0]).toMatchObject({
            file: 'finances.dbml',
            fileLine: 3,
        });
        expect(describeRepairProblem(result.problems[0])).toMatch(
            /finances\.dbml, line 3\): this relationship is left out/
        );
        expect(result.content).toContain('[ref: > users.id]');
    });

    it('leaves out a merged file with a syntax error and keeps the others', () => {
        const dbml = [
            '// ==== file: good.dbml ====',
            'Table good {',
            '  id int [pk]',
            '}',
            '// ==== file: bad.dbml ====',
            'Table bad {',
            '  id int [pk',
            '}',
        ].join('\n');
        const result = repairDBML(dbml, opts);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.problems).toHaveLength(1);
        expect(result.problems[0]).toMatchObject({
            file: 'bad.dbml',
            action: 'file_left_out',
        });
        expect(verifyDBML(result.content, opts).hasError).toBe(false);
        expect(result.content).toContain('Table good');
        expect(result.content).not.toContain('Table bad');
    });

    it('reports a syntax error in pasted text that is not merged files', () => {
        const result = repairDBML('Table a {\n  id int [pk\n}\n', opts);
        expect(result.ok).toBe(false);
    });
});

describe('importDBMLToDiagram tolerant', () => {
    const broken = [
        'Table a {',
        '  id int [pk]',
        '  b_id int [ref: > missing.id]',
        '}',
        'Table c {',
        '  id int [pk]',
        '  a_id int [ref: > a.id]',
        '}',
    ].join('\n');

    it('still throws without the option', async () => {
        await expect(importDBMLToDiagram(broken, opts)).rejects.toBeTruthy();
    });

    it('imports with the option, leaving the broken relationship out and reporting it', async () => {
        let warnings: string[] = [];
        const diagram = await importDBMLToDiagram(broken, {
            ...opts,
            tolerant: true,
            onIssues: (issues) => {
                warnings = issues
                    .filter((issue) => issue.code === 'dbml_left_out')
                    .map((issue) => issue.message);
            },
        });
        expect(diagram.tables?.map((t) => t.name).sort()).toEqual(['a', 'c']);
        expect(
            diagram.tables
                ?.find((t) => t.name === 'a')
                ?.fields.map((f) => f.name)
        ).toEqual(['id', 'b_id']);
        expect(diagram.relationships).toHaveLength(1);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toMatch(/missing/);
    });
});
