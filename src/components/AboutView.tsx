import React from 'react';

export const AboutView: React.FC = () => {
  return (
    <div className="flex-1 overflow-y-auto cad-scroll bg-[#F6F7F9]">
      <div className="max-w-3xl mx-auto px-8 py-14 space-y-10">
        <header className="space-y-4 border-b border-slate-200 pb-8">
          <p className="text-xs font-mono text-sky-700">About WardMesh</p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Universal Optical Key Metrology & Watertight STL Studio
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            WardMesh converts 1 to 3 photographs of physical keys—single-pin house keys,
            double-sided wafer automotive keys, sidewinder laser-cut tracks, skeleton, dimple, or
            custom blanks—into calibrated, watertight, print-ready 3D STL files completely offline
            on your machine. No images, contours, or bitting codes ever leave your browser or
            local Python environment.
          </p>
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-6 border border-slate-200 bg-white rounded-xl p-6">
          <div className="space-y-1">
            <p className="text-xs font-mono text-slate-500">Concept & Product Design</p>
            <p className="text-lg font-semibold text-slate-900">Designed by IFixBrokeStuff</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-mono text-slate-500">Engineering & Implementation</p>
            <p className="text-lg font-semibold text-sky-700">Coded by Gemini</p>
          </div>
        </section>

        <section className="space-y-4 bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900">
            100% Local Processing & Multi-View Architecture
          </h2>
          <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
            <p>
              All computer vision stages—Rec.709 grayscale conversion, separable Gaussian
              smoothing, 4-stage Sobel/Canny hysteresis edge detection, Otsu + background chroma
              segmentation, connected component isolation, interior pocket tracing, and sub-pixel
              Marching Squares—execute directly in local memory via HTML5 Canvas typed arrays or the
              companion OpenCV Python CLI.
            </p>
            <p>
              Optional multi-view fusion lets you attach a Reverse Face B photo (averaging
              silhouettes to eliminate unilateral camera shadow and milling back-side tracks) plus a
              Side Edge Profile photo to directly measure blade thickness, bow step, and tip
              insertion bevel in millimeters—without ever making a second or third photo mandatory.
            </p>
            <p>
              Geometry generation builds a single unified 2-manifold triangle mesh verified by
              half-edge twin matching (zero open edges, zero non-manifold edges), complete with
              longitudinal keyway warding channels or recessed laser tracks and flat Z=0 print-bed
              grounding.
            </p>
          </div>
        </section>

        <section className="border-t border-slate-200 pt-8 flex flex-wrap items-center justify-between gap-4 text-xs font-mono text-slate-500">
          <span>WardMesh · MIT License</span>
          <span>Installable Standalone PWA · Windows / macOS / Linux CLI</span>
        </section>
      </div>
    </div>
  );
};
