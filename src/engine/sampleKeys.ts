import { KEYWAY_PRESETS } from './keywayPresets';
import { KeyType, KeywayPresetId, MaterialFinish, Point2D, ROI } from './types';

export interface SampleKeySpec {
  id: string;
  label: string;
  shortLabel: string;
  keyType: KeyType;
  typeTitle: string;
  typeSubtitle: string;
  presetId: KeywayPresetId;
  finish: MaterialFinish;
  imageUrl: string;
  referenceCoinMm: number;
  caliperA: Point2D;
  caliperB: Point2D;
  roi: ROI;
  visionOverrides: {
    thresholdOffset: number;
    detectInteriorTracks: boolean;
    trackSensitivityOffset: number;
  };
}

export const SAMPLE_KEYS: SampleKeySpec[] = [
  {
    id: 'sc1_brass',
    label: 'Schlage SC1 · Brass House Key',
    shortLabel: 'Pin Tumbler',
    keyType: 'single_pin',
    typeTitle: 'House / Padlock',
    typeSubtitle: 'Teeth on one edge',
    presetId: 'schlage_sc1',
    finish: 'brass',
    imageUrl: '/src/assets/images/key_sample_pin_tumbler_1796286868115.jpg',
    referenceCoinMm: 24.26,
    caliperA: { x: 47, y: 184 },
    caliperB: { x: 337, y: 184 },
    roi: { x: 0.37, y: 0.28, width: 0.50, height: 0.45 },
    visionOverrides: {
      thresholdOffset: -15,
      detectInteriorTracks: false,
      trackSensitivityOffset: 0,
    },
  },
  {
    id: 'auto_double',
    label: 'Double-Sided · Auto Wafer Key',
    shortLabel: 'Double-Sided',
    keyType: 'double_sided',
    typeTitle: 'Double-Sided',
    typeSubtitle: 'Teeth on both edges',
    presetId: 'auto_double_wafer',
    finish: 'nickel',
    imageUrl: '/src/assets/images/key_sample_double_sided_1796286868741.jpg',
    referenceCoinMm: 24.26,
    caliperA: { x: 28, y: 173 },
    caliperB: { x: 332, y: 173 },
    roi: { x: 0.34, y: 0.26, width: 0.59, height: 0.49 },
    visionOverrides: {
      thresholdOffset: -28,
      detectInteriorTracks: false,
      trackSensitivityOffset: 0,
    },
  },
  {
    id: 'laser_track',
    label: 'Laser Sidewinder · Milled Track',
    shortLabel: 'Laser Track',
    keyType: 'laser_track',
    typeTitle: 'Laser / Auto Track',
    typeSubtitle: 'Carved center groove',
    presetId: 'laser_sidewinder',
    finish: 'nickel',
    imageUrl: '/src/assets/images/key_sample_laser_track_1796286869721.jpg',
    referenceCoinMm: 24.26,
    caliperA: { x: 74, y: 186 },
    caliperB: { x: 362, y: 186 },
    roi: { x: 0.31, y: 0.28, width: 0.64, height: 0.47 },
    visionOverrides: {
      thresholdOffset: -48,
      detectInteriorTracks: true,
      trackSensitivityOffset: -12,
    },
  },
  {
    id: 'skeleton_warded',
    label: 'Brass Skeleton · Warded Bit Key',
    shortLabel: 'Skeleton / Custom',
    keyType: 'universal_freeform',
    typeTitle: 'Skeleton / Other',
    typeSubtitle: 'Any custom outline',
    presetId: 'custom',
    finish: 'brass',
    imageUrl: '/src/assets/images/key_sample_skeleton_warded_1796286870588.jpg',
    referenceCoinMm: 24.26,
    caliperA: { x: 56, y: 169 },
    caliperB: { x: 324, y: 169 },
    roi: { x: 0.29, y: 0.30, width: 0.59, height: 0.42 },
    visionOverrides: {
      thresholdOffset: -18,
      detectInteriorTracks: false,
      trackSensitivityOffset: 0,
    },
  },
];

/**
 * Generates paired Face B (mirrored reverse face from the real studio photo)
 * and calibrated Side Edge Profile data URLs for optional 3-view sample inspection.
 */
export async function generateSampleMultiViewUrls(spec: SampleKeySpec): Promise<{
  faceBDataUrl: string;
  sideDataUrl: string;
}> {
  const faceBDataUrl = await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(spec.imageUrl);
        return;
      }
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(spec.imageUrl);
    img.src = spec.imageUrl;
  });

  const sw = 1000;
  const sh = 360;
  const sPxPerMm = 14.5;
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d')!;

  const bgGrad = ctx.createLinearGradient(0, 0, sw, sh);
  bgGrad.addColorStop(0, '#f3f2ee');
  bgGrad.addColorStop(1, '#e8e6e0');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, sw, sh);

  const keyway = KEYWAY_PRESETS[spec.presetId];
  const bowLen = 24.5;
  const bladeL = keyway.bladeLengthMm;
  const totalL = bowLen + bladeL;
  const startX = (sw - totalL * sPxPerMm) * 0.5;
  const midY = sh * 0.5;

  const bowH = keyway.bowThicknessMm * sPxPerMm;
  const bladeH = keyway.bladeThicknessMm * sPxPerMm;
  const shoulderX = startX + bowLen * sPxPerMm;
  const tipX = shoulderX + bladeL * sPxPerMm;
  const bevelPx = 1.8 * sPxPerMm;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 6;
  const metalGrad = ctx.createLinearGradient(0, midY - bowH * 0.6, 0, midY + bowH * 0.6);
  if (spec.finish === 'brass') {
    metalGrad.addColorStop(0, '#a68232');
    metalGrad.addColorStop(0.5, '#d6b25b');
    metalGrad.addColorStop(1, '#755618');
  } else {
    metalGrad.addColorStop(0, '#788496');
    metalGrad.addColorStop(0.5, '#cbd5e1');
    metalGrad.addColorStop(1, '#475569');
  }
  ctx.fillStyle = metalGrad;
  ctx.beginPath();
  ctx.moveTo(startX, midY - bowH * 0.5);
  ctx.lineTo(shoulderX - 18, midY - bowH * 0.5);
  ctx.lineTo(shoulderX, midY - bladeH * 0.5);
  ctx.lineTo(tipX - bevelPx, midY - bladeH * 0.5);
  ctx.lineTo(tipX, midY - bladeH * 0.22);
  ctx.lineTo(tipX, midY + bladeH * 0.22);
  ctx.lineTo(tipX - bevelPx, midY + bladeH * 0.5);
  ctx.lineTo(shoulderX, midY + bladeH * 0.5);
  ctx.lineTo(shoulderX - 18, midY + bowH * 0.5);
  ctx.lineTo(startX, midY + bowH * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  return {
    faceBDataUrl,
    sideDataUrl: canvas.toDataURL('image/png'),
  };
}
