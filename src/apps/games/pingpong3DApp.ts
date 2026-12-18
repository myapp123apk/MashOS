// 3D Ping Pong / Table Tennis Application for MashOS
// Hyper-realistic Olympic 3D Table Tennis built with Three.js, PBR materials, Ballistic Physics & Web Audio Engine
import * as THREE from 'three';
import type { AppDefinition } from '../../core/types.ts';

export const pingpong3DApp: AppDefinition = {
  id: 'pingpong',
  name: '3D Ping Pong',
  icon: 'activity',
  width: '820px',
  height: '600px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none relative overflow-hidden" id="mash-pingpong-root">
        <!-- Top Navigation Bar -->
        <div class="h-10 bg-slate-900/90 border-b border-slate-800 px-3 flex items-center justify-between z-20 shrink-0 backdrop-blur-md">
          <div class="flex items-center space-x-2">
            <span class="text-base">🏓</span>
            <span class="font-bold text-xs text-white tracking-wider uppercase">Olympic 3D Table Tennis</span>
            <span class="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">Physics 3D</span>
          </div>

          <!-- Difficulty & Settings -->
          <div class="flex items-center space-x-2">
            <select id="pp-difficulty-select" onchange="window.MashPingPongCtrl.setDifficulty(this.value)"
              class="bg-slate-800 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 text-[11px] font-medium outline-none cursor-pointer">
              <option value="easy">Casual AI</option>
              <option value="medium" selected>Club Pro AI</option>
              <option value="hard">World Champion AI</option>
            </select>

            <button onclick="window.MashPingPongCtrl.toggleCamera()" id="pp-cam-btn"
              class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition cursor-pointer">
              📷 Player View
            </button>

            <button onclick="window.MashPingPongCtrl.restartMatch()"
              class="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-xs transition cursor-pointer shadow-xs">
              New Match
            </button>
          </div>
        </div>

        <!-- 3D WebGL Canvas Viewport -->
        <div class="flex-1 relative w-full h-full bg-[#05070e] overflow-hidden touch-none" id="pingpong-canvas-container">
          <!-- Canvas injected here -->

          <!-- Real-time Scoreboard HUD -->
          <div class="absolute top-4 left-1/2 -translate-x-1/2 z-10 flex items-center bg-slate-950/85 backdrop-blur-md border border-slate-700/80 rounded-2xl px-6 py-2.5 shadow-2xl pointer-events-none space-x-8">
            <!-- Player Score -->
            <div class="flex items-center space-x-3">
              <span class="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse" id="pp-server-indicator-player"></span>
              <div class="text-right">
                <div class="text-[10px] font-bold text-blue-400 tracking-wider uppercase">PLAYER</div>
                <div class="text-3xl font-black font-mono text-white leading-none" id="pp-score-player">0</div>
              </div>
            </div>

            <!-- VS Divider & Match Status -->
            <div class="flex flex-col items-center">
              <span class="text-[9px] font-mono text-slate-400 uppercase tracking-widest font-bold">GAME 1</span>
              <span class="text-xs font-bold text-slate-500">VS</span>
              <span class="text-[9px] text-amber-400 font-mono mt-0.5" id="pp-serve-label">Player Serve</span>
            </div>

            <!-- Opponent Score -->
            <div class="flex items-center space-x-3">
              <div>
                <div class="text-[10px] font-bold text-rose-400 tracking-wider uppercase">OPPONENT</div>
                <div class="text-3xl font-black font-mono text-white leading-none" id="pp-score-ai">0</div>
              </div>
              <span class="w-2.5 h-2.5 rounded-full bg-rose-500 hidden" id="pp-server-indicator-ai"></span>
            </div>
          </div>

          <!-- Bottom Control Tips -->
          <div class="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 pointer-events-none text-center bg-slate-950/60 backdrop-blur-xs px-4 py-1.5 rounded-full border border-slate-800 text-[11px] text-slate-400 font-mono">
            Move Mouse / Touch to control Paddle • Click to Serve / Smash
          </div>

          <!-- Match Point / Victory Banner -->
          <div id="pp-victory-overlay" class="hidden absolute inset-0 bg-slate-950/85 backdrop-blur-md z-30 flex flex-col items-center justify-center p-6 text-center select-none">
            <div class="text-5xl mb-2" id="pp-vic-trophy">🏆</div>
            <h2 class="text-2xl font-black text-white tracking-wider uppercase mb-1" id="pp-vic-title">Match Finished</h2>
            <p class="text-xs text-slate-400 max-w-sm mb-6" id="pp-vic-desc">Player wins 11 - 8</p>
            <button onclick="window.MashPingPongCtrl.restartMatch()"
              class="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-2xl font-bold text-sm shadow-xl transition cursor-pointer hover:scale-105 active:scale-95">
              Play Again
            </button>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashPingPongCtrl = {
      container: null as HTMLElement | null,
      scene: null as THREE.Scene | null,
      camera: null as THREE.PerspectiveCamera | null,
      renderer: null as THREE.WebGLRenderer | null,

      // 3D Meshes
      table: null as THREE.Group | null,
      net: null as THREE.Mesh | null,
      ball: null as THREE.Mesh | null,
      ballShadow: null as THREE.Mesh | null,
      playerPaddle: null as THREE.Group | null,
      aiPaddle: null as THREE.Group | null,

      // Match state
      playerScore: 0,
      aiScore: 0,
      serving: 'player' as 'player' | 'ai',
      servesCount: 0,
      inPlay: false,
      awaitingServe: true,
      lastHitBy: '' as 'player' | 'ai' | '',
      ballBouncedOnPlayerSide: false,
      ballBouncedOnAiSide: false,
      difficulty: 'medium' as 'easy' | 'medium' | 'hard',
      cameraView: 'player' as 'player' | 'tv' | 'top',

      // Ball Physics
      ballPos: new THREE.Vector3(0, 1.2, 2.0),
      ballVel: new THREE.Vector3(0, 0, 0),
      ballSpin: new THREE.Vector3(0, 0, 0), // topspin, sidespin
      gravity: -16.0,

      // Paddle Mouse tracking
      mousePos: { x: 0, y: 0 },
      prevMousePos: { x: 0, y: 0 },
      swingVelocity: { x: 0, y: 0 },

      // AI Logic
      aiTargetX: 0,
      aiTargetY: 1.2,
      aiSpeed: 0.08,

      // Audio & Lifecycle
      audioCtx: null as AudioContext | null,
      animFrameId: 0,
      aiServeTimer: null as ReturnType<typeof setTimeout> | null,
      nextServeTimer: null as ReturnType<typeof setTimeout> | null,
      resizeHandler: null as (() => void) | null,

      init() {
        this.container = document.getElementById('pingpong-canvas-container');
        if (!this.container) return;

        const width = this.container.clientWidth || 800;
        const height = this.container.clientHeight || 540;

        // 1. SCENE
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x060812);
        this.scene.fog = new THREE.FogExp2(0x060812, 0.015);

        // 2. CAMERA
        this.camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 100);
        this.updateCameraPosition();

        // 3. RENDERER
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        this.container.innerHTML = '';
        this.container.appendChild(this.renderer.domElement);

        // 4. LIGHTING RIG (Gymnasium Floodlights)
        const hemi = new THREE.HemisphereLight(0xddeeff, 0x111122, 0.7);
        this.scene.add(hemi);

        const stadiumLight1 = new THREE.SpotLight(0xffffff, 2.8, 30, Math.PI / 4, 0.3, 1);
        stadiumLight1.position.set(0, 10, 3);
        stadiumLight1.castShadow = true;
        stadiumLight1.shadow.mapSize.width = 1024;
        stadiumLight1.shadow.mapSize.height = 1024;
        this.scene.add(stadiumLight1);

        const stadiumLight2 = new THREE.SpotLight(0xaaccff, 1.8, 30, Math.PI / 4, 0.3, 1);
        stadiumLight2.position.set(0, 10, -5);
        this.scene.add(stadiumLight2);

        // 5. BUILD ENVIRONMENT (Arena hardwood floor & surround barricades)
        this.buildArena();

        // 6. BUILD OLYMPIC TABLE TENNIS TABLE
        this.buildTable();

        // 7. BUILD 3D PADDLES
        this.buildPaddles();

        // 8. BUILD BALL
        this.buildBall();

        // 9. INPUT BINDINGS
        this.bindEvents();

        // 10. AUDIO INIT
        this.initAudio();

        // 11. START LOOP
        this.resetServe();
        this.animate();

        if (this.resizeHandler) window.removeEventListener('resize', this.resizeHandler);
        this.resizeHandler = () => this.handleResize();
        window.addEventListener('resize', this.resizeHandler);
      },

      buildArena() {
        // Polished gym hardwood floor
        const floorGeo = new THREE.PlaneGeometry(35, 35);
        floorGeo.rotateX(-Math.PI / 2);
        const floorMat = new THREE.MeshStandardMaterial({
          color: 0x92400e,
          roughness: 0.35,
          metalness: 0.1
        });
        const floor = new THREE.Mesh(floorGeo, floorMat);
        floor.position.y = -0.05;
        floor.receiveShadow = true;
        this.scene?.add(floor);

        // Court Surrounds / Advertising Barricades
        const barrierMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.6 });
        const createBarrier = (w: number, d: number, x: number, z: number) => {
          const bGeo = new THREE.BoxGeometry(w, 0.8, d);
          const b = new THREE.Mesh(bGeo, barrierMat);
          b.position.set(x, 0.4, z);
          b.castShadow = true;
          this.scene?.add(b);
        };

        createBarrier(12, 0.15, 0, -8); // Back AI
        createBarrier(12, 0.15, 0, 8);  // Back Player
        createBarrier(0.15, 16, -6, 0); // Left
        createBarrier(0.15, 16, 6, 0);  // Right
      },

      buildTable() {
        this.table = new THREE.Group();

        // Official ITTF Dimensions: 2.74m length x 1.525m width x 0.76m height
        // In our scene: Table width X = 3.05, length Z = 5.48, height Y = 1.0
        const tableW = 3.05;
        const tableL = 5.48;
        const tableH = 0.08;

        // Table Top Surface (Deep Olympic Blue Matte finish)
        const topGeo = new THREE.BoxGeometry(tableW, tableH, tableL);
        const topMat = new THREE.MeshStandardMaterial({
          color: 0x1d4ed8, // Tournament Royal Blue
          roughness: 0.35,
          metalness: 0.05
        });
        const top = new THREE.Mesh(topGeo, topMat);
        top.position.y = 1.0;
        top.receiveShadow = true;
        top.castShadow = true;
        this.table.add(top);

        // White Border Lines (Outer sidelines, baselines, and center service line)
        const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

        // Center line
        const centerLineGeo = new THREE.PlaneGeometry(0.04, tableL - 0.02);
        centerLineGeo.rotateX(-Math.PI / 2);
        const centerLine = new THREE.Mesh(centerLineGeo, lineMat);
        centerLine.position.set(0, 1.041, 0);
        this.table.add(centerLine);

        // Sidelines
        const sideLineGeo = new THREE.PlaneGeometry(0.04, tableL);
        sideLineGeo.rotateX(-Math.PI / 2);
        const sideL = new THREE.Mesh(sideLineGeo, lineMat);
        sideL.position.set(-tableW / 2 + 0.02, 1.041, 0);
        const sideR = new THREE.Mesh(sideLineGeo, lineMat);
        sideR.position.set(tableW / 2 - 0.02, 1.041, 0);
        this.table.add(sideL);
        this.table.add(sideR);

        // Baselines
        const baseLineGeo = new THREE.PlaneGeometry(tableW, 0.04);
        baseLineGeo.rotateX(-Math.PI / 2);
        const base1 = new THREE.Mesh(baseLineGeo, lineMat);
        base1.position.set(0, 1.041, -tableL / 2 + 0.02);
        const base2 = new THREE.Mesh(baseLineGeo, lineMat);
        base2.position.set(0, 1.041, tableL / 2 - 0.02);
        this.table.add(base1);
        this.table.add(base2);

        // Table Apron (wooden undercarriage bevel)
        const apronGeo = new THREE.BoxGeometry(tableW - 0.1, 0.1, tableL - 0.1);
        const apronMat = new THREE.MeshStandardMaterial({ color: 0x172554, roughness: 0.5 });
        const apron = new THREE.Mesh(apronGeo, apronMat);
        apron.position.y = 0.91;
        this.table.add(apron);

        // 4 Steel Legs with cross bracing
        const legGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.9, 12);
        const legMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.2 });

        const legPositions = [
          [-tableW / 2 + 0.3, 0.45, -tableL / 2 + 0.5],
          [tableW / 2 - 0.3, 0.45, -tableL / 2 + 0.5],
          [-tableW / 2 + 0.3, 0.45, tableL / 2 - 0.5],
          [tableW / 2 - 0.3, 0.45, tableL / 2 - 0.5]
        ];

        legPositions.forEach(pos => {
          const leg = new THREE.Mesh(legGeo, legMat);
          leg.position.set(pos[0], pos[1], pos[2]);
          leg.castShadow = true;
          this.table?.add(leg);
        });

        // 3D NET ASSEMBLY
        const netW = tableW + 0.35;
        const netH = 0.32;
        const netGeo = new THREE.PlaneGeometry(netW, netH);
        const netMat = new THREE.MeshStandardMaterial({
          color: 0x111111,
          roughness: 0.7,
          wireframe: true,
          side: THREE.DoubleSide
        });
        this.net = new THREE.Mesh(netGeo, netMat);
        this.net.position.set(0, 1.04 + netH / 2, 0);
        this.net.castShadow = true;
        this.table.add(this.net);

        // White Net Top Tape
        const tapeGeo = new THREE.BoxGeometry(netW, 0.03, 0.03);
        const tapeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
        const tape = new THREE.Mesh(tapeGeo, tapeMat);
        tape.position.set(0, 1.04 + netH, 0);
        this.table.add(tape);

        this.scene?.add(this.table);
      },

      buildPaddles() {
        const createPaddleMesh = (isPlayer: boolean) => {
          const group = new THREE.Group();

          // Wooden blade core
          const bladeGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.04, 32);
          bladeGeo.rotateX(Math.PI / 2);
          const woodMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4 });
          const blade = new THREE.Mesh(bladeGeo, woodMat);
          group.add(blade);

          // Red rubber on front (forehand)
          const rubberGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.015, 32);
          rubberGeo.rotateX(Math.PI / 2);
          const redMat = new THREE.MeshPhysicalMaterial({ color: 0xdc2626, roughness: 0.6, clearcoat: 0.3 });
          const frontRubber = new THREE.Mesh(rubberGeo, redMat);
          frontRubber.position.z = isPlayer ? -0.025 : 0.025;
          group.add(frontRubber);

          // Black rubber on back (backhand)
          const blackMat = new THREE.MeshPhysicalMaterial({ color: 0x18181b, roughness: 0.6, clearcoat: 0.3 });
          const backRubber = new THREE.Mesh(rubberGeo, blackMat);
          backRubber.position.z = isPlayer ? 0.025 : -0.025;
          group.add(backRubber);

          // Flared ergonomic wooden handle
          const handleGeo = new THREE.BoxGeometry(0.08, 0.35, 0.06);
          const handle = new THREE.Mesh(handleGeo, woodMat);
          handle.position.y = -0.42;
          group.add(handle);

          group.castShadow = true;
          return group;
        };

        this.playerPaddle = createPaddleMesh(true);
        this.playerPaddle.position.set(0, 1.35, 3.2);
        this.scene?.add(this.playerPaddle);

        this.aiPaddle = createPaddleMesh(false);
        this.aiPaddle.position.set(0, 1.35, -3.2);
        this.scene?.add(this.aiPaddle);
      },

      buildBall() {
        // 40mm official tournament ping pong ball
        const ballGeo = new THREE.SphereGeometry(0.09, 32, 32);
        const ballMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.2,
          metalness: 0.05
        });
        this.ball = new THREE.Mesh(ballGeo, ballMat);
        this.ball.castShadow = true;
        this.ball.position.copy(this.ballPos);
        this.scene?.add(this.ball);

        // Soft drop shadow plane under the ball
        const shadowGeo = new THREE.CircleGeometry(0.09, 16);
        shadowGeo.rotateX(-Math.PI / 2);
        const shadowMat = new THREE.MeshBasicMaterial({
          color: 0x050814,
          transparent: true,
          opacity: 0.55
        });
        this.ballShadow = new THREE.Mesh(shadowGeo, shadowMat);
        this.ballShadow.position.y = 1.042;
        this.scene?.add(this.ballShadow);
      },

      initAudio() {
        try {
          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioContextClass) {
            this.audioCtx = new AudioContextClass();
          }
        } catch {}
      },

      playHitSound(type: 'wood' | 'rubber' | 'net') {
        if (!this.audioCtx) return;
        try {
          const osc = this.audioCtx.createOscillator();
          const gain = this.audioCtx.createGain();

          if (type === 'wood') {
            // Table bounce "tok"
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(650, this.audioCtx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(140, this.audioCtx.currentTime + 0.06);
            gain.gain.setValueAtTime(0.35, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.06);
            osc.start();
            osc.stop(this.audioCtx.currentTime + 0.07);
          } else if (type === 'rubber') {
            // Paddle strike "pock"
            osc.type = 'sine';
            osc.frequency.setValueAtTime(450, this.audioCtx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(180, this.audioCtx.currentTime + 0.08);
            gain.gain.setValueAtTime(0.4, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.08);
            osc.start();
            osc.stop(this.audioCtx.currentTime + 0.09);
          } else {
            // Net clip
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(220, this.audioCtx.currentTime);
            gain.gain.setValueAtTime(0.15, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.05);
            osc.start();
            osc.stop(this.audioCtx.currentTime + 0.06);
          }

          osc.connect(gain);
          gain.connect(this.audioCtx.destination);
        } catch {}
      },

      bindEvents() {
        if (!this.container) return;

        const handlePointer = (clientX: number, clientY: number) => {
          const rect = this.container!.getBoundingClientRect();
          const normX = ((clientX - rect.left) / rect.width) * 2 - 1;
          const normY = -(((clientY - rect.top) / rect.height) * 2 - 1);

          this.prevMousePos.x = this.mousePos.x;
          this.prevMousePos.y = this.mousePos.y;
          this.mousePos.x = normX;
          this.mousePos.y = normY;

          this.swingVelocity.x = (normX - this.prevMousePos.x) * 40;
          this.swingVelocity.y = (normY - this.prevMousePos.y) * 40;
        };

        this.container.addEventListener('mousemove', (e: MouseEvent) => {
          handlePointer(e.clientX, e.clientY);
        });

        this.container.addEventListener('touchmove', (e: TouchEvent) => {
          if (e.cancelable) e.preventDefault();
          if (e.touches.length > 0) {
            handlePointer(e.touches[0].clientX, e.touches[0].clientY);
          }
        }, { passive: false });

        this.container.addEventListener('mousedown', () => this.handleActionClick());
        this.container.addEventListener('touchstart', () => this.handleActionClick(), { passive: true });
      },

      handleActionClick() {
        if (this.audioCtx?.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
        if (this.awaitingServe && this.serving === 'player') {
          // Serve ball towards opponent
          this.awaitingServe = false;
          this.inPlay = true;
          this.lastHitBy = 'player';
          this.ballBouncedOnPlayerSide = false;
          this.ballBouncedOnAiSide = false;

          const targetX = (Math.random() - 0.5) * 1.6;
          this.ballVel.set(targetX * 2.2, 3.2, -11.5);
          this.playHitSound('rubber');
        }
      },

      resetServe() {
        if (this.aiServeTimer) {
          clearTimeout(this.aiServeTimer);
          this.aiServeTimer = null;
        }
        if (this.nextServeTimer) {
          clearTimeout(this.nextServeTimer);
          this.nextServeTimer = null;
        }
        this.inPlay = false;
        this.awaitingServe = true;
        this.ballBouncedOnPlayerSide = false;
        this.ballBouncedOnAiSide = false;

        const serveLabel = document.getElementById('pp-serve-label');
        const pInd = document.getElementById('pp-server-indicator-player');
        const aiInd = document.getElementById('pp-server-indicator-ai');

        if (this.serving === 'player') {
          if (serveLabel) serveLabel.innerText = "Player Serve • Click to hit";
          if (pInd) pInd.classList.remove('hidden');
          if (aiInd) aiInd.classList.add('hidden');
          this.ballPos.set(0, 1.45, 2.7);
          this.ballVel.set(0, 0, 0);
        } else {
          if (serveLabel) serveLabel.innerText = "Opponent Serving...";
          if (pInd) pInd.classList.add('hidden');
          if (aiInd) aiInd.classList.remove('hidden');
          this.ballPos.set(0, 1.45, -2.7);
          this.ballVel.set(0, 0, 0);

          // AI Serves after short pause
          this.aiServeTimer = setTimeout(() => {
            this.aiServeTimer = null;
            if (!document.getElementById('pingpong-canvas-container')) return;
            if (this.serving === 'ai' && this.awaitingServe) {
              this.awaitingServe = false;
              this.inPlay = true;
              this.lastHitBy = 'ai';
              const targetX = (Math.random() - 0.5) * 1.8;
              this.ballVel.set(targetX * 2.5, 3.4, 11.0);
              this.playHitSound('rubber');
            }
          }, 800);
        }
      },

      setDifficulty(diff: 'easy' | 'medium' | 'hard') {
        this.difficulty = diff;
        if (diff === 'easy') this.aiSpeed = 0.055;
        else if (diff === 'medium') this.aiSpeed = 0.085;
        else this.aiSpeed = 0.125;
      },

      toggleCamera() {
        if (this.cameraView === 'player') this.cameraView = 'tv';
        else if (this.cameraView === 'tv') this.cameraView = 'top';
        else this.cameraView = 'player';

        const btn = document.getElementById('pp-cam-btn');
        if (btn) {
          if (this.cameraView === 'player') btn.innerText = "📷 Player View";
          else if (this.cameraView === 'tv') btn.innerText = "📷 TV Broadcast";
          else btn.innerText = "📷 Overhead Top";
        }

        this.updateCameraPosition();
      },

      updateCameraPosition() {
        if (!this.camera) return;
        if (this.cameraView === 'player') {
          this.camera.position.set(0, 2.3, 4.4);
          this.camera.lookAt(0, 1.1, -1.0);
        } else if (this.cameraView === 'tv') {
          this.camera.position.set(4.5, 3.8, 1.0);
          this.camera.lookAt(0, 1.0, 0);
        } else {
          // Top View
          this.camera.position.set(0, 6.8, 0.2);
          this.camera.lookAt(0, 1.0, 0);
        }
      },

      animate() {
        this.animFrameId = requestAnimationFrame(() => this.animate());
        this.update();
        if (this.renderer && this.scene && this.camera) {
          this.renderer.render(this.scene, this.camera);
        }
      },

      update() {
        const dt = 0.016;

        // 1. UPDATE PLAYER PADDLE POSITION
        if (this.playerPaddle) {
          const targetPaddleX = this.mousePos.x * 2.2;
          const targetPaddleY = Math.max(1.05, 1.35 + this.mousePos.y * 0.9);

          this.playerPaddle.position.x += (targetPaddleX - this.playerPaddle.position.x) * 0.35;
          this.playerPaddle.position.y += (targetPaddleY - this.playerPaddle.position.y) * 0.35;
          this.playerPaddle.position.z = 2.95;

          // Paddle tilt following swing
          this.playerPaddle.rotation.z = -this.mousePos.x * 0.45;
          this.playerPaddle.rotation.x = this.mousePos.y * 0.35;
        }

        // 2. UPDATE AI PADDLE (Predictive tracking)
        if (this.aiPaddle) {
          if (this.inPlay && this.ballVel.z < 0) {
            // Track ball landing point
            this.aiTargetX = this.ballPos.x * 0.95;
            this.aiTargetY = Math.max(1.1, this.ballPos.y);
          } else {
            // Return to center
            this.aiTargetX = 0;
            this.aiTargetY = 1.35;
          }

          // Error offset based on difficulty
          const jitter = this.difficulty === 'easy' ? (Math.random() - 0.5) * 0.3 : 0;
          this.aiPaddle.position.x += (this.aiTargetX + jitter - this.aiPaddle.position.x) * this.aiSpeed;
          this.aiPaddle.position.y += (this.aiTargetY - this.aiPaddle.position.y) * this.aiSpeed;
          this.aiPaddle.position.z = -2.95;

          this.aiPaddle.rotation.z = this.aiPaddle.position.x * 0.35;
        }

        // 3. BALL DYNAMICS & PHYSICS
        if (this.inPlay) {
          // Gravity & Trajectory
          this.ballVel.y += this.gravity * dt;
          this.ballPos.x += this.ballVel.x * dt;
          this.ballPos.y += this.ballVel.y * dt;
          this.ballPos.z += this.ballVel.z * dt;

          // Air resistance drag
          this.ballVel.x *= 0.998;
          this.ballVel.z *= 0.998;

          // Table Bounce Check
          const tableTopY = 1.04;
          const tableHalfW = 1.52;
          const tableHalfL = 2.74;

          if (this.ballPos.y <= tableTopY + 0.08 && Math.abs(this.ballPos.x) <= tableHalfW && Math.abs(this.ballPos.z) <= tableHalfL) {
            if (this.ballVel.y < 0) {
              this.ballVel.y = -this.ballVel.y * 0.88; // Restitution
              this.ballPos.y = tableTopY + 0.08;
              this.playHitSound('wood');

              if (this.ballPos.z > 0) this.ballBouncedOnPlayerSide = true;
              else this.ballBouncedOnAiSide = true;
            }
          }

          // Net Collision Check (Net is at z = 0, height = 1.36)
          if (Math.abs(this.ballPos.z) < 0.12 && Math.abs(this.ballPos.x) <= 1.65) {
            if (this.ballPos.y <= 1.36) {
              this.ballVel.z = -this.ballVel.z * 0.3;
              this.ballVel.y *= 0.5;
              this.playHitSound('net');
            }
          }

          // PLAYER PADDLE COLLISION CHECK
          if (this.ballVel.z > 0 && Math.abs(this.ballPos.z - 2.85) < 0.25) {
            const dx = this.ballPos.x - this.playerPaddle!.position.x;
            const dy = this.ballPos.y - this.playerPaddle!.position.y;
            const dist = Math.hypot(dx, dy);

            if (dist < 0.42) {
              // Valid return hit by player!
              this.lastHitBy = 'player';
              this.ballBouncedOnPlayerSide = false;
              this.ballBouncedOnAiSide = false;

              // Exit velocity influenced by where paddle hit and swing speed
              const returnSpeed = 12.0 + Math.abs(this.swingVelocity.y) * 0.4;
              const angleX = (dx / 0.42) * 5.0 + this.swingVelocity.x * 0.2;
              const angleY = Math.max(2.5, 3.2 + dy * 4.0);

              this.ballVel.set(angleX, angleY, -returnSpeed);
              this.playHitSound('rubber');
            }
          }

          // AI PADDLE COLLISION CHECK
          if (this.ballVel.z < 0 && Math.abs(this.ballPos.z - (-2.85)) < 0.25) {
            const dx = this.ballPos.x - this.aiPaddle!.position.x;
            const dy = this.ballPos.y - this.aiPaddle!.position.y;
            const dist = Math.hypot(dx, dy);

            if (dist < 0.44) {
              // Valid return hit by AI!
              this.lastHitBy = 'ai';
              this.ballBouncedOnPlayerSide = false;
              this.ballBouncedOnAiSide = false;

              const targetX = (Math.random() - 0.5) * 2.0;
              const speedZ = this.difficulty === 'hard' ? 14.0 : this.difficulty === 'medium' ? 12.0 : 9.5;
              this.ballVel.set(targetX * 2.2, 3.2, speedZ);
              this.playHitSound('rubber');
            }
          }

          // OUT OF BOUNDS / POINT AWARD CHECK
          if (this.ballPos.y < 0.4 || Math.abs(this.ballPos.z) > 4.5 || Math.abs(this.ballPos.x) > 3.0) {
            this.handlePointScored();
          }
        }

        // 4. SYNC 3D MESHES
        if (this.ball && this.ballShadow) {
          this.ball.position.copy(this.ballPos);
          this.ballShadow.position.x = this.ballPos.x;
          this.ballShadow.position.z = this.ballPos.z;
          // Fade shadow as ball climbs
          const shadowScale = Math.max(0.4, 1.2 - (this.ballPos.y - 1.04) * 0.4);
          this.ballShadow.scale.set(shadowScale, shadowScale, shadowScale);
        }
      },

      handlePointScored() {
        this.inPlay = false;

        // Determine winner of rally
        if (this.lastHitBy === 'player') {
          if (this.ballBouncedOnAiSide) {
            this.playerScore++;
          } else {
            this.aiScore++;
          }
        } else if (this.lastHitBy === 'ai') {
          if (this.ballBouncedOnPlayerSide) {
            this.aiScore++;
          } else {
            this.playerScore++;
          }
        } else {
          // Fault during serve
          if (this.serving === 'player') this.aiScore++;
          else this.playerScore++;
        }

        this.updateScoreboard();

        // Check Match Victory (11 points, win by 2)
        if ((this.playerScore >= 11 || this.aiScore >= 11) && Math.abs(this.playerScore - this.aiScore) >= 2) {
          this.endMatch();
          return;
        }

        // Service alternation every 2 points (or every point during deuce)
        this.servesCount++;
        const deuce = this.playerScore >= 10 && this.aiScore >= 10;
        const switchEvery = deuce ? 1 : 2;

        if (this.servesCount % switchEvery === 0) {
          this.serving = this.serving === 'player' ? 'ai' : 'player';
        }

        if (this.nextServeTimer) clearTimeout(this.nextServeTimer);
        this.nextServeTimer = setTimeout(() => {
          this.nextServeTimer = null;
          if (document.getElementById('pingpong-canvas-container')) {
            this.resetServe();
          }
        }, 900);
      },

      updateScoreboard() {
        const pScoreEl = document.getElementById('pp-score-player');
        const aiScoreEl = document.getElementById('pp-score-ai');
        if (pScoreEl) pScoreEl.innerText = String(this.playerScore);
        if (aiScoreEl) aiScoreEl.innerText = String(this.aiScore);
      },

      endMatch() {
        const overlay = document.getElementById('pp-victory-overlay');
        const trophy = document.getElementById('pp-vic-trophy');
        const title = document.getElementById('pp-vic-title');
        const desc = document.getElementById('pp-vic-desc');

        const playerWon = this.playerScore > this.aiScore;
        if (overlay) overlay.classList.remove('hidden');
        if (trophy) trophy.innerText = playerWon ? '🏆' : '🥈';
        if (title) title.innerText = playerWon ? 'VICTORY! CHAMPION' : 'MATCH COMPLETE';
        if (desc) desc.innerText = `Final Score: ${this.playerScore} - ${this.aiScore}`;
      },

      restartMatch() {
        this.playerScore = 0;
        this.aiScore = 0;
        this.servesCount = 0;
        this.serving = 'player';
        this.updateScoreboard();

        const overlay = document.getElementById('pp-victory-overlay');
        if (overlay) overlay.classList.add('hidden');

        this.resetServe();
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
      (window as any).MashPingPongCtrl.init();
    }, 60);
  },
  onClose() {
    const ctrl = (window as any).MashPingPongCtrl;
    if (!ctrl) return;
    if (ctrl.animFrameId) {
      cancelAnimationFrame(ctrl.animFrameId);
      ctrl.animFrameId = 0;
    }
    if (ctrl.aiServeTimer) {
      clearTimeout(ctrl.aiServeTimer);
      ctrl.aiServeTimer = null;
    }
    if (ctrl.nextServeTimer) {
      clearTimeout(ctrl.nextServeTimer);
      ctrl.nextServeTimer = null;
    }
    if (ctrl.resizeHandler) {
      window.removeEventListener('resize', ctrl.resizeHandler);
      ctrl.resizeHandler = null;
    }
    if (ctrl.renderer) {
      try { ctrl.renderer.dispose(); } catch {}
      ctrl.renderer = null;
    }
    ctrl.scene = null;
    ctrl.camera = null;
    if (ctrl.audioCtx) {
      try { ctrl.audioCtx.close(); } catch {}
      ctrl.audioCtx = null;
    }
  }
};
