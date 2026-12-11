/**
 * Area tabs (LuxDBDiagram).
 *
 * Purpose: switches the canvas between "All tables" and each Area, offers "Back" to the
 * previously viewed Area, and creates new Areas. The bar stays one short row: the open Area
 * is shown as a chip in its colour, and an "Areas" dropdown lists every Area like a key
 * (colour square, name, table count; the open one ticked), with a filter once there are
 * many, and New Area at the bottom.
 * Scope: navigation UI only.
 * Operational role: rendered as a panel at the top of the canvas.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, LayoutGrid, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useChartDB } from '@/hooks/use-chartdb';
import { useAreaView } from '@/hooks/use-area-view';
import { getLiveInstances, sortAreaViews } from '@/lib/areas/area-view-ops';
import { cn } from '@/lib/utils';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/tooltip/tooltip';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/popover/popover';
import { Input } from '@/components/input/input';

/** Above this many Areas the dropdown offers a filter box. */
const FILTER_FROM = 8;

interface TabButtonProps {
    active: boolean;
    onClick: () => void;
    children: React.ReactNode;
    title?: string;
}

const TabButton: React.FC<TabButtonProps> = ({
    active,
    onClick,
    children,
    title,
}) => (
    <button
        type="button"
        title={title}
        onClick={onClick}
        aria-pressed={active}
        className={cn(
            'flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors',
            active
                ? 'border border-border bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground'
        )}
    >
        {children}
    </button>
);

/** The open Area, shown in the bar as a chip in its colour. */
const OpenAreaChip: React.FC<{
    name: string;
    color: string;
    count: number;
}> = ({ name, color, count }) => (
    <span
        className="flex h-7 min-w-0 shrink items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold text-foreground shadow-sm"
        style={{
            borderColor: color,
            backgroundColor: `color-mix(in srgb, ${color} 22%, transparent)`,
        }}
        title={name}
        data-testid="area-open-chip"
    >
        <span
            className="size-3 shrink-0 rounded-sm border border-black/10"
            style={{ backgroundColor: color }}
            aria-hidden
        />
        <span className="max-w-48 truncate">{name}</span>
        <span className="text-[10px] font-normal tabular-nums text-muted-foreground">
            {count}
        </span>
    </span>
);

interface AreaMenuItemProps {
    name: string;
    color: string;
    count: number;
    active: boolean;
    onClick: () => void;
}

/** One Area in the dropdown: colour square, name and table count; ticked when open. */
const AreaMenuItem: React.FC<AreaMenuItemProps> = ({
    name,
    color,
    count,
    active,
    onClick,
}) => (
    <button
        type="button"
        title={name}
        onClick={onClick}
        aria-pressed={active}
        data-testid="area-menu-item"
        className={cn(
            'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-accent',
            active && 'font-semibold'
        )}
    >
        <span
            className="size-3 shrink-0 rounded-sm border border-black/10"
            style={{ backgroundColor: color }}
            aria-hidden
        />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="text-[10px] tabular-nums text-muted-foreground">
            {count}
        </span>
        <Check
            className={cn(
                'size-3.5 shrink-0',
                active ? 'opacity-100' : 'opacity-0'
            )}
        />
    </button>
);

export const AreaTabs: React.FC = () => {
    const { t } = useTranslation();
    const { areaViews, tables, createAreaView, readonly } = useChartDB();
    const { currentAreaViewId, selectAreaView, backHistory, goBack } =
        useAreaView();

    const tableIds = useMemo(
        () => new Set(tables.map((table) => table.id)),
        [tables]
    );
    const ordered = useMemo(() => sortAreaViews(areaViews), [areaViews]);

    const previousName = useMemo(() => {
        if (backHistory.length === 0) return null;
        const previous = backHistory[backHistory.length - 1];
        return previous === null
            ? t('luxdb.areas.all_tables')
            : (areaViews.find((view) => view.id === previous)?.name ?? null);
    }, [backHistory, areaViews, t]);

    const [menuOpen, setMenuOpen] = useState(false);
    const [filter, setFilter] = useState('');
    const currentArea = useMemo(
        () => areaViews.find((view) => view.id === currentAreaViewId) ?? null,
        [areaViews, currentAreaViewId]
    );
    const shown = useMemo(() => {
        const query = filter.trim().toLowerCase();
        return query
            ? ordered.filter((view) => view.name.toLowerCase().includes(query))
            : ordered;
    }, [ordered, filter]);

    const handleCreate = useCallback(async () => {
        setMenuOpen(false);
        const areaView = await createAreaView();
        selectAreaView(areaView.id);
    }, [createAreaView, selectAreaView]);

    const choose = useCallback(
        (id: string) => {
            setMenuOpen(false);
            selectAreaView(id);
        },
        [selectAreaView]
    );

    if (areaViews.length === 0 && readonly) {
        return null;
    }

    return (
        <div
            className="flex max-w-full items-center gap-1 rounded-lg border border-border bg-secondary/90 p-1 shadow-sm backdrop-blur"
            data-testid="area-tabs"
        >
            {previousName !== null ? (
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button
                            type="button"
                            onClick={goBack}
                            aria-label={t('luxdb.areas.back', {
                                name: previousName,
                            })}
                            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            <ArrowLeft className="size-4" />
                        </button>
                    </TooltipTrigger>
                    <TooltipContent>
                        {t('luxdb.areas.back', { name: previousName })}
                    </TooltipContent>
                </Tooltip>
            ) : null}

            <TabButton
                active={currentAreaViewId === null}
                onClick={() => selectAreaView(null)}
            >
                <LayoutGrid className="size-3.5" />
                {t('luxdb.areas.all_tables')}
            </TabButton>

            {currentArea ? (
                <OpenAreaChip
                    name={currentArea.name}
                    color={currentArea.color}
                    count={getLiveInstances(currentArea, tableIds).length}
                />
            ) : null}

            {ordered.length > 0 || !readonly ? (
                <Popover
                    open={menuOpen}
                    onOpenChange={(open) => {
                        setMenuOpen(open);
                        if (!open) setFilter('');
                    }}
                >
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            title={t('luxdb.areas.menu_title')}
                            aria-expanded={menuOpen}
                            data-testid="area-menu-button"
                            className={cn(
                                'flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground',
                                menuOpen && 'bg-accent text-foreground'
                            )}
                        >
                            {t('luxdb.areas.menu')}
                            <span className="text-[10px] tabular-nums">
                                {ordered.length}
                            </span>
                            <ChevronDown className="size-3.5" />
                        </button>
                    </PopoverTrigger>
                    <PopoverContent
                        align="center"
                        className="w-72 p-1"
                        data-testid="area-menu"
                    >
                        {ordered.length > FILTER_FROM ? (
                            <Input
                                autoFocus
                                value={filter}
                                onChange={(event) =>
                                    setFilter(event.target.value)
                                }
                                placeholder={t('luxdb.areas.filter')}
                                className="mb-1 h-8 text-xs"
                            />
                        ) : null}
                        <div className="max-h-80 overflow-y-auto">
                            {shown.length === 0 && ordered.length > 0 ? (
                                <p className="p-2 text-xs text-muted-foreground">
                                    {t('luxdb.areas.no_match')}
                                </p>
                            ) : null}
                            {shown.map((areaView) => (
                                <AreaMenuItem
                                    key={areaView.id}
                                    name={areaView.name}
                                    color={areaView.color}
                                    count={
                                        getLiveInstances(areaView, tableIds)
                                            .length
                                    }
                                    active={currentAreaViewId === areaView.id}
                                    onClick={() => choose(areaView.id)}
                                />
                            ))}
                        </div>
                        {!readonly ? (
                            <button
                                type="button"
                                onClick={handleCreate}
                                className="mt-1 flex h-8 w-full items-center gap-2 rounded-md border-t px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                                <Plus className="size-3.5" />
                                {t('luxdb.areas.new_area')}
                            </button>
                        ) : null}
                    </PopoverContent>
                </Popover>
            ) : null}
        </div>
    );
};
