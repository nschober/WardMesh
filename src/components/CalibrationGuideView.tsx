import React from 'react';

export const CalibrationGuideView: React.FC = () => {
  return (
    <div className="flex-1 overflow-y-auto cad-scroll bg-[#F6F7F9]">
      <div className="max-w-4xl mx-auto px-8 py-12 space-y-12">
        <header className="space-y-3 border-b border-slate-200 pb-8">
          <p className="text-xs font-mono text-sky-700">Optical Metrology & Printing Guide</p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Achieving Sub-0.05 mm Reconstruction Accuracy
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
            Pin-tumbler locks operate on step increments as fine as 0.38 mm (0.015 in). Follow
            these optical capture and slicer calibration practices so your 3D-printed key enters
            smoothly and lifts pins to exact shear-line height.
          </p>
        </header>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-2.5 bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900">
              01. Overhead Photography & Parallax Control
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Shoot directly perpendicular (90°) above the key from 35–45 cm away using your
              camera’s 2x telephoto lens rather than an ultra-wide lens. Greater distance minimizes
              perspective foreshortening on the vertical thickness of the blade.
            </p>
          </div>

          <div className="space-y-2.5 bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900">
              02. High-Contrast Diffused Backdrop
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Place the key flat on matte white printer paper or a dark matte cutting mat under
              diffused overhead room lighting. Avoid direct flash, which casts sharp double shadows
              along the bitting valleys and introduces glare spikes on brass shoulders.
            </p>
          </div>

          <div className="space-y-2.5 bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900">
              03. Reference Coin / Caliper Calibration
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Place a US Quarter (24.26 mm), Euro 1€ coin (23.25 mm), or millimeter ruler at the
              same plane height next to the key, then drag the A/B calipers across its widest
              diameter using the 4× loupe. Alternatively, measure the physical blade length with
              digital calipers and switch Calibration Method to Blade Length.
            </p>
          </div>

          <div className="space-y-2.5 bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900">
              04. Optional Multi-View Fusion
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Add an optional Reverse Face B photo to cancel unilateral shadow bias and mill
              back-side laser tracks, or attach a Side Edge Profile photo so WardMesh measures your
              blade thickness, bow step, and tip taper in millimeters automatically.
            </p>
          </div>
        </section>

        <section className="space-y-5">
          <h2 className="text-lg font-semibold text-slate-900">Recommended 3D Slicer Settings</h2>
          <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-mono text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Parameter</th>
                  <th className="py-3 px-4 font-medium">FDM (PLA+ / PETG / PA-CF)</th>
                  <th className="py-3 px-4 font-medium">MSLA Resin (Tough / ABS-Like)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700 font-mono text-xs">
                <tr>
                  <td className="py-3 px-4 text-slate-900 font-sans font-medium">Layer Height</td>
                  <td className="py-3 px-4">0.08 – 0.12 mm</td>
                  <td className="py-3 px-4">0.03 – 0.05 mm</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 text-slate-900 font-sans font-medium">
                    Infill & Perimeters
                  </td>
                  <td className="py-3 px-4">100% infill · 6 walls</td>
                  <td className="py-3 px-4">100% solid cured</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 text-slate-900 font-sans font-medium">Bed Orientation</td>
                  <td className="py-3 px-4">Flat on XY bed (Z = 0)</td>
                  <td className="py-3 px-4">Flat or 15° tilted w/ supports</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 text-slate-900 font-sans font-medium">
                    Nozzle / XY Compensation
                  </td>
                  <td className="py-3 px-4">0.25 or 0.4 mm · Arachne walls</td>
                  <td className="py-3 px-4">-0.03 mm elephant foot comp.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Safety note: 3D-printed polymer keys have lower shear strength than solid brass or
            nickel-silver blanks. Use for fit verification, emergency backup, or only on keys you own
            and are authorized to duplicate.
          </p>
        </section>
      </div>
    </div>
  );
};
