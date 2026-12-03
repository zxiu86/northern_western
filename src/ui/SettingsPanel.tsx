import React from 'react';
import { WORLD_API_VERSION } from '../api/APIContract';
import { WorldPerformanceMetrics } from '../world/WorldScene';

interface SettingsPanelProps {
  isNight: boolean;
  onToggleNight: (night: boolean) => void;
  shadowsEnabled: boolean;
  onToggleShadows: (enabled: boolean) => void;
  showBridgeZones: boolean;
  onToggleBridgeZones: (visible: boolean) => void;
  metrics: WorldPerformanceMetrics;
  activeCount: number;
  northCount: number;
  southCount: number;
  onOpenWorldConfig?: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  isNight,
  onToggleNight,
  shadowsEnabled,
  onToggleShadows,
  showBridgeZones,
  onToggleBridgeZones,
  metrics,
  activeCount,
  northCount,
  southCount,
  onOpenWorldConfig,
}) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Environment & Rendering Controls */}
      <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-200">
            Quick Environment & Visual Rules
          </h3>
          {onOpenWorldConfig && (
            <button
              type="button"
              onClick={onOpenWorldConfig}
              className="h-7 px-2.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 text-[11px] font-medium whitespace-nowrap"
            >
              Open Full World Config & Templates
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm text-slate-100">Time of Day</div>
            <div className="text-xs text-slate-400">
              Switches sun/moon lighting and window/lantern illumination
            </div>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-900 border border-slate-800">
            <button
              type="button"
              onClick={() => onToggleNight(false)}
              className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                !isNight ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Daylight
            </button>
            <button
              type="button"
              onClick={() => onToggleNight(true)}
              className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                isNight ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Night
            </button>
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <div className="text-sm text-slate-100">Show Protected Bridge Exclusion Zones</div>
            <div className="text-xs text-slate-400">
              Highlights the non-buildable Core-owned Grand Main Bridge corridor
            </div>
          </div>
          <input
            type="checkbox"
            checked={showBridgeZones}
            onChange={(e) => onToggleBridgeZones(e.target.checked)}
            className="w-4 h-4 accent-amber-500"
          />
        </label>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <div className="text-sm text-slate-100">Directional Cast Shadows</div>
            <div className="text-xs text-slate-400">
              {metrics.isSoftwareGl
                ? 'Disabled automatically on software WebGL for smooth interaction'
                : 'PCF soft shadow map on active structures'}
            </div>
          </div>
          <input
            type="checkbox"
            checked={shadowsEnabled}
            disabled={metrics.isSoftwareGl}
            onChange={(e) => onToggleShadows(e.target.checked)}
            className="w-4 h-4 accent-amber-500 disabled:opacity-40"
          />
        </label>
      </div>

      {/* Performance & Architecture Status */}
      <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-slate-200 mb-2.5">
            Runtime & Architecture Telemetry
          </h3>
          <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400">Frame Rate</span>
              <span className="font-mono-tabular text-slate-100">{metrics.fps} FPS</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Draw Calls</span>
              <span className="font-mono-tabular text-slate-100">{metrics.drawCalls}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Active Elements</span>
              <span className="font-mono-tabular text-slate-100">{activeCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">North / South</span>
              <span className="font-mono-tabular text-slate-100">
                {northCount} / {southCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Scene Triangles</span>
              <span className="font-mono-tabular text-slate-100">
                {metrics.triangles.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">WorldAPI Contract</span>
              <span className="font-mono-tabular text-amber-400">v{WORLD_API_VERSION}</span>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed border-t border-slate-800 pt-2">
          Architecture boundary: Elements enter through Assist → WorldAPI → locked Core. JavaScript plugins run in trusted browser context; WorldAPI enforces structural, geographic, and lifecycle contracts rather than OS sandboxing.
        </p>
      </div>
    </div>
  );
};
