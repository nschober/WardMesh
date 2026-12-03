import React, { useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Ruler,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { KEYWAY_PRESETS, REFERENCE_OBJECT_PRESETS } from '../engine/keywayPresets';
import { SAMPLE_KEYS } from '../engine/sampleKeys';
import {
  CalibrationMethod,
  CalibrationParams,
  CanvasViewMode,
  ExtractedKeyData,
  KeyType,
  KeywayPresetId,
  MaterialFinish,
  MeshMetrics,
  ROI,
  VisionParams,
} from '../engine/types';
import { BladeProfileGraph } from './BladeProfileGraph';
import { KeyViewport3D } from './KeyViewport3D';
import { MetrologyCanvas2D } from './MetrologyCanvas2D';

export type WizardStep = 1 | 2 | 3 | 4;

interface KeyWizardProps {
  step: WizardStep;
  onStepChange: (s: WizardStep) => void;
  onSwitchToAdvanced: () => void;
  // Shared studio state
  imageElement: HTMLImageElement | null;
  imageName: string;
  faceBName: string;
  sideName: string;
  activeSampleId: string;
  hasSampleMultiView: boolean;
  onUploadFile: (slot: 'faceA' | 'faceB' | 'side', file: File) => void;
  onClearOptionalSlot: (slot: 'faceB' | 'side') => void;
  onLoadSample: (sampleId: string) => void;
  onAttachSampleMultiView: () => void;
  onApplyMeasuredSideThickness: () => void;
  // Metrology & CAD controls
  keyData: ExtractedKeyData | null;
  meshResult: { geometry: THREE.BufferGeometry | null; metrics: MeshMetrics };
  roi: ROI;
  onRoiChange: (next: ROI) => void;
  calibration: CalibrationParams;
  setCalibration: React.Dispatch<React.SetStateAction<CalibrationParams>>;
  vision: VisionParams;
  setVision: React.Dispatch<React.SetStateAction<VisionParams>>;
  onKeyTypeChange: (nextType: KeyType) => void;
  onPresetChange: (presetId: KeywayPresetId) => void;
  onMethodChange: (method: CalibrationMethod) => void;
  canvasViewMode: CanvasViewMode;
  onCanvasViewModeChange: (mode: CanvasViewMode) => void;
  finish: MaterialFinish;
  onFinishChange: (f: MaterialFinish) => void;
  stlFormat: 'binary' | 'ascii';
  onStlFormatChange: (fmt: 'binary' | 'ascii') => void;
  onExportSTL: () => void;
}

const WIZARD_STEPS: { id: WizardStep; title: string; subtitle: string }[] = [
  { id: 1, title: 'Type & Photo', subtitle: 'Pick key style & upload photo' },
  { id: 2, title: 'Scale Size', subtitle: 'Match real-world millimeters' },
  { id: 3, title: 'Check Cuts', subtitle: 'Verify thickness & grooves' },
  { id: 4, title: 'Export STL', subtitle: 'Inspect 3D & download file' },
];

function KeyMacroThumbnail({
  src,
  alt,
  zoomKeyOnly = false,
}: {
  src: string;
  alt: string;
  zoomKeyOnly?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400 text-[10px] font-mono">
        {alt}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`w-full h-full object-cover transition-transform duration-300 ${
        zoomKeyOnly ? 'object-[78%_50%] scale-[1.28] origin-right' : 'object-center'
      }`}
    />
  );
}

export const KeyWizard: React.FC<KeyWizardProps> = ({
  step,
  onStepChange,
  onSwitchToAdvanced,
  imageElement,
  imageName,
  faceBName,
  sideName,
  activeSampleId,
  hasSampleMultiView,
  onUploadFile,
  onClearOptionalSlot,
  onLoadSample,
  onAttachSampleMultiView,
  onApplyMeasuredSideThickness,
  keyData,
  meshResult,
  roi,
  onRoiChange,
  calibration,
  setCalibration,
  vision,
  setVision,
  onKeyTypeChange,
  onPresetChange,
  onMethodChange,
  canvasViewMode,
  onCanvasViewModeChange,
  finish,
  onFinishChange,
  stlFormat,
  onStlFormatChange,
  onExportSTL,
}) => {
  const [showOptionalPhotos, setShowOptionalPhotos] = useState(
    Boolean(faceBName || sideName),
  );
  const [step3View, setStep3View] = useState<'3d' | '2d'>('3d');

  const inputARef = useRef<HTMLInputElement | null>(null);
  const inputBRef = useRef<HTMLInputElement | null>(null);
  const inputSideRef = useRef<HTMLInputElement | null>(null);

  const caliperDistPx = Math.hypot(
    calibration.caliperB.x - calibration.caliperA.x,
    calibration.caliperB.y - calibration.caliperA.y,
  );

  const viewCount = 1 + (faceBName ? 1 : 0) + (sideName ? 1 : 0);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F6F7F9] text-slate-900 overflow-hidden">
      {/* Guided Stepper Header Strip */}
      <div className="border-b border-slate-200 bg-white px-6 py-3 shrink-0">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <ol className="flex items-center gap-2 sm:gap-6 overflow-x-auto">
            {WIZARD_STEPS.map((ws) => {
              const isCurrent = step === ws.id;
              const isCompleted = step > ws.id;
              return (
                <li key={ws.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onStepChange(ws.id)}
                    className={`flex items-center gap-2.5 py-1 pr-2 text-left transition-colors cursor-pointer ${
                      isCurrent
                        ? 'text-slate-900'
                        : isCompleted
                        ? 'text-slate-700 hover:text-slate-950'
                        : 'text-slate-400 hover:text-slate-700'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-mono font-semibold transition-colors ${
                        isCurrent
                          ? 'bg-sky-600 text-white'
                          : isCompleted
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {isCompleted ? <Check className="w-3.5 h-3.5" /> : ws.id}
                    </span>
                    <div className="leading-tight">
                      <div className="text-xs font-semibold whitespace-nowrap">{ws.title}</div>
                      <div className="hidden md:block text-[11px] text-slate-500 whitespace-nowrap">
                        {ws.subtitle}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>

          <button
            type="button"
            onClick={onSwitchToAdvanced}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            Open Advanced Studio
          </button>
        </div>
      </div>

      {/* Main Centered 2-Column Wizard Stage */}
      <div className="flex-1 min-h-0 overflow-y-auto cad-scroll px-6 py-6">
        <div className="max-w-[1400px] h-full min-h-[540px] mx-auto flex flex-col lg:flex-row gap-6 items-stretch">
          {/* Left Focused Guide Panel */}
          <section className="w-full lg:w-[460px] shrink-0 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6">
            <div className="space-y-6">
              {/* STEP 1: KEY TYPE & PHOTO CAPTURE */}
              {step === 1 && (
                <>
                  <div className="space-y-1.5">
                    <p className="text-xs font-mono text-sky-700">Step 1 of 4</p>
                    <h1 className="text-xl font-bold tracking-tight text-slate-900">
                      Choose key style & upload a photo
                    </h1>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Place your key flat on plain paper next to a coin or ruler, then shoot
                      straight down from above.
                    </p>
                  </div>

                  {/* Key Style Grid */}
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-slate-700 block">
                      1. Select your key type
                    </span>
                    <div className="grid grid-cols-2 gap-2.5">
                      {SAMPLE_KEYS.map((sample) => {
                        const active = calibration.keyType === sample.keyType;
                        return (
                          <button
                            key={sample.keyType}
                            type="button"
                            onClick={() => onKeyTypeChange(sample.keyType)}
                            className={`p-2 rounded-lg border text-left transition-all cursor-pointer space-y-1.5 ${
                              active
                                ? 'border-sky-600 bg-sky-50/70 text-slate-900 ring-1 ring-sky-600/20'
                                : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700'
                            }`}
                          >
                            <div className="h-14 w-full rounded overflow-hidden bg-[#ECECE7] border border-slate-200/70">
                              <KeyMacroThumbnail
                                src={sample.imageUrl}
                                alt={sample.typeTitle}
                                zoomKeyOnly
                              />
                            </div>
                            <div className="px-0.5">
                              <div className="text-xs font-semibold">{sample.typeTitle}</div>
                              <div className="text-[11px] text-slate-500">{sample.typeSubtitle}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {calibration.keyType === 'single_pin' && (
                      <label className="block pt-1 space-y-1">
                        <span className="text-[11px] font-medium text-slate-500">
                          Common Blank Match (optional)
                        </span>
                        <select
                          value={calibration.presetId}
                          onChange={(e) => onPresetChange(e.target.value as KeywayPresetId)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-sky-600"
                        >
                          {Object.values(KEYWAY_PRESETS)
                            .filter((p) => p.keyType === 'single_pin' || p.id === 'custom')
                            .map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                  </div>

                  {/* Primary Photo Upload */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-100">
                    <span className="text-xs font-semibold text-slate-700 block">
                      2. Upload overhead photo
                    </span>
                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f) onUploadFile('faceA', f);
                      }}
                      onClick={() => inputARef.current?.click()}
                      className="border-2 border-dashed border-slate-300 hover:border-sky-600 bg-slate-50 hover:bg-sky-50/40 rounded-lg p-3.5 text-center cursor-pointer transition-colors"
                    >
                      <input
                        ref={inputARef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) onUploadFile('faceA', f);
                        }}
                      />
                      <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-900">
                        <Upload className="w-4 h-4 text-sky-600" />
                        <span>Click or drop key photo here</span>
                      </div>
                      <p className="mt-1 text-[11px] font-mono text-slate-500 truncate">
                        Loaded: {imageName}
                      </p>
                    </div>

                    {/* Optional Extra Angles Toggle */}
                    <button
                      type="button"
                      onClick={() => setShowOptionalPhotos((v) => !v)}
                      className="w-full flex items-center justify-between py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      <span>
                        Add reverse side or edge thickness photos (optional · {viewCount}/3 views)
                      </span>
                      {showOptionalPhotos ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    {showOptionalPhotos && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="relative border border-slate-200 bg-slate-50 rounded-md p-2.5">
                          <input
                            ref={inputBRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) onUploadFile('faceB', f);
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => inputBRef.current?.click()}
                            className="w-full text-left space-y-0.5 cursor-pointer"
                          >
                            <span className="text-[11px] font-semibold text-slate-800 block">
                              + Reverse Face B
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono block truncate">
                              {faceBName || 'Shadow & back track'}
                            </span>
                          </button>
                          {faceBName && (
                            <button
                              type="button"
                              onClick={() => onClearOptionalSlot('faceB')}
                              className="absolute top-1.5 right-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="relative border border-slate-200 bg-slate-50 rounded-md p-2.5">
                          <input
                            ref={inputSideRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) onUploadFile('side', f);
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => inputSideRef.current?.click()}
                            className="w-full text-left space-y-0.5 cursor-pointer"
                          >
                            <span className="text-[11px] font-semibold text-slate-800 block">
                              + Side Edge View
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono block truncate">
                              {sideName || 'Auto thickness'}
                            </span>
                          </button>
                          {sideName && (
                            <button
                              type="button"
                              onClick={() => onClearOptionalSlot('side')}
                              className="absolute top-1.5 right-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Studio Calibration Reference Samples */}
                    <div className="pt-1 space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Or load a studio calibration example:</span>
                        {hasSampleMultiView && (
                          <button
                            type="button"
                            onClick={onAttachSampleMultiView}
                            className="text-sky-700 hover:text-sky-600 font-medium cursor-pointer"
                          >
                            + Add 3-view photos
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {SAMPLE_KEYS.map((s) => {
                          const active = activeSampleId === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => onLoadSample(s.id)}
                              className={`flex items-center gap-2 p-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                                active
                                  ? 'bg-sky-50 border-sky-600 text-slate-900 ring-1 ring-sky-600/20'
                                  : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                              }`}
                            >
                              <div className="w-14 h-9 rounded overflow-hidden shrink-0 bg-[#ECECE7] border border-slate-200/70">
                                <KeyMacroThumbnail src={s.imageUrl} alt={s.label} />
                              </div>
                              <div className="min-w-0">
                                <div className="text-[11px] font-semibold truncate">
                                  {s.shortLabel}
                                </div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  {KEYWAY_PRESETS[s.presetId].shortName}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* STEP 2: CROP & SCALE CALIBRATION */}
              {step === 2 && (
                <>
                  <div className="space-y-1.5">
                    <p className="text-xs font-mono text-sky-700">Step 2 of 4</p>
                    <h1 className="text-xl font-bold tracking-tight text-slate-900">
                      Set exact real-world size
                    </h1>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Drag the blue crop corners tightly around the key silhouette, then choose how
                      to scale millimeters.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <span className="text-xs font-semibold text-slate-700 block">
                      How would you like to calibrate size?
                    </span>
                    <div className="space-y-2">
                      {(
                        [
                          {
                            id: 'caliper',
                            title: 'Coin or Ruler in Photo',
                            desc: 'Drag amber A & B pins across opposite edges of a coin or ruler mark',
                          },
                          {
                            id: 'total_length',
                            title: 'Measure Full Key Length',
                            desc: 'Enter end-to-end key length measured with a ruler or calipers',
                          },
                          {
                            id: 'blade_length',
                            title: 'Standard Blade Length',
                            desc: 'Use shoulder-to-tip length of your keyway blank',
                          },
                        ] as const
                      ).map((opt) => {
                        const active = calibration.method === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onMethodChange(opt.id)}
                            className={`w-full p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                              active
                                ? 'border-sky-600 bg-sky-50/70'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="text-xs font-semibold text-slate-900">{opt.title}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                          </button>
                        );
                      })}
                    </div>

                    {calibration.method === 'caliper' && (
                      <div className="space-y-2 pt-2 border-t border-slate-100">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700">Reference Object Size</span>
                          <span className="font-mono text-amber-700 font-medium">
                            {caliperDistPx.toFixed(1)} px span
                          </span>
                        </div>
                        <select
                          value={
                            REFERENCE_OBJECT_PRESETS.some(
                              (r) => Math.abs(r.mm - calibration.referenceMm) < 0.01,
                            )
                              ? String(calibration.referenceMm)
                              : 'custom'
                          }
                          onChange={(e) => {
                            if (e.target.value !== 'custom') {
                              setCalibration((p) => ({
                                ...p,
                                referenceMm: parseFloat(e.target.value),
                              }));
                            }
                          }}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-sky-600"
                        >
                          {REFERENCE_OBJECT_PRESETS.map((r) => (
                            <option key={r.id} value={String(r.mm)}>
                              {r.label}
                            </option>
                          ))}
                          <option value="custom">Custom Measurement (mm)</option>
                        </select>
                      </div>
                    )}

                    <label className="flex items-center justify-between pt-2">
                      <span className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                        <Ruler className="w-3.5 h-3.5 text-slate-400" />
                        Known Distance
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.05"
                          min="1"
                          max="200"
                          value={calibration.referenceMm}
                          onChange={(e) =>
                            setCalibration((p) => ({
                              ...p,
                              referenceMm: Math.max(1, parseFloat(e.target.value) || 24.26),
                            }))
                          }
                          className="w-24 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md font-mono text-right text-xs text-slate-900 focus:outline-none focus:border-sky-600"
                        />
                        <span className="text-xs font-mono text-slate-500">mm</span>
                      </div>
                    </label>

                    <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs font-mono">
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Detected Length</div>
                        <div className="text-sm font-semibold text-slate-900">
                          {keyData ? `${keyData.totalLengthMm.toFixed(2)} mm` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Blade Width</div>
                        <div className="text-sm font-semibold text-slate-900">
                          {keyData ? `${keyData.bladeHeightMm.toFixed(2)} mm` : '—'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={vision.invertForeground}
                          onChange={(e) =>
                            setVision((v) => ({ ...v, invertForeground: e.target.checked }))
                          }
                          className="accent-sky-600 w-4 h-4"
                        />
                        Light key on dark background
                      </label>
                      <button
                        type="button"
                        onClick={() => onRoiChange({ x: 0.05, y: 0.08, width: 0.9, height: 0.84 })}
                        className="text-xs font-medium text-sky-700 hover:text-sky-600 cursor-pointer"
                      >
                        Reset Crop
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* STEP 3: VERIFY CUTS & THICKNESS */}
              {step === 3 && (
                <>
                  <div className="space-y-1.5">
                    <p className="text-xs font-mono text-sky-700">Step 3 of 4</p>
                    <h1 className="text-xl font-bold tracking-tight text-slate-900">
                      Verify thickness & cut profile
                    </h1>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Confirm the key thickness and cylinder grooves look right on the 3D preview.
                    </p>
                  </div>

                  {keyData?.fusion.sideProfileLoaded && (
                    <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg flex items-center justify-between gap-3">
                      <div className="text-xs">
                        <div className="font-semibold text-slate-900">Side Profile Detected</div>
                        <div className="font-mono text-[11px] text-slate-600">
                          {keyData.fusion.measuredBladeThicknessMm?.toFixed(2)} mm blade ·{' '}
                          {keyData.fusion.measuredBowThicknessMm?.toFixed(2)} mm bow
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onApplyMeasuredSideThickness}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Apply Measured
                      </button>
                    </div>
                  )}

                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-700">Blade Thickness</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {calibration.bladeThicknessMm.toFixed(2)} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        min="1.2"
                        max="3.6"
                        step="0.02"
                        value={calibration.bladeThicknessMm}
                        onChange={(e) =>
                          setCalibration((p) => ({
                            ...p,
                            bladeThicknessMm: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full cad-slider"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-700">Tip Lead-In Taper</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {calibration.tipBevelMm.toFixed(1)} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="3.0"
                        step="0.1"
                        value={calibration.tipBevelMm}
                        onChange={(e) =>
                          setCalibration((p) => ({
                            ...p,
                            tipBevelMm: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full cad-slider"
                      />
                    </div>

                    {(calibration.keyType === 'laser_track' ||
                      (keyData?.trackContoursMm.length ?? 0) > 0) && (
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-rose-700">
                            Carved Center Track Depth
                          </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {calibration.trackDepthMm.toFixed(2)} mm
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.3"
                          max="1.5"
                          step="0.05"
                          value={calibration.trackDepthMm}
                          onChange={(e) =>
                            setCalibration((p) => ({
                              ...p,
                              trackDepthMm: parseFloat(e.target.value),
                            }))
                          }
                          className="w-full cad-slider"
                        />
                      </div>
                    )}

                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                      {KEYWAY_PRESETS[calibration.presetId].wardingGrooves.length > 0 && (
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={calibration.wardingEnabled}
                            onChange={(e) =>
                              setCalibration((p) => ({ ...p, wardingEnabled: e.target.checked }))
                            }
                            className="accent-sky-600 w-4 h-4 mt-0.5"
                          />
                          <div>
                            <div className="text-xs font-semibold text-slate-900">
                              Carve Keyway Side Grooves
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Matches cylinder slot geometry so the printed blade inserts smoothly.
                            </div>
                          </div>
                        </label>
                      )}

                      {calibration.keyType === 'single_pin' && calibration.presetId !== 'custom' && (
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={calibration.snapPinsToSpec}
                            onChange={(e) =>
                              setCalibration((p) => ({ ...p, snapPinsToSpec: e.target.checked }))
                            }
                            className="accent-sky-600 w-4 h-4 mt-0.5"
                          />
                          <div>
                            <div className="text-xs font-semibold text-slate-900">
                              Snap Tooth Depths to Factory Spec
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Cleanly aligns fuzzy photo edges to exact locksmith pin cuts (
                              <span className="font-mono text-slate-700">
                                {keyData?.bittingCode ?? '—'}
                              </span>
                              ).
                            </div>
                          </div>
                        </label>
                      )}
                    </div>

                    {/* Live Blade Profile Cross-Section */}
                    <BladeProfileGraph keyData={keyData} />
                  </div>
                </>
              )}

              {/* STEP 4: INSPECT 3D & EXPORT STL */}
              {step === 4 && (
                <>
                  <div className="space-y-1.5">
                    <p className="text-xs font-mono text-sky-700">Step 4 of 4</p>
                    <h1 className="text-xl font-bold tracking-tight text-slate-900">
                      Ready for 3D printing
                    </h1>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Rotate the 3D key on the right to inspect every cut, then download your
                      watertight STL file for your slicer.
                    </p>
                  </div>

                  {/* Clean tabular print verification summary */}
                  <div className="border border-slate-200 bg-slate-50 rounded-lg divide-y divide-slate-200 text-xs">
                    <div className="flex items-center justify-between px-3.5 py-2.5">
                      <span className="text-slate-600">Mesh Integrity</span>
                      <span
                        className={`font-mono font-semibold ${
                          meshResult.metrics.isWatertight ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {meshResult.metrics.isWatertight
                          ? 'Watertight · 0 Open Edges'
                          : `${meshResult.metrics.openEdges} Open Edges`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3.5 py-2.5">
                      <span className="text-slate-600">Print Dimensions</span>
                      <span className="font-mono font-semibold text-slate-900">
                        {meshResult.metrics.dimensionsMm.x.toFixed(1)} ×{' '}
                        {meshResult.metrics.dimensionsMm.y.toFixed(1)} ×{' '}
                        {meshResult.metrics.dimensionsMm.z.toFixed(2)} mm
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3.5 py-2.5">
                      <span className="text-slate-600">Estimated Material & Time</span>
                      <span className="font-mono text-slate-900">
                        {meshResult.metrics.estimatedFilamentGrams.toFixed(1)} g · ~
                        {meshResult.metrics.estimatedPrintMinutes} min
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3.5 py-2.5">
                      <span className="text-slate-600">Recommended Slicer</span>
                      <span className="font-mono text-slate-700">0.10 mm layer · 100% infill</span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">STL Export Format</span>
                      <div className="flex items-center gap-1 p-0.5 bg-slate-100 border border-slate-200 rounded-md">
                        {(['binary', 'ascii'] as const).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => onStlFormatChange(fmt)}
                            className={`px-3 py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                              stlFormat === fmt
                                ? 'bg-white text-slate-900 shadow-xs font-semibold'
                                : 'text-slate-500 hover:text-slate-800'
                            }`}
                          >
                            {fmt.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!meshResult.geometry}
                      onClick={onExportSTL}
                      className="w-full py-3 px-4 flex items-center justify-center gap-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      Download Print-Ready STL
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Bottom Step Navigation Footer */}
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => onStepChange((step - 1) as WizardStep)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              ) : (
                <span className="text-[11px] text-slate-400">100% processed locally</span>
              )}

              {step < 4 ? (
                <button
                  type="button"
                  onClick={() => onStepChange((step + 1) as WizardStep)}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                >
                  Next Step
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSwitchToAdvanced}
                  className="text-xs font-medium text-sky-700 hover:text-sky-600 cursor-pointer"
                >
                  Fine-tune in Advanced Studio
                </button>
              )}
            </div>
          </section>

          {/* Right Interactive Live Optical / 3D Stage */}
          <section className="flex-1 min-w-0 min-h-[480px] bg-[#070A0F] border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            {step === 3 && (
              <div className="h-10 px-4 bg-[#0D121B] border-b border-[#1E2738] flex items-center justify-between shrink-0">
                <span className="text-xs font-mono text-slate-400">
                  Live Verification Preview
                </span>
                <div className="flex items-center gap-1 p-0.5 bg-[#070A0F] border border-[#1E2738] rounded">
                  <button
                    type="button"
                    onClick={() => setStep3View('3d')}
                    className={`px-2.5 py-0.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                      step3View === '3d'
                        ? 'bg-[#161E2E] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    3D Model
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep3View('2d')}
                    className={`px-2.5 py-0.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                      step3View === '2d'
                        ? 'bg-[#161E2E] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    2D Outline
                  </button>
                </div>
              </div>
            )}

            {(step === 1 || step === 2 || (step === 3 && step3View === '2d')) && (
              <MetrologyCanvas2D
                imageElement={imageElement}
                keyData={keyData}
                roi={roi}
                onRoiChange={onRoiChange}
                caliperA={calibration.caliperA}
                caliperB={calibration.caliperB}
                onCalipersChange={(a, b) =>
                  setCalibration((p) => ({ ...p, caliperA: a, caliperB: b }))
                }
                calibrationMethod={calibration.method}
                viewMode={canvasViewMode}
                onViewModeChange={onCanvasViewModeChange}
              />
            )}

            {(step === 4 || (step === 3 && step3View === '3d')) && (
              <KeyViewport3D
                geometry={meshResult.geometry}
                metrics={meshResult.metrics}
                finish={finish}
                onFinishChange={onFinishChange}
              />
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
