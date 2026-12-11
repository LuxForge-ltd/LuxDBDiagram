/**
 * Switch back to the Areas overview (LuxDBDiagram): shown on ChartDB's single canvas of every
 * table when the diagram has Areas.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { BoxSelect } from 'lucide-react';
import { Button } from '@/components/button/button';
import { useChartDB } from '@/hooks/use-chartdb';
import { useAreaView } from '@/hooks/use-area-view';

export const AreaBoxesToggle: React.FC = () => {
    const { t } = useTranslation();
    const { areaViews } = useChartDB();
    const { currentAreaViewId, setShowAreaBoxes } = useAreaView();
    if (currentAreaViewId !== null || areaViews.length === 0) return null;
    return (
        <Button
            variant="secondary"
            className="h-8 gap-1.5 px-2 text-xs shadow-sm"
            title={t('luxdb.overview.boxes_title')}
            onClick={() => setShowAreaBoxes(true)}
        >
            <BoxSelect className="size-4" />
            {t('luxdb.overview.boxes')}
        </Button>
    );
};
