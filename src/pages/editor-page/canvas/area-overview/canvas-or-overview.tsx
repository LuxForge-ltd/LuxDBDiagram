/**
 * "All tables" as Areas or as one canvas (LuxDBDiagram).
 *
 * Purpose: when the diagram has Areas and "All tables" is open, shows the Areas overview (each
 * Area a box holding its tables) unless the user switched to ChartDB's single canvas of every
 * table. Inside an Area, and in diagrams without Areas, ChartDB's canvas is shown as before.
 */
import React from 'react';
import type { DBTable } from '@/lib/domain/db-table';
import { useChartDB } from '@/hooks/use-chartdb';
import { useAreaView } from '@/hooks/use-area-view';
import { Canvas } from '../canvas';
import { AreaOverview } from './area-overview';

export const CanvasOrOverview: React.FC<{ initialTables: DBTable[] }> = ({
    initialTables,
}) => {
    const { areaViews } = useChartDB();
    const { currentAreaViewId, showAreaBoxes } = useAreaView();
    if (currentAreaViewId === null && showAreaBoxes && areaViews.length > 0) {
        return <AreaOverview />;
    }
    return <Canvas initialTables={initialTables} />;
};
