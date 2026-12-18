// Interactive 3D Spatial Widgets & AR Desktop View for MashOS using Three.js

import * as THREE from 'three';
import { escapeHTML, refreshIcons } from './utils.ts';
import { processManager } from './processManager.ts';

export class Spatial3DViewManager {
  private overlayEl: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private animationFrameId: number | null = null;
  private cubeGroup: THREE.Group | null = null;
  private isRunning = false;

  public toggleARView() {
    if (this.isRunning) {
      this.closeARView();
    } else {
      this.openARView();
    }
  }

  public openARView() {
    if (this.isRunning) return;
    this.isRunning = true;

    const overlay = document.createElement('div');
    overlay.id = 'mash-spatial-3d-ar-overlay';
    overlay.className = 'fixed inset-0 z-9999 bg-slate-955/90 backdrop-blur-xl flex flex-col animate-fade-in select-none';
    overlay.innerHTML = `
      <div class="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-slate-900/60">
        <div class="flex items-center space-x-3">
          <div class="w-3.5 h-3.5 rounded-full bg-cyan-400 animate-pulse shadow-[0_0_12px_#22d3ee]"></div>
          <div>
            <h2 class="text-white font-bold text-base tracking-wide">MashOS Spatial 3D & AR Workspace</h2>
            <p class="text-xs text-sky-300 font-mono">Interactive Three.js Spatial Desktop Matrix</p>
          </div>
        </div>
        <div class="flex items-center space-x-3">
          <button id="spatial-toggle-spin" class="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition cursor-pointer flex items-center space-x-1.5">
            <i data-lucide="rotate-3d" class="w-4 h-4 text-cyan-400"></i>
            <span>Toggle Rotation</span>
          </button>
          <button id="spatial-reset-cam" class="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition cursor-pointer flex items-center space-x-1.5">
            <i data-lucide="video" class="w-4 h-4 text-emerald-400"></i>
            <span>Recenter View</span>
          </button>
          <button id="spatial-close-btn" class="p-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 transition cursor-pointer">
            <i data-lucide="x" class="w-5 h-5"></i>
          </button>
        </div>
      </div>
      <div id="spatial-3d-viewport" class="relative flex-1 w-full h-full cursor-grab active:cursor-grabbing overflow-hidden">
        <div class="absolute bottom-6 left-6 z-10 px-4 py-3 rounded-2xl bg-black/50 backdrop-blur-md border border-white/15 text-slate-200 text-xs shadow-2xl max-w-sm space-y-1.5">
          <div class="font-bold text-cyan-300 flex items-center space-x-1.5">
            <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
            <span>Spatial AR Instructions</span>
          </div>
          <p class="text-[11px] text-slate-300">Click & drag to rotate the 3D desktop node cluster. Explore apps and widgets in immersive spatial 3D!</p>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    this.overlayEl = overlay;
    refreshIcons(overlay);

    document.getElementById('spatial-close-btn')?.addEventListener('click', () => this.closeARView());
    document.getElementById('spatial-reset-cam')?.addEventListener('click', () => this.resetCamera());

    let isSpinning = true;
    document.getElementById('spatial-toggle-spin')?.addEventListener('click', () => {
      isSpinning = !isSpinning;
    });

    const container = document.getElementById('spatial-3d-viewport');
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    this.scene = scene;
    scene.fog = new THREE.FogExp2(0x020617, 0.035);

    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
    this.camera = camera;
    camera.position.set(0, 4, 14);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer = renderer;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    container.appendChild(renderer.domElement);

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0x38bdf8, 2.5);
    dirLight.position.set(10, 20, 15);
    dirLight.castShadow = true;
    scene.add(dirLight);

    const pointLight = new THREE.PointLight(0xa855f7, 3, 30);
    pointLight.position.set(-10, -5, 10);
    scene.add(pointLight);

    // Starfield particles background
    const starCount = 600;
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount * 3; i += 3) {
      starPos[i] = (Math.random() - 0.5) * 80;
      starPos[i + 1] = (Math.random() - 0.5) * 80;
      starPos[i + 2] = (Math.random() - 0.5) * 80;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: 0x38bdf8, size: 0.35, transparent: true, opacity: 0.7 });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    // Cube Group for Desktop App / Widget Nodes
    const cubeGroup = new THREE.Group();
    this.cubeGroup = cubeGroup;
    scene.add(cubeGroup);

    const apps = [
      { name: 'Chat', color: 0x3b82f6 },
      { name: 'Code Studio', color: 0x06b6d4 },
      { name: 'Browser', color: 0x10b981 },
      { name: 'Files', color: 0xf59e0b },
      { name: 'Music', color: 0xec4899 },
      { name: 'Terminal', color: 0x64748b },
      { name: 'Games', color: 0x8b5cf6 },
      { name: 'Settings', color: 0x6366f1 }
    ];

    const radius = 5.5;
    apps.forEach((app, idx) => {
      const angle = (idx / apps.length) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = Math.sin(idx * 2) * 1.5;

      const geom = new THREE.BoxGeometry(2.2, 1.4, 0.3);
      const mat = new THREE.MeshPhysicalMaterial({
        color: app.color,
        roughness: 0.2,
        metalness: 0.8,
        transmission: 0.3,
        transparent: true,
        opacity: 0.9,
        clearcoat: 1.0,
        clearcoatRoughness: 0.1
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(x, y, z);
      cubeGroup.add(mesh);
    });

    // Center Core Crystal
    const coreGeom = new THREE.IcosahedronGeometry(1.8, 1);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x22d3ee,
      roughness: 0.1,
      metalness: 0.9,
      transmission: 0.6,
      transparent: true,
      opacity: 0.95
    });
    const coreMesh = new THREE.Mesh(coreGeom, coreMat);
    cubeGroup.add(coreMesh);

    // Mouse drag rotation handling
    let isDragging = false;
    let prevMouseX = 0;
    let prevMouseY = 0;

    container.addEventListener('mousedown', (e) => {
      isDragging = true;
      prevMouseX = e.clientX;
      prevMouseY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging || !cubeGroup) return;
      const dx = e.clientX - prevMouseX;
      const dy = e.clientY - prevMouseY;
      cubeGroup.rotation.y += dx * 0.008;
      cubeGroup.rotation.x += dy * 0.008;
      prevMouseX = e.clientX;
      prevMouseY = e.clientY;
    });

    window.addEventListener('mouseup', () => {
      isDragging = false;
    });

    const onWindowResize = () => {
      if (!container || !renderer || !camera) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onWindowResize);

    const animate = () => {
      this.animationFrameId = requestAnimationFrame(animate);
      if (isSpinning && cubeGroup && !isDragging) {
        cubeGroup.rotation.y += 0.004;
        cubeGroup.rotation.z = Math.sin(Date.now() * 0.001) * 0.08;
      }
      starField.rotation.y -= 0.0008;
      if (renderer && scene && camera) {
        renderer.render(scene, camera);
      }
    };
    animate();
  }

  public closeARView() {
    this.isRunning = false;
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    if (this.overlayEl) {
      this.overlayEl.remove();
      this.overlayEl = null;
    }
  }

  private resetCamera() {
    if (this.cubeGroup) {
      this.cubeGroup.rotation.set(0, 0, 0);
    }
  }
}

export const spatial3DViewManager = new Spatial3DViewManager();
(window as any).MashSpatial3D = spatial3DViewManager;
