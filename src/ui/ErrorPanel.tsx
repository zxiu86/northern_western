import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ErrorStage, WorldErrorRecord } from '../api/APIContract';

interface ErrorPanelProps {
  errors: WorldErrorRecord[];
  onClearErrors: () => void;
}

const STAGES: Array<'All' | ErrorStage> = [
  'All',
  'Discovery',
  'Module import',
  'Contract',
  'Assist',
  'API',
  'Validation',
  'Placement',
  'Element initialization',
  'Mount',
  'Runtime',
  'Update',
  'Cleanup',
];

export const ErrorPanel: React.FC<ErrorPanelProps> = ({ errors, onClearErrors }) => {
  const [stageFilter, setStageFilter] = useState<'All' | ErrorStage>('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (stageFilter === 'All') return errors;
    return errors.filter((err) => err.stage === stageFilter);
  }, [errors, stageFilter]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label className="text-xs text-slate-400 flex items-center gap-2">
            Stage
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as 'All' | ErrorStage)}
              aria-label="Filter diagnostics by pipeline stage"
              className="h-9 px-2.5 rounded-md bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {STAGES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <span className="text-xs text-slate-400 font-mono-tabular">
            {filtered.length} records
          </span>
        </div>

        <button
          type="button"
          onClick={onClearErrors}
          disabled={errors.length === 0}
          className="h-9 px-3 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear Diagnostics
        </button>
      </div>

      <div className="max-h-52 overflow-y-auto world-scroll divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-slate-950/70">
        {filtered.length === 0 ? (
          <div className="py-8 px-4 text-center text-sm text-slate-400">
            No diagnostic errors recorded. Use "Test Bridge Rejection" in Assist Hub to observe live Kernel error reporting.
          </div>
        ) : (
          filtered.map((err) => {
            const isExpanded = expandedId === err.id;
            const severityTone =
              err.severity === 'error'
                ? 'text-rose-400'
                : err.severity === 'warning'
                  ? 'text-amber-400'
                  : 'text-sky-400';

            return (
              <div key={err.id} className="px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono-tabular">
                    <span className={`font-semibold ${severityTone}`}>
                      {err.id} · {err.severity.toUpperCase()}
                    </span>
                    <span className="text-slate-300">{err.category}</span>
                    {err.elementId && (
                      <span className="text-slate-400">· {err.elementId}</span>
                    )}
                  </div>
                  <span className="text-slate-500 font-mono-tabular">
                    {new Date(err.timestamp).toLocaleTimeString()}
                  </span>
                </div>

                <p className="text-slate-200 mt-1 leading-relaxed">{err.reason}</p>

                <div className="flex items-center justify-between gap-2 mt-1 text-slate-400 font-mono-tabular">
                  <span className="truncate">
                    Module: {err.module}
                    {err.filename ? ` · File: ${err.filename}` : ''}
                    {err.location ? ` · ${err.location}` : ''}
                  </span>
                  {err.stack && (
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : err.id)}
                      className="text-amber-400 hover:text-amber-300 shrink-0 underline"
                    >
                      {isExpanded ? 'Hide stack' : 'Stack trace'}
                    </button>
                  )}
                </div>

                {isExpanded && err.stack && (
                  <pre className="mt-2 p-2 rounded bg-slate-900 border border-slate-800 text-[11px] text-slate-300 overflow-x-auto font-mono-tabular">
                    {err.stack}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
