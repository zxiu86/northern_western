import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, RefreshCw, ShieldAlert, UserPlus } from 'lucide-react';
import {
  NeighborhoodId,
  NeighborhoodInfo,
  RegionId,
  SubmissionReceipt,
} from '../api/APIContract';
import {
  CustomElementSubmissionInput,
  DiscoveredPluginDescriptor,
  FollowerRecord,
} from '../assist/Assist';

interface AssistPanelProps {
  catalog: DiscoveredPluginDescriptor[];
  neighborhoods: NeighborhoodInfo[];
  receipts: SubmissionReceipt[];
  onSubmitElement: (input: CustomElementSubmissionInput) => SubmissionReceipt;
  onAddFollower: (follower: FollowerRecord) => SubmissionReceipt;
  onSyncFollowers: () => void;
  onTestBridgeRejection: () => SubmissionReceipt;
  onTestMismatchRejection: () => SubmissionReceipt;
}

export const AssistPanel: React.FC<AssistPanelProps> = ({
  catalog,
  neighborhoods,
  receipts,
  onSubmitElement,
  onAddFollower,
  onSyncFollowers,
  onTestBridgeRejection,
  onTestMismatchRejection,
}) => {
  const [selectedType, setSelectedType] = useState<string>(catalog[0]?.type || 'cafe');
  const [name, setName] = useState('Riverside Brew');
  const [region, setRegion] = useState<RegionId>('south');
  const [neighborhood, setNeighborhood] = useState<NeighborhoodId>('south-cafes');
  const [size, setSize] = useState<'small' | 'medium' | 'large' | 'custom'>('medium');
  const [customWidth, setCustomWidth] = useState<number>(25);
  const [customDepth, setCustomDepth] = useState<number>(25);
  const [color, setColor] = useState('#d8b48a');

  const [followerName, setFollowerName] = useState('');
  const [followerNeighborhood, setFollowerNeighborhood] = useState<NeighborhoodId>('north-castle');

  const regionNeighborhoods = useMemo(
    () => neighborhoods.filter((n) => n.region === region),
    [neighborhoods, region]
  );

  const selectedDescriptor = useMemo(
    () => catalog.find((c) => c.type === selectedType) || catalog[0],
    [catalog, selectedType]
  );

  const handleRegionChange = (nextRegion: RegionId) => {
    setRegion(nextRegion);
    const firstMatch = neighborhoods.find((n) => n.region === nextRegion);
    if (firstMatch) setNeighborhood(firstMatch.id);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSubmitElement({
      type: selectedType,
      name: name.trim(),
      region,
      neighborhood,
      variant: selectedDescriptor?.defaultVariant,
      size: size === 'custom' ? 'large' : size,
      footprint:
        size === 'custom'
          ? {
              width: Math.max(0.5, Number(customWidth) || 25),
              depth: Math.max(0.5, Number(customDepth) || 25),
            }
          : undefined,
      color,
      accentColor: selectedDescriptor?.defaultAccentColor,
    });
  };

  const handleFollowerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!followerName.trim()) return;
    const targetInfo = neighborhoods.find((n) => n.id === followerNeighborhood);
    const targetRegion: RegionId = targetInfo?.region || 'north';
    onAddFollower({
      name: followerName.trim(),
      region: targetRegion,
      neighborhood: followerNeighborhood,
      size: 'medium',
    });
    setFollowerName('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left: Submit New Element via Assist + Follower Automation */}
      <div className="lg:col-span-7 flex flex-col gap-3">
        <form
          onSubmit={handleSubmit}
          className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-200">
              Submit Element via Assist to WorldAPI
            </h3>
            <span className="text-xs text-slate-400">
              Auto-discovered: {catalog.length}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Plugin Type
              <select
                value={selectedType}
                onChange={(e) => {
                  const t = e.target.value;
                  setSelectedType(t);
                  const desc = catalog.find((c) => c.type === t);
                  if (desc) setColor(desc.defaultColor);
                }}
                className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
              >
                {catalog.map((item) => (
                  <option key={item.type} value={item.type}>
                    {item.label} ({item.type} · .{item.language})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Element Name
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="e.g. Harbor Cafe"
                className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Region
              <select
                value={region}
                onChange={(e) => handleRegionChange(e.target.value as RegionId)}
                className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
              >
                <option value="north">North City</option>
                <option value="south">South City</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs text-slate-400 sm:col-span-2">
              Neighborhood
              <select
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value as NeighborhoodId)}
                className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
              >
                {regionNeighborhoods.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.nameEn} · {n.nameAr} ({n.occupiedCount}/{n.capacity})
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-end gap-2">
              <label className="flex flex-col gap-1 text-xs text-slate-400 flex-1">
                Size
                <select
                  data-testid="assist-size-select"
                  value={size}
                  onChange={(e) =>
                    setSize(e.target.value as 'small' | 'medium' | 'large' | 'custom')
                  }
                  className="h-9 px-2 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
                >
                  <option value="small">Small</option>
                  <option value="medium">Medium</option>
                  <option value="large">Large</option>
                  <option value="custom">Custom (No Limit)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Color
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  aria-label="Element primary color"
                  className="h-9 w-10 p-0.5 rounded-md bg-slate-900 border border-slate-700 cursor-pointer"
                />
              </label>
            </div>
          </div>

          {size === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Width (m)
                <input
                  data-testid="assist-custom-width"
                  type="number"
                  min={0.5}
                  step={1}
                  value={customWidth}
                  onChange={(e) => setCustomWidth(Math.max(0.5, Number(e.target.value) || 1))}
                  className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs font-mono-tabular focus:outline-none focus:border-amber-500"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Depth (m)
                <input
                  data-testid="assist-custom-depth"
                  type="number"
                  min={0.5}
                  step={1}
                  value={customDepth}
                  onChange={(e) => setCustomDepth(Math.max(0.5, Number(e.target.value) || 1))}
                  className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs font-mono-tabular focus:outline-none focus:border-amber-500"
                />
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onTestBridgeRejection}
                className="h-9 px-3 rounded-md bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Test Bridge Rejection
              </button>
              <button
                type="button"
                onClick={onTestMismatchRejection}
                className="h-9 px-3 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Test Region Mismatch
              </button>
            </div>

            <button
              type="submit"
              className="h-9 px-4 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Submit via Assist
            </button>
          </div>
        </form>

        {/* Follower House Automation */}
        <form
          onSubmit={handleFollowerSubmit}
          className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-wrap items-end gap-2"
        >
          <label className="flex flex-col gap-1 text-xs text-slate-400 flex-1 min-w-[140px]">
            Add Follower (Auto-Generates House)
            <input
              type="text"
              value={followerName}
              onChange={(e) => setFollowerName(e.target.value)}
              placeholder="Follower name (e.g. Omar)"
              className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-slate-400 min-w-[170px]">
            Target Neighborhood
            <select
              value={followerNeighborhood}
              onChange={(e) => setFollowerNeighborhood(e.target.value as NeighborhoodId)}
              className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
            >
              {neighborhoods.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.nameEn} ({n.region})
                </option>
              ))}
            </select>
          </label>

          <button
            type="submit"
            className="h-9 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Follower
          </button>

          <button
            type="button"
            onClick={onSyncFollowers}
            title="Re-run follower house sync without creating duplicates"
            className="h-9 px-3 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Followers
          </button>
        </form>
      </div>

      {/* Right: Assist Submission Receipts Log */}
      <div className="lg:col-span-5 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-200">
            Assist Delivery Receipts
          </h3>
          <span className="text-xs text-slate-400 font-mono-tabular">
            {receipts.length} logged
          </span>
        </div>

        <div className="h-[214px] overflow-y-auto world-scroll divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-slate-950/70">
          {receipts.length === 0 ? (
            <div className="p-4 text-xs text-slate-400">No submissions recorded yet.</div>
          ) : (
            receipts.map((r, idx) => (
              <div key={`${r.elementId}-${idx}`} className="px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-100 truncate">
                    {r.name}
                  </span>
                  <span
                    className={`font-mono-tabular shrink-0 ${
                      r.accepted ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {r.accepted ? `ACCEPTED · ${r.stageReached}` : `REJECTED · ${r.stageReached}`}
                  </span>
                </div>
                <div className="text-slate-400 font-mono-tabular mt-0.5 truncate">
                  {r.elementId} · {r.neighborhood}
                  {r.placement ? ` · slot ${r.placement.slotId}` : ''}
                </div>
                {!r.accepted && r.error && (
                  <div className="text-rose-300 mt-1 leading-snug">
                    {r.error.stage}: {r.error.reason}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
