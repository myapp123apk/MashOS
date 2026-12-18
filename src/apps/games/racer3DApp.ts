// 3D Speed Racer Application for MashOS
// Hyper-realistic 3D Racing Experience built with Three.js, PBR Materials, Dynamic Lighting, and Web Audio Engine
import * as THREE from 'three';
import type { AppDefinition } from '../../core/types.ts';
import { isScreenLockedOrAuth } from '../../core/utils.ts';

export const racer3DApp: AppDefinition = {
  id: 'racer',
  name: '3D Speed Racer',
  icon: 'gauge',
  width: '840px',
  height: '620px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none relative overflow-hidden" id="mash-racer-root">
        <!-- Top Navigation Bar -->
        <div class="h-10 bg-slate-900/90 border-b border-slate-800 px-3 flex items-center justify-between z-20 shrink-0 backdrop-blur-md">
          <div class="flex items-center space-x-2">
            <span class="text-base">🏎️</span>
            <span class="font-bold text-xs text-white tracking-wider uppercase">3D Speed Racer • Grand Prix</span>
            <span class="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">PBR 3D</span>
          </div>

          <!-- Quick Controls -->
          <div class="flex items-center space-x-2">
            <button onclick="window.MashRacerCtrl.toggleCamera()" id="racer-cam-btn"
              class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition cursor-pointer flex items-center space-x-1">
              <span>📷 Camera: Chase</span>
            </button>
            <button onclick="window.MashRacerCtrl.toggleAudio()" id="racer-audio-btn"
              class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition cursor-pointer flex items-center space-x-1">
              <span>🔊 Sound: ON</span>
            </button>
            <button onclick="window.MashRacerCtrl.restart()"
              class="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-xs transition cursor-pointer shadow-xs">
              Restart
            </button>
          </div>
        </div>

        <!-- 3D WebGL Canvas Viewport -->
        <div class="flex-1 relative w-full h-full bg-black overflow-hidden" id="racer-canvas-container">
          <!-- Canvas injected here -->

          <!-- Real-time HUD Dashboard Overlay -->
          <div class="absolute top-4 left-4 z-10 flex flex-col space-y-2 pointer-events-none">
            <!-- Speedometer Card -->
            <div class="bg-slate-950/80 backdrop-blur-md border border-slate-700/80 rounded-2xl p-3 shadow-2xl flex items-baseline space-x-2">
              <span class="text-3xl font-black font-mono tracking-tighter text-white" id="racer-speed-val">0</span>
              <span class="text-xs font-bold text-sky-400 font-mono uppercase">KM/H</span>
              <span class="text-[10px] text-slate-400 font-mono ml-2 border-l border-slate-700 pl-2" id="racer-gear-val">GEAR 1</span>
            </div>

            <!-- Score & Distance -->
            <div class="bg-slate-950/80 backdrop-blur-md border border-slate-700/80 rounded-2xl px-3 py-2 shadow-2xl flex items-center space-x-4 text-xs font-mono">
              <div>
                <div class="text-[9px] text-slate-400 uppercase">Score</div>
                <div class="text-amber-400 font-bold" id="racer-score-val">0</div>
              </div>
              <div class="border-l border-slate-700 pl-3">
                <div class="text-[9px] text-slate-400 uppercase">Distance</div>
                <div class="text-white font-bold" id="racer-dist-val">0 m</div>
              </div>
              <div class="border-l border-slate-700 pl-3">
                <div class="text-[9px] text-slate-400 uppercase">Overtakes</div>
                <div class="text-emerald-400 font-bold" id="racer-overtake-val">0</div>
              </div>
            </div>
          </div>

          <!-- Nitro Boost Gauge -->
          <div class="absolute top-4 right-4 z-10 bg-slate-950/80 backdrop-blur-md border border-slate-700/80 rounded-2xl p-3 shadow-2xl pointer-events-none w-36">
            <div class="flex items-center justify-between text-[10px] font-bold font-mono text-cyan-400 mb-1">
              <span>⚡ NITRO BOOST</span>
              <span id="racer-nitro-pct">100%</span>
            </div>
            <div class="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700">
              <div id="racer-nitro-bar" class="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-75" style="width: 100%;"></div>
            </div>
            <div class="text-[9px] text-slate-400 mt-1 font-mono text-right">Hold SPACE / BOOST</div>
          </div>

          <!-- Crash / Game Over Overlay -->
          <div id="racer-crash-overlay" class="hidden absolute inset-0 bg-red-950/80 backdrop-blur-md z-30 flex flex-col items-center justify-center p-6 text-center select-none">
            <div class="text-5xl mb-2">💥</div>
            <h2 class="text-2xl font-black text-white tracking-wider uppercase mb-1">Vehicle Totaled!</h2>
            <p class="text-xs text-rose-300 max-w-sm mb-4" id="racer-crash-reason">High speed collision with rival vehicle</p>
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 mb-6 flex items-center space-x-6 text-xs font-mono">
              <div><span class="text-slate-400">Total Distance:</span> <b class="text-white" id="racer-final-dist">0 m</b></div>
              <div><span class="text-slate-400">Final Score:</span> <b class="text-amber-400" id="racer-final-score">0</b></div>
            </div>
            <button onclick="window.MashRacerCtrl.restart()"
              class="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-2xl font-bold text-sm shadow-xl transition cursor-pointer hover:scale-105 active:scale-95">
              Race Again (R)
            </button>
          </div>

          <!-- On-screen Touch Controls (For tablets / touch screens) -->
          <div class="absolute bottom-4 inset-x-4 z-10 flex items-end justify-between pointer-events-none">
            <!-- Steering Left / Right -->
            <div class="flex items-center space-x-3 pointer-events-auto">
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.left = true" ontouchend="window.MashRacerCtrl.keys.left = false" ontouchcancel="window.MashRacerCtrl.keys.left = false"
                class="w-14 h-14 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-slate-700 active:bg-blue-600 text-white text-xl flex items-center justify-center shadow-2xl transition select-none touch-none">
                ◀
              </button>
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.right = true" ontouchend="window.MashRacerCtrl.keys.right = false" ontouchcancel="window.MashRacerCtrl.keys.right = false"
                class="w-14 h-14 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-slate-700 active:bg-blue-600 text-white text-xl flex items-center justify-center shadow-2xl transition select-none touch-none">
                ▶
              </button>
            </div>

            <!-- Accelerate, Brake, Nitro -->
            <div class="flex items-center space-x-3 pointer-events-auto">
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.nitro = true" ontouchend="window.MashRacerCtrl.keys.nitro = false" ontouchcancel="window.MashRacerCtrl.keys.nitro = false"
                class="w-14 h-14 rounded-2xl bg-cyan-600/80 backdrop-blur-md border border-cyan-400/80 active:bg-cyan-500 text-white font-black text-xs flex flex-col items-center justify-center shadow-2xl transition select-none touch-none">
                <span>⚡</span>
                <span class="text-[9px]">NITRO</span>
              </button>
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.down = true" ontouchend="window.MashRacerCtrl.keys.down = false" ontouchcancel="window.MashRacerCtrl.keys.down = false"
                class="w-14 h-14 rounded-2xl bg-rose-600/80 backdrop-blur-md border border-rose-400 active:bg-rose-500 text-white text-xs font-bold flex flex-col items-center justify-center shadow-2xl transition select-none touch-none">
                <span>BRAKE</span>
              </button>
              <button ontouchstart="window.MashRacerCtrl.resumeAudio?.(); window.MashRacerCtrl.keys.up = true" ontouchend="window.MashRacerCtrl.keys.up = false" ontouchcancel="window.MashRacerCtrl.keys.up = false"
                class="w-16 h-16 rounded-2xl bg-emerald-600/80 backdrop-blur-md border border-emerald-400 active:bg-emerald-500 text-white text-sm font-black flex flex-col items-center justify-center shadow-2xl transition select-none touch-none">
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
      car: null as THREE.Group | null,
      wheels: [] as THREE.Mesh[],
      headlightSpot: null as THREE.SpotLight | null,
      taillightMesh: null as THREE.Mesh | null,
      roadSegments: [] as THREE.Group[],
      trafficCars: [] as Array<{ mesh: THREE.Group; speed: number; lane: number; z: number }>,
      nitroParticles: null as THREE.Points | null,

      // Game state
      speed: 0,
      maxSpeed: 230,
      nitro: 100,
      isBoosting: false,
      carX: 0,
      carZ: 0,
      distance: 0,
      score: 0,
      overtakes: 0,
      cameraMode: 'chase' as 'chase' | 'hood',
      audioEnabled: true,
      audioCtx: null as AudioContext | null,
      engineOsc: null as OscillatorNode | null,
      engineGain: null as GainNode | null,
      isGameOver: false,
      animFrameId: 0,
      resizeHandler: null as (() => void) | null,
      keyDownHandler: null as ((e: KeyboardEvent) => void) | null,
      keyUpHandler: null as ((e: KeyboardEvent) => void) | null,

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

        const width = this.container.clientWidth || 800;
        const height = this.container.clientHeight || 540;

        // 1. SCENE SETUP
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x0a0e1a);
        this.scene.fog = new THREE.FogExp2(0x0a0e1a, 0.007);

        // 2. CAMERA
        this.camera = new THREE.PerspectiveCamera(65, width / height, 0.1, 1000);
        this.camera.position.set(0, 4.5, 9);

        // 3. RENDERER
        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.1;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        this.container.innerHTML = '';
        this.container.appendChild(this.renderer.domElement);

        // 4. LIGHTING RIG
        const hemiLight = new THREE.HemisphereLight(0x4466aa, 0x111122, 0.8);
        this.scene.add(hemiLight);

        const sunLight = new THREE.DirectionalLight(0xfff0dd, 1.4);
        sunLight.position.set(30, 60, 40);
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.width = 1024;
        sunLight.shadow.mapSize.height = 1024;
        sunLight.shadow.camera.near = 10;
        sunLight.shadow.camera.far = 150;
        sunLight.shadow.camera.left = -25;
        sunLight.shadow.camera.right = 25;
        sunLight.shadow.camera.top = 25;
        sunLight.shadow.camera.bottom = -25;
        this.scene.add(sunLight);

        // 5. BUILD HIGHWAY AND ROADS
        this.buildRoadSegments();

        // 6. BUILD PLAYER SPORTS CAR
        this.buildPlayerCar();

        // 7. BUILD PARTICLES & NITRO SYSTEM
        this.buildNitroParticles();

        // 8. SPAWN TRAFFIC
        this.spawnTrafficCars();

        // 9. INPUT LISTENERS
        this.bindInputEvents();

        // 10. AUDIO INITIALIZATION
        this.initAudioEngine();

        // 11. START ANIMATION LOOP
        this.animate();

        if (this.resizeHandler) window.removeEventListener('resize', this.resizeHandler);
        this.resizeHandler = () => this.handleResize();
        window.addEventListener('resize', this.resizeHandler);
      },

      buildPlayerCar() {
        this.car = new THREE.Group();

        // Car Body: Sleek aerodynamic carbon composite supercar chassis
        const bodyGeo = new THREE.BoxGeometry(2.1, 0.65, 4.4);
        const bodyMat = new THREE.MeshPhysicalMaterial({
          color: 0xdd1122, // Ferrari Corsa Red
          metalness: 0.9,
          roughness: 0.15,
          clearcoat: 1.0,
          clearcoatRoughness: 0.08
        });
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.position.y = 0.55;
        body.castShadow = true;
        this.car.add(body);

        // Cockpit / Glass Canopy
        const cabinGeo = new THREE.BoxGeometry(1.6, 0.55, 2.2);
        const glassMat = new THREE.MeshPhysicalMaterial({
          color: 0x111827,
          metalness: 0.3,
          roughness: 0.1,
          transmission: 0.6,
          transparent: true,
          opacity: 0.85
        });
        const cabin = new THREE.Mesh(cabinGeo, glassMat);
        cabin.position.set(0, 0.98, -0.2);
        cabin.castShadow = true;
        this.car.add(cabin);

        // Front Splitter (carbon fiber front wing)
        const splitterGeo = new THREE.BoxGeometry(2.2, 0.08, 0.7);
        const carbonMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
        const splitter = new THREE.Mesh(splitterGeo, carbonMat);
        splitter.position.set(0, 0.25, -2.2);
        this.car.add(splitter);

        // Rear Wing Spoiler
        const wingPostGeo = new THREE.BoxGeometry(0.1, 0.45, 0.15);
        const postL = new THREE.Mesh(wingPostGeo, carbonMat);
        postL.position.set(-0.7, 1.05, 1.9);
        const postR = new THREE.Mesh(wingPostGeo, carbonMat);
        postR.position.set(0.7, 1.05, 1.9);
        this.car.add(postL);
        this.car.add(postR);

        const wingBladeGeo = new THREE.BoxGeometry(2.3, 0.06, 0.5);
        const wingBlade = new THREE.Mesh(wingBladeGeo, carbonMat);
        wingBlade.position.set(0, 1.28, 1.95);
        wingBlade.rotation.x = 0.08;
        this.car.add(wingBlade);

        // 4 Spinning Wheels with Alloy Rims and Rubber Tires
        this.wheels = [];
        const wheelPositions = [
          [-1.15, 0.4, -1.3], // Front Left
          [1.15, 0.4, -1.3],  // Front Right
          [-1.18, 0.42, 1.3], // Rear Left
          [1.18, 0.42, 1.3]   // Rear Right
        ];

        const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 24);
        tireGeo.rotateZ(Math.PI / 2);
        const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.85 });

        const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.36, 12);
        rimGeo.rotateZ(Math.PI / 2);
        const rimMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.9, roughness: 0.2 });

        wheelPositions.forEach(pos => {
          const wheel = new THREE.Mesh(tireGeo, tireMat);
          wheel.castShadow = true;
          const rim = new THREE.Mesh(rimGeo, rimMat);
          wheel.add(rim);
          wheel.position.set(pos[0], pos[1], pos[2]);
          this.wheels.push(wheel);
          this.car?.add(wheel);
        });

        // Headlights (Twin glowing LED lenses + dynamic forward spotlight)
        const lightGeo = new THREE.BoxGeometry(0.35, 0.12, 0.1);
        const headlightMat = new THREE.MeshBasicMaterial({ color: 0x88ccff });
        const hlLeft = new THREE.Mesh(lightGeo, headlightMat);
        hlLeft.position.set(-0.75, 0.55, -2.18);
        const hlRight = new THREE.Mesh(lightGeo, headlightMat);
        hlRight.position.set(0.75, 0.55, -2.18);
        this.car.add(hlLeft);
        this.car.add(hlRight);

        // Forward Dynamic Spotlight casting onto road
        this.headlightSpot = new THREE.SpotLight(0xaaddff, 3.5, 45, Math.PI / 5, 0.5, 1);
        this.headlightSpot.position.set(0, 0.8, -1.5);
        this.headlightSpot.target.position.set(0, 0, -35);
        this.car.add(this.headlightSpot);
        this.car.add(this.headlightSpot.target);

        // Rear Taillights
        const tailGeo = new THREE.BoxGeometry(0.5, 0.1, 0.05);
        const tailMat = new THREE.MeshStandardMaterial({ color: 0xff0022, emissive: 0xff0022, emissiveIntensity: 2.0 });
        this.taillightMesh = new THREE.Mesh(tailGeo, tailMat);
        this.taillightMesh.position.set(0, 0.6, 2.2);
        this.car.add(this.taillightMesh);

        this.car.position.set(0, 0, 0);
        this.scene?.add(this.car);
      },

      buildRoadSegments() {
        this.roadSegments = [];
        const segmentCount = 6;
        const segmentLength = 80;

        for (let i = 0; i < segmentCount; i++) {
          const seg = new THREE.Group();
          seg.position.z = -i * segmentLength;

          // Main Asphalt Highway (3 lanes)
          const roadGeo = new THREE.PlaneGeometry(16, segmentLength);
          roadGeo.rotateX(-Math.PI / 2);
          const roadMat = new THREE.MeshStandardMaterial({
            color: 0x22242a,
            roughness: 0.9,
            metalness: 0.1
          });
          const road = new THREE.Mesh(roadGeo, roadMat);
          road.receiveShadow = true;
          seg.add(road);

          // Center lane dashed lines
          for (let z = -segmentLength / 2; z < segmentLength / 2; z += 6) {
            const dashGeo = new THREE.PlaneGeometry(0.3, 3);
            dashGeo.rotateX(-Math.PI / 2);
            const dashMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
            const dash1 = new THREE.Mesh(dashGeo, dashMat);
            dash1.position.set(-2.6, 0.02, z);
            const dash2 = new THREE.Mesh(dashGeo, dashMat);
            dash2.position.set(2.6, 0.02, z);
            seg.add(dash1);
            seg.add(dash2);
          }

          // Road Curbs (Red and White checkered rumble strips)
          const curbGeo = new THREE.BoxGeometry(0.8, 0.15, segmentLength);
          const curbMat = new THREE.MeshStandardMaterial({ color: 0xdd2222, roughness: 0.7 });
          const curbL = new THREE.Mesh(curbGeo, curbMat);
          curbL.position.set(-8.4, 0.05, 0);
          const curbR = new THREE.Mesh(curbGeo, curbMat);
          curbR.position.set(8.4, 0.05, 0);
          seg.add(curbL);
          seg.add(curbR);

          // Guardrails
          const railGeo = new THREE.BoxGeometry(0.15, 0.7, segmentLength);
          const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.3 });
          const railL = new THREE.Mesh(railGeo, railMat);
          railL.position.set(-9.0, 0.45, 0);
          const railR = new THREE.Mesh(railGeo, railMat);
          railR.position.set(9.0, 0.45, 0);
          seg.add(railL);
          seg.add(railR);

          // Street Lamp Posts
          for (let lp = -30; lp <= 30; lp += 35) {
            const poleGeo = new THREE.CylinderGeometry(0.1, 0.12, 7, 8);
            const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5 });
            const pole = new THREE.Mesh(poleGeo, poleMat);
            pole.position.set(-9.8, 3.5, lp);
            seg.add(pole);

            const armGeo = new THREE.BoxGeometry(2, 0.1, 0.1);
            const arm = new THREE.Mesh(armGeo, poleMat);
            arm.position.set(-8.8, 6.9, lp);
            seg.add(arm);

            const bulbGeo = new THREE.SphereGeometry(0.25, 8, 8);
            const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfffae6 });
            const bulb = new THREE.Mesh(bulbGeo, bulbMat);
            bulb.position.set(-7.9, 6.7, lp);
            seg.add(bulb);
          }

          this.roadSegments.push(seg);
          this.scene?.add(seg);
        }
      },

      buildNitroParticles() {
        const count = 75;
        const geo = new THREE.BufferGeometry();
        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);

        for (let i = 0; i < count; i++) {
          positions[i * 3] = (Math.random() - 0.5) * 0.8;
          positions[i * 3 + 1] = 0.4 + Math.random() * 0.4;
          positions[i * 3 + 2] = 2.0 + Math.random() * 3.0;

          colors[i * 3] = 0.2;
          colors[i * 3 + 1] = 0.8;
          colors[i * 3 + 2] = 1.0;
        }

        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

        const mat = new THREE.PointsMaterial({
          size: 0.25,
          vertexColors: true,
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending
        });

        this.nitroParticles = new THREE.Points(geo, mat);
        this.car?.add(this.nitroParticles);
      },

      spawnTrafficCars() {
        this.trafficCars = [];
        const trafficColors = [0x2563eb, 0x10b981, 0xd97706, 0x9333ea, 0x64748b];
        const lanes = [-5.2, -2.6, 0, 2.6, 5.2];

        for (let i = 0; i < 7; i++) {
          const carGroup = new THREE.Group();
          const color = trafficColors[i % trafficColors.length];

          const bodyGeo = new THREE.BoxGeometry(1.9, 0.7, 3.8);
          const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.5 });
          const body = new THREE.Mesh(bodyGeo, bodyMat);
          body.position.y = 0.5;
          body.castShadow = true;
          carGroup.add(body);

          const roofGeo = new THREE.BoxGeometry(1.5, 0.5, 2.0);
          const roofMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.2 });
          const roof = new THREE.Mesh(roofGeo, roofMat);
          roof.position.set(0, 0.95, -0.2);
          carGroup.add(roof);

          const lane = lanes[Math.floor(Math.random() * lanes.length)];
          const z = -60 - i * 45 - Math.random() * 20;
          carGroup.position.set(lane, 0, z);

          this.scene?.add(carGroup);
          this.trafficCars.push({
            mesh: carGroup,
            speed: 50 + Math.random() * 40,
            lane,
            z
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
            this.engineOsc.frequency.setValueAtTime(55, this.audioCtx.currentTime);

            // Lowpass filter for deep muffled roar
            const filter = this.audioCtx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(450, this.audioCtx.currentTime);

            this.engineGain.gain.setValueAtTime(0.08, this.audioCtx.currentTime);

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
          const active = document.activeElement as HTMLElement | null;
          if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
            return;
          }
          this.resumeAudio();
          const k = e.key.toLowerCase();
          if (k === 'w' || k === 'arrowup') this.keys.up = true;
          if (k === 's' || k === 'arrowdown') this.keys.down = true;
          if (k === 'a' || k === 'arrowleft') this.keys.left = true;
          if (k === 'd' || k === 'arrowright') this.keys.right = true;
          if (k === ' ' || k === 'shift') this.keys.nitro = true;
          if (k === 'c') this.toggleCamera();
          if (k === 'r' && this.isGameOver) this.restart();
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
          this.engineGain.gain.setValueAtTime(this.audioEnabled ? 0.08 : 0, this.audioCtx.currentTime);
        }
        const btn = document.getElementById('racer-audio-btn');
        if (btn) btn.innerText = `🔊 Sound: ${this.audioEnabled ? 'ON' : 'MUTED'}`;
      },

      animate() {
        this.animFrameId = requestAnimationFrame(() => this.animate());
        this.updatePhysics();
        if (this.renderer && this.scene && this.camera) {
          this.renderer.render(this.scene, this.camera);
        }
      },

      updatePhysics() {
        if (this.isGameOver || !this.car || !this.camera) return;

        // 1. Acceleration & Deceleration
        const isBoosting = this.keys.nitro && this.nitro > 0 && this.speed > 30;
        const accel = isBoosting ? 1.6 : 0.85;
        const drag = 0.35;
        const maxKmh = isBoosting ? 260 : this.maxSpeed;

        if (this.keys.up) {
          this.speed = Math.min(maxKmh, this.speed + accel);
        } else if (this.keys.down) {
          this.speed = Math.max(-25, this.speed - 1.8); // Braking / Reverse
        } else {
          // Coasting drag
          if (this.speed > 0) this.speed = Math.max(0, this.speed - drag);
          else if (this.speed < 0) this.speed = Math.min(0, this.speed + drag);
        }

        // Nitro depletion & regeneration
        if (isBoosting) {
          this.nitro = Math.max(0, this.nitro - 0.4);
          if (this.nitroParticles) (this.nitroParticles.material as THREE.PointsMaterial).opacity = 0.9;
        } else {
          this.nitro = Math.min(100, this.nitro + 0.1);
          if (this.nitroParticles) (this.nitroParticles.material as THREE.PointsMaterial).opacity = 0.0;
        }

        // 2. Steering & Drift
        const steerSpeed = 0.075 * Math.min(1.0, (Math.abs(this.speed) + 15) / 100);
        if (this.keys.left) {
          this.carX = Math.max(-7.6, this.carX - steerSpeed);
          this.car.rotation.y = Math.min(0.22, this.car.rotation.y + 0.03);
          this.car.rotation.z = Math.min(0.08, this.car.rotation.z + 0.015);
        } else if (this.keys.right) {
          this.carX = Math.min(7.6, this.carX + steerSpeed);
          this.car.rotation.y = Math.max(-0.22, this.car.rotation.y - 0.03);
          this.car.rotation.z = Math.max(-0.08, this.car.rotation.z - 0.015);
        } else {
          this.car.rotation.y *= 0.88;
          this.car.rotation.z *= 0.88;
        }

        this.car.position.x = this.carX;

        // 3. Spinning Wheels
        const wheelRot = (this.speed / 3.6) * 0.04;
        this.wheels.forEach((w: THREE.Mesh) => {
          w.rotation.x += wheelRot;
        });

        // 4. Taillight Glow during brake
        if (this.taillightMesh) {
          const mat = this.taillightMesh.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = this.keys.down ? 4.5 : 1.5;
        }

        // 5. Infinite Road Scrolling
        const forwardDelta = (this.speed / 3.6) * 0.05;
        this.distance += Math.round(forwardDelta * 4);
        this.score += Math.round(this.speed * 0.03);

        const segmentLength = 80;
        const totalRoadLength = this.roadSegments.length * segmentLength;

        this.roadSegments.forEach((seg: THREE.Group) => {
          seg.position.z += forwardDelta;
          if (seg.position.z > 30) {
            seg.position.z -= totalRoadLength;
          }
        });

        // 6. Traffic AI Cars
        this.trafficCars.forEach((tc: { mesh: THREE.Group; speed: number; lane: number; z: number }) => {
          // Traffic moves forward relative to world, but slower than player
          const relativeSpeed = (this.speed - tc.speed) / 3.6 * 0.05;
          tc.mesh.position.z += relativeSpeed;

          // Recycle car if it passes behind
          if (tc.mesh.position.z > 20) {
            tc.mesh.position.z = -240 - Math.random() * 60;
            const lanes = [-5.2, -2.6, 0, 2.6, 5.2];
            tc.mesh.position.x = lanes[Math.floor(Math.random() * lanes.length)];
            this.overtakes++;
            this.score += 150;
            const otEl = document.getElementById('racer-overtake-val');
            if (otEl) otEl.innerText = String(this.overtakes);
          }

          // Collision Detection (Hitbox test)
          const dx = Math.abs(tc.mesh.position.x - this.carX);
          const dz = Math.abs(tc.mesh.position.z - this.car!.position.z);

          if (dx < 1.85 && dz < 3.8) {
            this.handleCrash("High-speed collision with rival vehicle");
          }
        });

        // Guardrail collision check
        if (Math.abs(this.carX) >= 7.5 && this.speed > 80) {
          this.handleCrash("Violent impact with highway safety barrier");
        }

        // 7. Dynamic Camera Follow
        if (this.cameraMode === 'chase') {
          this.camera.position.x = this.carX * 0.7;
          this.camera.position.y = 4.2 + (this.speed / maxKmh) * 0.6;
          this.camera.position.z = 8.5 - (isBoosting ? 1.2 : 0);
          this.camera.lookAt(this.carX * 0.3, 1.2, -20);
        } else {
          // Hood / Cockpit View
          this.camera.position.set(this.carX, 1.1, -0.4);
          this.camera.lookAt(this.carX, 0.9, -40);
        }

        // 8. Audio Pitch Modulation
        if (this.audioEnabled && this.engineOsc && this.audioCtx) {
          const targetFreq = 45 + (this.speed / maxKmh) * 160 + (isBoosting ? 40 : 0);
          this.engineOsc.frequency.setTargetAtTime(targetFreq, this.audioCtx.currentTime, 0.05);
        }

        // 9. Update UI HUD
        this.updateHUD(isBoosting);
      },

      updateHUD(isBoosting: boolean) {
        const speedEl = document.getElementById('racer-speed-val');
        const gearEl = document.getElementById('racer-gear-val');
        const scoreEl = document.getElementById('racer-score-val');
        const distEl = document.getElementById('racer-dist-val');
        const nitroBar = document.getElementById('racer-nitro-bar');
        const nitroPct = document.getElementById('racer-nitro-pct');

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

        if (scoreEl) scoreEl.innerText = String(this.score);
        if (distEl) distEl.innerText = `${(this.distance / 10).toFixed(0)} m`;

        if (nitroBar) {
          nitroBar.style.width = `${this.nitro}%`;
          if (isBoosting) {
            nitroBar.className = "h-full bg-gradient-to-r from-amber-400 to-rose-500 animate-pulse";
          } else {
            nitroBar.className = "h-full bg-gradient-to-r from-blue-500 to-cyan-400";
          }
        }
        if (nitroPct) nitroPct.innerText = `${Math.round(this.nitro)}%`;
      },

      handleCrash(reason: string) {
        this.isGameOver = true;

        const overlay = document.getElementById('racer-crash-overlay');
        const reasonEl = document.getElementById('racer-crash-reason');
        const distEl = document.getElementById('racer-final-dist');
        const scoreEl = document.getElementById('racer-final-score');

        if (overlay) overlay.classList.remove('hidden');
        if (reasonEl) reasonEl.innerText = reason;
        if (distEl) distEl.innerText = `${(this.distance / 10).toFixed(0)} meters`;
        if (scoreEl) scoreEl.innerText = String(this.score);

        // Crash sound
        if (this.audioEnabled && this.audioCtx) {
          try {
            const crashOsc = this.audioCtx.createOscillator();
            const crashGain = this.audioCtx.createGain();
            crashOsc.type = 'square';
            crashOsc.frequency.setValueAtTime(80, this.audioCtx.currentTime);
            crashOsc.frequency.exponentialRampToValueAtTime(20, this.audioCtx.currentTime + 0.4);
            crashGain.gain.setValueAtTime(0.4, this.audioCtx.currentTime);
            crashGain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.4);
            crashOsc.connect(crashGain);
            crashGain.connect(this.audioCtx.destination);
            crashOsc.start();
            crashOsc.stop(this.audioCtx.currentTime + 0.5);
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

        if (this.car) {
          this.car.position.set(0, 0, 0);
          this.car.rotation.set(0, 0, 0);
        }

        const overlay = document.getElementById('racer-crash-overlay');
        if (overlay) overlay.classList.add('hidden');

        // Reset traffic
        const lanes = [-5.2, -2.6, 0, 2.6, 5.2];
        this.trafficCars.forEach((tc: { mesh: THREE.Group; speed: number; lane: number; z: number }, idx: number) => {
          tc.mesh.position.set(lanes[idx % lanes.length], 0, -60 - idx * 45);
        });

        const otEl = document.getElementById('racer-overtake-val');
        if (otEl) otEl.innerText = '0';
      },

      handleResize() {
        if (!this.container || !this.renderer || !this.camera) return;
        const w = this.container.clientWidth;
        const h = this.container.clientHeight;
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
    if (ctrl.renderer) {
      try { ctrl.renderer.dispose(); } catch {}
      ctrl.renderer = null;
    }
    ctrl.scene = null;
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
