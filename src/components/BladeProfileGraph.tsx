import React from 'react';
import { sampleYEnvelopeAtX } from '../engine/keyAnalyzer';
import { ExtractedKeyData } from '../engine/types';

interface BladeProfileGraphProps {
  keyData: ExtractedKeyData | null;
}

export const BladeProfileGraph: React.FC<BladeProfileGraphProps> = ({ keyData }) => {
  if (!keyData || keyData.outerContourMm.length < 6 || keyData.bladeLengthMm < 2) {
    return (
      <div className="h-24 flex items-center justify-center bg-slate-50 border border-slate-200 rounded-md text-[11px] font-mono text-slate-400">
        Awaiting blade silhouette
      </div>
    );
  }

  const w = 320;
  const h = 100;
  const padL = 26;
  const padR = 10;
  const padT = 12;
  const padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxX = Math.max(12, keyData.tipXMm);
  const maxY = Math.max(9.5, keyData.bladeHeightMm + 1.2);

  const sx = (xMm: number) => padL + (xMm / maxX) * plotW;
  const sy = (yMm: number) => padT + plotH - (yMm / maxY) * plotH;

  const topPts: string[] = [];
  const botPts: string[] = [];
  const samples = 56;
  for (let i = 0; i <= samples; i++) {
    const xMm = (maxX * i) / samples;
    const env = sampleYEnvelopeAtX(keyData.outerContourMm, xMm);
    if (env) {
      topPts.push(`${sx(xMm).toFixed(1)},${sy(env.maxY).toFixed(1)}`);
      botPts.push(`${sx(xMm).toFixed(1)},${sy(env.minY).toFixed(1)}`);
    }
  }

  const areaPoints = [...topPts, ...botPts.reverse()].join(' ');

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-md p-2.5">
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mb-1">
        <span>Blade Cross-Section Y(x)</span>
        <span>0 .. {maxX.toFixed(1)} mm</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[94px] block">
        {[0, keyData.bladeHeightMm * 0.5, keyData.bladeHeightMm].map((yVal, idx) => (
          <g key={idx}>
            <line
              x1={padL}
              y1={sy(yVal)}
              x2={w - padR}
              y2={sy(yVal)}
              stroke="#E2E8F0"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text
              x={padL - 4}
              y={sy(yVal) + 3}
              textAnchor="end"
              fill="#64748B"
              fontSize="8"
              fontFamily="JetBrains Mono, monospace"
            >
              {yVal.toFixed(0)}
            </text>
          </g>
        ))}

        {areaPoints && (
          <polygon
            points={areaPoints}
            fill="rgba(2, 132, 199, 0.14)"
            stroke="#0284C7"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        )}

        {keyData.pins.map((pin) => {
          const px = sx(pin.xMm);
          const pyCut = sy(keyData.bladeHeightMm - pin.remainingHeightMm);
          return (
            <g key={pin.pinIndex}>
              <line
                x1={px}
                y1={padT}
                x2={px}
                y2={h - padB}
                stroke="rgba(217, 119, 6, 0.35)"
                strokeDasharray="2 2"
                strokeWidth="1"
              />
              <circle cx={px} cy={pyCut} r="2.6" fill="#D97706" />
            </g>
          );
        })}

        {keyData.trackContoursMm.map((tr, idx) => (
          <polygon
            key={idx}
            points={tr
              .filter((p) => p.x >= 0 && p.x <= maxX)
              .map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`)
              .join(' ')}
            fill="rgba(225, 29, 72, 0.2)"
            stroke="#E11D48"
            strokeWidth="1"
          />
        ))}
      </svg>
    </div>
  );
};
