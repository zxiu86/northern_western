import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FolderPlus,
  Layers,
  Mountain,
  Pencil,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  DEFAULT_WORLD_CONFIG,
  worldConfigsEqual,
} from '../config/WorldConfigDefaults';
import {
  SHADOW_QUALITY_OPTIONS,
  ShadowQualitySize,
  WORLD_CONFIG_LIMITS,
  WorldConfig,
  WorldConfigSectionId,
  WorldTemplate,
} from '../config/WorldConfigTypes';
import { WorldPerformanceMetrics } from '../world/WorldScene';

type ConfigSubTab = 'templates' | 'lighting' | 'environment' | 'terrain' | 'rendering';

interface WorldConfigPanelProps {
  config: WorldConfig;
  templates: WorldTemplate[];
  activeTemplateId: string | null;
  previewTemplateName: string | null;
  metrics: WorldPerformanceMetrics;
  onUpdateSection: <S extends WorldConfigSectionId>(
    section: S,
    patch: Partial<WorldConfig[S]>
  ) => void;
  onResetSetting: <S extends WorldConfigSectionId, K extends keyof WorldConfig[S]>(
    section: S,
    key: K
  ) => void;
  onResetSection: (section: WorldConfigSectionId) => void;
  onResetAll: () => void;
  onPreviewTemplate: (templateId: string) => void;
  onCommitPreview: () => void;
  onRevertPreview: () => void;
  onApplyTemplate: (templateId: string) => void;
  onSaveEditsToTemplate: (templateId: string, name?: string, description?: string) => void;
  onSaveAsNewTemplate: (name: string, description: string) => void;
  onRenameTemplate: (templateId: string, newName: string) => void;
  onDeleteTemplate: (templateId: string) => void;
  onResetBuiltInTemplate: (templateId: string) => void;
}

export const WorldConfigPanel: React.FC<WorldConfigPanelProps> = ({
  config,
  templates,
  activeTemplateId,
  previewTemplateName,
  metrics,
  onUpdateSection,
  onResetSetting,
  onResetSection,
  onResetAll,
  onPreviewTemplate,
  onCommitPreview,
  onRevertPreview,
  onApplyTemplate,
  onSaveEditsToTemplate,
  onSaveAsNewTemplate,
  onRenameTemplate,
  onDeleteTemplate,
  onResetBuiltInTemplate,
}) => {
  const [subTab, setSubTab] = useState<ConfigSubTab>('templates');
  const [showAdvancedLighting, setShowAdvancedLighting] = useState(false);

  // Template authoring form states
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [newTplDesc, setNewTplDesc] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [templateBannerNote, setTemplateBannerNote] = useState<string | null>(null);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === activeTemplateId) ?? null,
    [templates, activeTemplateId]
  );

  const hasUnsavedConfigEdits = useMemo(() => {
    if (!activeTemplate) return true;
    return !worldConfigsEqual(config, activeTemplate.config);
  }, [config, activeTemplate]);

  const handleCreateNewTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTplName.trim()) return;
    onSaveAsNewTemplate(newTplName.trim(), newTplDesc.trim());
    setTemplateBannerNote(`Saved new template "${newTplName.trim()}".`);
    setNewTplName('');
    setNewTplDesc('');
    setShowNewForm(false);
  };

  const handleConfirmRename = (id: string) => {
    if (!renameDraft.trim()) return;
    onRenameTemplate(id, renameDraft.trim());
    setRenamingId(null);
    setRenameDraft('');
  };

  return (
    <div className="flex flex-col gap-3" data-testid="world-config-panel">
      {/* Sub-navigation + Global Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-1">
          <SubTabBtn
            active={subTab === 'templates'}
            testId="world-subtab-templates"
            onClick={() => setSubTab('templates')}
            icon={<Layers className="w-3.5 h-3.5" />}
            label={`Templates (${templates.length})`}
          />
          <SubTabBtn
            active={subTab === 'lighting'}
            testId="world-subtab-lighting"
            onClick={() => setSubTab('lighting')}
            icon={<Sun className="w-3.5 h-3.5" />}
            label="Lighting"
          />
          <SubTabBtn
            active={subTab === 'environment'}
            testId="world-subtab-environment"
            onClick={() => setSubTab('environment')}
            icon={<Sparkles className="w-3.5 h-3.5" />}
            label="Sky & Water"
          />
          <SubTabBtn
            active={subTab === 'terrain'}
            testId="world-subtab-terrain"
            onClick={() => setSubTab('terrain')}
            icon={<Mountain className="w-3.5 h-3.5" />}
            label="Terrain & Nature"
          />
          <SubTabBtn
            active={subTab === 'rendering'}
            testId="world-subtab-rendering"
            onClick={() => setSubTab('rendering')}
            icon={<Sliders className="w-3.5 h-3.5" />}
            label="Rendering"
          />
        </div>

        <button
          type="button"
          data-testid="world-reset-all-btn"
          onClick={() => {
            onResetAll();
            setTemplateBannerNote('Restored full world foundation settings to factory defaults.');
          }}
          className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset All World
        </button>
      </div>

      {/* Live Preview Banner when previewing a template */}
      {previewTemplateName && (
        <div
          data-testid="template-preview-banner"
          className="px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/50 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="text-xs text-amber-100 flex items-center gap-2">
            <Eye className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Live Previewing <strong className="text-amber-300">{previewTemplateName}</strong> (not saved to world yet)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="template-commit-preview-btn"
              onClick={onCommitPreview}
              className="h-7 px-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" />
              Apply to World
            </button>
            <button
              type="button"
              data-testid="template-revert-preview-btn"
              onClick={onRevertPreview}
              className="h-7 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Revert
            </button>
          </div>
        </div>
      )}

      {/* TEMPLATES SUB-TAB */}
      {subTab === 'templates' && (
        <div className="flex flex-col gap-3">
          <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs text-slate-400">Active World Template</div>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <span className="text-sm font-semibold text-slate-100" data-testid="active-template-label">
                  {activeTemplate ? activeTemplate.name : 'Custom Unsaved Preset'}
                </span>
                {!previewTemplateName && activeTemplate && hasUnsavedConfigEdits && (
                  <span className="text-[11px] font-mono-tabular px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    Unsaved World Edits
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!previewTemplateName && activeTemplate && hasUnsavedConfigEdits && (
                <button
                  type="button"
                  data-testid="save-to-active-template-btn"
                  onClick={() => {
                    onSaveEditsToTemplate(activeTemplate.id);
                    setTemplateBannerNote(`Saved current world settings into "${activeTemplate.name}".`);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Edits to "{activeTemplate.name}"
                </button>
              )}
              <button
                type="button"
                data-testid="open-save-as-new-btn"
                onClick={() => setShowNewForm((v) => !v)}
                className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                Save As New Template
              </button>
            </div>
          </div>

          {templateBannerNote && (
            <div className="px-3 py-1.5 rounded-lg bg-emerald-950/70 border border-emerald-700/50 text-emerald-200 text-xs flex items-center justify-between">
              <span>{templateBannerNote}</span>
              <button
                type="button"
                onClick={() => setTemplateBannerNote(null)}
                aria-label="Dismiss template note"
                className="text-emerald-300 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showNewForm && (
            <form
              onSubmit={handleCreateNewTemplate}
              data-testid="save-as-new-template-form"
              className="p-3 rounded-lg bg-slate-950 border border-amber-500/40 flex flex-col sm:flex-row items-stretch sm:items-end gap-2"
            >
              <label className="flex-1 flex flex-col gap-1 text-xs">
                <span className="text-slate-300">New Template Name</span>
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={newTplName}
                  onChange={(e) => setNewTplName(e.target.value)}
                  placeholder="e.g. Emerald Dusk Reserve"
                  data-testid="new-template-name-input"
                  className="h-8 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
                />
              </label>
              <label className="flex-[1.3] flex flex-col gap-1 text-xs">
                <span className="text-slate-300">Description (optional)</span>
                <input
                  type="text"
                  maxLength={180}
                  value={newTplDesc}
                  onChange={(e) => setNewTplDesc(e.target.value)}
                  placeholder="Short note about lighting, fog & nature"
                  data-testid="new-template-desc-input"
                  className="h-8 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
                />
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  data-testid="confirm-save-as-new-btn"
                  className="h-8 px-3 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap"
                >
                  Save Template
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="h-8 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Template Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {templates.map((tpl) => {
              const isActive = tpl.id === activeTemplateId;
              const isRenaming = renamingId === tpl.id;
              const isConfirmDelete = confirmDeleteId === tpl.id;

              return (
                <div
                  key={tpl.id}
                  data-testid={`template-card-${tpl.id}`}
                  className={`p-3 rounded-lg border flex flex-col justify-between gap-2.5 transition-colors ${
                    isActive
                      ? 'bg-slate-950 border-amber-500/60'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      {isRenaming ? (
                        <div className="flex items-center gap-1 flex-1">
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            maxLength={64}
                            data-testid={`rename-input-${tpl.id}`}
                            className="h-7 px-2 flex-1 rounded bg-slate-900 border border-amber-500 text-xs text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => handleConfirmRename(tpl.id)}
                            data-testid={`confirm-rename-${tpl.id}`}
                            className="h-7 px-2 rounded bg-amber-500 text-slate-950 text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="h-7 px-2 rounded bg-slate-800 text-slate-300 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-sm border border-slate-600 shrink-0"
                            style={{
                              background: `linear-gradient(135deg, ${tpl.config.environment.skyHorizonColor} 50%, ${tpl.config.terrain.grassBaseColor} 50%)`,
                            }}
                            aria-hidden="true"
                          />
                          <h4 className="text-sm font-semibold text-slate-100 truncate">
                            {tpl.name}
                          </h4>
                        </div>
                      )}

                      <div className="flex items-center gap-1 shrink-0 text-[10px] font-mono-tabular">
                        <span
                          className={`px-1.5 py-0.5 rounded border ${
                            tpl.isBuiltIn
                              ? 'bg-slate-900 border-slate-700 text-slate-300'
                              : 'bg-sky-950/70 border-sky-700/60 text-sky-300'
                          }`}
                        >
                          {tpl.isBuiltIn ? 'Built-in' : 'Custom'}
                        </span>
                        {tpl.isBuiltIn && tpl.isModified && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300">
                            Modified
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                      {tpl.description}
                    </p>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/80">
                    <button
                      type="button"
                      data-testid={`preview-template-${tpl.id}`}
                      onClick={() => onPreviewTemplate(tpl.id)}
                      className="h-7 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" />
                      Preview
                    </button>
                    <button
                      type="button"
                      data-testid={`apply-template-${tpl.id}`}
                      onClick={() => {
                        onApplyTemplate(tpl.id);
                        setTemplateBannerNote(`Applied template "${tpl.name}".`);
                      }}
                      className={`h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 ${
                        isActive && !hasUnsavedConfigEdits
                          ? 'bg-emerald-600/80 text-white'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                      {isActive && !hasUnsavedConfigEdits ? 'Active' : 'Apply'}
                    </button>

                    <button
                      type="button"
                      data-testid={`update-template-${tpl.id}`}
                      title="Overwrite this template with current live world configuration"
                      onClick={() => {
                        onSaveEditsToTemplate(tpl.id);
                        setTemplateBannerNote(`Updated "${tpl.name}" with current world configuration.`);
                      }}
                      className="h-7 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <Save className="w-3 h-3" />
                      Save Current
                    </button>

                    <button
                      type="button"
                      title="Save a new copy from this template"
                      onClick={() => {
                        setNewTplName(`${tpl.name} Copy`);
                        setNewTplDesc(tpl.description);
                        onApplyTemplate(tpl.id);
                        setShowNewForm(true);
                      }}
                      className="h-7 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      data-testid={`rename-template-${tpl.id}`}
                      title="Rename template"
                      onClick={() => {
                        setRenamingId(tpl.id);
                        setRenameDraft(tpl.name);
                      }}
                      className="h-7 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>

                    {tpl.isBuiltIn && tpl.isModified && (
                      <button
                        type="button"
                        data-testid={`reset-builtin-template-${tpl.id}`}
                        onClick={() => {
                          onResetBuiltInTemplate(tpl.id);
                          setTemplateBannerNote(`Restored "${tpl.name}" to original built-in defaults.`);
                        }}
                        className="h-7 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-amber-300 text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset Original
                      </button>
                    )}

                    {!tpl.isBuiltIn &&
                      (isConfirmDelete ? (
                        <div className="flex items-center gap-1 ml-auto">
                          <button
                            type="button"
                            data-testid={`confirm-delete-${tpl.id}`}
                            onClick={() => {
                              onDeleteTemplate(tpl.id);
                              setConfirmDeleteId(null);
                              setTemplateBannerNote(`Deleted template "${tpl.name}".`);
                            }}
                            className="h-7 px-2 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-2 rounded-md bg-slate-800 text-slate-300 text-[11px]"
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-testid={`delete-template-${tpl.id}`}
                          title="Delete custom template"
                          onClick={() => setConfirmDeleteId(tpl.id)}
                          className="h-7 px-2 rounded-md bg-rose-950/70 hover:bg-rose-900 border border-rose-800/50 text-rose-200 text-[11px] inline-flex items-center gap-1 ml-auto"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* LIGHTING SUB-TAB */}
      {subTab === 'lighting' && (
        <div className="flex flex-col gap-3">
          <SectionHeader
            title="Dynamic World Lighting"
            description="Adjust sun direction, global exposure balance, ambient hemisphere light, night illumination, and shadows in real time."
            onReset={() => onResetSection('lighting')}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5">
              <RangeRow
                label="Global Lighting Intensity"
                testId="slider-global-intensity"
                value={config.lighting.globalIntensity}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.globalIntensity}
                spec={WORLD_CONFIG_LIMITS.lighting.globalIntensity}
                format={(v) => `${v.toFixed(2)}×`}
                onChange={(v) => onUpdateSection('lighting', { globalIntensity: v })}
                onReset={() => onResetSetting('lighting', 'globalIntensity')}
              />
              <RangeRow
                label="Sun / Key Light Intensity"
                testId="slider-sun-intensity"
                value={config.lighting.sunIntensity}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.sunIntensity}
                spec={WORLD_CONFIG_LIMITS.lighting.sunIntensity}
                format={(v) => v.toFixed(2)}
                onChange={(v) => onUpdateSection('lighting', { sunIntensity: v })}
                onReset={() => onResetSetting('lighting', 'sunIntensity')}
              />
              <ColorRow
                label="Sun / Key Light Color"
                testId="color-sun-color"
                value={config.lighting.sunColor}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.sunColor}
                onChange={(v) => onUpdateSection('lighting', { sunColor: v })}
                onReset={() => onResetSetting('lighting', 'sunColor')}
              />
              <RangeRow
                label="Sun Azimuth (Compass Angle)"
                testId="slider-sun-azimuth"
                value={config.lighting.sunAzimuthDeg}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.sunAzimuthDeg}
                spec={WORLD_CONFIG_LIMITS.lighting.sunAzimuthDeg}
                format={(v) => `${Math.round(v)}°`}
                onChange={(v) => onUpdateSection('lighting', { sunAzimuthDeg: v })}
                onReset={() => onResetSetting('lighting', 'sunAzimuthDeg')}
              />
              <RangeRow
                label="Sun Elevation (Height)"
                testId="slider-sun-elevation"
                value={config.lighting.sunElevationDeg}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.sunElevationDeg}
                spec={WORLD_CONFIG_LIMITS.lighting.sunElevationDeg}
                format={(v) => `${Math.round(v)}°`}
                onChange={(v) => onUpdateSection('lighting', { sunElevationDeg: v })}
                onReset={() => onResetSetting('lighting', 'sunElevationDeg')}
              />
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5">
              <RangeRow
                label="Ambient Hemisphere Intensity"
                testId="slider-ambient-intensity"
                value={config.lighting.ambientIntensity}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.ambientIntensity}
                spec={WORLD_CONFIG_LIMITS.lighting.ambientIntensity}
                format={(v) => v.toFixed(2)}
                onChange={(v) => onUpdateSection('lighting', { ambientIntensity: v })}
                onReset={() => onResetSetting('lighting', 'ambientIntensity')}
              />
              <ColorRow
                label="Ambient Sky Bounce Color"
                value={config.lighting.ambientSkyColor}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.ambientSkyColor}
                onChange={(v) => onUpdateSection('lighting', { ambientSkyColor: v })}
                onReset={() => onResetSetting('lighting', 'ambientSkyColor')}
              />
              <ColorRow
                label="Ambient Ground Bounce Color"
                value={config.lighting.ambientGroundColor}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.ambientGroundColor}
                onChange={(v) => onUpdateSection('lighting', { ambientGroundColor: v })}
                onReset={() => onResetSetting('lighting', 'ambientGroundColor')}
              />
              <RangeRow
                label="Night Lamps, Windows & Bridge LEDs"
                testId="slider-night-emissive"
                value={config.lighting.nightEmissiveFactor}
                defaultValue={DEFAULT_WORLD_CONFIG.lighting.nightEmissiveFactor}
                spec={WORLD_CONFIG_LIMITS.lighting.nightEmissiveFactor}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onUpdateSection('lighting', { nightEmissiveFactor: v })}
                onReset={() => onResetSetting('lighting', 'nightEmissiveFactor')}
              />

              <div className="pt-1 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={metrics.isSoftwareGl ? false : config.lighting.shadowsEnabled}
                    disabled={metrics.isSoftwareGl}
                    onChange={(e) => onUpdateSection('lighting', { shadowsEnabled: e.target.checked })}
                    className="w-4 h-4 accent-amber-500 disabled:opacity-40"
                  />
                  <span>
                    Cast Shadows
                    {metrics.isSoftwareGl ? ' (Off on Software GL)' : ''}
                  </span>
                </label>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">Shadow Map</span>
                  <select
                    value={config.lighting.shadowQuality}
                    disabled={metrics.isSoftwareGl || !config.lighting.shadowsEnabled}
                    onChange={(e) =>
                      onUpdateSection('lighting', {
                        shadowQuality: Number(e.target.value) as ShadowQualitySize,
                      })
                    }
                    className="h-7 px-2 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 disabled:opacity-40"
                  >
                    {SHADOW_QUALITY_OPTIONS.map((sz) => (
                      <option
                        key={sz}
                        value={sz}
                        disabled={sz > metrics.maxTextureSize}
                      >
                        {sz}px {sz > metrics.maxTextureSize ? '(> GPU max)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Collapsible Advanced Lighting */}
          <div className="rounded-lg bg-slate-950/70 border border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedLighting((v) => !v)}
              className="w-full px-3 py-2 text-left text-xs font-medium text-slate-300 hover:text-white flex items-center justify-between"
            >
              <span>Advanced Fill & Shadow Frustum Controls</span>
              <span className="text-[11px] text-slate-500">
                {showAdvancedLighting ? 'Hide' : 'Show'}
              </span>
            </button>
            {showAdvancedLighting && (
              <div className="p-3 pt-1 border-t border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex flex-col gap-2.5">
                  <RangeRow
                    label="Counter-Key Fill Intensity"
                    value={config.lighting.fillIntensity}
                    defaultValue={DEFAULT_WORLD_CONFIG.lighting.fillIntensity}
                    spec={WORLD_CONFIG_LIMITS.lighting.fillIntensity}
                    format={(v) => v.toFixed(2)}
                    onChange={(v) => onUpdateSection('lighting', { fillIntensity: v })}
                    onReset={() => onResetSetting('lighting', 'fillIntensity')}
                  />
                  <ColorRow
                    label="Counter-Key Fill Color"
                    value={config.lighting.fillColor}
                    defaultValue={DEFAULT_WORLD_CONFIG.lighting.fillColor}
                    onChange={(v) => onUpdateSection('lighting', { fillColor: v })}
                    onReset={() => onResetSetting('lighting', 'fillColor')}
                  />
                  <RangeRow
                    label="North ↔ South Regional Fill Balance"
                    value={config.lighting.regionalBalance}
                    defaultValue={DEFAULT_WORLD_CONFIG.lighting.regionalBalance}
                    spec={WORLD_CONFIG_LIMITS.lighting.regionalBalance}
                    format={(v) =>
                      Math.abs(v) < 0.02
                        ? 'Balanced'
                        : v < 0
                        ? `North +${Math.round(Math.abs(v) * 100)}%`
                        : `South +${Math.round(v * 100)}%`
                    }
                    onChange={(v) => onUpdateSection('lighting', { regionalBalance: v })}
                    onReset={() => onResetSetting('lighting', 'regionalBalance')}
                  />
                </div>
                <div className="flex flex-col gap-2.5">
                  <RangeRow
                    label="Shadow Frustum Range"
                    value={config.lighting.shadowRange}
                    defaultValue={DEFAULT_WORLD_CONFIG.lighting.shadowRange}
                    spec={WORLD_CONFIG_LIMITS.lighting.shadowRange}
                    format={(v) => `±${Math.round(v)}m`}
                    onChange={(v) => onUpdateSection('lighting', { shadowRange: v })}
                    onReset={() => onResetSetting('lighting', 'shadowRange')}
                  />
                  <RangeRow
                    label="Shadow Depth Bias"
                    value={config.lighting.shadowBias}
                    defaultValue={DEFAULT_WORLD_CONFIG.lighting.shadowBias}
                    spec={WORLD_CONFIG_LIMITS.lighting.shadowBias}
                    format={(v) => v.toFixed(4)}
                    onChange={(v) => onUpdateSection('lighting', { shadowBias: v })}
                    onReset={() => onResetSetting('lighting', 'shadowBias')}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ENVIRONMENT & WATER SUB-TAB */}
      {subTab === 'environment' && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5">
              <SectionHeader
                title="Sky Dome & Reflections (IBL)"
                description="Rebuilds outdoor PMREM sky lighting cleanly without studio spotlights."
                onReset={() => onResetSection('environment')}
                compact
              />
              <ColorRow
                label="Sky Zenith Color"
                value={config.environment.skyTopColor}
                defaultValue={DEFAULT_WORLD_CONFIG.environment.skyTopColor}
                onChange={(v) => onUpdateSection('environment', { skyTopColor: v })}
                onReset={() => onResetSetting('environment', 'skyTopColor')}
              />
              <ColorRow
                label="Sky Horizon / Background Color"
                testId="color-sky-horizon"
                value={config.environment.skyHorizonColor}
                defaultValue={DEFAULT_WORLD_CONFIG.environment.skyHorizonColor}
                onChange={(v) => onUpdateSection('environment', { skyHorizonColor: v })}
                onReset={() => onResetSetting('environment', 'skyHorizonColor')}
              />
              <ColorRow
                label="Landscape Bounce Color"
                value={config.environment.skyGroundBounceColor}
                defaultValue={DEFAULT_WORLD_CONFIG.environment.skyGroundBounceColor}
                onChange={(v) => onUpdateSection('environment', { skyGroundBounceColor: v })}
                onReset={() => onResetSetting('environment', 'skyGroundBounceColor')}
              />
              <RangeRow
                label="IBL Environment Intensity"
                value={config.environment.envIntensity}
                defaultValue={DEFAULT_WORLD_CONFIG.environment.envIntensity}
                spec={WORLD_CONFIG_LIMITS.environment.envIntensity}
                format={(v) => v.toFixed(2)}
                onChange={(v) => onUpdateSection('environment', { envIntensity: v })}
                onReset={() => onResetSetting('environment', 'envIntensity')}
              />
              <RangeRow
                label="Soft Solar Dome Glow"
                value={config.environment.sunGlowStrength}
                defaultValue={DEFAULT_WORLD_CONFIG.environment.sunGlowStrength}
                spec={WORLD_CONFIG_LIMITS.environment.sunGlowStrength}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onUpdateSection('environment', { sunGlowStrength: v })}
                onReset={() => onResetSetting('environment', 'sunGlowStrength')}
              />
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5">
              <SectionHeader
                title="Atmosphere Fog & River Water"
                description="Live exponential aerial haze and curved river surface optics."
                onReset={() => onResetSection('atmosphere')}
                compact
              />
              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer py-0.5">
                <span>Enable Atmospheric Fog</span>
                <input
                  type="checkbox"
                  checked={config.atmosphere.fogEnabled}
                  onChange={(e) => onUpdateSection('atmosphere', { fogEnabled: e.target.checked })}
                  className="w-4 h-4 accent-amber-500"
                />
              </label>
              <ColorRow
                label="Fog Color"
                value={config.atmosphere.fogColor}
                defaultValue={DEFAULT_WORLD_CONFIG.atmosphere.fogColor}
                onChange={(v) => onUpdateSection('atmosphere', { fogColor: v })}
                onReset={() => onResetSetting('atmosphere', 'fogColor')}
              />
              <RangeRow
                label="Fog Density"
                testId="slider-fog-density"
                value={config.atmosphere.fogDensity}
                defaultValue={DEFAULT_WORLD_CONFIG.atmosphere.fogDensity}
                spec={WORLD_CONFIG_LIMITS.atmosphere.fogDensity}
                format={(v) => v.toFixed(5)}
                onChange={(v) => onUpdateSection('atmosphere', { fogDensity: v })}
                onReset={() => onResetSetting('atmosphere', 'fogDensity')}
              />
              <ColorRow
                label="River Water Base Color"
                testId="color-water-color"
                value={config.atmosphere.waterColor}
                defaultValue={DEFAULT_WORLD_CONFIG.atmosphere.waterColor}
                onChange={(v) => onUpdateSection('atmosphere', { waterColor: v })}
                onReset={() => onResetSetting('atmosphere', 'waterColor')}
              />
              <RangeRow
                label="Water Opacity"
                value={config.atmosphere.waterOpacity}
                defaultValue={DEFAULT_WORLD_CONFIG.atmosphere.waterOpacity}
                spec={WORLD_CONFIG_LIMITS.atmosphere.waterOpacity}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onUpdateSection('atmosphere', { waterOpacity: v })}
                onReset={() => onResetSetting('atmosphere', 'waterOpacity')}
              />
              <RangeRow
                label="Water Surface Roughness"
                value={config.atmosphere.waterRoughness}
                defaultValue={DEFAULT_WORLD_CONFIG.atmosphere.waterRoughness}
                spec={WORLD_CONFIG_LIMITS.atmosphere.waterRoughness}
                format={(v) => v.toFixed(2)}
                onChange={(v) => onUpdateSection('atmosphere', { waterRoughness: v })}
                onReset={() => onResetSetting('atmosphere', 'waterRoughness')}
              />
            </div>
          </div>
        </div>
      )}

      {/* TERRAIN & NATURE SUB-TAB */}
      {subTab === 'terrain' && (
        <div className="flex flex-col gap-3">
          <SectionHeader
            title="Terrain Foundations, Groves & Roads"
            description="Edit meadow biome colors, terrain roughness, instanced grove density/scale, and road asphalt shading in-place."
            onReset={() => onResetSection('terrain')}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5">
              <ColorRow
                label="Meadow Grass Base Color"
                testId="color-grass-base"
                value={config.terrain.grassBaseColor}
                defaultValue={DEFAULT_WORLD_CONFIG.terrain.grassBaseColor}
                onChange={(v) => onUpdateSection('terrain', { grassBaseColor: v })}
                onReset={() => onResetSetting('terrain', 'grassBaseColor')}
              />
              <ColorRow
                label="Outer Hills & Ridges Tint"
                value={config.terrain.hillTintColor}
                defaultValue={DEFAULT_WORLD_CONFIG.terrain.hillTintColor}
                onChange={(v) => onUpdateSection('terrain', { hillTintColor: v })}
                onReset={() => onResetSetting('terrain', 'hillTintColor')}
              />
              <ColorRow
                label="Riverbank Moss Tint"
                value={config.terrain.bankTintColor}
                defaultValue={DEFAULT_WORLD_CONFIG.terrain.bankTintColor}
                onChange={(v) => onUpdateSection('terrain', { bankTintColor: v })}
                onReset={() => onResetSetting('terrain', 'bankTintColor')}
              />
              <RangeRow
                label="Terrain Surface Roughness"
                value={config.terrain.terrainRoughness}
                defaultValue={DEFAULT_WORLD_CONFIG.terrain.terrainRoughness}
                spec={WORLD_CONFIG_LIMITS.terrain.terrainRoughness}
                format={(v) => v.toFixed(2)}
                onChange={(v) => onUpdateSection('terrain', { terrainRoughness: v })}
                onReset={() => onResetSetting('terrain', 'terrainRoughness')}
              />
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5">
              <ColorRow
                label="Tree Canopy Foliage Tint"
                testId="color-foliage-color"
                value={config.terrain.foliageColor}
                defaultValue={DEFAULT_WORLD_CONFIG.terrain.foliageColor}
                onChange={(v) => onUpdateSection('terrain', { foliageColor: v })}
                onReset={() => onResetSetting('terrain', 'foliageColor')}
              />
              <RangeRow
                label="Instanced Tree Grove Density"
                testId="slider-tree-density"
                value={config.terrain.treeDensity}
                defaultValue={DEFAULT_WORLD_CONFIG.terrain.treeDensity}
                spec={WORLD_CONFIG_LIMITS.terrain.treeDensity}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onUpdateSection('terrain', { treeDensity: v })}
                onReset={() => onResetSetting('terrain', 'treeDensity')}
              />
              <RangeRow
                label="Tree Grove Scale"
                testId="slider-tree-scale"
                value={config.terrain.treeScale}
                defaultValue={DEFAULT_WORLD_CONFIG.terrain.treeScale}
                spec={WORLD_CONFIG_LIMITS.terrain.treeScale}
                format={(v) => `${v.toFixed(2)}×`}
                onChange={(v) => onUpdateSection('terrain', { treeScale: v })}
                onReset={() => onResetSetting('terrain', 'treeScale')}
              />
              <RangeRow
                label="Road Asphalt Shade"
                value={config.terrain.roadAsphaltShade}
                defaultValue={DEFAULT_WORLD_CONFIG.terrain.roadAsphaltShade}
                spec={WORLD_CONFIG_LIMITS.terrain.roadAsphaltShade}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onUpdateSection('terrain', { roadAsphaltShade: v })}
                onReset={() => onResetSetting('terrain', 'roadAsphaltShade')}
              />
            </div>
          </div>
        </div>
      )}

      {/* RENDERING SUB-TAB */}
      {subTab === 'rendering' && (
        <div className="flex flex-col gap-3">
          <SectionHeader
            title="Rendering Pipeline & Offline Sync"
            description="Controls ACES tone-mapping exposure, live DPI pixel scaling, and Render Studio world synchronization."
            onReset={() => onResetSection('rendering')}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-3">
              <RangeRow
                label="ACES Tone Mapping Exposure"
                testId="slider-exposure"
                value={config.rendering.toneMappingExposure}
                defaultValue={DEFAULT_WORLD_CONFIG.rendering.toneMappingExposure}
                spec={WORLD_CONFIG_LIMITS.rendering.toneMappingExposure}
                format={(v) => `${v.toFixed(2)} EV`}
                onChange={(v) => onUpdateSection('rendering', { toneMappingExposure: v })}
                onReset={() => onResetSetting('rendering', 'toneMappingExposure')}
              />

              <RangeRow
                label={
                  metrics.isSoftwareGl
                    ? 'Pixel Ratio Cap (Locked 1.0× on Software WebGL)'
                    : 'Viewport Pixel Ratio Cap'
                }
                value={config.rendering.pixelRatioCap}
                defaultValue={DEFAULT_WORLD_CONFIG.rendering.pixelRatioCap}
                spec={WORLD_CONFIG_LIMITS.rendering.pixelRatioCap}
                disabled={metrics.isSoftwareGl}
                format={(v) => `${v.toFixed(2)}×`}
                onChange={(v) => onUpdateSection('rendering', { pixelRatioCap: v })}
                onReset={() => onResetSetting('rendering', 'pixelRatioCap')}
              />

              <label className="flex items-start justify-between gap-3 pt-1 border-t border-slate-800 cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-slate-100">
                    Sync Offline Video Renderer with World Config
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Applies active lighting, sky, water, terrain, foliage, and exposure when exporting video in Render Studio.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.rendering.syncOfflineLightingWithWorld}
                  onChange={(e) =>
                    onUpdateSection('rendering', {
                      syncOfflineLightingWithWorld: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-amber-500 mt-0.5 shrink-0"
                />
              </label>
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col justify-between gap-2 text-xs">
              <div>
                <h4 className="text-xs font-semibold text-slate-200 mb-2">
                  Active WebGL Context Capabilities
                </h4>
                <div className="grid grid-cols-2 gap-y-1.5 gap-x-3">
                  <span className="text-slate-400">Renderer Mode</span>
                  <span className="font-mono-tabular text-right text-slate-100">
                    {metrics.isSoftwareGl ? 'Software WebGL' : 'Hardware GPU'}
                  </span>
                  <span className="text-slate-400">MSAA Antialias</span>
                  <span className="font-mono-tabular text-right text-slate-100">
                    {metrics.antialiasActive ? 'Active (Context)' : 'Off (Context)'}
                  </span>
                  <span className="text-slate-400">Max Texture / Shadow</span>
                  <span className="font-mono-tabular text-right text-slate-100">
                    {metrics.maxTextureSize}px
                  </span>
                  <span className="text-slate-400">Draw Calls / Tris</span>
                  <span className="font-mono-tabular text-right text-slate-100">
                    {metrics.drawCalls} / {metrics.triangles.toLocaleString()}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 border-t border-slate-800 pt-2">
                WebGL context antialiasing is fixed at canvas creation; all exposure, pixel ratio, shadows, sky, water, and biome controls update live without restarting the engine.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const SubTabBtn: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  testId?: string;
}> = ({ active, onClick, icon, label, testId }) => (
  <button
    type="button"
    data-testid={testId}
    onClick={onClick}
    className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
      active
        ? 'bg-amber-500/20 border border-amber-500/60 text-amber-200'
        : 'bg-slate-950/70 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);

const SectionHeader: React.FC<{
  title: string;
  description: string;
  onReset: () => void;
  compact?: boolean;
}> = ({ title, description, onReset, compact }) => (
  <div className="flex items-start justify-between gap-2">
    <div>
      <h3 className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-slate-100`}>{title}</h3>
      <p className="text-[11px] text-slate-400">{description}</p>
    </div>
    <button
      type="button"
      onClick={onReset}
      className="h-7 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
    >
      <RotateCcw className="w-3 h-3" />
      Reset
    </button>
  </div>
);

const RangeRow: React.FC<{
  label: string;
  value: number;
  defaultValue: number;
  spec: { min: number; max: number; step: number };
  format: (v: number) => string;
  onChange: (v: number) => void;
  onReset: () => void;
  disabled?: boolean;
  testId?: string;
}> = ({
  label,
  value,
  defaultValue,
  spec,
  format,
  onChange,
  onReset,
  disabled,
  testId,
}) => {
  const modified = Math.abs(value - defaultValue) > spec.step * 0.25;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-200 truncate">{label}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono-tabular text-amber-300 text-[11px]">{format(value)}</span>
          {modified && (
            <button
              type="button"
              onClick={onReset}
              title={`Reset ${label} to default`}
              className="text-slate-400 hover:text-amber-300"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
      <input
        type="range"
        data-testid={testId}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-amber-500 cursor-pointer disabled:opacity-40"
      />
    </div>
  );
};

const ColorRow: React.FC<{
  label: string;
  value: string;
  defaultValue: string;
  onChange: (hex: string) => void;
  onReset: () => void;
  testId?: string;
}> = ({ label, value, defaultValue, onChange, onReset, testId }) => {
  const modified = value.toLowerCase() !== defaultValue.toLowerCase();
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-200 truncate">{label}</span>
      <div className="flex items-center gap-1.5 shrink-0">
        {modified && (
          <button
            type="button"
            onClick={onReset}
            title={`Reset ${label} to default (${defaultValue})`}
            className="text-slate-400 hover:text-amber-300"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        )}
        <span className="font-mono-tabular text-[11px] text-slate-400">{value}</span>
        <input
          type="color"
          data-testid={testId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          className="w-7 h-6 rounded border border-slate-700 bg-slate-900 cursor-pointer"
        />
      </div>
    </div>
  );
};
