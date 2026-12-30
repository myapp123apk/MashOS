// Speed Racer Application for MashOS
// Bright Daytime Racing Experience built with Three.js, Custom Car Paint Shaders, Shadows, IBL & Web Audio
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AppDefinition } from '../../core/types.ts';
import { isScreenLockedOrAuth } from '../../core/utils.ts';

const HIGH_SCORE_STORAGE_KEY = 'mashos_speed_racer_highscore';

type TrafficKind = 'coupe' | 'sedan' | 'suv';

interface TrafficCar {
  mesh: THREE.Group;
  wheels: THREE.Group[];
  speed: number;
  lane: number;
  z: number;
  halfW: number;
  halfL: number;
  kind: TrafficKind;
}

interface CountdownTimers {
  ids: number[];
}

function loadHighScore(): number {
  try {
    const raw = localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveHighScore(score: number): void {
  try {
    localStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(Math.max(0, Math.floor(score))));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
    const isSoft = /SwiftShader|llvmpipe|softpipe|Software|Microsoft Basic Render/i.test(rendererStr);
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return isSoft;
  } catch {
    return false;
  }
}

function createRoadAsphaltTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Sunlit charcoal asphalt base
  ctx.fillStyle = '#333842';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle aggregate asphalt speckle noise (deterministic pseudo-random)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 18000; i++) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    const shade = Math.floor(42 + rand() * 34);
    ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 6})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle dark tire rubber tracks along the 5 lanes
  const laneCenters = [68, 162, 256, 350, 444];
  for (const cx of laneCenters) {
    const gradL = ctx.createLinearGradient(cx - 26, 0, cx - 6, 0);
    gradL.addColorStop(0, 'rgba(20, 23, 28, 0)');
    gradL.addColorStop(0.5, 'rgba(20, 23, 28, 0.22)');
    gradL.addColorStop(1, 'rgba(20, 23, 28, 0)');
    ctx.fillStyle = gradL;
    ctx.fillRect(cx - 26, 0, 20, canvas.height);

    const gradR = ctx.createLinearGradient(cx + 6, 0, cx + 26, 0);
    gradR.addColorStop(0, 'rgba(20, 23, 28, 0)');
    gradR.addColorStop(0.5, 'rgba(20, 23, 28, 0.22)');
    gradR.addColorStop(1, 'rgba(20, 23, 28, 0)');
    ctx.fillStyle = gradR;
    ctx.fillRect(cx + 6, 0, 20, canvas.height);
  }

  // Outer crisp white highway edge lines
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(10, 0, 8, canvas.height);
  ctx.fillRect(canvas.width - 18, 0, 8, canvas.height);

  // Inner dashed lane dividers
  const dividerXs = [115, 209, 303, 397];
  ctx.fillStyle = '#f1f5f9';
  for (const dx of dividerXs) {
    for (let y = 24; y < canvas.height; y += 128) {
      ctx.fillRect(dx - 3, y, 6, 62);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.anisotropy = maxAniso;
  return tex;
}

function createCurbStripeTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const step = 64;
  for (let y = 0; y < canvas.height; y += step) {
    ctx.fillStyle = (y / step) % 2 === 0 ? '#dc2626' : '#f8fafc';
    ctx.fillRect(0, y, canvas.width, step);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 6);
  tex.anisotropy = maxAniso;
  return tex;
}

function createGrassTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#5c9338';
  ctx.fillRect(0, 0, 256, 256);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const g = Math.floor(118 + rand() * 48);
    ctx.fillStyle = `rgb(${Math.floor(g * 0.62)}, ${g}, ${Math.floor(g * 0.42)})`;
    ctx.fillRect(x, y, 2, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 12);
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 128, 18, 64, 128, 64);
  grad.addColorStop(0, 'rgba(10, 15, 24, 0.72)');
  grad.addColorStop(0.55, 'rgba(10, 15, 24, 0.36)');
  grad.addColorStop(1, 'rgba(10, 15, 24, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function createGantrySignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f6a4b';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 500, 84);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SUNCOAST GRAND PRIX  ▲  KEEP RIGHT', 256, 48);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function applyCarPaintShader(material: THREE.MeshPhysicalMaterial, key: string, flakeStrength = 0.075): void {
  material.customProgramCacheKey = () => `car_paint_${key}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFlakeStrength = { value: flakeStrength };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCarWorldPos;
varying vec3 vCarWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 carWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  carWp = instanceMatrix * carWp;
#endif
vCarWorldPos = (modelMatrix * carWp).xyz;
vCarWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uFlakeStrength;
varying vec3 vCarWorldPos;
varying vec3 vCarWorldNormal;

float carPaintHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 viewDirPaint = normalize(cameraPosition - vCarWorldPos);
float paintFresnel = pow(1.0 - clamp(abs(dot(normalize(vCarWorldNormal), viewDirPaint)), 0.0, 1.0), 3.0);
float flake = carPaintHash(floor(vCarWorldPos * 110.0));
float sparkle = smoothstep(0.76, 1.0, flake) * uFlakeStrength;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.32 + vec3(0.08, 0.09, 0.11), paintFresnel * 0.55);
diffuseColor.rgb += diffuseColor.rgb * sparkle + vec3(sparkle * 0.25);`
      );
  };
}

function createSkyDome(sunDir: THREE.Vector3): THREE.Mesh {
  const geo = new THREE.SphereGeometry(520, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uZenithColor: { value: new THREE.Color(0x1f6feb) },
      uMidSkyColor: { value: new THREE.Color(0x66b8ff) },
      uHorizonColor: { value: new THREE.Color(0xd7edff) },
      uGroundColor: { value: new THREE.Color(0x88b36d) }
    },
    vertexShader: `
varying vec3 vWorldDirection;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDirection = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: `
uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uMidSkyColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
varying vec3 vWorldDirection;

void main() {
  vec3 dir = normalize(vWorldDirection);
  float h = dir.y;
  vec3 sky;
  if (h >= 0.0) {
    float t1 = smoothstep(0.0, 0.28, h);
    float t2 = smoothstep(0.22, 0.88, h);
    sky = mix(uHorizonColor, uMidSkyColor, t1);
    sky = mix(sky, uZenithColor, t2);
  } else {
    sky = mix(uHorizonColor, uGroundColor, smoothstep(0.0, -0.25, h));
  }

  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float sunHalo = pow(sunDot, 12.0) * 0.26;
  float sunCorona = pow(sunDot, 180.0) * 0.65;
  float sunDisc = smoothstep(0.9985, 0.9994, sunDot) * 1.4;
  sky += vec3(1.0, 0.96, 0.84) * (sunHalo + sunCorona + sunDisc);

  gl_FragColor = vec4(sky, 1.0);
}`
  });
  return new THREE.Mesh(geo, mat);
}

function createExtrudedCarHullGeometry(
  length: number,
  width: number,
  wheelbaseProfile: Array<[number, number]>,
  bevelSize = 0.07
): THREE.ExtrudeGeometry {
  // Build side silhouette in XY where X = z-axis (front at -length/2, rear at +length/2) and Y = height
  const shape = new THREE.Shape();
  shape.moveTo(wheelbaseProfile[0][0], wheelbaseProfile[0][1]);
  for (let i = 1; i < wheelbaseProfile.length; i++) {
    shape.lineTo(wheelbaseProfile[i][0], wheelbaseProfile[i][1]);
  }
  shape.closePath();

  const innerWidth = Math.max(0.4, width - bevelSize * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerWidth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize: bevelSize * 0.75,
    bevelSegments: 2,
    curveSegments: 8
  });

  // Center depth along Z then rotate Y +90 deg so X-silhouette becomes forward/back Z axis
  geo.translate(0, 0, -innerWidth / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createAlloyWheelGroup(
  radius: number,
  width: number,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  caliperMat: THREE.Material
): THREE.Group {
  const wheelGroup = new THREE.Group();

  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  wheelGroup.add(tire);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.02, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  wheelGroup.add(rim);

  const spokeGeo = new THREE.BoxGeometry(width + 0.04, radius * 1.15, radius * 0.14);
  for (let s = 0; s < 5; s++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (s * Math.PI) / 5;
    wheelGroup.add(spoke);
  }

  const hubGeo = new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.05, 10);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, caliperMat);
  wheelGroup.add(hub);

  return wheelGroup;
}

export const racer3DApp: AppDefinition = {
  id: 'racer',
  name: 'Speed Racer',
  icon: 'gauge',
  width: '840px',
  height: '620px',
  render() {
    const initialHighScore = loadHighScore();
    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none relative overflow-hidden" id="mash-racer-root">
        <!-- Top Navigation Bar -->
        <div class="h-10 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between z-20 shrink-0">
          <div class="flex items-center space-x-2">
            <span class="text-base">🏎️</span>
            <span class="font-bold text-xs text-white tracking-wider uppercase whitespace-nowrap">Speed Racer • Grand Prix</span>
          </div>

          <!-- Quick Controls -->
          <div class="flex items-center space-x-2 shrink-0">
            <button onclick="window.MashRacerCtrl.toggleCamera()" id="racer-cam-btn"
              class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition cursor-pointer flex items-center space-x-1 whitespace-nowrap">
              <span>📷 Camera: Chase</span>
            </button>
            <button onclick="window.MashRacerCtrl.toggleAudio()" id="racer-audio-btn"
              class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition cursor-pointer flex items-center space-x-1 whitespace-nowrap">
              <span>🔊 Sound: ON</span>
            </button>
            <button onclick="window.MashRacerCtrl.restart()"
              class="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-xs transition cursor-pointer shadow-xs whitespace-nowrap">
              Restart
            </button>
          </div>
        </div>

        <!-- WebGL Canvas Viewport -->
        <div class="flex-1 relative w-full h-full bg-sky-200 overflow-hidden" id="racer-canvas-container">
          <!-- Canvas injected here -->

          <!-- Real-time HUD Dashboard Overlay (high-contrast solid surfaces over bright daylight scene) -->
          <div class="absolute top-3.5 left-3.5 z-10 flex flex-col space-y-2 pointer-events-none">
            <!-- Speedometer Card -->
            <div class="bg-slate-950/90 border border-slate-700 rounded-xl px-3.5 py-2 shadow-xl flex items-baseline space-x-2">
              <span class="text-3xl font-black font-mono tabular-nums tracking-tight text-white" id="racer-speed-val">0</span>
              <span class="text-xs font-bold text-sky-400 font-mono uppercase">KM/H</span>
              <span class="text-[10px] text-slate-300 font-mono ml-2 border-l border-slate-700 pl-2" id="racer-gear-val">GEAR 1</span>
            </div>

            <!-- Score, High Score, Distance & Overtakes -->
            <div class="bg-slate-950/90 border border-slate-700 rounded-xl px-3.5 py-2 shadow-xl flex items-center space-x-3.5 text-xs font-mono tabular-nums">
              <div>
                <div class="text-[9px] text-slate-400 uppercase tracking-wide">Score</div>
                <div class="text-amber-400 font-bold text-sm" id="racer-score-val">0</div>
              </div>
              <div class="border-l border-slate-700 pl-3">
                <div class="text-[9px] text-slate-400 uppercase tracking-wide">High Score</div>
                <div class="text-yellow-300 font-bold text-sm" id="racer-highscore-val">${initialHighScore.toLocaleString()}</div>
              </div>
              <div class="border-l border-slate-700 pl-3">
                <div class="text-[9px] text-slate-400 uppercase tracking-wide">Distance</div>
                <div class="text-white font-bold text-sm" id="racer-dist-val">0 m</div>
              </div>
              <div class="border-l border-slate-700 pl-3">
                <div class="text-[9px] text-slate-400 uppercase tracking-wide">Overtakes</div>
                <div class="text-emerald-400 font-bold text-sm" id="racer-overtake-val">0</div>
              </div>
            </div>
          </div>

          <!-- Nitro Boost Gauge -->
          <div class="absolute top-3.5 right-3.5 z-10 bg-slate-950/90 border border-slate-700 rounded-xl p-3 shadow-xl pointer-events-none w-40">
            <div class="flex items-center justify-between text-[10px] font-bold font-mono text-cyan-400 mb-1.5">
              <span>⚡ NITRO BOOST</span>
              <span class="tabular-nums" id="racer-nitro-pct">100%</span>
            </div>
            <div class="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700">
              <div id="racer-nitro-bar" class="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-75" style="width: 100%;"></div>
            </div>
            <div class="text-[9px] text-slate-300 mt-1.5 font-mono text-right">Hold SPACE / BOOST</div>
          </div>

          <!-- "Get.. Set.. Go!" Race Countdown Overlay -->
          <div id="racer-countdown-overlay" class="hidden absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none select-none">
            <div id="racer-countdown-card" class="bg-slate-950/90 border-2 border-amber-400/80 rounded-2xl px-10 py-5 shadow-2xl text-center">
              <div class="text-[11px] font-mono font-bold uppercase tracking-[0.25em] text-slate-300 mb-1">Race Start</div>
              <div id="racer-countdown-text" class="text-5xl font-black tracking-tight text-amber-400">Get..</div>
              <div class="text-[11px] font-mono text-slate-300 mt-2">W / ▲ Gas · A D / ◀ ▶ Steer · Space Nitro</div>
            </div>
          </div>

          <!-- Crash / Game Over Overlay -->
          <div id="racer-crash-overlay" class="hidden absolute inset-0 bg-slate-950/92 z-30 flex flex-col items-center justify-center p-6 text-center select-none">
            <div class="text-5xl mb-2">💥</div>
            <h2 class="text-2xl font-black text-white tracking-wider uppercase mb-1">Vehicle Totaled!</h2>
            <p class="text-xs text-rose-300 max-w-sm mb-3" id="racer-crash-reason">High-speed collision with rival vehicle</p>
            <div id="racer-new-record-banner" class="hidden mb-3 px-4 py-1 bg-amber-500/20 border border-amber-400 rounded-lg text-amber-300 font-mono font-bold text-xs tracking-wider uppercase">
              🏆 New High Score!
            </div>
            <div class="bg-slate-900 border border-slate-700 rounded-2xl px-6 py-4 mb-6 flex items-center space-x-6 text-xs font-mono tabular-nums">
              <div>
                <div class="text-[10px] text-slate-400 uppercase mb-0.5">Final Score</div>
                <b class="text-amber-400 text-base" id="racer-final-score">0</b>
              </div>
              <div class="border-l border-slate-700 pl-6">
                <div class="text-[10px] text-slate-400 uppercase mb-0.5">High Score</div>
                <b class="text-yellow-300 text-base" id="racer-final-highscore">${initialHighScore.toLocaleString()}</b>
              </div>
              <div class="border-l border-slate-700 pl-6">
                <div class="text-[10px] text-slate-400 uppercase mb-0.5">Distance</div>
                <b class="text-white text-base" id="racer-final-dist">0 m</b>
              </div>
              <div class="border-l border-slate-700 pl-6">
                <div class="text-[10px] text-slate-400 uppercase mb-0.5">Overtakes</div>
                <b class="text-emerald-400 text-base" id="racer-final-overtakes">0</b>
              </div>
            </div>
            <button onclick="window.MashRacerCtrl.restart()"
              class="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-sm shadow-xl transition cursor-pointer hover:scale-105 active:scale-95">
              Race Again (R)
            </button>
          </div>

          <!-- On-screen Touch Controls (For tablets / touch screens) -->
          <div class="absolute bottom-4 inset-x-4 z-10 flex items-end justify-between pointer-events-none">
            <!-- Steering Left / Right -->
            <div class="flex items-center space-x-3 pointer-events-auto">
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.left = true" ontouchend="window.MashRacerCtrl.keys.left = false" ontouchcancel="window.MashRacerCtrl.keys.left = false"
                class="w-14 h-14 rounded-2xl bg-slate-900/90 border border-slate-700 active:bg-blue-600 text-white text-xl flex items-center justify-center shadow-2xl transition select-none touch-none">
                ◀
              </button>
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.right = true" ontouchend="window.MashRacerCtrl.keys.right = false" ontouchcancel="window.MashRacerCtrl.keys.right = false"
                class="w-14 h-14 rounded-2xl bg-slate-900/90 border border-slate-700 active:bg-blue-600 text-white text-xl flex items-center justify-center shadow-2xl transition select-none touch-none">
                ▶
              </button>
            </div>

            <!-- Accelerate, Brake, Nitro -->
            <div class="flex items-center space-x-3 pointer-events-auto">
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.nitro = true" ontouchend="window.MashRacerCtrl.keys.nitro = false" ontouchcancel="window.MashRacerCtrl.keys.nitro = false"
                class="w-14 h-14 rounded-2xl bg-cyan-600/90 border border-cyan-400 active:bg-cyan-500 text-white font-black text-xs flex flex-col items-center justify-center shadow-2xl transition select-none touch-none">
                <span>⚡</span>
                <span class="text-[9px]">NITRO</span>
              </button>
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.down = true" ontouchend="window.MashRacerCtrl.keys.down = false" ontouchcancel="window.MashRacerCtrl.keys.down = false"
                class="w-14 h-14 rounded-2xl bg-rose-600/90 border border-rose-400 active:bg-rose-500 text-white text-xs font-bold flex flex-col items-center justify-center shadow-2xl transition select-none touch-none">
                <span>BRAKE</span>
              </button>
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.up = true" ontouchend="window.MashRacerCtrl.keys.up = false" ontouchcancel="window.MashRacerCtrl.keys.up = false"
                class="w-16 h-16 rounded-2xl bg-emerald-600/90 border border-emerald-400 active:bg-emerald-500 text-white text-sm font-black flex flex-col items-center justify-center shadow-2xl transition select-none touch-none">
                <span>GAS</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashRacerCtrl = {
      container: null as HTMLElement | null,
      scene: null as THREE.Scene | null,
      camera: null as THREE.PerspectiveCamera | null,
      renderer: null as THREE.WebGLRenderer | null,
      envRenderTarget: null as THREE.WebGLRenderTarget | null,
      sunLight: null as THREE.DirectionalLight | null,
      clock: new THREE.Clock(),
      isSoftwareGl: false,

      car: null as THREE.Group | null,
      wheels: [] as THREE.Group[],
      frontWheelSteers: [] as THREE.Group[],
      taillightMesh: null as THREE.Mesh | null,
      roadSegments: [] as THREE.Group[],
      trafficCars: [] as TrafficCar[],
      nitroParticles: null as THREE.Points | null,
      disposableTextures: [] as THREE.Texture[],
      countdownTimers: { ids: [] } as CountdownTimers,

      // Game state
      speed: 0,
      maxSpeed: 240,
      nitro: 100,
      isBoosting: false,
      carX: 0,
      carZ: 0,
      distance: 0,
      score: 0,
      highScore: loadHighScore(),
      beatenHighScoreThisRun: false,
      overtakes: 0,
      cameraMode: 'chase' as 'chase' | 'hood',
      audioEnabled: true,
      audioCtx: null as AudioContext | null,
      engineOsc: null as OscillatorNode | null,
      engineGain: null as GainNode | null,
      isGameOver: false,
      racePhase: 'countdown' as 'countdown' | 'racing',
      animFrameId: 0,
      resizeHandler: null as (() => void) | null,
      keyDownHandler: null as ((e: KeyboardEvent) => void) | null,
      keyUpHandler: null as ((e: KeyboardEvent) => void) | null,

      // Cached HUD elements
      hudRefs: {} as Record<string, HTMLElement | null>,

      keys: {
        up: false,
        down: false,
        left: false,
        right: false,
        nitro: false
      },

      init() {
        this.container = document.getElementById('racer-canvas-container');
        if (!this.container) return;

        // Preserve overlay DOM nodes before appending WebGL canvas
        const existingCanvas = this.container.querySelector('canvas');
        if (existingCanvas) existingCanvas.remove();

        const width = this.container.clientWidth || 820;
        const height = this.container.clientHeight || 560;
        this.isSoftwareGl = detectSoftwareWebGL();

        // 1. SCENE SETUP (Bright Sunny Daytime Racing)
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x8ecaff);
        this.scene.fog = new THREE.Fog(0xd4ebff, 95, 360);

        // 2. CAMERA
        this.camera = new THREE.PerspectiveCamera(64, width / height, 0.1, 650);
        this.camera.position.set(0, 4.1, 8.6);

        // 3. RENDERER
        this.renderer = new THREE.WebGLRenderer({
          antialias: !this.isSoftwareGl,
          powerPreference: this.isSoftwareGl ? 'default' : 'high-performance'
        });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.08;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.shadowMap.enabled = !this.isSoftwareGl;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        const canvas = this.renderer.domElement;
        canvas.className = 'block w-full h-full';
        canvas.addEventListener('webglcontextlost', (ev: Event) => {
          ev.preventDefault();
          if (this.animFrameId) {
            cancelAnimationFrame(this.animFrameId);
            this.animFrameId = 0;
          }
        });
        canvas.addEventListener('webglcontextrestored', () => {
          this.clock.getDelta();
          this.animate();
        });

        this.container.insertBefore(canvas, this.container.firstChild);

        // 4. IBL ENVIRONMENT MAP (Daylight clearcoat & chrome reflections)
        const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
        const roomEnv = new RoomEnvironment();
        this.envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
        this.scene.environment = this.envRenderTarget.texture;
        this.scene.environmentIntensity = 0.85;
        roomEnv.dispose();
        pmremGenerator.dispose();

        // 5. SUNLIT SKY DOME & DAYTIME LIGHTING RIG
        const sunDirection = new THREE.Vector3(0.42, 0.54, -0.73).normalize();
        const skyDome = createSkyDome(sunDirection);
        this.scene.add(skyDome);

        // Bright sky-to-grass bounce hemisphere light
        const hemiLight = new THREE.HemisphereLight(0xaad9ff, 0x628046, 1.25);
        this.scene.add(hemiLight);

        // Primary Midday Sun DirectionalLight with crisp shadows
        this.sunLight = new THREE.DirectionalLight(0xfff4db, 2.55);
        this.sunLight.position.set(sunDirection.x * 85, sunDirection.y * 85, sunDirection.z * 85);
        if (!this.isSoftwareGl) {
          this.sunLight.castShadow = true;
          this.sunLight.shadow.mapSize.width = 2048;
          this.sunLight.shadow.mapSize.height = 2048;
          this.sunLight.shadow.bias = -0.0005;
          this.sunLight.shadow.normalBias = 0.02;
          this.sunLight.shadow.camera.near = 10;
          this.sunLight.shadow.camera.far = 200;
          this.sunLight.shadow.camera.left = -24;
          this.sunLight.shadow.camera.right = 24;
          this.sunLight.shadow.camera.top = 34;
          this.sunLight.shadow.camera.bottom = -28;
        }
        this.scene.add(this.sunLight);
        this.scene.add(this.sunLight.target);

        // Opposite cool sky fill so shadow side of vehicles retains crisp detail
        const fillLight = new THREE.DirectionalLight(0xbbe0ff, 0.72);
        fillLight.position.set(-40, 28, 35);
        this.scene.add(fillLight);

        // 6. BUILD DAYTIME HIGHWAY, GRASS TERRAIN, LANDMARKS & HILLS
        this.buildRoadSegments();

        // 7. BUILD PLAYER COMPOSITE SUPERCAR WITH CUSTOM SHADER
        this.buildPlayerCar();

        // 8. BUILD NITRO EXHAUST PARTICLES
        this.buildNitroParticles();

        // 9. SPAWN TRAFFIC VEHICLES WITH CUSTOM SHADERS
        this.spawnTrafficCars();

        // 10. CACHE HUD ELEMENTS & INPUT LISTENERS
        this.cacheHudRefs();
        this.bindInputEvents();

        // 11. AUDIO ENGINE & INITIAL SCOREBOARD
        this.initAudioEngine();
        this.highScore = loadHighScore();
        this.updateHighScoreUI();

        // 12. START "Get.. Set.. Go!" COUNTDOWN & RENDER LOOP
        this.clock.start();
        this.startCountdown();
        this.animate();

        if (this.resizeHandler) window.removeEventListener('resize', this.resizeHandler);
        this.resizeHandler = () => this.handleResize();
        window.addEventListener('resize', this.resizeHandler);
      },

      cacheHudRefs() {
        this.hudRefs = {
          speed: document.getElementById('racer-speed-val'),
          gear: document.getElementById('racer-gear-val'),
          score: document.getElementById('racer-score-val'),
          highScore: document.getElementById('racer-highscore-val'),
          dist: document.getElementById('racer-dist-val'),
          overtake: document.getElementById('racer-overtake-val'),
          nitroBar: document.getElementById('racer-nitro-bar'),
          nitroPct: document.getElementById('racer-nitro-pct'),
          countdownOverlay: document.getElementById('racer-countdown-overlay'),
          countdownCard: document.getElementById('racer-countdown-card'),
          countdownText: document.getElementById('racer-countdown-text'),
          crashOverlay: document.getElementById('racer-crash-overlay'),
          crashReason: document.getElementById('racer-crash-reason'),
          finalDist: document.getElementById('racer-final-dist'),
          finalScore: document.getElementById('racer-final-score'),
          finalHighScore: document.getElementById('racer-final-highscore'),
          finalOvertakes: document.getElementById('racer-final-overtakes'),
          newRecordBanner: document.getElementById('racer-new-record-banner')
        };
      },

      clearCountdownTimers() {
        this.countdownTimers.ids.forEach((id: number) => window.clearTimeout(id));
        this.countdownTimers.ids = [];
      },

      playCountdownBeep(freq: number, duration: number, gainPeak = 0.14) {
        if (!this.audioEnabled || !this.audioCtx) return;
        try {
          if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
          }
          const now = this.audioCtx.currentTime;
          const osc = this.audioCtx.createOscillator();
          const gain = this.audioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
          osc.connect(gain);
          gain.connect(this.audioCtx.destination);
          osc.start(now);
          osc.stop(now + duration + 0.02);
        } catch {
          // Ignore headless audio restrictions
        }
      },

      startCountdown() {
        this.clearCountdownTimers();
        this.racePhase = 'countdown';

        const overlay = this.hudRefs.countdownOverlay || document.getElementById('racer-countdown-overlay');
        const card = this.hudRefs.countdownCard || document.getElementById('racer-countdown-card');
        const textEl = this.hudRefs.countdownText || document.getElementById('racer-countdown-text');

        const setStage = (label: string, colorClass: string, borderClass: string) => {
          if (overlay) overlay.classList.remove('hidden');
          if (textEl) {
            textEl.textContent = label;
            textEl.className = `text-5xl font-black tracking-tight ${colorClass}`;
          }
          if (card) {
            card.className = `bg-slate-950/92 border-2 ${borderClass} rounded-2xl px-10 py-5 shadow-2xl text-center`;
          }
        };

        setStage('Get..', 'text-amber-400', 'border-amber-400/80');
        this.playCountdownBeep(523.25, 0.22); // C5

        const t1 = window.setTimeout(() => {
          if (this.isGameOver) return;
          setStage('Set..', 'text-orange-400', 'border-orange-400/90');
          this.playCountdownBeep(659.25, 0.22); // E5
        }, 850);

        const t2 = window.setTimeout(() => {
          if (this.isGameOver) return;
          this.racePhase = 'racing';
          setStage('Go!', 'text-emerald-400', 'border-emerald-400');
          this.playCountdownBeep(987.77, 0.36, 0.18); // B5
        }, 1700);

        const t3 = window.setTimeout(() => {
          if (overlay) overlay.classList.add('hidden');
        }, 2350);

        this.countdownTimers.ids.push(t1, t2, t3);
      },

      buildPlayerCar() {
        this.car = new THREE.Group();
        this.wheels = [];
        this.frontWheelSteers = [];

        const shadowTex = createContactShadowTexture();
        this.disposableTextures.push(shadowTex);

        // Soft ambient contact shadow beneath chassis
        const contactShadow = new THREE.Mesh(
          new THREE.PlaneGeometry(2.6, 5.1),
          new THREE.MeshBasicMaterial({
            map: shadowTex,
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1
          })
        );
        contactShadow.rotation.x = -Math.PI / 2;
        contactShadow.position.y = 0.025;
        this.car.add(contactShadow);

        // 1. Sculpted Aerodynamic Supercar Body Hull with Metallic Clearcoat Shader
        const bodyGeo = createExtrudedCarHullGeometry(
          4.5,
          2.04,
          [
            [-2.25, 0.26], // Front nose bottom
            [-2.22, 0.44], // Front bumper lip
            [-1.55, 0.62], // Hood slope
            [-0.78, 0.78], // Cowl / windshield base
            [0.95, 0.80],  // Mid-engine rear deck
            [2.05, 0.82],  // Rear deck edge
            [2.22, 0.56],  // Rear fascia
            [2.16, 0.26]   // Rear diffuser bottom
          ],
          0.08
        );
        const bodyMat = new THREE.MeshPhysicalMaterial({
          color: 0xd91424, // Corsa Metallic Red
          metalness: 0.78,
          roughness: 0.16,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.35
        });
        applyCarPaintShader(bodyMat, 'player_corsa_red', 0.09);

        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.castShadow = !this.isSoftwareGl;
        body.receiveShadow = true;
        this.car.add(body);

        // 2. Sculpted Teardrop Greenhouse Canopy
        const cabinGeo = createExtrudedCarHullGeometry(
          2.3,
          1.46,
          [
            [-1.12, 0.70],
            [-0.45, 1.14], // Raked windshield
            [0.42, 1.14],  // Roofline
            [1.18, 0.76],  // Fastback rear slope
            [1.18, 0.66],
            [-1.12, 0.66]
          ],
          0.06
        );
        const glassMat = new THREE.MeshPhysicalMaterial({
          color: 0x0f172a,
          metalness: 0.25,
          roughness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.5,
          transparent: true,
          opacity: 0.9
        });
        const cabin = new THREE.Mesh(cabinGeo, glassMat);
        cabin.position.set(0, 0, -0.05);
        cabin.castShadow = !this.isSoftwareGl;
        this.car.add(cabin);

        // 3. Carbon Fiber Front Splitter, Side Skirts & Rear Diffuser
        const carbonMat = new THREE.MeshStandardMaterial({
          color: 0x181c22,
          roughness: 0.45,
          metalness: 0.35
        });
        const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.07, 0.68), carbonMat);
        splitter.position.set(0, 0.22, -2.06);
        this.car.add(splitter);

        const skirtGeo = new THREE.BoxGeometry(0.14, 0.10, 2.2);
        const skirtL = new THREE.Mesh(skirtGeo, carbonMat);
        skirtL.position.set(-1.05, 0.25, 0);
        const skirtR = new THREE.Mesh(skirtGeo, carbonMat);
        skirtR.position.set(1.05, 0.25, 0);
        this.car.add(skirtL, skirtR);

        const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.18, 0.42), carbonMat);
        diffuser.position.set(0, 0.28, 2.12);
        this.car.add(diffuser);

        // Twin Chrome Exhausts
        const chromeMat = new THREE.MeshStandardMaterial({
          color: 0xe2e8f0,
          metalness: 0.95,
          roughness: 0.12
        });
        const exhaustGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.24, 12);
        exhaustGeo.rotateX(Math.PI / 2);
        const exL = new THREE.Mesh(exhaustGeo, chromeMat);
        exL.position.set(-0.42, 0.33, 2.24);
        const exR = new THREE.Mesh(exhaustGeo, chromeMat);
        exR.position.set(0.42, 0.33, 2.24);
        this.car.add(exL, exR);

        // 4. Sculpted Side Mirrors
        const mirrorGeo = new THREE.BoxGeometry(0.24, 0.11, 0.16);
        const mirL = new THREE.Mesh(mirrorGeo, bodyMat);
        mirL.position.set(-0.92, 0.86, -0.58);
        const mirR = new THREE.Mesh(mirrorGeo, bodyMat);
        mirR.position.set(0.92, 0.86, -0.58);
        this.car.add(mirL, mirR);

        // 5. GT Rear Wing Spoiler
        const wingPostGeo = new THREE.BoxGeometry(0.08, 0.40, 0.22);
        const postL = new THREE.Mesh(wingPostGeo, carbonMat);
        postL.position.set(-0.66, 0.98, 1.92);
        const postR = new THREE.Mesh(wingPostGeo, carbonMat);
        postR.position.set(0.66, 0.98, 1.92);
        const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.06, 0.46), carbonMat);
        wingBlade.position.set(0, 1.20, 1.98);
        wingBlade.rotation.x = 0.09;
        wingBlade.castShadow = !this.isSoftwareGl;
        const wingEndGeo = new THREE.BoxGeometry(0.05, 0.24, 0.52);
        const endL = new THREE.Mesh(wingEndGeo, bodyMat);
        endL.position.set(-1.10, 1.18, 1.98);
        const endR = new THREE.Mesh(wingEndGeo, bodyMat);
        endR.position.set(1.10, 1.18, 1.98);
        this.car.add(postL, postR, wingBlade, endL, endR);

        // 6. 4 Multi-Part Alloy Wheels with Steer Pivots
        const tireMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.84, metalness: 0.05 });
        const rimMat = new THREE.MeshStandardMaterial({ color: 0xe8edf5, metalness: 0.92, roughness: 0.16 });
        const caliperMat = new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.4, roughness: 0.3 });

        const wheelConfigs: Array<{ pos: [number, number, number]; front: boolean }> = [
          { pos: [-1.04, 0.38, -1.35], front: true },
          { pos: [1.04, 0.38, -1.35], front: true },
          { pos: [-1.07, 0.40, 1.32], front: false },
          { pos: [1.07, 0.40, 1.32], front: false }
        ];

        for (const cfg of wheelConfigs) {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
          const wheelMesh = createAlloyWheelGroup(cfg.front ? 0.38 : 0.40, 0.30, tireMat, rimMat, caliperMat);
          steerPivot.add(wheelMesh);
          this.car.add(steerPivot);
          this.wheels.push(wheelMesh);
          if (cfg.front) this.frontWheelSteers.push(steerPivot);
        }

        // 7. LED Headlights & Taillight Brake Strip
        const headlightMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xe0f2fe,
          emissiveIntensity: 1.8
        });
        const hlGeo = new THREE.BoxGeometry(0.42, 0.09, 0.12);
        const hlL = new THREE.Mesh(hlGeo, headlightMat);
        hlL.position.set(-0.70, 0.50, -2.20);
        const hlR = new THREE.Mesh(hlGeo, headlightMat);
        hlR.position.set(0.70, 0.50, -2.20);
        this.car.add(hlL, hlR);

        const tailMat = new THREE.MeshStandardMaterial({
          color: 0xff1e2d,
          emissive: 0xff0022,
          emissiveIntensity: 1.8
        });
        this.taillightMesh = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.09, 0.06), tailMat);
        this.taillightMesh.position.set(0, 0.68, 2.22);
        this.car.add(this.taillightMesh);

        this.car.position.set(0, 0, 0);
        this.scene?.add(this.car);
      },

      buildRoadSegments() {
        this.roadSegments = [];
        const maxAniso = this.renderer ? Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8) : 4;
        const roadTex = createRoadAsphaltTexture(maxAniso);
        const curbTex = createCurbStripeTexture(maxAniso);
        const grassTex = createGrassTexture(maxAniso);
        const gantryTex = createGantrySignTexture();
        this.disposableTextures.push(roadTex, curbTex, grassTex, gantryTex);

        const roadMat = new THREE.MeshStandardMaterial({
          map: roadTex,
          roughness: 0.78,
          metalness: 0.08
        });
        const curbMat = new THREE.MeshStandardMaterial({
          map: curbTex,
          roughness: 0.62,
          metalness: 0.06
        });
        const grassMat = new THREE.MeshStandardMaterial({
          map: grassTex,
          roughness: 0.92,
          metalness: 0.0
        });
        const railMat = new THREE.MeshStandardMaterial({
          color: 0xcbd5e1,
          metalness: 0.85,
          roughness: 0.25
        });
        const postMat = new THREE.MeshStandardMaterial({
          color: 0x64748b,
          metalness: 0.65,
          roughness: 0.4
        });
        const trunkMat = new THREE.MeshStandardMaterial({
          color: 0x6b4423,
          roughness: 0.9
        });
        const foliageMatA = new THREE.MeshStandardMaterial({
          color: 0x3b7a2c,
          roughness: 0.82
        });
        const foliageMatB = new THREE.MeshStandardMaterial({
          color: 0x4c9134,
          roughness: 0.82
        });
        const hillMat = new THREE.MeshStandardMaterial({
          color: 0x689f4e,
          roughness: 0.95
        });
        const gantryMat = new THREE.MeshStandardMaterial({
          map: gantryTex,
          roughness: 0.45,
          metalness: 0.1
        });

        const segmentCount = 6;
        const segmentLength = 80;

        // Shared geometries
        const roadGeo = new THREE.PlaneGeometry(16, segmentLength);
        roadGeo.rotateX(-Math.PI / 2);

        const vergeGeo = new THREE.PlaneGeometry(150, segmentLength);
        vergeGeo.rotateX(-Math.PI / 2);

        const curbGeo = new THREE.BoxGeometry(0.85, 0.14, segmentLength);
        const railGeo = new THREE.BoxGeometry(0.16, 0.56, segmentLength);
        const railPostGeo = new THREE.BoxGeometry(0.14, 0.72, 0.16);
        const trunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 2.4, 8);
        const crownBottomGeo = new THREE.ConeGeometry(2.1, 3.8, 9);
        const crownTopGeo = new THREE.ConeGeometry(1.5, 3.0, 9);
        const hillGeo = new THREE.ConeGeometry(34, 18, 7);

        for (let i = 0; i < segmentCount; i++) {
          const seg = new THREE.Group();
          seg.position.z = -i * segmentLength;

          // Sunlit grass countryside flanking highway
          const vergeL = new THREE.Mesh(vergeGeo, grassMat);
          vergeL.position.set(-83.4, -0.02, 0);
          vergeL.receiveShadow = true;
          const vergeR = new THREE.Mesh(vergeGeo, grassMat);
          vergeR.position.set(83.4, -0.02, 0);
          vergeR.receiveShadow = true;
          seg.add(vergeL, vergeR);

          // Main Asphalt Highway (5 lanes)
          const road = new THREE.Mesh(roadGeo, roadMat);
          road.receiveShadow = true;
          seg.add(road);

          // Alternating Red & White Checkered Curbs
          const curbL = new THREE.Mesh(curbGeo, curbMat);
          curbL.position.set(-8.42, 0.06, 0);
          curbL.receiveShadow = true;
          const curbR = new THREE.Mesh(curbGeo, curbMat);
          curbR.position.set(8.42, 0.06, 0);
          curbR.receiveShadow = true;
          seg.add(curbL, curbR);

          // Brushed Steel Guardrails + Stanchion Posts
          const railL = new THREE.Mesh(railGeo, railMat);
          railL.position.set(-9.05, 0.50, 0);
          railL.castShadow = !this.isSoftwareGl;
          const railR = new THREE.Mesh(railGeo, railMat);
          railR.position.set(9.05, 0.50, 0);
          railR.castShadow = !this.isSoftwareGl;
          seg.add(railL, railR);

          for (let rz = -35; rz <= 35; rz += 14) {
            const pL = new THREE.Mesh(railPostGeo, postMat);
            pL.position.set(-9.18, 0.36, rz);
            const pR = new THREE.Mesh(railPostGeo, postMat);
            pR.position.set(9.18, 0.36, rz);
            seg.add(pL, pR);
          }

          // Sunlit roadside trees on both verges (giving brisk parallax speed cues)
          for (let tz = -32; tz <= 32; tz += 21) {
            for (const side of [-1, 1]) {
              const offset = ((i * 13 + Math.abs(tz)) % 9) * 0.85;
              const tree = new THREE.Group();
              const trunk = new THREE.Mesh(trunkGeo, trunkMat);
              trunk.position.y = 1.2;
              trunk.castShadow = !this.isSoftwareGl;
              const c1 = new THREE.Mesh(crownBottomGeo, side < 0 ? foliageMatA : foliageMatB);
              c1.position.y = 3.5;
              c1.castShadow = !this.isSoftwareGl;
              const c2 = new THREE.Mesh(crownTopGeo, side < 0 ? foliageMatB : foliageMatA);
              c2.position.y = 5.4;
              c2.castShadow = !this.isSoftwareGl;
              tree.add(trunk, c1, c2);
              const s = 0.88 + ((i + Math.abs(tz)) % 3) * 0.14;
              tree.scale.setScalar(s);
              tree.position.set(side * (13.5 + offset), 0, tz + (side > 0 ? 7 : -3));
              seg.add(tree);
            }
          }

          // Distant Sunlit Rolling Hills on left & right horizon
          const hillL = new THREE.Mesh(hillGeo, hillMat);
          hillL.position.set(-72 - (i % 2) * 16, 7.5, -10);
          hillL.scale.set(1.2, 0.9 + (i % 3) * 0.25, 1.8);
          const hillR = new THREE.Mesh(hillGeo, hillMat);
          hillR.position.set(78 + (i % 2) * 14, 8.0, 18);
          hillR.scale.set(1.3, 1.0 + ((i + 1) % 3) * 0.2, 1.7);
          seg.add(hillL, hillR);

          // Highway Overhead Gantry Arch on alternating segments
          if (i % 2 === 1) {
            const legGeo = new THREE.CylinderGeometry(0.22, 0.26, 7.4, 8);
            const legL = new THREE.Mesh(legGeo, postMat);
            legL.position.set(-9.7, 3.7, 0);
            legL.castShadow = !this.isSoftwareGl;
            const legR = new THREE.Mesh(legGeo, postMat);
            legR.position.set(9.7, 3.7, 0);
            legR.castShadow = !this.isSoftwareGl;
            const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(20.0, 0.35, 0.35), postMat);
            crossBeam.position.set(0, 7.25, 0);
            const signBoard = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.9, 0.22), gantryMat);
            signBoard.position.set(0, 6.75, 0.16);
            seg.add(legL, legR, crossBeam, signBoard);
          }

          this.roadSegments.push(seg);
          this.scene?.add(seg);
        }
      },

      buildNitroParticles() {
        const count = 80;
        const geo = new THREE.BufferGeometry();
        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);

        for (let i = 0; i < count; i++) {
          const pipeOffset = i % 2 === 0 ? -0.42 : 0.42;
          positions[i * 3] = pipeOffset + (Math.random() - 0.5) * 0.14;
          positions[i * 3 + 1] = 0.28 + Math.random() * 0.14;
          positions[i * 3 + 2] = 2.25 + Math.random() * 2.4;

          colors[i * 3] = 0.2;
          colors[i * 3 + 1] = 0.85;
          colors[i * 3 + 2] = 1.0;
        }

        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

        const mat = new THREE.PointsMaterial({
          size: 0.26,
          vertexColors: true,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });

        this.nitroParticles = new THREE.Points(geo, mat);
        this.car?.add(this.nitroParticles);
      },

      buildTrafficVehicleMesh(colorHex: number, kind: TrafficKind, idx: number): { mesh: THREE.Group; wheels: THREE.Group[]; halfW: number; halfL: number } {
        const carGroup = new THREE.Group();
        const wheels: THREE.Group[] = [];

        const shadowTex = createContactShadowTexture();
        this.disposableTextures.push(shadowTex);

        const dims =
          kind === 'suv'
            ? { len: 4.5, w: 2.02, bodyH: 0.96, cabinH: 1.48, halfW: 1.84, halfL: 3.95 }
            : kind === 'sedan'
              ? { len: 4.3, w: 1.92, bodyH: 0.78, cabinH: 1.24, halfW: 1.80, halfL: 3.80 }
              : { len: 4.1, w: 1.94, bodyH: 0.72, cabinH: 1.15, halfW: 1.80, halfL: 3.70 };

        const contactShadow = new THREE.Mesh(
          new THREE.PlaneGeometry(dims.w + 0.55, dims.len + 0.65),
          new THREE.MeshBasicMaterial({
            map: shadowTex,
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1
          })
        );
        contactShadow.rotation.x = -Math.PI / 2;
        contactShadow.position.y = 0.025;
        carGroup.add(contactShadow);

        const paintMat = new THREE.MeshPhysicalMaterial({
          color: colorHex,
          metalness: 0.72,
          roughness: 0.2,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.25
        });
        applyCarPaintShader(paintMat, `traffic_${idx}`, 0.07);

        const halfLen = dims.len / 2;
        const hullProfile: Array<[number, number]> =
          kind === 'suv'
            ? [
                [-halfLen, 0.28],
                [-halfLen + 0.1, dims.bodyH * 0.78],
                [-halfLen + 0.85, dims.bodyH],
                [halfLen - 0.15, dims.bodyH],
                [halfLen, 0.7],
                [halfLen - 0.06, 0.28]
              ]
            : [
                [-halfLen, 0.26],
                [-halfLen + 0.08, dims.bodyH * 0.72],
                [-halfLen + 0.88, dims.bodyH],
                [halfLen - 0.22, dims.bodyH + 0.04],
                [halfLen, 0.62],
                [halfLen - 0.08, 0.26]
              ];

        const hull = new THREE.Mesh(createExtrudedCarHullGeometry(dims.len, dims.w, hullProfile, 0.07), paintMat);
        hull.castShadow = !this.isSoftwareGl;
        hull.receiveShadow = true;
        carGroup.add(hull);

        const cabinProfile: Array<[number, number]> =
          kind === 'suv'
            ? [
                [-0.95, dims.bodyH - 0.08],
                [-0.42, dims.cabinH],
                [1.45, dims.cabinH],
                [1.92, dims.bodyH - 0.05]
              ]
            : [
                [-1.05, dims.bodyH - 0.06],
                [-0.38, dims.cabinH],
                [0.62, dims.cabinH],
                [1.42, dims.bodyH - 0.04]
              ];

        const glassMat = new THREE.MeshPhysicalMaterial({
          color: 0x111827,
          metalness: 0.25,
          roughness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.35
        });
        const cabin = new THREE.Mesh(createExtrudedCarHullGeometry(dims.len * 0.6, dims.w * 0.76, cabinProfile, 0.05), glassMat);
        cabin.castShadow = !this.isSoftwareGl;
        carGroup.add(cabin);

        // Trim / Bumpers / Taillights / Headlights
        const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });
        const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(dims.w * 0.94, 0.16, 0.14), trimMat);
        rearBumper.position.set(0, 0.34, halfLen + 0.01);
        carGroup.add(rearBumper);

        const tailMat = new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xdc2626,
          emissiveIntensity: 1.2
        });
        const tlGeo = new THREE.BoxGeometry(0.42, 0.11, 0.06);
        const tlL = new THREE.Mesh(tlGeo, tailMat);
        tlL.position.set(-dims.w * 0.33, dims.bodyH * 0.76, halfLen + 0.02);
        const tlR = new THREE.Mesh(tlGeo, tailMat);
        tlR.position.set(dims.w * 0.33, dims.bodyH * 0.76, halfLen + 0.02);
        carGroup.add(tlL, tlR);

        // 4 Alloy Wheels
        const tireMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.85 });
        const rimMat = new THREE.MeshStandardMaterial({ color: 0xdbe4f0, metalness: 0.88, roughness: 0.22 });
        const caliperMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.35 });
        const wheelR = kind === 'suv' ? 0.42 : 0.36;
        const wheelOffsets: Array<[number, number, number]> = [
          [-dims.w * 0.49, wheelR, -dims.len * 0.31],
          [dims.w * 0.49, wheelR, -dims.len * 0.31],
          [-dims.w * 0.49, wheelR, dims.len * 0.31],
          [dims.w * 0.49, wheelR, dims.len * 0.31]
        ];
        for (const pos of wheelOffsets) {
          const wMesh = createAlloyWheelGroup(wheelR, 0.27, tireMat, rimMat, caliperMat);
          wMesh.position.set(pos[0], pos[1], pos[2]);
          carGroup.add(wMesh);
          wheels.push(wMesh);
        }

        return { mesh: carGroup, wheels, halfW: dims.halfW, halfL: dims.halfL };
      },

      spawnTrafficCars() {
        this.trafficCars = [];
        const palette: Array<{ color: number; kind: TrafficKind }> = [
          { color: 0x1d4ed8, kind: 'coupe' },  //Cobalt Blue
          { color: 0xf8fafc, kind: 'sedan' },  // Pearl White
          { color: 0x059669, kind: 'suv' },    // Emerald
          { color: 0xeab308, kind: 'coupe' },  // Sunburst Yellow
          { color: 0x475569, kind: 'sedan' },  // Metallic Slate
          { color: 0xea580c, kind: 'coupe' },  // McLaren Orange
          { color: 0x7c3aed, kind: 'suv' }     // Royal Violet
        ];
        const lanes = [-5.2, -2.6, 0, 2.6, 5.2];

        for (let i = 0; i < 7; i++) {
          const spec = palette[i % palette.length];
          const built = this.buildTrafficVehicleMesh(spec.color, spec.kind, i);

          const lane = lanes[(i * 2 + 1) % lanes.length];
          const z = -72 - i * 44 - Math.random() * 14;
          built.mesh.position.set(lane, 0, z);

          this.scene?.add(built.mesh);
          this.trafficCars.push({
            mesh: built.mesh,
            wheels: built.wheels,
            speed: 62 + Math.random() * 38,
            lane,
            z,
            halfW: built.halfW,
            halfL: built.halfL,
            kind: spec.kind
          });
        }
      },

      initAudioEngine() {
        try {
          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioContextClass) {
            this.audioCtx = new AudioContextClass();
            this.engineOsc = this.audioCtx.createOscillator();
            this.engineGain = this.audioCtx.createGain();

            this.engineOsc.type = 'sawtooth';
            this.engineOsc.frequency.setValueAtTime(52, this.audioCtx.currentTime);

            const filter = this.audioCtx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(480, this.audioCtx.currentTime);

            this.engineGain.gain.setValueAtTime(this.audioEnabled ? 0.07 : 0, this.audioCtx.currentTime);

            this.engineOsc.connect(filter);
            filter.connect(this.engineGain);
            this.engineGain.connect(this.audioCtx.destination);
            this.engineOsc.start();
          }
        } catch {
          // Audio blocked or headless
        }
      },

      resumeAudio() {
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
      },

      bindInputEvents() {
        if (this.keyDownHandler) window.removeEventListener('keydown', this.keyDownHandler);
        if (this.keyUpHandler) window.removeEventListener('keyup', this.keyUpHandler);

        this.keyDownHandler = (e: KeyboardEvent) => {
          if (isScreenLockedOrAuth()) {
            this.keys = { up: false, down: false, left: false, right: false, nitro: false };
            return;
          }
          const target = (e.target as HTMLElement | null) || (document.activeElement as HTMLElement | null);
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
            return;
          }
          this.resumeAudio();
          const k = e.key.toLowerCase();
          if (k === 'w' || k === 'arrowup' || e.code === 'ArrowUp' || e.code === 'KeyW') this.keys.up = true;
          if (k === 's' || k === 'arrowdown' || e.code === 'ArrowDown' || e.code === 'KeyS') this.keys.down = true;
          if (k === 'a' || k === 'arrowleft' || e.code === 'ArrowLeft' || e.code === 'KeyA') this.keys.left = true;
          if (k === 'd' || k === 'arrowright' || e.code === 'ArrowRight' || e.code === 'KeyD') this.keys.right = true;
          if (k === ' ' || k === 'shift' || e.code === 'Space') this.keys.nitro = true;
          if (k === 'c' || e.code === 'KeyC') this.toggleCamera();
          if ((k === 'r' || e.code === 'KeyR') && this.isGameOver) this.restart();
        };

        this.keyUpHandler = (e: KeyboardEvent) => {
          const k = e.key.toLowerCase();
          if (k === 'w' || k === 'arrowup') this.keys.up = false;
          if (k === 's' || k === 'arrowdown') this.keys.down = false;
          if (k === 'a' || k === 'arrowleft') this.keys.left = false;
          if (k === 'd' || k === 'arrowright') this.keys.right = false;
          if (k === ' ' || k === 'shift') this.keys.nitro = false;
        };

        window.addEventListener('keydown', this.keyDownHandler);
        window.addEventListener('keyup', this.keyUpHandler);
      },

      toggleCamera() {
        this.cameraMode = this.cameraMode === 'chase' ? 'hood' : 'chase';
        const btn = document.getElementById('racer-cam-btn');
        if (btn) btn.innerText = `📷 Camera: ${this.cameraMode === 'chase' ? 'Chase' : 'Cockpit'}`;
      },

      toggleAudio() {
        this.audioEnabled = !this.audioEnabled;
        if (this.engineGain && this.audioCtx) {
          this.engineGain.gain.setValueAtTime(this.audioEnabled ? 0.07 : 0, this.audioCtx.currentTime);
        }
        const btn = document.getElementById('racer-audio-btn');
        if (btn) btn.innerText = `🔊 Sound: ${this.audioEnabled ? 'ON' : 'MUTED'}`;
      },

      animate() {
        this.animFrameId = requestAnimationFrame(() => this.animate());
        const dt = Math.min(this.clock.getDelta(), 0.05);
        this.updatePhysics(dt);
        if (this.renderer && this.scene && this.camera) {
          this.renderer.render(this.scene, this.camera);
        }
      },

      updateHighScoreUI() {
        const hsEl = this.hudRefs.highScore || document.getElementById('racer-highscore-val');
        if (hsEl) hsEl.innerText = this.highScore.toLocaleString();
        const finalHsEl = this.hudRefs.finalHighScore || document.getElementById('racer-final-highscore');
        if (finalHsEl) finalHsEl.innerText = this.highScore.toLocaleString();
      },

      updatePhysics(dt: number) {
        if (this.isGameOver || !this.car || !this.camera) return;

        // Normalize frame rate step around 60fps equivalent while clamping spikes
        const step = dt * 60;
        const canDrive = this.racePhase === 'racing';

        // 1. Acceleration, Braking & Countdown Grid Hold
        const isBoosting = canDrive && this.keys.nitro && this.nitro > 0 && this.speed > 30;
        const accel = isBoosting ? 1.65 : 0.92;
        const drag = 0.36;
        const maxKmh = isBoosting ? 275 : this.maxSpeed;

        if (!canDrive) {
          this.speed = 0;
        } else if (this.keys.up) {
          this.speed = Math.min(maxKmh, this.speed + accel * step);
        } else if (this.keys.down) {
          this.speed = Math.max(-25, this.speed - 1.9 * step);
        } else {
          if (this.speed > 0) this.speed = Math.max(0, this.speed - drag * step);
          else if (this.speed < 0) this.speed = Math.min(0, this.speed + drag * step);
        }

        // Nitro depletion & regeneration
        if (isBoosting) {
          this.nitro = Math.max(0, this.nitro - 0.42 * step);
          if (this.nitroParticles) (this.nitroParticles.material as THREE.PointsMaterial).opacity = 0.9;
        } else {
          this.nitro = Math.min(100, this.nitro + 0.12 * step);
          if (this.nitroParticles) (this.nitroParticles.material as THREE.PointsMaterial).opacity = 0.0;
        }

        // 2. Smooth Damped Steering & Body Roll
        let targetYaw = 0;
        let targetRoll = 0;
        let targetWheelTurn = 0;

        if (canDrive) {
          const steerSpeed = 0.082 * Math.min(1.0, (Math.abs(this.speed) + 18) / 100) * step;
          if (this.keys.left) {
            this.carX = Math.max(-7.55, this.carX - steerSpeed);
            targetYaw = 0.18;
            targetRoll = 0.065;
            targetWheelTurn = 0.28;
          } else if (this.keys.right) {
            this.carX = Math.min(7.55, this.carX + steerSpeed);
            targetYaw = -0.18;
            targetRoll = -0.065;
            targetWheelTurn = -0.28;
          }
        }

        this.car.rotation.y = THREE.MathUtils.damp(this.car.rotation.y, targetYaw, 10, dt);
        this.car.rotation.z = THREE.MathUtils.damp(this.car.rotation.z, targetRoll, 10, dt);
        this.car.position.x = this.carX;

        for (const pivot of this.frontWheelSteers) {
          pivot.rotation.y = THREE.MathUtils.damp(pivot.rotation.y, targetWheelTurn, 14, dt);
        }

        // 3. Spinning Wheels (Player & Traffic)
        const wheelRot = -(this.speed / 3.6) * dt * 2.5;
        for (const w of this.wheels) {
          w.rotation.x += wheelRot;
        }

        // 4. Taillight Brake Glow
        if (this.taillightMesh) {
          const mat = this.taillightMesh.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = this.keys.down ? 4.8 : 1.6;
        }

        // 5. Infinite Highway Scrolling & Score Accumulation
        const forwardDelta = (this.speed / 3.6) * dt * 2.8;
        if (canDrive && this.speed > 0.5) {
          this.distance += forwardDelta * 3.8;
          this.score += Math.round(this.speed * 0.032 * step);
          if (this.score > this.highScore) {
            this.highScore = this.score;
            this.beatenHighScoreThisRun = true;
            saveHighScore(this.highScore);
            this.updateHighScoreUI();
          }
        }

        const segmentLength = 80;
        const totalRoadLength = this.roadSegments.length * segmentLength;
        for (const seg of this.roadSegments) {
          seg.position.z += forwardDelta;
          if (seg.position.z > 40) {
            seg.position.z -= totalRoadLength;
          }
        }

        // 6. Traffic AI Cars (coast gently during countdown so grid stays fair)
        const lanes = [-5.2, -2.6, 0, 2.6, 5.2];
        for (const tc of this.trafficCars) {
          const tcWheelSpin = -(tc.speed / 3.6) * dt * 2.4;
          for (const tw of tc.wheels) tw.rotation.x += tcWheelSpin;

          if (!canDrive) continue;

          const relativeSpeed = ((this.speed - tc.speed) / 3.6) * dt * 2.8;
          tc.mesh.position.z += relativeSpeed;

          if (tc.mesh.position.z > 22) {
            tc.mesh.position.z = -245 - Math.random() * 65;
            tc.mesh.position.x = lanes[Math.floor(Math.random() * lanes.length)];
            this.overtakes++;
            this.score += 150;
            if (this.score > this.highScore) {
              this.highScore = this.score;
              this.beatenHighScoreThisRun = true;
              saveHighScore(this.highScore);
              this.updateHighScoreUI();
            }
            const otEl = this.hudRefs.overtake || document.getElementById('racer-overtake-val');
            if (otEl) otEl.innerText = String(this.overtakes);
          }

          // Hitbox collision check
          const dx = Math.abs(tc.mesh.position.x - this.carX);
          const dz = Math.abs(tc.mesh.position.z - this.car.position.z);
          if (dx < tc.halfW && dz < tc.halfL) {
            this.handleCrash('High-speed collision with rival vehicle');
            return;
          }
        }

        // Guardrail impact check
        if (canDrive && Math.abs(this.carX) >= 7.45 && this.speed > 80) {
          this.handleCrash('Impact with highway safety barrier');
          return;
        }

        // Keep sun shadow frustum tracking player lane cleanly
        if (this.sunLight) {
          this.sunLight.target.position.set(this.carX * 0.5, 0, -14);
          this.sunLight.position.set(this.carX * 0.5 + 36, 48, -76);
        }

        // 7. Smooth Chase / Cockpit Camera + Dynamic FOV Speed Cue
        const targetFov = isBoosting ? 74 : 62 + (Math.max(0, this.speed) / this.maxSpeed) * 7;
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
        this.camera.updateProjectionMatrix();

        if (this.cameraMode === 'chase') {
          const desiredX = this.carX * 0.72;
          const desiredY = 3.9 + (Math.max(0, this.speed) / maxKmh) * 0.45;
          const desiredZ = 8.4 - (isBoosting ? 1.1 : 0);
          this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, desiredX, 11, dt);
          this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, desiredY, 10, dt);
          this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, desiredZ, 10, dt);
          this.camera.lookAt(this.carX * 0.35, 1.15, -24);
        } else {
          this.camera.position.set(this.carX, 1.14, -0.35);
          this.camera.lookAt(this.carX, 0.95, -45);
        }

        // 8. Engine RPM Audio (including revving during Get.. Set..)
        if (this.audioEnabled && this.engineOsc && this.audioCtx) {
          const revOffset = !canDrive && this.keys.up ? 75 : 0;
          const targetFreq = 46 + (Math.max(0, this.speed) / maxKmh) * 165 + (isBoosting ? 42 : 0) + revOffset;
          this.engineOsc.frequency.setTargetAtTime(targetFreq, this.audioCtx.currentTime, 0.05);
        }

        // 9. Update HUD
        this.updateHUD(isBoosting);
      },

      updateHUD(isBoosting: boolean) {
        const speedEl = this.hudRefs.speed;
        const gearEl = this.hudRefs.gear;
        const scoreEl = this.hudRefs.score;
        const distEl = this.hudRefs.dist;
        const nitroBar = this.hudRefs.nitroBar;
        const nitroPct = this.hudRefs.nitroPct;

        const displaySpeed = Math.max(0, Math.round(this.speed));
        if (speedEl) speedEl.innerText = String(displaySpeed);

        if (gearEl) {
          if (this.speed < 0) gearEl.innerText = 'REV';
          else if (this.speed < 40) gearEl.innerText = 'GEAR 1';
          else if (this.speed < 85) gearEl.innerText = 'GEAR 2';
          else if (this.speed < 135) gearEl.innerText = 'GEAR 3';
          else if (this.speed < 185) gearEl.innerText = 'GEAR 4';
          else if (this.speed < 230) gearEl.innerText = 'GEAR 5';
          else gearEl.innerText = 'GEAR 6';
        }

        if (scoreEl) scoreEl.innerText = this.score.toLocaleString();
        if (distEl) distEl.innerText = `${Math.round(this.distance / 10).toLocaleString()} m`;

        if (nitroBar) {
          nitroBar.style.width = `${this.nitro}%`;
          nitroBar.className = isBoosting
            ? 'h-full bg-gradient-to-r from-amber-400 to-rose-500'
            : 'h-full bg-gradient-to-r from-blue-500 to-cyan-400';
        }
        if (nitroPct) nitroPct.innerText = `${Math.round(this.nitro)}%`;
      },

      handleCrash(reason: string) {
        this.isGameOver = true;
        this.clearCountdownTimers();
        if (this.hudRefs.countdownOverlay) this.hudRefs.countdownOverlay.classList.add('hidden');

        if (this.score > this.highScore) {
          this.highScore = this.score;
          this.beatenHighScoreThisRun = true;
          saveHighScore(this.highScore);
        }

        if (this.hudRefs.crashOverlay) this.hudRefs.crashOverlay.classList.remove('hidden');
        if (this.hudRefs.crashReason) this.hudRefs.crashReason.innerText = reason;
        if (this.hudRefs.finalDist) this.hudRefs.finalDist.innerText = `${Math.round(this.distance / 10).toLocaleString()} m`;
        if (this.hudRefs.finalScore) this.hudRefs.finalScore.innerText = this.score.toLocaleString();
        if (this.hudRefs.finalHighScore) this.hudRefs.finalHighScore.innerText = this.highScore.toLocaleString();
        if (this.hudRefs.finalOvertakes) this.hudRefs.finalOvertakes.innerText = String(this.overtakes);
        if (this.hudRefs.newRecordBanner) {
          if (this.beatenHighScoreThisRun && this.score > 0) {
            this.hudRefs.newRecordBanner.classList.remove('hidden');
          } else {
            this.hudRefs.newRecordBanner.classList.add('hidden');
          }
        }
        this.updateHighScoreUI();

        // Crash audio thud
        if (this.audioEnabled && this.audioCtx) {
          try {
            const crashOsc = this.audioCtx.createOscillator();
            const crashGain = this.audioCtx.createGain();
            crashOsc.type = 'square';
            crashOsc.frequency.setValueAtTime(85, this.audioCtx.currentTime);
            crashOsc.frequency.exponentialRampToValueAtTime(20, this.audioCtx.currentTime + 0.4);
            crashGain.gain.setValueAtTime(0.35, this.audioCtx.currentTime);
            crashGain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.4);
            crashOsc.connect(crashGain);
            crashGain.connect(this.audioCtx.destination);
            crashOsc.start();
            crashOsc.stop(this.audioCtx.currentTime + 0.45);
          } catch {}
        }
      },

      restart() {
        this.isGameOver = false;
        this.speed = 0;
        this.nitro = 100;
        this.carX = 0;
        this.distance = 0;
        this.score = 0;
        this.overtakes = 0;
        this.beatenHighScoreThisRun = false;

        if (this.car) {
          this.car.position.set(0, 0, 0);
          this.car.rotation.set(0, 0, 0);
        }

        if (this.hudRefs.crashOverlay) this.hudRefs.crashOverlay.classList.add('hidden');

        // Reset traffic cars ahead of starting grid
        const lanes = [-5.2, -2.6, 0, 2.6, 5.2];
        this.trafficCars.forEach((tc: TrafficCar, idx: number) => {
          tc.mesh.position.set(lanes[(idx * 2 + 1) % lanes.length], 0, -72 - idx * 44);
        });

        if (this.hudRefs.overtake) this.hudRefs.overtake.innerText = '0';
        this.updateHUD(false);
        this.updateHighScoreUI();
        this.clock.getDelta();
        this.startCountdown();
      },

      handleResize() {
        if (!this.container || !this.renderer || !this.camera) return;
        const w = this.container.clientWidth;
        const h = this.container.clientHeight;
        if (w <= 0 || h <= 0) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
      }
    };

    setTimeout(() => {
      (window as any).MashRacerCtrl.init();
    }, 60);
  },
  onClose() {
    const ctrl = (window as any).MashRacerCtrl;
    if (!ctrl) return;
    ctrl.clearCountdownTimers?.();
    if (ctrl.animFrameId) {
      cancelAnimationFrame(ctrl.animFrameId);
      ctrl.animFrameId = 0;
    }
    if (ctrl.resizeHandler) {
      window.removeEventListener('resize', ctrl.resizeHandler);
      ctrl.resizeHandler = null;
    }
    if (ctrl.keyDownHandler) {
      window.removeEventListener('keydown', ctrl.keyDownHandler);
      ctrl.keyDownHandler = null;
    }
    if (ctrl.keyUpHandler) {
      window.removeEventListener('keyup', ctrl.keyUpHandler);
      ctrl.keyUpHandler = null;
    }

    if (ctrl.scene) {
      ctrl.scene.traverse((obj: THREE.Object3D) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const mat of mats) {
          if (mat) mat.dispose();
        }
      });
      ctrl.scene = null;
    }

    if (ctrl.disposableTextures) {
      for (const tex of ctrl.disposableTextures) {
        try { tex.dispose(); } catch {}
      }
      ctrl.disposableTextures = [];
    }

    if (ctrl.envRenderTarget) {
      try { ctrl.envRenderTarget.dispose(); } catch {}
      ctrl.envRenderTarget = null;
    }

    if (ctrl.renderer) {
      try { ctrl.renderer.dispose(); } catch {}
      ctrl.renderer = null;
    }
    ctrl.camera = null;

    if (ctrl.engineOsc) {
      try { ctrl.engineOsc.stop(); } catch {}
      ctrl.engineOsc = null;
    }
    if (ctrl.audioCtx) {
      try { ctrl.audioCtx.close(); } catch {}
      ctrl.audioCtx = null;
    }
  }
};
