/**
 * Tolerant DBML import (LuxDBDiagram).
 *
 * Purpose: lets DBML with problems still be imported, so the problems can be fixed in the app.
 * Each problem the parser reports is worked around in a copy of the text, and the problem is
 * returned as a warning:
 * - a relationship the parser cannot resolve (a `Ref` line, or an inline `ref:` setting) is left
 *   out of the copy;
 * - any other error inside one file of a merged folder leaves that whole file out of the copy.
 * Scope: works on a copy only. Line numbers are kept (lines are blanked, never removed), so
 * warnings point at the text as written. Text that is not merged files and has an error that is
 * not a relationship cannot be worked around, and stays an error.
 * Operational role: used by the DBML import dialog through `importDBMLToDiagram`'s `tolerant`
 * option. Saving back to files never uses the copy.
 */
import type { DatabaseType } from '@/lib/domain/database-type';
import { verifyDBML } from './verify-dbml';
import { locateLineByFileHeaders } from '@/lib/areas/multi-file-dbml';

export interface DBMLRepairProblem {
    /** The parser's message. */
    message: string;
    /** 1-based line in the text as given. */
    line: number;
    /** Source file and its line, when the text is merged files. */
    file?: string;
    fileLine?: number;
    /** What was left out of the import to get past it. */
    action: 'relationship_left_out' | 'file_left_out';
}

export type DBMLRepairResult =
    | {
          ok: true;
          /** Text that parses; the input itself when it had no problems. */
          content: string;
          problems: DBMLRepairProblem[];
      }
    | {
          ok: false;
          /** Problems worked around before the one that could not be. */
          problems: DBMLRepairProblem[];
          message: string;
          line: number;
      };

/** Stops runaway loops on text with very many problems. */
const MAX_REPAIRS = 200;

const FILE_HEADER = /^\/\/ ==== file: (.+) ====$/;
const SECTION_END = /^\/\/ ==== /;

/** Removes an inline `ref: ...` setting from a column line, or returns null if it has none. */
const stripInlineRef = (line: string): string | null => {
    const open = line.indexOf('[');
    const close = line.lastIndexOf(']');
    if (open < 0 || close < open) return null;
    const settings = line.slice(open + 1, close);
    // Settings are comma separated; quoted notes and defaults may hold commas, so split
    // only on commas outside quotes.
    const parts: string[] = [];
    let current = '';
    let quote: string | null = null;
    for (const char of settings) {
        if (quote) {
            if (char === quote) quote = null;
            current += char;
        } else if (char === "'" || char === '"' || char === '`') {
            quote = char;
            current += char;
        } else if (char === ',') {
            parts.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    parts.push(current);
    const kept = parts.filter((part) => !/^\s*ref\s*:/i.test(part));
    if (kept.length === parts.length) return null;
    const rest = kept.map((part) => part.trim()).join(', ');
    const before = line.slice(0, open).replace(/\s+$/, '');
    const after = line.slice(close + 1);
    return rest ? `${before} [${rest}]${after}` : `${before}${after}`;
};

/** Lines [start, end) of the merged file holding `line` (1-based), or null. */
const fileSection = (
    lines: readonly string[],
    line: number
): { start: number; end: number; file: string } | null => {
    for (let index = Math.min(line, lines.length) - 1; index >= 0; index--) {
        const header = FILE_HEADER.exec(lines[index]);
        if (!header) continue;
        let end = index + 1;
        while (end < lines.length && !SECTION_END.test(lines[end])) end++;
        return { start: index + 1, end, file: header[1] };
    }
    return null;
};

/**
 * Works around each parser error in a copy of `content` until the copy parses.
 *
 * @param content DBML text, optionally merged files with `// ==== file: ... ====` headers.
 * @param options The target database type, as for validation.
 * @returns The text to import and the problems worked around, or the first problem that could
 *          not be worked around.
 */
export const repairDBML = (
    content: string,
    { databaseType }: { databaseType: DatabaseType }
): DBMLRepairResult => {
    const lines = content.split('\n');
    const problems: DBMLRepairProblem[] = [];

    for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
        const current = lines.join('\n');
        const result = verifyDBML(current, { databaseType });
        if (!result.hasError) {
            return { ok: true, content: current, problems };
        }

        const message = result.parsedError?.message ?? result.errorText;
        const line = result.parsedError?.line ?? 1;
        const index = line - 1;
        const source = locateLineByFileHeaders(content, line);
        const problem = {
            message,
            line,
            ...(source ? { file: source.file, fileLine: source.line } : {}),
        };

        if (attempt === MAX_REPAIRS) {
            return { ok: false, problems, message, line };
        }

        // A relationship that cannot be resolved: leave it out.
        const text = lines[index] ?? '';
        if (/^\s*Ref\b[^{]*$/i.test(text)) {
            lines[index] = '';
            problems.push({ ...problem, action: 'relationship_left_out' });
            continue;
        }
        const stripped = stripInlineRef(text);
        if (
            stripped !== null &&
            /\bref|can ?not find|cannot find/i.test(message)
        ) {
            lines[index] = stripped;
            problems.push({ ...problem, action: 'relationship_left_out' });
            continue;
        }

        // Anything else inside one of several merged files: leave that file out.
        const section = fileSection(lines, line);
        if (
            section &&
            lines
                .slice(section.start, section.end)
                .some((sectionLine) => sectionLine !== '')
        ) {
            for (let i = section.start; i < section.end; i++) lines[i] = '';
            problems.push({
                ...problem,
                file: section.file,
                action: 'file_left_out',
            });
            continue;
        }

        return { ok: false, problems, message, line };
    }

    // Unreachable: the loop returns on its last attempt.
    return { ok: false, problems, message: 'Invalid DBML', line: 1 };
};

/** A one-line description of a worked-around problem, for warnings. */
export const describeRepairProblem = (problem: DBMLRepairProblem): string => {
    // The line in the combined text is shown by the dialog; a merged file's own line is added.
    const where = problem.file
        ? problem.fileLine
            ? ` (${problem.file}, line ${problem.fileLine})`
            : ` (${problem.file})`
        : '';
    const outcome =
        problem.action === 'relationship_left_out'
            ? 'this relationship is left out of the diagram until it is fixed'
            : `${problem.file ?? 'this file'} is left out of the diagram until it is fixed`;
    return `${problem.message}${where}: ${outcome}.`;
};
