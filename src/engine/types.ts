export interface Point2D {
  x: number;
  y: number;
}

export type KeyType =
  | 'single_pin'
  | 'double_sided'
  | 'laser_track'
  | 'universal_freeform';

export type KeywayPresetId =
  | 'custom'
  | 'schlage_sc1'
  | 'kwikset_kw1'
  | 'yale_y1'
  | 'master_m1'
  | 'auto_double_wafer'
  | 'laser_sidewinder';

export interface WardingGroove {
  side: 'left' | 'right'; // left = +Z (top in print bed), right = -Z (bottom in print bed)
  /** Distance from spine edge downward in mm (or offset from centerline for double_sided) */
  yFromSpineStartMm: number;
  yFromSpineEndMm: number;
  /** Depth inward from outer blade face in mm */
  depthMm: number;
  /** Optional angled profile taper on top/bottom groove walls in mm */
  bevelMm: number;
}

export interface KeywaySpec {
  id: KeywayPresetId;
  keyType: KeyType;
  name: string;
  shortName: string;
  description: string;
  bladeHeightMm: number;
  bladeLengthMm: number;
  bladeThicknessMm: number;
  bowThicknessMm: number;
  pinCount: number;
  shoulderToFirstPinMm: number;
  pinSpacingMm: number;
  cutAngleDeg: number;
  flatWidthMm: number;
  /** Remaining blade height from spine to cut root in mm, ordered shallowest (0/1) to deepest */
  depthsMm: number[];
  firstCodeNumber: number;
  wardingGrooves: WardingGroove[];
}

export type VisionMode = 'adaptive_silhouette' | 'canny_contour';

export interface VisionParams {
  mode: VisionMode;
  blurSigma: number;
  autoThreshold: boolean;
  thresholdOffset: number; // -60..+60 adjustment on top of Otsu
  manualThreshold: number; // 0..255 when autoThreshold is false
  invertForeground: boolean;
  cannyLow: number;
  cannyHigh: number;
  morphCloseRadius: number;
  morphOpenRadius: number;
  simplifyToleranceMm: number;
  /** Extract interior milled laser-track / dimple pockets inside the blade */
  detectInteriorTracks: boolean;
  trackSensitivityOffset: number;
}

export type CalibrationMethod =
  | 'caliper'
  | 'blade_length'
  | 'total_length'
  | 'blade_height';

export interface ROI {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
}

export interface CalibrationParams {
  keyType: KeyType;
  method: CalibrationMethod;
  /** Two caliper endpoints in full-image pixel coordinates */
  caliperA: Point2D;
  caliperB: Point2D;
  /** Known physical distance in mm for active calibration method */
  referenceMm: number;
  presetId: KeywayPresetId;
  bladeThicknessMm: number;
  bowThicknessMm: number;
  tipBevelMm: number;
  edgeChamferMm: number;
  trackDepthMm: number;
  wardingEnabled: boolean;
  snapPinsToSpec: boolean;
  autoLevel: boolean;
  manualRotationDeg: number;
  flipOppositeFace: boolean;
  fuseOppositeSilhouette: boolean;
  /** Optional per-pin manual cut height overrides (remaining blade height in mm from spine) */
  pinOverridesMm: Record<number, number>;
}

export interface PinMeasurement {
  pinIndex: number; // 1-based
  xMm: number; // distance from shoulder
  remainingHeightMm: number;
  cutDepthMm: number;
  nearestCode: number | null;
  codeErrorMm: number | null;
  isOverridden: boolean;
}

export interface MultiViewFusionInfo {
  faceBLoaded: boolean;
  faceBResidualMm: number | null;
  faceBTrackCount: number;
  silhouetteFused: boolean;
  sideProfileLoaded: boolean;
  measuredBladeThicknessMm: number | null;
  measuredBowThicknessMm: number | null;
  measuredTipBevelMm: number | null;
}

export interface ExtractedKeyData {
  imageWidth: number;
  imageHeight: number;
  roiPx: { x: number; y: number; width: number; height: number };
  mmPerPixel: number;
  /** Outer key contour in mm: shoulder at X=0, spine at Y=bladeHeightMm, blade extends +X */
  outerContourMm: Point2D[];
  /** Interior keyring hole polygons in mm */
  holeContoursMm: Point2D[][];
  /** Interior milled laser-cut track / pocket polygons on Face A (+Z) in mm */
  trackContoursMm: Point2D[][];
  /** Interior milled laser-cut track / pocket polygons on Face B (-Z) in mm */
  faceBTrackContoursMm: Point2D[][];
  /** Outer contour mapped back into full-image pixel coordinates for 2D overlay */
  outerContourImgPx: Point2D[];
  holeContoursImgPx: Point2D[][];
  trackContoursImgPx: Point2D[][];
  /** Shoulder stop & spine visualization lines in full-image pixel coords */
  shoulderLineImgPx: [Point2D, Point2D];
  spineLineImgPx: [Point2D, Point2D];
  detectedAngleDeg: number;
  appliedThreshold: number;
  shoulderXMm: number;
  tipXMm: number;
  bladeLengthMm: number;
  bladeHeightMm: number;
  totalLengthMm: number;
  totalHeightMm: number;
  pins: PinMeasurement[];
  bittingCode: string;
  fusion: MultiViewFusionInfo;
  /** Grayscale + Canny + Mask ImageData sized to ROI for debug/inspection views */
  cannyPreviewDataUrl: string;
  maskPreviewDataUrl: string;
  processingTimeMs: number;
  warning?: string;
}

export interface MeshMetrics {
  triangleCount: number;
  vertexCount: number;
  dimensionsMm: { x: number; y: number; z: number };
  volumeCm3: number;
  surfaceAreaMm2: number;
  openEdges: number;
  nonManifoldEdges: number;
  isWatertight: boolean;
  estimatedFilamentGrams: number;
  estimatedPrintMinutes: number;
}

export type MaterialFinish = 'brass' | 'nickel' | 'pla_matte' | 'petg_cyan';
export type CameraPreset = 'iso' | 'top' | 'profile' | 'cross_section';
export type CanvasViewMode = 'overlay' | 'canny' | 'mask';
