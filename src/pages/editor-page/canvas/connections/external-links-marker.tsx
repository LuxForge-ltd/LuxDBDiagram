/**
 * External links marker (LuxDBDiagram).
 *
 * Purpose: for a column inside an Area that links to tables the Area does not show, a short
 * note beside the column name ("teams.team_id", or "55 tables") and a circled-arrow button
 * on the table's right border, level with the column, that opens or closes the column's
 * connections table. Off-Area tables themselves are not drawn.
 * Scope: shown only inside an Area, only on columns that have such links.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { CircleArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { columnKey, shortLinkLabel } from '@/lib/areas/external-links';
import { useConnections } from './connections-context';

interface MarkerProps {
    tableId: string;
    fieldId: string;
}

/** The short note beside the column name. */
export const ExternalLinksMarker: React.FC<MarkerProps> = ({
    tableId,
    fieldId,
}) => {
    const { links } = useConnections();
    const list = links.get(columnKey(tableId, fieldId));
    if (!list || list.length === 0) return null;

    return (
        <span
            className="max-w-[110px] shrink-0 truncate rounded bg-muted px-1 text-[10px] font-normal text-muted-foreground"
            title={list
                .map((link) => `${link.to.tableName}.${link.to.fieldName}`)
                .join('\n')}
            data-testid={`external-links-${fieldId}`}
        >
            {shortLinkLabel(list)}
        </span>
    );
};

/**
 * The circled arrow on the table's right border. Its parent (the column row) is positioned,
 * so the button is centred on the border at the row's height.
 */
export const ExternalLinksBorderButton: React.FC<MarkerProps> = ({
    tableId,
    fieldId,
}) => {
    const { t } = useTranslation();
    const { links, panels, open } = useConnections();
    const key = columnKey(tableId, fieldId);
    const list = links.get(key);
    if (!list || list.length === 0) return null;
    const isOpen = panels.some((panel) => panel.id === key);

    return (
        <button
            type="button"
            className={cn(
                'nodrag absolute right-0 top-1/2 z-10 flex size-5 -translate-y-1/2 translate-x-1/2 items-center justify-center rounded-full border border-pink-600 bg-background text-pink-600 shadow-sm hover:bg-pink-600 hover:text-white',
                isOpen && 'bg-pink-600 text-white'
            )}
            title={t('luxdb.connections.open', { count: list.length })}
            onClick={(event) => {
                event.stopPropagation();
                open(tableId, fieldId);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            data-testid={`external-links-open-${fieldId}`}
        >
            <CircleArrowRight className="size-4" />
        </button>
    );
};
