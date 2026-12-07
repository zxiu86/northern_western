import React, { useMemo, useState } from 'react';
import { Clapperboard, Crosshair, Move, PauseCircle, Play, PlayCircle, Search, Trash2 } from 'lucide-react';
import { ElementSummary, RegionId } from '../api/APIContract';
import { DISTRICT_BY_ID } from '../world/DistrictDefinitions';

interface ElementPanelProps {
  elements: ElementSummary[];
  selectedElementId: string | null;
  onSelectElement: (element: ElementSummary) => void;
  onFocusElement: (element: ElementSummary) => void;
  onMoveElement?: (element: ElementSummary) => void;
  onPlayLiveAnimation?: (element: ElementSummary) => void;
  onExportAnimation?: (element: ElementSummary) => void;
  onDisableElement: (elementId: string) => void;
  onEnableElement: (elementId: string) => void;
  onRemoveElement: (elementId: string) => void;
}

export const ElementPanel: React.FC<ElementPanelProps> = ({
  elements,
  selectedElementId,
  onSelectElement,
  onFocusElement,
  onMoveElement,
  onPlayLiveAnimation,
  onExportAnimation,
  onDisableElement,
  onEnableElement,
  onRemoveElement,
}) => {
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState<'all' | RegionId>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const availableTypes = useMemo(() => {
    const set = new Set(elements.map((e) => e.type));
    return Array.from(set).sort();
  }, [elements]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return elements.filter((el) => {
      if (regionFilter !== 'all' && el.region !== regionFilter) return false;
      if (typeFilter !== 'all' && el.type !== typeFilter) return false;
      if (!q) return true;
      return (
        el.name.toLowerCase().includes(q) ||
        el.id.toLowerCase().includes(q) ||
        el.type.toLowerCase().includes(q) ||
        el.region.toLowerCase().includes(q)
      );
    });
  }, [elements, regionFilter, typeFilter, search]);

  return (
    <div className="flex flex-col gap-3">
      {/* Search and filter controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, ID, type, or region..."
            aria-label="Search world elements"
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />
        </div>

        <select
          value={regionFilter}
          onChange={(e) => setRegionFilter(e.target.value as 'all' | RegionId)}
          aria-label="Filter elements by region"
          className="h-10 px-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
        >
          <option value="all">All Regions</option>
          <option value="south">South River City</option>
          <option value="north">North Reserve</option>
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter elements by type"
          className="h-10 px-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
        >
          <option value="all">All Types</option>
          {availableTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <span className="text-xs text-slate-400 font-mono-tabular whitespace-nowrap px-1">
          {filtered.length} of {elements.length} managed
        </span>
      </div>

      {/* Element rows */}
      <div className="max-h-52 overflow-y-auto world-scroll divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-slate-950/70">
        {filtered.length === 0 ? (
          <div className="py-8 px-4 text-center text-sm text-slate-400">
            No elements match your filters. Submit a new element in the Assist Hub tab.
          </div>
        ) : (
          filtered.map((el) => {
            const isSelected = el.id === selectedElementId;
            return (
              <div
                key={el.id}
                className={`flex items-center justify-between gap-3 px-3 py-2.5 transition-colors ${
                  isSelected ? 'bg-amber-500/10' : 'hover:bg-slate-900/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectElement(el)}
                  className="flex-1 text-left min-w-0 focus:outline-none"
                >
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-medium truncate ${el.active ? 'text-slate-100' : 'text-slate-400'}`}>
                      {el.name}
                    </span>
                    <span
                      className={`text-xs font-mono-tabular shrink-0 ${
                        el.active ? 'text-amber-400' : 'text-slate-500'
                      }`}
                    >
                      {el.stage}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 truncate mt-0.5 font-mono-tabular">
                    <span>
                      {el.id} · {el.type} ·{' '}
                      {(el.placement.districtId && DISTRICT_BY_ID[el.placement.districtId]?.nameAr) ??
                        (el.region === 'south' ? 'River City (South)' : 'North Reserve')}
                    </span>
                    <span dir="ltr"> · ({el.placement.position.x.toFixed(1)}, {el.placement.position.z.toFixed(1)})</span>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {onMoveElement &&
                    el.active &&
                    !el.metadata?.isAnimationProp &&
                    (el.type === 'house' ||
                      el.type === 'modern-villa' ||
                      Boolean(el.metadata?.groupId)) && (
                      <button
                        type="button"
                        data-testid={`element-move-btn-${el.id}`}
                        onClick={() => onMoveElement(el)}
                        aria-label={`نقل ${el.name}`}
                        className="h-9 px-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <Move className="w-3.5 h-3.5" />
                        نقل · Move
                      </button>
                    )}
                  {onPlayLiveAnimation &&
                    el.active &&
                    (el.animation?.hasAnimation === true || el.interaction?.isCameraDirector === true) && (
                      <button
                        type="button"
                        onClick={() => onPlayLiveAnimation(el)}
                        aria-label={`Play live animation for ${el.name}`}
                        className="h-9 px-2.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Play Live
                      </button>
                    )}
                  {onExportAnimation &&
                    el.active &&
                    (el.animation?.hasAnimation === true || el.interaction?.isCameraDirector === true) && (
                      <button
                        type="button"
                        onClick={() => onExportAnimation(el)}
                        aria-label={`Export animation for ${el.name}`}
                        className="h-9 px-2.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <Clapperboard className="w-3.5 h-3.5" />
                        Export
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => onFocusElement(el)}
                    aria-label={`Focus camera on ${el.name}`}
                    className="h-9 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    Focus
                  </button>
                  {el.active ? (
                    <button
                      type="button"
                      onClick={() => onDisableElement(el.id)}
                      aria-label={`Disable ${el.name}`}
                      className="h-9 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      Disable
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onEnableElement(el.id)}
                      aria-label={`Enable ${el.name}`}
                      className="h-9 px-2.5 rounded-md bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-700/50 text-emerald-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <PlayCircle className="w-3.5 h-3.5" />
                      Enable
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveElement(el.id)}
                    aria-label={`Remove ${el.name}`}
                    className="h-9 px-2.5 rounded-md bg-rose-950/70 hover:bg-rose-900/90 border border-rose-800/50 text-rose-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
