/**
 * Connections table (LuxDBDiagram).
 *
 * Purpose: a temporary table, opened from a column's circled-arrow button, that shows how the
 * column connects to tables outside the Area: one row per link ("user_id <- team_player.
 * updated_by"), grouped by the Area that shows the other table. Each row's own circled arrow
 * follows the link to that table and lists its links in turn, so a chain such as
 * users.user_id -> team_player.updated_by -> team_player.team_id -> teams.id can be traced;
 * the path followed is shown at the top and any step can be returned to.
 * Several can be open at once, one per column, each with its own chain.
 * Scope: display and navigation; nothing is stored and the schema never changes.
 */
import React, { useMemo } from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { Handle, Position } from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import {
    ArrowLeft,
    ArrowRight,
    CircleArrowRight,
    Crosshair,
    X,
} from 'lucide-react';
import { useChartDB } from '@/hooks/use-chartdb';
import { cn } from '@/lib/utils';
import {
    columnLinks,
    groupLinksByArea,
    tableLinks,
    type ColumnLink,
} from '@/lib/areas/external-links';
import { CrowFootGlyph } from '../float-node/crow-foot-glyph';
import { useFloatNavigation } from '../float-node/use-float-navigation';
import { useConnections } from './connections-context';
import { CONNECTIONS_HANDLE_ID } from './connection-ids';
import { CONNECTIONS_WIDTH } from '@/lib/areas/connection-panels';

export type ConnectionsNodeType = Node<{ panelId: string }, 'connections'>;

const LinkRow: React.FC<{
    panelId: string;
    link: ColumnLink;
    showFrom: boolean;
    color: string | null;
}> = ({ panelId, link, showFrom, color }) => {
    const { t } = useTranslation();
    const { follow } = useConnections();
    const { goToColumn, showInAllTables } = useFloatNavigation();
    const target = `${link.to.tableName}.${link.to.fieldName}`;
    const outgoing = link.direction === 'outgoing';

    return (
        <div
            className="nodrag group flex h-7 items-center gap-1.5 px-2 text-[11px] hover:bg-accent"
            data-testid={`connection-row-${link.relationshipId}`}
        >
            {showFrom ? (
                <span className="w-24 shrink-0 truncate text-muted-foreground">
                    {link.from.fieldName}
                </span>
            ) : null}
            {outgoing ? (
                <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
            ) : (
                <ArrowLeft className="size-3 shrink-0 text-muted-foreground" />
            )}
            <CrowFootGlyph
                left={outgoing ? link.from.cardinality : link.to.cardinality}
                right={outgoing ? link.to.cardinality : link.from.cardinality}
            />
            <span
                className="size-2 shrink-0 rounded-full"
                style={{
                    backgroundColor: color ?? 'transparent',
                    border: color ? undefined : '1px solid currentColor',
                }}
            />
            <span
                className="min-w-0 flex-1 truncate font-medium"
                title={target}
            >
                {target}
            </span>
            <button
                type="button"
                className="hidden size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground group-hover:flex"
                title={t('luxdb.connections.go_to', { table: target })}
                onClick={(event) => {
                    event.stopPropagation();
                    if (!goToColumn(link.to.tableId, link.to.fieldId)) {
                        showInAllTables(link.to.tableId, link.to.fieldId);
                    }
                }}
            >
                <Crosshair className="size-3.5" />
            </button>
            <button
                type="button"
                className="flex size-5 shrink-0 items-center justify-center rounded-full text-pink-600 hover:bg-pink-600 hover:text-white"
                title={t('luxdb.connections.follow', {
                    table: link.to.tableName,
                })}
                onClick={(event) => {
                    event.stopPropagation();
                    follow(panelId, link);
                }}
                data-testid={`connection-follow-${link.relationshipId}`}
            >
                <CircleArrowRight className="size-4" />
            </button>
        </div>
    );
};

export const ConnectionsNode: React.FC<NodeProps<ConnectionsNodeType>> =
    React.memo(({ data }) => {
        const { t } = useTranslation();
        const { tables, relationships, areaViews } = useChartDB();
        const { panels, backTo, close } = useConnections();
        const panel = panels.find((p) => p.id === data.panelId);

        const current = panel?.steps[panel.steps.length - 1];
        const rootTable = tables.find((x) => x.id === panel?.root.tableId);
        const rootField = rootTable?.fields.find(
            (f) => f.id === panel?.root.fieldId
        );

        const links = useMemo(() => {
            if (!panel) return [];
            if (!current) {
                return columnLinks({
                    tableId: panel.root.tableId,
                    fieldId: panel.root.fieldId,
                    tables,
                    relationships,
                });
            }
            // A followed table lists its links, except the one it was reached by.
            return tableLinks({
                tableId: current.tableId,
                tables,
                relationships,
            }).filter(
                (link) => link.relationshipId !== current.via.relationshipId
            );
        }, [panel, current, tables, relationships]);

        const groups = useMemo(
            () => groupLinksByArea(links, areaViews),
            [links, areaViews]
        );

        if (!panel || !rootTable || !rootField) return null;

        const crumbs = [
            `${rootTable.name}.${rootField.name}`,
            ...panel.steps.map(
                (step) => `${step.via.to.tableName}.${step.via.to.fieldName}`
            ),
        ];

        return (
            <div
                className="flex flex-col overflow-hidden rounded-lg border-2 border-pink-600 bg-background shadow-lg"
                style={{ width: CONNECTIONS_WIDTH }}
                data-testid={`connections-node-${panel.id}`}
            >
                <Handle
                    type="target"
                    position={Position.Left}
                    id={CONNECTIONS_HANDLE_ID}
                    isConnectable={false}
                    className="!pointer-events-none !invisible"
                    style={{ top: 18 }}
                />
                <div className="flex items-center gap-2 border-b bg-pink-600/10 px-2 py-1.5">
                    <CircleArrowRight className="size-4 shrink-0 text-pink-600" />
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold">
                        {current
                            ? t('luxdb.connections.title_table', {
                                  table: current.via.to.tableName,
                              })
                            : t('luxdb.connections.title_column', {
                                  column: crumbs[0],
                              })}
                    </span>
                    <button
                        type="button"
                        className="nodrag flex size-6 items-center justify-center rounded hover:bg-accent"
                        title={t('luxdb.connections.close')}
                        onClick={() => close(panel.id)}
                    >
                        <X className="size-4" />
                    </button>
                </div>
                {panel.steps.length > 0 ? (
                    <div className="nodrag flex flex-wrap items-center gap-1 border-b px-2 py-1 text-[10px] text-muted-foreground">
                        {crumbs.map((crumb, index) => (
                            <React.Fragment key={`${crumb}-${index}`}>
                                {index > 0 ? (
                                    <ArrowRight className="size-3" />
                                ) : null}
                                <button
                                    type="button"
                                    className={cn(
                                        'rounded px-1 hover:bg-accent hover:text-foreground',
                                        index === crumbs.length - 1 &&
                                            'font-semibold text-foreground'
                                    )}
                                    onClick={() => backTo(panel.id, index - 1)}
                                >
                                    {crumb}
                                </button>
                            </React.Fragment>
                        ))}
                    </div>
                ) : null}
                {/* nowheel: React Flow's class that lets the list scroll instead of zooming. */}
                {/* eslint-disable-next-line tailwindcss/no-custom-classname */}
                <div className="nowheel max-h-[420px] overflow-y-auto py-1">
                    {links.length === 0 ? (
                        <p className="p-2 text-xs text-muted-foreground">
                            {t('luxdb.connections.none')}
                        </p>
                    ) : (
                        groups.map((group) => (
                            <div key={group.areaId ?? '__none__'}>
                                <div className="px-2 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    {group.areaName ??
                                        t('luxdb.connections.no_area')}
                                    {' · '}
                                    {group.links.length}
                                </div>
                                {group.links.map((link) => (
                                    <LinkRow
                                        key={`${link.relationshipId}:${link.from.fieldId}`}
                                        panelId={panel.id}
                                        link={link}
                                        showFrom={!!current}
                                        color={group.color}
                                    />
                                ))}
                            </div>
                        ))
                    )}
                </div>
            </div>
        );
    });

ConnectionsNode.displayName = 'ConnectionsNode';
