import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { CameraPreset, MaterialFinish, MeshMetrics } from '../engine/types';

interface KeyViewport3DProps {
  geometry: THREE.BufferGeometry | null;
  metrics: MeshMetrics;
  finish: MaterialFinish;
  onFinishChange: (f: MaterialFinish) => void;
}

const FINISH_CONFIGS: Record<
  MaterialFinish,
  {
    label: string;
    swatch: string;
    color: number;
    metalness: number;
    roughness: number;
    clearcoat: number;
  }
> = {
  brass: {
    label: 'Brushed Brass',
    swatch: '#D4A843',
    color: 0xd4a843,
    metalness: 0.92,
    roughness: 0.24,
    clearcoat: 0.05,
  },
  nickel: {
    label: 'Nickel Silver',
    swatch: '#CBD5E1',
    color: 0xcbd5e1,
    metalness: 0.94,
    roughness: 0.2,
    clearcoat: 0.08,
  },
  pla_matte: {
    label: 'Matte PLA',
    swatch: '#E2E8F0',
    color: 0xe2e8f0,
    metalness: 0.05,
    roughness: 0.68,
    clearcoat: 0.0,
  },
  petg_cyan: {
    label: 'PETG Cyan',
    swatch: '#06B6D4',
    color: 0x06b6d4,
    metalness: 0.12,
    roughness: 0.28,
    clearcoat: 0.45,
  },
};

function createPrintBedTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0D121B';
  ctx.fillRect(0, 0, size, size);

  // 100mm x 100mm build plate texture -> 10 major divisions of 10mm
  const majorStep = size / 10;
  const minorStep = majorStep / 5;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 50; i++) {
    const p = i * minorStep;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 10; i++) {
    const p = i * majorStep;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle corner ruler labels
  ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText('10 mm / div', 20, size - 20);
  ctx.fillText('XY PRINT BED (Z = 0)', size - 230, size - 20);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.05,
    size * 0.5,
    size * 0.5,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.20)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const KeyViewport3D: React.FC<KeyViewport3DProps> = ({
  geometry,
  metrics,
  finish,
  onFinishChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [showBed, setShowBed] = useState(true);
  const [contextLost, setContextLost] = useState(false);

  // Refs to interact cleanly with long-lived Three.js scene
  const keyMeshRef = useRef<THREE.Mesh | null>(null);
  const wireMeshRef = useRef<THREE.LineSegments | null>(null);
  const bedMeshRef = useRef<THREE.Mesh | null>(null);
  const materialRef = useRef<THREE.MeshPhysicalMaterial | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const cameraGoalRef = useRef<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    active: boolean;
  }>({
    pos: new THREE.Vector3(38, 42, 54),
    target: new THREE.Vector3(0, 1, 0),
    active: false,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090c12);
    scene.fog = new THREE.FogExp2(0x090c12, 0.0032);

    const width = Math.max(100, container.clientWidth);
    const height = Math.max(100, container.clientHeight);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.2, 600);
    camera.position.set(36, 44, 52);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Studio IBL Environment Map
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Three-point Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.75);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.85);
    keyLight.position.set(45, 70, 38);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -45;
    keyLight.shadow.camera.right = 45;
    keyLight.shadow.camera.top = 45;
    keyLight.shadow.camera.bottom = -45;
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 160;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x67e8f9, 0.85);
    rimLight.position.set(-40, 28, -45);
    scene.add(rimLight);

    // 100mm x 100mm Print Bed Plate + Contact Shadow
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const bedTex = createPrintBedTexture(maxAniso);
    const bedGeo = new THREE.PlaneGeometry(110, 110);
    bedGeo.rotateX(-Math.PI / 2);
    const bedMat = new THREE.MeshStandardMaterial({
      map: bedTex,
      roughness: 0.88,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const bedMesh = new THREE.Mesh(bedGeo, bedMat);
    bedMesh.position.y = -0.04;
    bedMesh.receiveShadow = true;
    scene.add(bedMesh);
    bedMeshRef.current = bedMesh;

    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(76, 36);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.6,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.position.y = -0.02;
    scene.add(shadowPlane);

    // Key Mesh Group (rotates CAD Z-up onto Three.js Y-up print bed)
    const keyGroup = new THREE.Group();
    keyGroup.rotation.x = -Math.PI / 2;
    scene.add(keyGroup);

    const fCfg = FINISH_CONFIGS[finish];
    const keyMat = new THREE.MeshPhysicalMaterial({
      color: fCfg.color,
      metalness: fCfg.metalness,
      roughness: fCfg.roughness,
      clearcoat: fCfg.clearcoat,
      envMapIntensity: 1.15,
    });
    materialRef.current = keyMat;

    const keyMesh = new THREE.Mesh(new THREE.BufferGeometry(), keyMat);
    keyMesh.castShadow = !isSoftwareGl;
    keyMesh.receiveShadow = true;
    keyGroup.add(keyMesh);
    keyMeshRef.current = keyMesh;

    const wireMat = new THREE.LineBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.45,
    });
    const wireSegments = new THREE.LineSegments(new THREE.BufferGeometry(), wireMat);
    wireSegments.visible = wireframe;
    keyGroup.add(wireSegments);
    wireMeshRef.current = wireSegments;

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 12;
    controls.maxDistance = 200;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 1, 0);

    controls.addEventListener('start', () => {
      cameraGoalRef.current.active = false;
    });

    // Coalesced On-Demand Renderer with Software WebGL pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTickMs = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const delta = Math.min(0.1, Math.max(0.001, (now - lastTickMs) / 1000));
        lastTickMs = now;

        let keepGoing = false;
        if (cameraGoalRef.current.active) {
          const g = cameraGoalRef.current;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, g.pos.x, 8, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, g.pos.y, 8, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, g.pos.z, 8, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, g.target.x, 8, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, g.target.y, 8, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, g.target.z, 8, delta);

          if (
            camera.position.distanceTo(g.pos) < 0.08 &&
            controls.target.distanceTo(g.target) < 0.05
          ) {
            camera.position.copy(g.pos);
            controls.target.copy(g.target);
            g.active = false;
          } else {
            keepGoing = true;
          }
        }

        const damped = controls.update();
        if (damped && controls.enableDamping) {
          // Only keep requesting while camera still has velocity during damping
          // OrbitControls returns true on change; let 'change' event drive further frames
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || keepGoing) requestRender();
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    const obs = new ResizeObserver(() => {
      const w = Math.max(100, container.clientWidth);
      const h = Math.max(100, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    obs.observe(container);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      obs.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      keyMesh.geometry.dispose();
      wireSegments.geometry.dispose();
      keyMat.dispose();
      wireMat.dispose();
      bedGeo.dispose();
      bedMat.dispose();
      bedTex.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Update geometry cleanly when key reconstruction updates
  useEffect(() => {
    const mesh = keyMeshRef.current;
    const wire = wireMeshRef.current;
    if (!mesh || !wire) return;

    if (geometry) {
      const centered = geometry.clone();
      centered.computeBoundingBox();
      const bb = centered.boundingBox;
      if (bb) {
        const cx = (bb.min.x + bb.max.x) * 0.5;
        const cy = (bb.min.y + bb.max.y) * 0.5;
        const cz = bb.min.z;
        centered.translate(-cx, -cy, -cz);
      }
      const oldGeo = mesh.geometry;
      mesh.geometry = centered;
      oldGeo.dispose();

      const oldWire = wire.geometry;
      wire.geometry = new THREE.EdgesGeometry(centered, 24);
      oldWire.dispose();
    }
    requestRenderRef.current();
  }, [geometry]);

  // Update material finish
  useEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;
    const cfg = FINISH_CONFIGS[finish];
    mat.color.setHex(cfg.color);
    mat.metalness = cfg.metalness;
    mat.roughness = cfg.roughness;
    mat.clearcoat = cfg.clearcoat;
    mat.needsUpdate = true;
    requestRenderRef.current();
  }, [finish]);

  useEffect(() => {
    if (wireMeshRef.current) {
      wireMeshRef.current.visible = wireframe;
      requestRenderRef.current();
    }
  }, [wireframe]);

  useEffect(() => {
    if (bedMeshRef.current) {
      bedMeshRef.current.visible = showBed;
      requestRenderRef.current();
    }
  }, [showBed]);

  const setCameraPreset = (preset: CameraPreset) => {
    const goal = cameraGoalRef.current;
    if (preset === 'iso') {
      goal.pos.set(36, 44, 52);
      goal.target.set(0, 1, 0);
    } else if (preset === 'top') {
      goal.pos.set(0, 74, 0.5);
      goal.target.set(0, 0, 0);
    } else if (preset === 'profile') {
      goal.pos.set(6, 16, 56);
      goal.target.set(6, 1, 0);
    } else if (preset === 'cross_section') {
      goal.pos.set(42, 8, 2);
      goal.target.set(10, 1, 0);
    }
    goal.active = true;
    requestRenderRef.current();
  };

  return (
    <div className="relative flex-1 h-full w-full overflow-hidden bg-[#090C12]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#090C12] text-sm text-slate-300">
          3D Viewport context suspended. Restoring graphics context...
        </div>
      )}

      {/* Top-Left Watertight & Print Readiness Strip */}
      <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-3 px-3 py-1.5 bg-[#111622] border border-[#1E2738] rounded-md text-xs text-slate-300 font-mono tabular-nums pointer-events-auto">
          <span className={metrics.isWatertight ? 'text-emerald-400' : 'text-amber-400'}>
            {metrics.isWatertight
              ? '● Watertight Manifold'
              : `▲ ${metrics.openEdges} Open Edges`}
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>
            {metrics.dimensionsMm.x.toFixed(2)} × {metrics.dimensionsMm.y.toFixed(2)} ×{' '}
            {metrics.dimensionsMm.z.toFixed(2)} mm
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>{metrics.triangleCount.toLocaleString()} tris</span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>{metrics.volumeCm3.toFixed(2)} cm³</span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>
            ~{metrics.estimatedFilamentGrams.toFixed(1)} g · {metrics.estimatedPrintMinutes} min
          </span>
        </div>
      </div>

      {/* Collapsible Bottom Control Dock (Zero backdrop-filter over WebGL) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[96%]">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-1 bg-[#111622] border border-b-0 border-[#1E2738] rounded-t-md text-[11px] font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Hide Viewport Controls' : 'Show Viewport Controls'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-4 px-4 py-2 bg-[#111622] border border-[#1E2738] rounded-md shadow-lg">
            {/* Material Swatches */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400">Material</span>
              <div className="flex items-center gap-1.5">
                {(Object.keys(FINISH_CONFIGS) as MaterialFinish[]).map((fKey) => {
                  const cfg = FINISH_CONFIGS[fKey];
                  const active = finish === fKey;
                  return (
                    <button
                      key={fKey}
                      type="button"
                      title={cfg.label}
                      onClick={() => onFinishChange(fKey)}
                      className={`w-5 h-5 rounded-sm border transition-transform ${
                        active
                          ? 'border-cyan-400 scale-110'
                          : 'border-slate-600 hover:border-slate-400'
                      }`}
                      style={{ backgroundColor: cfg.swatch }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="h-4 w-px bg-[#1E2738]" />

            {/* Camera Presets */}
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'iso', label: 'Iso' },
                  { id: 'top', label: 'Top Bed' },
                  { id: 'profile', label: 'Profile' },
                  { id: 'cross_section', label: 'Keyway' },
                ] as const
              ).map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => setCameraPreset(cam.id)}
                  className="px-2.5 py-1 text-xs text-slate-300 hover:text-white hover:bg-slate-800/80 rounded transition-colors whitespace-nowrap shrink-0"
                >
                  {cam.label}
                </button>
              ))}
              <button
                type="button"
                title="Reset View"
                onClick={() => setCameraPreset('iso')}
                className="p-1 text-slate-400 hover:text-white rounded transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="h-4 w-px bg-[#1E2738]" />

            {/* Mesh & Bed Toggles */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setWireframe((v) => !v)}
                className={`px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap shrink-0 ${
                  wireframe
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                    : 'border-[#1E2738] text-slate-400 hover:text-slate-200'
                }`}
              >
                Edges
              </button>
              <button
                type="button"
                onClick={() => setShowBed((v) => !v)}
                className={`px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showBed
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                    : 'border-[#1E2738] text-slate-400 hover:text-slate-200'
                }`}
              >
                Build Plate
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
