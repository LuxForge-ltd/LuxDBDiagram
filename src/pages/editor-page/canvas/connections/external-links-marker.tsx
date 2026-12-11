/**
 * External links marker (LuxDBDiagram).
 *
 * Purpose: beside a column inside an Area, a short note of its links to tables the Area does
 * not show ("teams.team_id", or "55 tables") and a circled-arrow button that opens the
 * connections table for the column. Off-Area tables themselves are not drawn.
 * Scope: shown only inside an Area, only on columns that have such links.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { CircleArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { columnKey, shortLinkLabel } from '@/lib/areas/external-links';
import { useConnections } from './connections-context';

export const ExternalLinksMarker: React.FC<{
    tableId: string;
    fieldId: string;
}> = ({ tableId, fieldId }) => {
    const { t } = useTranslation();
    const { links, panel, open } = useConnections();
    const list = links.get(columnKey(tableId, fieldId));
    if (!list || list.length === 0) return null;
    const isOpen =
        panel?.root.tableId === tableId && panel.root.fieldId === fieldId;

    return (
        <span
            className="nodrag flex shrink-0 items-center gap-0.5"
            data-testid={`external-links-${fieldId}`}
        >
            <span
                className="max-w-[110px] truncate rounded bg-muted px-1 text-[10px] font-normal text-muted-foreground"
                title={list
                    .map((link) => `${link.to.tableName}.${link.to.fieldName}`)
                    .join('\n')}
            >
                {shortLinkLabel(list)}
            </span>
            <button
                type="button"
                className={cn(
                    'flex size-5 items-center justify-center rounded-full text-pink-600 hover:bg-pink-600 hover:text-white',
                    isOpen && 'bg-pink-600 text-white'
                )}
                title={t('luxdb.connections.open', { count: list.length })}
                onClick={(event) => {
                    event.stopPropagation();
                    open(tableId, fieldId);
                }}
                onDoubleClick={(event) => event.stopPropagation()}
            >
                <CircleArrowRight className="size-4" />
            </button>
        </span>
    );
};
