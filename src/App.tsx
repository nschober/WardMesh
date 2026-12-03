import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Download,
  Layers,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { AboutView } from './components/AboutView';
import { BladeProfileGraph } from './components/BladeProfileGraph';
import { CalibrationGuideView } from './components/CalibrationGuideView';
import { KeyViewport3D } from './components/KeyViewport3D';
import { KeyWizard, WizardStep } from './components/KeyWizard';
import { MetrologyCanvas2D } from './components/MetrologyCanvas2D';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PythonScriptView } from './components/PythonScriptView';
import { analyzeKeyImage } from './engine/keyAnalyzer';
import { buildKeyGeometry } from './engine/keyGeometryBuilder';
import { KEYWAY_PRESETS, REFERENCE_OBJECT_PRESETS } from './engine/keywayPresets';
import { fuseMultiViewData } from './engine/multiViewFusion';
import { generateSampleMultiViewUrls, SAMPLE_KEYS, SampleKeySpec } from './engine/sampleKeys';
import { downloadSTLFile } from './engine/stlExporter';
import {
  CalibrationMethod,
  CalibrationParams,
  CanvasViewMode,
  ExtractedKeyData,
  KeyType,
  KeywayPresetId,
  MaterialFinish,
  MeshMetrics,
  Point2D,
  ROI,
  VisionParams,
} from './engine/types';

type AppTab = 'workbench' | 'guide' | 'python' | 'about';
type StudioMode = 'wizard' | 'advanced';
type StageLayout = 'split' | '2d' | '3d';

const KEY_TYPE_OPTIONS: { id: KeyType; label: string; defaultPreset: KeywayPresetId }[] = [
  { id: 'single_pin', label: 'Single-Pin', defaultPreset: 'schlage_sc1' },
  { id: 'double_sided', label: 'Double-Sided', defaultPreset: 'auto_double_wafer' },
  { id: 'laser_track', label: 'Laser Track', defaultPreset: 'laser_sidewinder' },
  { id: 'universal_freeform', label: 'Universal', defaultPreset: 'custom' },
];

const EMPTY_METRICS: MeshMetrics = {
  triangleCount: 0,
  vertexCount: 0,
  dimensionsMm: { x: 0, y: 0, z: 0 },
  volumeCm3: 0,
  surfaceAreaMm2: 0,
  openEdges: 0,
  nonManifoldEdges: 0,
  isWatertight: false,
  estimatedFilamentGrams: 0,
  estimatedPrintMinutes: 0,
};

function loadImageBufferFromUrl(
  src: string,
): Promise<{
  image: HTMLImageElement;
  imageData: ImageData;
  sourceWidth: number;
  sourceHeight: number;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const sourceWidth = img.naturalWidth;
      const sourceHeight = img.naturalHeight;
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(sourceWidth, sourceHeight));
      const w = Math.max(64, Math.round(sourceWidth * scale));
      const h = Math.max(64, Math.round(sourceHeight * scale));

      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not initialize 2D canvas context.'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);

      const normImg = new Image();
      normImg.onload = () => resolve({ image: normImg, imageData, sourceWidth, sourceHeight });
      normImg.onerror = () => reject(new Error('Failed to normalize loaded image.'));
      normImg.src = off.toDataURL('image/png');
    };
    img.onerror = () => reject(new Error('Failed to load image file.'));
    img.src = src;
  });
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('workbench');
  const [studioMode, setStudioMode] = useState<StudioMode>('wizard');
  const [wizardStep, setWizardStep] = useState<WizardStep>(1);
  const [stageLayout, setStageLayout] = useState<StageLayout>('split');
  const [canvasViewMode, setCanvasViewMode] = useState<CanvasViewMode>('overlay');
  const [finish, setFinish] = useState<MaterialFinish>('brass');
  const [stlFormat, setStlFormat] = useState<'binary' | 'ascii'>('binary');

  const [openSections, setOpenSections] = useState({
    source: true,
    calibration: true,
    vision: false,
    bitting: true,
  });

  // Shared multi-view image state across Wizard & Advanced Studio
  const [imageName, setImageName] = useState<string>('sc1_brass.jpg');
  const [faceBName, setFaceBName] = useState<string>('');
  const [sideName, setSideName] = useState<string>('');
  const [activeSampleId, setActiveSampleId] = useState<string>(SAMPLE_KEYS[0].id);

  const [imageElement, setImageElement] = useState<HTMLImageElement | null>(null);
  const imageDataRef = useRef<ImageData | null>(null);
  const faceBImageDataRef = useRef<ImageData | null>(null);
  const sideImageDataRef = useRef<ImageData | null>(null);
  const [imageRevision, setImageRevision] = useState(0);

  const [roi, setRoi] = useState<ROI>(SAMPLE_KEYS[0].roi);

  const [vision, setVision] = useState<VisionParams>({
    mode: 'adaptive_silhouette',
    blurSigma: 1.1,
    autoThreshold: true,
    thresholdOffset: 0,
    manualThreshold: 128,
    invertForeground: false,
    cannyLow: 40,
    cannyHigh: 125,
    morphCloseRadius: 1,
    morphOpenRadius: 1,
    simplifyToleranceMm: 0.08,
    detectInteriorTracks: false,
    trackSensitivityOffset: 0,
  });

  const [calibration, setCalibration] = useState<CalibrationParams>({
    keyType: 'single_pin',
    method: 'caliper',
    caliperA: { x: 43, y: 185 },
    caliperB: { x: 387, y: 185 },
    referenceMm: 24.26,
    presetId: 'schlage_sc1',
    bladeThicknessMm: 2.05,
    bowThicknessMm: 2.25,
    tipBevelMm: 1.6,
    edgeChamferMm: 0,
    trackDepthMm: 1.05,
    wardingEnabled: true,
    snapPinsToSpec: false,
    autoLevel: true,
    manualRotationDeg: 0,
    flipOppositeFace: true,
    fuseOppositeSilhouette: true,
    pinOverridesMm: {},
  });

  const [keyData, setKeyData] = useState<ExtractedKeyData | null>(null);
  const [meshResult, setMeshResult] = useState<{
    geometry: THREE.BufferGeometry | null;
    metrics: MeshMetrics;
  }>({ geometry: null, metrics: EMPTY_METRICS });

  const fileInputARef = useRef<HTMLInputElement | null>(null);
  const fileInputBRef = useRef<HTMLInputElement | null>(null);
  const fileInputSideRef = useRef<HTMLInputElement | null>(null);

  const loadPrimaryFromUrl = useCallback(
    async (
      src: string,
      name: string,
      initCalipers?: { a: Point2D; b: Point2D; refMm: number },
      initRoi?: ROI,
      presetId?: KeywayPresetId,
      keepOptionalViews = false,
      visionOverrides?: Partial<VisionParams>,
    ) => {
      const { image, imageData, sourceWidth } = await loadImageBufferFromUrl(src);
      imageDataRef.current = imageData;

      if (!keepOptionalViews) {
        faceBImageDataRef.current = null;
        sideImageDataRef.current = null;
        setFaceBName('');
        setSideName('');
      }

      setImageElement(image);
      setImageName(name);
      if (initRoi) setRoi(initRoi);

      const scale = imageData.width / Math.max(1, sourceWidth);
      setCalibration((prev) => {
        const pId = presetId ?? prev.presetId;
        const spec = KEYWAY_PRESETS[pId];
        return {
          ...prev,
          presetId: pId,
          keyType: presetId ? spec.keyType : prev.keyType,
          bladeThicknessMm: presetId ? spec.bladeThicknessMm : prev.bladeThicknessMm,
          bowThicknessMm: presetId ? spec.bowThicknessMm : prev.bowThicknessMm,
          wardingEnabled: presetId ? spec.wardingGrooves.length > 0 : prev.wardingEnabled,
          caliperA: initCalipers
            ? { x: initCalipers.a.x * scale, y: initCalipers.a.y * scale }
            : { x: Math.round(imageData.width * 0.25), y: Math.round(imageData.height * 0.5) },
          caliperB: initCalipers
            ? { x: initCalipers.b.x * scale, y: initCalipers.b.y * scale }
            : { x: Math.round(imageData.width * 0.75), y: Math.round(imageData.height * 0.5) },
          referenceMm: initCalipers ? initCalipers.refMm : prev.referenceMm,
          pinOverridesMm: {},
        };
      });

      setVision((v) => ({
        ...v,
        thresholdOffset: visionOverrides?.thresholdOffset ?? 0,
        trackSensitivityOffset: visionOverrides?.trackSensitivityOffset ?? 0,
        detectInteriorTracks:
          visionOverrides?.detectInteriorTracks ??
          (presetId ? KEYWAY_PRESETS[presetId].keyType === 'laser_track' : v.detectInteriorTracks),
      }));

      setImageRevision((r) => r + 1);
    },
    [],
  );

  const loadSampleSpec = useCallback(
    (sample: SampleKeySpec) => {
      setActiveSampleId(sample.id);
      setFinish(sample.finish);
      void loadPrimaryFromUrl(
        sample.imageUrl,
        `${sample.id}.jpg`,
        {
          a: sample.caliperA,
          b: sample.caliperB,
          refMm: sample.referenceCoinMm,
        },
        sample.roi,
        sample.presetId,
        false,
        sample.visionOverrides,
      );
    },
    [loadPrimaryFromUrl],
  );

  // Load initial studio sample key on startup
  useEffect(() => {
    loadSampleSpec(SAMPLE_KEYS[0]);
  }, [loadSampleSpec]);

  // Execute primary CV + Multi-View Fusion on buffer or parameter change
  useEffect(() => {
    const imgData = imageDataRef.current;
    if (!imgData) return;

    const handle = requestAnimationFrame(() => {
      const primary = analyzeKeyImage(imgData, roi, vision, calibration);
      const fused = fuseMultiViewData(
        primary,
        faceBImageDataRef.current,
        sideImageDataRef.current,
        vision,
        calibration,
      );
      setKeyData(fused);
    });
    return () => cancelAnimationFrame(handle);
  }, [
    imageRevision,
    roi,
    vision,
    calibration.keyType,
    calibration.method,
    calibration.caliperA,
    calibration.caliperB,
    calibration.referenceMm,
    calibration.presetId,
    calibration.snapPinsToSpec,
    calibration.autoLevel,
    calibration.manualRotationDeg,
    calibration.flipOppositeFace,
    calibration.fuseOppositeSilhouette,
    calibration.pinOverridesMm,
  ]);

  // Rebuild Watertight 3D Manifold Geometry
  useEffect(() => {
    if (!keyData || keyData.outerContourMm.length < 6) {
      setMeshResult((prev) => {
        prev.geometry?.dispose();
        return { geometry: null, metrics: EMPTY_METRICS };
      });
      return;
    }

    const built = buildKeyGeometry(keyData, calibration);
    setMeshResult((prev) => {
      prev.geometry?.dispose();
      return built;
    });
  }, [
    keyData,
    calibration.keyType,
    calibration.bladeThicknessMm,
    calibration.bowThicknessMm,
    calibration.tipBevelMm,
    calibration.edgeChamferMm,
    calibration.trackDepthMm,
    calibration.wardingEnabled,
    calibration.presetId,
  ]);

  const handleFileUpload = (slot: 'faceA' | 'faceB' | 'side', file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      if (slot === 'faceA') {
        setActiveSampleId('');
        await loadPrimaryFromUrl(
          reader.result,
          file.name,
          undefined,
          { x: 0.05, y: 0.08, width: 0.9, height: 0.84 },
          undefined,
          true,
          { thresholdOffset: 0, trackSensitivityOffset: 0 },
        );
      } else {
        const { imageData } = await loadImageBufferFromUrl(reader.result);
        if (slot === 'faceB') {
          faceBImageDataRef.current = imageData;
          setFaceBName(file.name);
        } else {
          sideImageDataRef.current = imageData;
          setSideName(file.name);
        }
        setImageRevision((r) => r + 1);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearOptionalSlot = (slot: 'faceB' | 'side') => {
    if (slot === 'faceB') {
      faceBImageDataRef.current = null;
      setFaceBName('');
    } else {
      sideImageDataRef.current = null;
      setSideName('');
    }
    setImageRevision((r) => r + 1);
  };

  const handleLoadSample = (sampleId: string) => {
    const sample = SAMPLE_KEYS.find((s) => s.id === sampleId);
    if (!sample) return;
    loadSampleSpec(sample);
  };

  const handleAttachSampleMultiView = async () => {
    const sample = SAMPLE_KEYS.find((s) => s.id === activeSampleId);
    if (!sample) return;
    const urls = await generateSampleMultiViewUrls(sample);
    const [bRes, sRes] = await Promise.all([
      loadImageBufferFromUrl(urls.faceBDataUrl),
      loadImageBufferFromUrl(urls.sideDataUrl),
    ]);
    faceBImageDataRef.current = bRes.imageData;
    sideImageDataRef.current = sRes.imageData;
    setFaceBName(`${sample.id}_face_b.png`);
    setSideName(`${sample.id}_side.png`);
    setImageRevision((r) => r + 1);
  };

  const handleKeyTypeChange = (nextType: KeyType) => {
    const opt = KEY_TYPE_OPTIONS.find((k) => k.id === nextType);
    const nextPreset = opt ? opt.defaultPreset : 'custom';
    const spec = KEYWAY_PRESETS[nextPreset];
    setCalibration((prev) => ({
      ...prev,
      keyType: nextType,
      presetId: nextPreset,
      bladeThicknessMm: spec.bladeThicknessMm,
      bowThicknessMm: spec.bowThicknessMm,
      wardingEnabled: nextType === 'single_pin' || nextType === 'double_sided',
      snapPinsToSpec: nextType === 'single_pin' ? prev.snapPinsToSpec : false,
      pinOverridesMm: {},
    }));
    setVision((v) => ({
      ...v,
      detectInteriorTracks: nextType === 'laser_track',
    }));
  };

  const handlePresetChange = (presetId: KeywayPresetId) => {
    const spec = KEYWAY_PRESETS[presetId];
    setCalibration((prev) => ({
      ...prev,
      presetId,
      keyType: spec.keyType,
      bladeThicknessMm: spec.bladeThicknessMm,
      bowThicknessMm: spec.bowThicknessMm,
      wardingEnabled: spec.wardingGrooves.length > 0,
      pinOverridesMm: {},
      referenceMm:
        prev.method === 'blade_length'
          ? spec.bladeLengthMm
          : prev.method === 'blade_height'
          ? spec.bladeHeightMm
          : prev.referenceMm,
    }));
    setVision((v) => ({
      ...v,
      detectInteriorTracks: spec.keyType === 'laser_track',
    }));
  };

  const handleMethodChange = (method: CalibrationMethod) => {
    const spec = KEYWAY_PRESETS[calibration.presetId];
    let nextRef = calibration.referenceMm;
    if (method === 'blade_length') nextRef = spec.bladeLengthMm;
    else if (method === 'blade_height') nextRef = spec.bladeHeightMm;
    else if (method === 'total_length') nextRef = spec.bladeLengthMm + 25.0;
    else if (method === 'caliper') nextRef = 24.26;
    setCalibration((prev) => ({ ...prev, method, referenceMm: nextRef }));
  };

  const handleApplyMeasuredSideThickness = () => {
    if (!keyData?.fusion.sideProfileLoaded) return;
    setCalibration((prev) => ({
      ...prev,
      bladeThicknessMm: keyData.fusion.measuredBladeThicknessMm ?? prev.bladeThicknessMm,
      bowThicknessMm: keyData.fusion.measuredBowThicknessMm ?? prev.bowThicknessMm,
      tipBevelMm: keyData.fusion.measuredTipBevelMm ?? prev.tipBevelMm,
    }));
  };

  const handleExportSTL = () => {
    if (!meshResult.geometry) return;
    const base = imageName.replace(/\.[^.]+$/, '');
    downloadSTLFile(meshResult.geometry, `${base}_wardmesh.stl`, stlFormat);
  };

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const caliperDistPx = useMemo(
    () =>
      Math.hypot(
        calibration.caliperB.x - calibration.caliperA.x,
        calibration.caliperB.y - calibration.caliperA.y,
      ),
    [calibration.caliperA, calibration.caliperB],
  );

  const viewCount = 1 + (faceBName ? 1 : 0) + (sideName ? 1 : 0);

  return (
    <div className="min-h-screen h-screen flex flex-col bg-[#F6F7F9] text-slate-900 overflow-hidden">
      {/* Top Bar Contract: Strictly 3 clean zones separated by gap-8 */}
      <header className="h-14 px-6 border-b border-slate-200 bg-white flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('workbench')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          WardMesh
        </button>

        {/* Zone 2: 4 single-line navigation links */}
        <nav className="flex items-center gap-6 overflow-x-auto">
          {(
            [
              { id: 'workbench', label: 'Studio' },
              { id: 'guide', label: 'Calibration' },
              { id: 'python', label: 'CLI & Install' },
              { id: 'about', label: 'About' },
            ] as const
          ).map((nav) => {
            const active = activeTab === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
                className={`py-1.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-slate-950 border-sky-600'
                    : 'text-slate-500 border-transparent hover:text-slate-900'
                }`}
              >
                {nav.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary CTA */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={!meshResult.geometry}
            onClick={handleExportSTL}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export STL
          </button>
        </div>
      </header>

      {/* Studio Workspace (Wizard Default + Full Advanced App) */}
      {activeTab === 'workbench' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Sub-Toolbar: Guided Wizard vs Advanced Studio Switch + Layout & PWA */}
          <div className="h-11 px-6 border-b border-slate-200 bg-[#F6F7F9] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 p-0.5 bg-slate-200/75 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => setStudioMode('wizard')}
                  className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    studioMode === 'wizard'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Wand2 className="w-3.5 h-3.5 text-sky-600" />
                  Guided Wizard
                </button>
                <button
                  type="button"
                  onClick={() => setStudioMode('advanced')}
                  className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    studioMode === 'advanced'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                  Advanced Studio
                </button>
              </div>

              {studioMode === 'advanced' && (
                <div className="hidden sm:flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-md">
                  {(
                    [
                      { id: 'split', label: 'Split 2D + 3D' },
                      { id: '2d', label: '2D Metrology' },
                      { id: '3d', label: '3D Viewport' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setStageLayout(mode.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        stageLayout === mode.id
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs">
              <OfflineIndicator />
              <PWAInstallButton onOpenInstallerTab={() => setActiveTab('python')} />

              {studioMode === 'advanced' && (
                <>
                  <div className="h-3.5 w-px bg-slate-300" />
                  <button
                    type="button"
                    onClick={() => setRoi({ x: 0.05, y: 0.08, width: 0.9, height: 0.84 })}
                    className="flex items-center gap-1 text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset ROI
                  </button>
                  <div className="h-3.5 w-px bg-slate-300" />
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 whitespace-nowrap">STL</span>
                    <select
                      value={stlFormat}
                      onChange={(e) => setStlFormat(e.target.value as 'binary' | 'ascii')}
                      className="px-2 py-1 bg-white border border-slate-200 rounded text-xs font-mono text-slate-800 focus:outline-none"
                    >
                      <option value="binary">Binary (.stl)</option>
                      <option value="ascii">ASCII (.stl)</option>
                    </select>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* MODE A: GUIDED WIZARD (Default Step-by-Step Walkthrough) */}
          {studioMode === 'wizard' && (
            <KeyWizard
              step={wizardStep}
              onStepChange={setWizardStep}
              onSwitchToAdvanced={() => setStudioMode('advanced')}
              imageElement={imageElement}
              imageName={imageName}
              faceBName={faceBName}
              sideName={sideName}
              activeSampleId={activeSampleId}
              hasSampleMultiView={Boolean(activeSampleId)}
              onUploadFile={handleFileUpload}
              onClearOptionalSlot={handleClearOptionalSlot}
              onLoadSample={handleLoadSample}
              onAttachSampleMultiView={handleAttachSampleMultiView}
              onApplyMeasuredSideThickness={handleApplyMeasuredSideThickness}
              keyData={keyData}
              meshResult={meshResult}
              roi={roi}
              onRoiChange={setRoi}
              calibration={calibration}
              setCalibration={setCalibration}
              vision={vision}
              setVision={setVision}
              onKeyTypeChange={handleKeyTypeChange}
              onPresetChange={handlePresetChange}
              onMethodChange={handleMethodChange}
              canvasViewMode={canvasViewMode}
              onCanvasViewModeChange={setCanvasViewMode}
              finish={finish}
              onFinishChange={setFinish}
              stlFormat={stlFormat}
              onStlFormatChange={setStlFormat}
              onExportSTL={handleExportSTL}
            />
          )}

          {/* MODE B: FULL ADVANCED METROLOGY STUDIO */}
          {studioMode === 'advanced' && (
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {/* Left Precision Inspector Column */}
              <aside className="w-[372px] shrink-0 border-r border-slate-200 bg-white flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto cad-scroll divide-y divide-slate-200">
                  {/* Section 01: Universal Key Topology & Optional Multi-View Capture */}
                  <div className="p-4 space-y-3.5">
                    <button
                      type="button"
                      onClick={() => toggleSection('source')}
                      className="w-full flex items-center justify-between text-xs font-semibold text-slate-900 cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Camera className="w-3.5 h-3.5 text-sky-600" />
                        01. Key Capture & Multi-View ({viewCount}/3)
                      </span>
                      {openSections.source ? (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      )}
                    </button>

                    {openSections.source && (
                      <div className="space-y-3 pt-1">
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-medium text-slate-500 block">
                            Key Topology
                          </span>
                          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-md">
                            {KEY_TYPE_OPTIONS.map((opt) => {
                              const active = calibration.keyType === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => handleKeyTypeChange(opt.id)}
                                  className={`py-1.5 px-2 text-[11px] font-medium rounded transition-colors truncate cursor-pointer ${
                                    active
                                      ? 'bg-white text-slate-900 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const f = e.dataTransfer.files?.[0];
                            if (f) handleFileUpload('faceA', f);
                          }}
                          onClick={() => fileInputARef.current?.click()}
                          className="border border-dashed border-slate-300 hover:border-sky-600 bg-slate-50 rounded-md p-3 text-center cursor-pointer transition-colors"
                        >
                          <input
                            ref={fileInputARef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleFileUpload('faceA', f);
                            }}
                          />
                          <div className="flex items-center justify-center gap-2 text-xs font-medium text-slate-800">
                            <Upload className="w-3.5 h-3.5 text-sky-600" />
                            <span>Face A · Overhead Photo (Required)</span>
                          </div>
                          <p className="mt-1 text-[11px] text-slate-500 truncate font-mono">
                            {imageName}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="relative bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-md p-2.5 transition-colors">
                            <input
                              ref={fileInputBRef}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleFileUpload('faceB', f);
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => fileInputBRef.current?.click()}
                              className="w-full text-left space-y-0.5 cursor-pointer"
                            >
                              <span className="text-[11px] font-medium text-slate-800 block">
                                + Face B (Optional)
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono block truncate">
                                {faceBName || 'Opposite face'}
                              </span>
                            </button>
                            {faceBName && (
                              <button
                                type="button"
                                title="Remove Face B"
                                onClick={() => handleClearOptionalSlot('faceB')}
                                className="absolute top-1.5 right-1.5 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          <div className="relative bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-md p-2.5 transition-colors">
                            <input
                              ref={fileInputSideRef}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleFileUpload('side', f);
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => fileInputSideRef.current?.click()}
                              className="w-full text-left space-y-0.5 cursor-pointer"
                            >
                              <span className="text-[11px] font-medium text-slate-800 block">
                                + Side Edge (Optional)
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono block truncate">
                                {sideName || 'Blade thickness'}
                              </span>
                            </button>
                            {sideName && (
                              <button
                                type="button"
                                title="Remove Side Edge"
                                onClick={() => handleClearOptionalSlot('side')}
                                className="absolute top-1.5 right-1.5 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        {keyData &&
                          (keyData.fusion.faceBLoaded || keyData.fusion.sideProfileLoaded) && (
                            <div className="p-2.5 bg-sky-50 border border-sky-200 rounded-md space-y-1.5 text-[11px] font-mono">
                              <div className="flex items-center justify-between text-sky-800">
                                <span className="flex items-center gap-1.5 font-sans font-semibold">
                                  <Layers className="w-3 h-3" />
                                  Multi-View Fusion Active
                                </span>
                                <span>{viewCount} views</span>
                              </div>
                              {keyData.fusion.faceBLoaded && (
                                <div className="flex justify-between text-slate-600">
                                  <span>Face B RMS Residual</span>
                                  <span className="text-slate-900 font-medium">
                                    {keyData.fusion.faceBResidualMm?.toFixed(3)} mm
                                    {keyData.fusion.silhouetteFused ? ' · Fused' : ''}
                                  </span>
                                </div>
                              )}
                              {keyData.fusion.faceBTrackCount > 0 && (
                                <div className="flex justify-between text-slate-600">
                                  <span>Reverse Face Tracks</span>
                                  <span className="text-rose-700 font-medium">
                                    {keyData.fusion.faceBTrackCount} milled pockets
                                  </span>
                                </div>
                              )}
                              {keyData.fusion.sideProfileLoaded && (
                                <div className="space-y-1 pt-1 border-t border-sky-200">
                                  <div className="flex justify-between text-slate-600">
                                    <span>Measured Thickness</span>
                                    <span className="text-slate-900 font-medium">
                                      {keyData.fusion.measuredBladeThicknessMm?.toFixed(2)} /{' '}
                                      {keyData.fusion.measuredBowThicknessMm?.toFixed(2)} mm
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleApplyMeasuredSideThickness}
                                    className="w-full py-1 text-[11px] font-sans font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded transition-colors cursor-pointer"
                                  >
                                    Apply Side-Profile Thickness
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>Studio Calibration Examples</span>
                            {activeSampleId && (
                              <button
                                type="button"
                                onClick={handleAttachSampleMultiView}
                                className="text-sky-700 hover:text-sky-600 font-medium cursor-pointer"
                              >
                                + Load 3-View Set
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {SAMPLE_KEYS.map((s) => {
                              const active = activeSampleId === s.id;
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => handleLoadSample(s.id)}
                                  className={`flex items-center gap-2 p-1.5 text-[11px] font-medium rounded border text-left transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-sky-50 border-sky-600 text-sky-900'
                                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                                  }`}
                                >
                                  <img
                                    src={s.imageUrl}
                                    alt={s.label}
                                    referrerPolicy="no-referrer"
                                    className="w-10 h-6 rounded object-cover shrink-0 bg-[#ECECE7]"
                                  />
                                  <span className="truncate">{s.shortLabel}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Section 02: Calibration & Keyway CAD */}
                  <div className="p-4 space-y-3">
                    <button
                      type="button"
                      onClick={() => toggleSection('calibration')}
                      className="w-full flex items-center justify-between text-xs font-semibold text-slate-900 cursor-pointer"
                    >
                      <span>02. Calibration & Keyway CAD</span>
                      {openSections.calibration ? (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      )}
                    </button>

                    {openSections.calibration && (
                      <div className="space-y-3.5 pt-1 text-xs">
                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-slate-500">
                            Keyway Blank Profile
                          </span>
                          <select
                            value={calibration.presetId}
                            onChange={(e) =>
                              handlePresetChange(e.target.value as KeywayPresetId)
                            }
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-slate-900 text-xs focus:outline-none focus:border-sky-600"
                          >
                            {Object.values(KEYWAY_PRESETS).map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.name}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-slate-500">
                            Scale Calibration Method
                          </span>
                          <select
                            value={calibration.method}
                            onChange={(e) =>
                              handleMethodChange(e.target.value as CalibrationMethod)
                            }
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-slate-900 text-xs focus:outline-none focus:border-sky-600"
                          >
                            <option value="caliper">Two-Point Calipers (Coin / Ruler)</option>
                            <option value="blade_length">Measured Blade Length (mm)</option>
                            <option value="total_length">Measured Total Key Length (mm)</option>
                            <option value="blade_height">Measured Blade Height (mm)</option>
                          </select>
                        </label>

                        {calibration.method === 'caliper' && (
                          <div className="space-y-2 p-2.5 bg-slate-50 border border-slate-200 rounded">
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span>Reference Object</span>
                              <span className="font-mono text-amber-700 font-medium">
                                {caliperDistPx.toFixed(1)} px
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
                              className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded text-slate-800 text-xs"
                            >
                              {REFERENCE_OBJECT_PRESETS.map((r) => (
                                <option key={r.id} value={String(r.mm)}>
                                  {r.label}
                                </option>
                              ))}
                              <option value="custom">Custom Distance (mm)</option>
                            </select>
                          </div>
                        )}

                        <label className="flex items-center justify-between gap-3">
                          <span className="text-[11px] font-medium text-slate-600">
                            Reference Dimension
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
                              className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded font-mono text-right text-slate-900 focus:outline-none focus:border-sky-600"
                            />
                            <span className="text-[11px] font-mono text-slate-500">mm</span>
                          </div>
                        </label>

                        <div className="space-y-1.5">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-600">Blade Thickness</span>
                            <span className="font-mono text-slate-900 font-medium">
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
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-600">Bow (Head) Thickness</span>
                            <span className="font-mono text-slate-900 font-medium">
                              {calibration.bowThicknessMm.toFixed(2)} mm
                            </span>
                          </div>
                          <input
                            type="range"
                            min="1.4"
                            max="4.0"
                            step="0.05"
                            value={calibration.bowThicknessMm}
                            onChange={(e) =>
                              setCalibration((p) => ({
                                ...p,
                                bowThicknessMm: parseFloat(e.target.value),
                              }))
                            }
                            className="w-full cad-slider"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-600">Tip Insertion Bevel</span>
                            <span className="font-mono text-slate-900 font-medium">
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
                            <div className="flex justify-between text-[11px]">
                              <span className="text-rose-700 font-medium">
                                Milled Track Recess Depth
                              </span>
                              <span className="font-mono text-slate-900 font-medium">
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

                        <div className="space-y-2 pt-1">
                          {KEYWAY_PRESETS[calibration.presetId].wardingGrooves.length > 0 && (
                            <label className="flex items-center justify-between cursor-pointer">
                              <span className="text-slate-700">Keyway Warding Grooves</span>
                              <input
                                type="checkbox"
                                checked={calibration.wardingEnabled}
                                onChange={(e) =>
                                  setCalibration((p) => ({
                                    ...p,
                                    wardingEnabled: e.target.checked,
                                  }))
                                }
                                className="accent-sky-600 w-4 h-4"
                              />
                            </label>
                          )}

                          {calibration.keyType === 'single_pin' &&
                            calibration.presetId !== 'custom' && (
                              <label className="flex items-center justify-between cursor-pointer">
                                <span className="text-slate-700">Snap Pins to Factory Spec</span>
                                <input
                                  type="checkbox"
                                  checked={calibration.snapPinsToSpec}
                                  onChange={(e) =>
                                    setCalibration((p) => ({
                                      ...p,
                                      snapPinsToSpec: e.target.checked,
                                    }))
                                  }
                                  className="accent-sky-600 w-4 h-4"
                                />
                              </label>
                            )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Section 03: Vision & Edge Pipeline */}
                  <div className="p-4 space-y-3">
                    <button
                      type="button"
                      onClick={() => toggleSection('vision')}
                      className="w-full flex items-center justify-between text-xs font-semibold text-slate-900 cursor-pointer"
                    >
                      <span>03. Vision & Edge Pipeline</span>
                      {openSections.vision ? (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      )}
                    </button>

                    {openSections.vision && (
                      <div className="space-y-3.5 pt-1 text-xs">
                        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 border border-slate-200 rounded">
                          {(
                            [
                              { id: 'adaptive_silhouette', label: 'Otsu Silhouette' },
                              { id: 'canny_contour', label: 'Canny Edges' },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setVision((v) => ({ ...v, mode: m.id }))}
                              className={`py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                vision.mode === m.id
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-600">Gaussian Blur Sigma</span>
                            <span className="font-mono text-slate-900">
                              {vision.blurSigma.toFixed(1)} px
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0.3"
                            max="3.0"
                            step="0.1"
                            value={vision.blurSigma}
                            onChange={(e) =>
                              setVision((v) => ({ ...v, blurSigma: parseFloat(e.target.value) }))
                            }
                            className="w-full cad-slider"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center text-[11px]">
                            <span className="text-slate-600">
                              {vision.autoThreshold ? 'Otsu Threshold Bias' : 'Manual Threshold'}
                            </span>
                            <div className="flex items-center gap-2">
                              <label className="flex items-center gap-1 text-slate-600 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={vision.autoThreshold}
                                  onChange={(e) =>
                                    setVision((v) => ({ ...v, autoThreshold: e.target.checked }))
                                  }
                                  className="accent-sky-600"
                                />
                                Auto
                              </label>
                              <span className="font-mono text-slate-900">
                                {vision.autoThreshold
                                  ? `${vision.thresholdOffset >= 0 ? '+' : ''}${vision.thresholdOffset}`
                                  : vision.manualThreshold}
                              </span>
                            </div>
                          </div>
                          {vision.autoThreshold ? (
                            <input
                              type="range"
                              min="-50"
                              max="50"
                              step="1"
                              value={vision.thresholdOffset}
                              onChange={(e) =>
                                setVision((v) => ({
                                  ...v,
                                  thresholdOffset: parseInt(e.target.value, 10),
                                }))
                              }
                              className="w-full cad-slider"
                            />
                          ) : (
                            <input
                              type="range"
                              min="15"
                              max="240"
                              step="1"
                              value={vision.manualThreshold}
                              onChange={(e) =>
                                setVision((v) => ({
                                  ...v,
                                  manualThreshold: parseInt(e.target.value, 10),
                                }))
                              }
                              className="w-full cad-slider"
                            />
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-600">Contour Simplification</span>
                            <span className="font-mono text-slate-900">
                              {vision.simplifyToleranceMm.toFixed(2)} mm
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0.02"
                            max="0.35"
                            step="0.01"
                            value={vision.simplifyToleranceMm}
                            onChange={(e) =>
                              setVision((v) => ({
                                ...v,
                                simplifyToleranceMm: parseFloat(e.target.value),
                              }))
                            }
                            className="w-full cad-slider"
                          />
                        </div>

                        <div className="space-y-2">
                          <label className="flex items-center justify-between cursor-pointer">
                            <span className="text-slate-700">Detect Interior Laser Tracks</span>
                            <input
                              type="checkbox"
                              checked={vision.detectInteriorTracks}
                              onChange={(e) =>
                                setVision((v) => ({
                                  ...v,
                                  detectInteriorTracks: e.target.checked,
                                }))
                              }
                              className="accent-sky-600 w-4 h-4"
                            />
                          </label>
                          <label className="flex items-center justify-between cursor-pointer">
                            <span className="text-slate-700">Invert Key Polarity</span>
                            <input
                              type="checkbox"
                              checked={vision.invertForeground}
                              onChange={(e) =>
                                setVision((v) => ({ ...v, invertForeground: e.target.checked }))
                              }
                              className="accent-sky-600 w-4 h-4"
                            />
                          </label>
                          <label className="flex items-center justify-between cursor-pointer">
                            <span className="text-slate-700">Auto-Level Spine / Centerline</span>
                            <input
                              type="checkbox"
                              checked={calibration.autoLevel}
                              onChange={(e) =>
                                setCalibration((p) => ({ ...p, autoLevel: e.target.checked }))
                              }
                              className="accent-sky-600 w-4 h-4"
                            />
                          </label>
                          <label className="flex items-center justify-between cursor-pointer">
                            <span className="text-slate-700">Fuse Opposite Face Silhouette</span>
                            <input
                              type="checkbox"
                              checked={calibration.fuseOppositeSilhouette}
                              onChange={(e) =>
                                setCalibration((p) => ({
                                  ...p,
                                  fuseOppositeSilhouette: e.target.checked,
                                }))
                              }
                              className="accent-sky-600 w-4 h-4"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Section 04: Metrology Profile & Bitting */}
                  <div className="p-4 space-y-3">
                    <button
                      type="button"
                      onClick={() => toggleSection('bitting')}
                      className="w-full flex items-center justify-between text-xs font-semibold text-slate-900 cursor-pointer"
                    >
                      <span>04. Profile & Bitting Metrology</span>
                      {openSections.bitting ? (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      )}
                    </button>

                    {openSections.bitting && (
                      <div className="space-y-3 pt-1">
                        <div className="grid grid-cols-3 gap-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded p-2.5 tabular-nums">
                          <div>
                            <div className="text-[10px] font-sans text-slate-500">Blade L</div>
                            <div className="text-slate-900 font-semibold">
                              {keyData ? `${keyData.bladeLengthMm.toFixed(1)}mm` : '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-sans text-slate-500">Blade H</div>
                            <div className="text-slate-900 font-semibold">
                              {keyData ? `${keyData.bladeHeightMm.toFixed(1)}mm` : '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-sans text-slate-500">Signature</div>
                            <div className="text-sky-700 font-semibold truncate">
                              {keyData ? keyData.bittingCode : '—'}
                            </div>
                          </div>
                        </div>

                        <BladeProfileGraph keyData={keyData} />

                        {keyData && keyData.pins.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span>Pin Root Height (from spine)</span>
                              {Object.keys(calibration.pinOverridesMm).length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCalibration((p) => ({ ...p, pinOverridesMm: {} }))
                                  }
                                  className="text-sky-700 hover:text-sky-600 cursor-pointer"
                                >
                                  Reset Pins
                                </button>
                              )}
                            </div>
                            <div className="border border-slate-200 rounded bg-slate-50 divide-y divide-slate-200">
                              {keyData.pins.map((pin) => (
                                <div
                                  key={pin.pinIndex}
                                  className="flex items-center justify-between px-2.5 py-1.5 text-xs font-mono"
                                >
                                  <span className="text-slate-600">
                                    P{pin.pinIndex}{' '}
                                    {pin.nearestCode !== null && (
                                      <span className="text-sky-700 font-semibold">
                                        #{pin.nearestCode}
                                      </span>
                                    )}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCalibration((p) => ({
                                          ...p,
                                          pinOverridesMm: {
                                            ...p.pinOverridesMm,
                                            [pin.pinIndex]: Number(
                                              Math.max(3.0, pin.remainingHeightMm - 0.05).toFixed(2),
                                            ),
                                          },
                                        }))
                                      }
                                      className="px-1.5 py-0.5 bg-white border border-slate-200 hover:bg-slate-100 rounded text-slate-700 cursor-pointer"
                                    >
                                      −
                                    </button>
                                    <span
                                      className={`w-16 text-center ${
                                        pin.isOverridden
                                          ? 'text-amber-700 font-semibold'
                                          : 'text-slate-900'
                                      }`}
                                    >
                                      {pin.remainingHeightMm.toFixed(2)}mm
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCalibration((p) => ({
                                          ...p,
                                          pinOverridesMm: {
                                            ...p.pinOverridesMm,
                                            [pin.pinIndex]: Number(
                                              Math.min(9.5, pin.remainingHeightMm + 0.05).toFixed(2),
                                            ),
                                          },
                                        }))
                                      }
                                      className="px-1.5 py-0.5 bg-white border border-slate-200 hover:bg-slate-100 rounded text-slate-700 cursor-pointer"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </aside>

              {/* Viewport Split Area */}
              <main className="flex-1 flex flex-col min-w-0 min-h-0">
                <div className="flex-1 flex min-h-0 overflow-hidden divide-x divide-[#1E2738]">
                  {(stageLayout === 'split' || stageLayout === '2d') && (
                    <div className="flex-1 min-w-0 min-h-0 flex">
                      <MetrologyCanvas2D
                        imageElement={imageElement}
                        keyData={keyData}
                        roi={roi}
                        onRoiChange={setRoi}
                        caliperA={calibration.caliperA}
                        caliperB={calibration.caliperB}
                        onCalipersChange={(a, b) =>
                          setCalibration((p) => ({ ...p, caliperA: a, caliperB: b }))
                        }
                        calibrationMethod={calibration.method}
                        viewMode={canvasViewMode}
                        onViewModeChange={setCanvasViewMode}
                      />
                    </div>
                  )}

                  {(stageLayout === 'split' || stageLayout === '3d') && (
                    <div className="flex-1 min-w-0 min-h-0 flex">
                      <KeyViewport3D
                        geometry={meshResult.geometry}
                        metrics={meshResult.metrics}
                        finish={finish}
                        onFinishChange={setFinish}
                      />
                    </div>
                  )}
                </div>
              </main>
            </div>
          )}
        </div>
      )}

      {activeTab === 'guide' && <CalibrationGuideView />}
      {activeTab === 'python' && <PythonScriptView />}
      {activeTab === 'about' && <AboutView />}
    </div>
  );
}
