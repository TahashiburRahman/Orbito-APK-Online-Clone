import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  canSelectOpponentMarble,
  getAdjacentEmptyCells,
  getValidEmptyCells,
  INNER_RING,
  OUTER_RING,
} from '../game/rules.ts';
import type { CellValue, OrbitoState } from '../game/types.ts';
import {
  BOARD_CORNER_RADIUS,
  BOARD_HALF_EXTENT,
  BOARD_TOP_Y,
  CELL_POSITIONS,
  getInnerRingSlotIndex,
  getOuterRingSlotIndex,
  getSlotFlowAngle,
  isInnerCell,
  MARBLE_RADIUS,
  MARBLE_REST_Y,
  SCENE_UNITS_TO_METERS,
} from './boardLayout.ts';
import {
  applyBoardThemeToMaterials,
  BOARD_THEMES,
  type BoardTheme,
  type BoardThemeId,
  createBoardThemeMaterials,
} from './boardThemes.ts';
import {
  applyMarbleSkinToMaterial,
  createMarbleVeinMap,
  MARBLE_SKINS,
  type MarbleSkinId,
} from './marbleSkins.ts';
import {
  createContactShadowTexture,
  createRailInscriptionOverlayTexture,
  createSlotAoTexture,
  createTableWoodTexture,
} from './proceduralTextures.ts';

export type CameraPreset = 'iso' | 'top';

export interface SceneVisualState {
  isTitleMode: boolean;
  canInteract: boolean;
  gameState: OrbitoState;
}

export interface SceneCallbacks {
  onCellClick: (cellIndex: number) => void;
  onOrbitClick: () => void;
  onReady?: () => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

interface MarbleEntity {
  group: THREE.Group;
  sphere: THREE.Mesh;
  halo: THREE.Mesh;
  color: 'white' | 'black';
  cellIndex: number;
  animType: 'none' | 'drop' | 'slide' | 'orbit';
  animElapsed: number;
  animDuration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  dropSquishedFlap: boolean;
  prevWorldPos: THREE.Vector3;
}

interface HingeFlapState {
  pivot: THREE.Group;
  currentLift: number;
  velLift: number;
  targetLift: number;
}

interface ConfettiPiece {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
}

// Reusable math helpers (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _rollAxis = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _deltaQuat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scaleVec = new THREE.Vector3();
const _mouse = new THREE.Vector2();

const CONFETTI_COUNT = 96;
const CONFETTI_COLORS = [0xd66a50, 0xf6f3ee, 0x438abe, 0x419b75, 0xdda35d];

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export class OrbitoSceneController {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private isSoftwareGl: boolean;
  private currentTheme: BoardTheme;
  private currentMarbleSkinId: MarbleSkinId;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  private raycaster = new THREE.Raycaster();

  // Structured Square Board Groups
  private boardGroup = new THREE.Group();
  private baseBodyGroup = new THREE.Group();
  private frameGroup = new THREE.Group();
  private surfaceGroup = new THREE.Group();
  private trackGroup = new THREE.Group();
  private centralButtonGroup = new THREE.Group();
  private marbleGroup = new THREE.Group();

  // Theme antique-wood PBR materials
  private bodyMat!: THREE.MeshStandardMaterial;
  private surfaceMat!: THREE.MeshStandardMaterial;
  private trackMat!: THREE.MeshStandardMaterial;
  private buttonMat!: THREE.MeshStandardMaterial;

  // Marble skin materials + optional procedural stone vein map cache
  private whiteMarbleMat!: THREE.MeshPhysicalMaterial;
  private blackMarbleMat!: THREE.MeshPhysicalMaterial;
  private marbleVeinCache = new Map<string, THREE.CanvasTexture>();
  private marbleGeom!: THREE.SphereGeometry;
  private haloGeom!: THREE.RingGeometry;

  // Interactive slot rings, hit meshes & teardrop hinge flaps
  private cellHitMeshes: THREE.Mesh[] = [];
  private slotRingMeshes: THREE.Mesh[] = [];
  private slotPulsePhases: number[] = Array(16).fill(1);
  private flapStates: HingeFlapState[] = [];
  private occupiedSlots: boolean[] = Array(16).fill(false);

  private orbitButtonHitMesh!: THREE.Mesh;
  private buttonGlowRingMat!: THREE.MeshStandardMaterial;
  private orbitButtonAccentLight!: THREE.PointLight;

  // Orbit press animation state (0.0s -> 0.6s)
  private orbitAnimElapsed = -1;
  private buttonPressOffset = 0;
  private orbitPulseWave = 0;

  // Camera micro-vibration on marble placement
  private camShakeElapsed = -1;
  private readonly camShakeDuration = 0.1;
  private readonly camShakeAmplitude = 0.02;
  private activeShakeOffset = new THREE.Vector3();

  // Marbles pool
  private marbles: MarbleEntity[] = [];

  // Confetti InstancedMesh
  private confettiMesh!: THREE.InstancedMesh;
  private confettiPieces: ConfettiPiece[] = [];
  private confettiActive = false;
  private confettiTimerId: number | null = null;

  // Camera framing & presets
  private isoCameraPos = new THREE.Vector3(0, 7.8, 4.7);
  private topCameraPos = new THREE.Vector3(0, 9.5, 0.08);
  private cameraPreset: CameraPreset = 'iso';
  private cameraTransitioning = false;
  private cameraTargetPos = new THREE.Vector3(0, 7.8, 4.7);
  private pointerDownPos = { x: 0, y: 0, active: false };

  // State tracking
  private visualState: SceneVisualState | null = null;
  private lastProcessedSeq = -1;
  private wasTitleMode = true;
  private titleTimer = 0;
  private titleBoard: CellValue[] = Array<CellValue>(16).fill('empty');
  private hoveredTarget: { kind: 'cell'; index: number } | { kind: 'orbit' } | null =
    null;
  private lastMoveCheck = 0;

  private disposables: { dispose: () => void }[] = [];
  private hasSignaledReady = false;

  constructor(
    container: HTMLElement,
    callbacks: SceneCallbacks,
    initialTheme: BoardThemeId = 'terracotta',
    initialMarbleSkin: MarbleSkinId = 'classic'
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentTheme = BOARD_THEMES[initialTheme];
    this.currentMarbleSkinId = initialMarbleSkin;

    this.isSoftwareGl = (() => {
      const testCanvas = document.createElement('canvas');
      const gl2 = testCanvas.getContext('webgl2');
      const gl = gl2 || testCanvas.getContext('webgl');
      if (!gl) {
        throw new Error(
          'WebGL 3D graphics is disabled or unsupported in this browser/WebView.'
        );
      }
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 300);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.currentTheme.backdropHex);
    this.scene.fog = new THREE.FogExp2(this.currentTheme.backdropHex, 0.014);

    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.75;
    this.disposables.push(envTex);
    pmrem.dispose();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minPolarAngle = 0.02;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minDistance = 4.6;
    this.controls.maxDistance = 13.5;
    this.controls.target.set(0, 0.18, 0);
    this.controls.addEventListener('start', () => {
      this.cameraTransitioning = false;
    });

    this.updateCameraFraming(width, height, true);

    this.buildLights();
    this.buildTableAndSquareBoard();
    this.buildMarbleAssets();
    this.setMarbleSkin(this.currentMarbleSkinId);
    this.buildConfetti();
    this.seedTitleDemo();
    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.tick();
  }

  public setBoardTheme(themeId: BoardThemeId): void {
    this.currentTheme = BOARD_THEMES[themeId];
    applyBoardThemeToMaterials(
      {
        bodyMat: this.bodyMat,
        surfaceMat: this.surfaceMat,
        trackMat: this.trackMat,
        buttonMat: this.buttonMat,
      },
      themeId
    );
    this.scene.background = new THREE.Color(this.currentTheme.backdropHex);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(this.currentTheme.backdropHex);
    }
  }

  private getOrCreateVeinTex(
    cacheKey: string,
    baseColor: string,
    veinColor: string,
    seed: number
  ): THREE.CanvasTexture {
    const existing = this.marbleVeinCache.get(cacheKey);
    if (existing) return existing;
    const tex = createMarbleVeinMap(baseColor, veinColor, seed);
    this.marbleVeinCache.set(cacheKey, tex);
    this.disposables.push(tex);
    return tex;
  }

  public setMarbleSkin(skinId: MarbleSkinId): void {
    this.currentMarbleSkinId = skinId;
    const skin = MARBLE_SKINS[skinId];

    const whiteTex = skin.whiteSide.veinColor
      ? this.getOrCreateVeinTex(
          `${skinId}:w`,
          skin.whiteSide.color,
          skin.whiteSide.veinColor,
          1701
        )
      : null;
    const blackTex = skin.blackSide.veinColor
      ? this.getOrCreateVeinTex(
          `${skinId}:b`,
          skin.blackSide.color,
          skin.blackSide.veinColor,
          2903
        )
      : null;

    applyMarbleSkinToMaterial(this.whiteMarbleMat, skin.whiteSide, whiteTex);
    applyMarbleSkinToMaterial(this.blackMarbleMat, skin.blackSide, blackTex);

    for (const m of this.marbles) {
      const mat = m.sphere.material as THREE.MeshPhysicalMaterial;
      if (m.color === 'white') {
        applyMarbleSkinToMaterial(mat, skin.whiteSide, whiteTex);
      } else {
        applyMarbleSkinToMaterial(mat, skin.blackSide, blackTex);
      }
    }
  }

  public setCameraPreset(preset: CameraPreset): void {
    this.cameraPreset = preset;
    this.updateCameraFraming(
      this.container.clientWidth,
      this.container.clientHeight,
      false
    );
  }

  private updateCameraFraming(
    width: number,
    height: number,
    instant: boolean
  ): void {
    const aspect = width / Math.max(height, 1);
    const portraitBoost = aspect < 0.72 ? (0.72 - aspect) * 5.2 : 0;
    this.isoCameraPos.set(0, 7.8 + portraitBoost * 0.9, 4.7 + portraitBoost * 0.55);
    this.topCameraPos.set(0, 9.5 + portraitBoost * 1.1, 0.08);

    const target =
      this.cameraPreset === 'top' ? this.topCameraPos : this.isoCameraPos;
    this.cameraTargetPos.copy(target);
    if (instant) {
      this.camera.position.copy(target);
      this.cameraTransitioning = false;
    } else {
      this.cameraTransitioning = true;
    }
    this.controls.update();
  }

  private buildLights(): void {
    const hemi = new THREE.HemisphereLight(0xf6f8fc, 0x241d19, 0.68);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1de, 2.05);
    keyLight.position.set(-4.8, 10.5, 5.4);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.camera.left = -5.2;
    keyLight.shadow.camera.right = 5.2;
    keyLight.shadow.camera.top = 5.2;
    keyLight.shadow.camera.bottom = -5.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdce8f8, 0.78);
    fillLight.position.set(6.0, 5.8, -5.0);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfff8f0, 0.44);
    rimLight.position.set(0, 4.4, -7.2);
    this.scene.add(rimLight);

    this.orbitButtonAccentLight = new THREE.PointLight(0xffdfb0, 0.14, 3.6, 2);
    this.orbitButtonAccentLight.position.set(0, BOARD_TOP_Y + 0.85, 0);
    this.scene.add(this.orbitButtonAccentLight);
  }

  private createRoundedRectShape(
    halfW: number,
    halfH: number,
    radius: number
  ): THREE.Shape {
    const r = Math.min(radius, halfW * 0.9, halfH * 0.9);
    const s = new THREE.Shape();
    s.moveTo(-halfW + r, -halfH);
    s.lineTo(halfW - r, -halfH);
    s.quadraticCurveTo(halfW, -halfH, halfW, -halfH + r);
    s.lineTo(halfW, halfH - r);
    s.quadraticCurveTo(halfW, halfH, halfW - r, halfH);
    s.lineTo(-halfW + r, halfH);
    s.quadraticCurveTo(-halfW, halfH, -halfW, halfH - r);
    s.lineTo(-halfW, -halfH + r);
    s.quadraticCurveTo(-halfW, -halfH, -halfW + r, -halfH);
    return s;
  }

  private createRoundedRectHolePath(
    halfW: number,
    halfH: number,
    radius: number
  ): THREE.Path {
    const r = Math.min(radius, halfW * 0.9, halfH * 0.9);
    const p = new THREE.Path();
    p.moveTo(-halfW + r, -halfH);
    p.quadraticCurveTo(-halfW, -halfH, -halfW, -halfH + r);
    p.lineTo(-halfW, halfH - r);
    p.quadraticCurveTo(-halfW, halfH, -halfW + r, halfH);
    p.lineTo(halfW - r, halfH);
    p.quadraticCurveTo(halfW, halfH, halfW, halfH - r);
    p.lineTo(halfW, -halfH + r);
    p.quadraticCurveTo(halfW, -halfH, halfW - r, -halfH);
    p.lineTo(-halfW + r, -halfH);
    return p;
  }

  /**
   * Creates a clockwise hole Path shaped as a directional teardrop ("eyedrop"):
   * circular head of radius `cupR` around `(cx, cy)` and tapered curved tail extending along `flowAngle`.
   */
  private createTeardropHolePath(
    cx: number,
    cy: number,
    cupR: number,
    tailLen: number,
    flowAngle: number
  ): THREE.Path {
    const p = new THREE.Path();
    const cos = Math.cos(flowAngle);
    const sin = Math.sin(flowAngle);
    const toWorld = (lx: number, ly: number): [number, number] => [
      cx + lx * cos - ly * sin,
      cy + lx * sin + ly * cos,
    ];

    // Sample rounded teardrop perimeter clockwise for ExtrudeGeometry hole winding
    const points: [number, number][] = [];
    const arcSteps = 18;
    // Start at top tangency (+40 deg) and sweep around back (-40 deg)
    const startA = 0.72;
    const endA = Math.PI * 2 - 0.72;
    for (let i = 0; i <= arcSteps; i++) {
      const a = startA + (i / arcSteps) * (endA - startA);
      points.push(toWorld(Math.cos(a) * cupR, Math.sin(a) * cupR));
    }

    // Taper from lower tangency to rounded tail tip (+tailLen, 0) and back to top tangency
    const tipR = 0.065;
    points.push(toWorld(tailLen * 0.56, -cupR * 0.52));
    points.push(toWorld(tailLen, -tipR));
    points.push(toWorld(tailLen + tipR * 0.65, 0));
    points.push(toWorld(tailLen, tipR));
    points.push(toWorld(tailLen * 0.56, cupR * 0.52));

    p.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      p.lineTo(points[i][0], points[i][1]);
    }
    p.closePath();
    return p;
  }

  /**
   * Builds a 2D Shape of the teardrop ("eyedrop") pocket collar or inner flap.
   */
  private createTeardropShape(
    cupR: number,
    tailLen: number,
    ringMargin = 0
  ): THREE.Shape {
    const outerR = cupR + ringMargin;
    const outerTail = tailLen + ringMargin * 0.9;
    const s = new THREE.Shape();
    const startA = 0.72;
    const endA = Math.PI * 2 - 0.72;
    const steps = 18;

    const pts: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const a = startA + (i / steps) * (endA - startA);
      pts.push([Math.cos(a) * outerR, Math.sin(a) * outerR]);
    }
    const tipR = 0.065 + ringMargin * 0.35;
    pts.push([outerTail * 0.56, -outerR * 0.52]);
    pts.push([outerTail, -tipR]);
    pts.push([outerTail + tipR * 0.65, 0]);
    pts.push([outerTail, tipR]);
    pts.push([outerTail * 0.56, outerR * 0.52]);

    s.moveTo(pts[0][0], pts[0][1]);
    // Reverse for CCW Shape winding
    for (let i = pts.length - 1; i >= 1; i--) {
      s.lineTo(pts[i][0], pts[i][1]);
    }
    s.closePath();
    return s;
  }

  private createCounterclockwiseButtonCapTexture(
    maxAnisotropy: number
  ): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;

    ctx.clearRect(0, 0, size, size);

    // Subtle recessed circular grip ring
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 94, 0, Math.PI * 2);
    ctx.stroke();

    // Embossed counterclockwise orbit arrow arc
    ctx.strokeStyle = 'rgba(255, 245, 230, 0.28)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, 56, -Math.PI * 0.18, Math.PI * 1.15, true);
    ctx.stroke();

    // Counterclockwise arrowhead at end angle (Math.PI * 1.15, CCW tangent = angle - PI/2)
    const endA = Math.PI * 1.15;
    const ax = cx + Math.cos(endA) * 56;
    const ay = cy + Math.sin(endA) * 56;
    ctx.fillStyle = 'rgba(255, 245, 230, 0.34)';
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(endA);
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(13, 9);
    ctx.lineTo(-13, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  }

  private buildTableAndSquareBoard(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const slotAoTex = createSlotAoTexture();
    const tableTex = createTableWoodTexture(maxAniso);
    const shadowTex = createContactShadowTexture();
    const flexiqTex = createRailInscriptionOverlayTexture('FLEXIQ.', maxAniso);
    const orbitoTex = createRailInscriptionOverlayTexture('ORBITO', maxAniso);
    const ccwCapTex = this.createCounterclockwiseButtonCapTexture(maxAniso);

    this.disposables.push(
      slotAoTex,
      tableTex,
      shadowTex,
      flexiqTex,
      orbitoTex,
      ccwCapTex
    );

    // 1. Dark smoked-walnut tabletop surface + soft rounded-square contact shadow
    const tableGeom = new THREE.PlaneGeometry(46, 46);
    const tableMat = new THREE.MeshStandardMaterial({
      map: tableTex,
      roughness: 0.74,
      metalness: 0.0,
    });
    const tableMesh = new THREE.Mesh(tableGeom, tableMat);
    tableMesh.name = 'TabletopSurface';
    tableMesh.rotation.x = -Math.PI / 2;
    tableMesh.position.y = -0.22;
    tableMesh.receiveShadow = true;
    this.scene.add(tableMesh);
    this.disposables.push(tableGeom, tableMat);

    const shadowGeom = new THREE.PlaneGeometry(7.9, 7.9);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    const shadowPlane = new THREE.Mesh(shadowGeom, shadowMat);
    shadowPlane.name = 'BoardContactShadow';
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.208;
    this.scene.add(shadowPlane);
    this.disposables.push(shadowGeom, shadowMat);

    // Board root hierarchy
    this.boardGroup.name = 'FlexiQ_Orbito_Square_Board';
    this.baseBodyGroup.name = 'BoardBaseBody';
    this.frameGroup.name = 'RaisedPerimeterFrame';
    this.surfaceGroup.name = 'PlayingSurfaceAndTeardrops';
    this.trackGroup.name = 'OrbitalTrackChannels';
    this.centralButtonGroup.name = 'CentralOrbitoButton';
    this.marbleGroup.name = 'Marbles';

    this.scene.add(this.boardGroup);
    this.boardGroup.add(this.baseBodyGroup);
    this.boardGroup.add(this.frameGroup);
    this.boardGroup.add(this.surfaceGroup);
    this.boardGroup.add(this.trackGroup);
    this.boardGroup.add(this.centralButtonGroup);
    this.boardGroup.add(this.marbleGroup);

    // Wood-grain PBR materials from boardThemes.ts + boardTextures.ts
    const woodRig = createBoardThemeMaterials(this.currentTheme.id, maxAniso);
    this.bodyMat = woodRig.bodyMat;
    this.surfaceMat = woodRig.surfaceMat;
    this.trackMat = woodRig.trackMat;
    this.buttonMat = woodRig.buttonMat;
    this.disposables.push(woodRig);

    // =========================================================================
    // 1. SQUARE BASE BODY (176 × 176 mm, smooth rounded outer corners & bevels)
    // =========================================================================
    const baseShape = this.createRoundedRectShape(
      BOARD_HALF_EXTENT,
      BOARD_HALF_EXTENT,
      BOARD_CORNER_RADIUS
    );
    const baseGeom = new THREE.ExtrudeGeometry(baseShape, {
      depth: 0.23,
      bevelEnabled: true,
      bevelThickness: 0.032,
      bevelSize: 0.032,
      bevelSegments: 3,
      curveSegments: 16,
    });
    baseGeom.rotateX(-Math.PI / 2);
    const baseMesh = new THREE.Mesh(baseGeom, this.bodyMat);
    baseMesh.name = 'MainSquareBody';
    baseMesh.position.y = -0.17;
    baseMesh.castShadow = !this.isSoftwareGl;
    baseMesh.receiveShadow = true;
    this.baseBodyGroup.add(baseMesh);

    // 4 Corner molded foot tabs matching original FlexiQ Orbito base
    const footShape = this.createRoundedRectShape(0.32, 0.32, 0.08);
    const footGeom = new THREE.ExtrudeGeometry(footShape, {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    footGeom.rotateX(-Math.PI / 2);
    const cornerSigns: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    cornerSigns.forEach(([sx, sz], idx) => {
      const foot = new THREE.Mesh(footGeom, this.bodyMat);
      foot.name = `CornerStabilizerFoot_${idx + 1}`;
      foot.position.set(sx * 2.78, -0.195, sz * 2.78);
      foot.castShadow = !this.isSoftwareGl;
      foot.receiveShadow = true;
      this.baseBodyGroup.add(foot);
    });

    this.disposables.push(baseGeom, footGeom);

    // =========================================================================
    // 2. RAISED PERIMETER FRAME + RAIL INSCRIPTIONS ("FLEXIQ." & "ORBITO")
    // =========================================================================
    const frameShape = this.createRoundedRectShape(
      BOARD_HALF_EXTENT,
      BOARD_HALF_EXTENT,
      BOARD_CORNER_RADIUS
    );
    frameShape.holes.push(this.createRoundedRectHolePath(2.42, 2.42, 0.18));
    const frameGeom = new THREE.ExtrudeGeometry(frameShape, {
      depth: 0.2,
      bevelEnabled: true,
      bevelThickness: 0.026,
      bevelSize: 0.026,
      bevelSegments: 3,
      curveSegments: 14,
    });
    frameGeom.rotateX(-Math.PI / 2);
    const frameMesh = new THREE.Mesh(frameGeom, this.bodyMat);
    frameMesh.name = 'RaisedOuterFrame';
    frameMesh.position.y = 0.095;
    frameMesh.castShadow = !this.isSoftwareGl;
    frameMesh.receiveShadow = true;
    this.frameGroup.add(frameMesh);

    // Subtle recessed rail vent slots around perimeter frame
    const ventGeom = new THREE.BoxGeometry(0.46, 0.02, 0.055);
    const ventPositions: [number, number, number][] = [
      [-1.78, 2.68, 0],
      [1.78, 2.68, 0],
      [-1.78, -2.68, 0],
      [1.78, -2.68, 0],
      [2.68, -1.78, Math.PI / 2],
      [2.68, 1.78, Math.PI / 2],
      [-2.68, -1.78, Math.PI / 2],
      [-2.68, 1.78, Math.PI / 2],
    ];
    ventPositions.forEach(([vx, vz, ry], idx) => {
      const vent = new THREE.Mesh(ventGeom, this.trackMat);
      vent.name = `PerimeterGroove_${idx + 1}`;
      vent.position.set(vx, 0.315, vz);
      vent.rotation.y = ry;
      this.frameGroup.add(vent);
    });

    // Embossed rail labels: FLEXIQ. on front (+Z) and back (-Z), ORBITO on left (-X) and right (+X)
    const decalGeom = new THREE.PlaneGeometry(1.18, 0.295);
    decalGeom.rotateX(-Math.PI / 2);

    const flexiqMat = new THREE.MeshStandardMaterial({
      map: flexiqTex,
      transparent: true,
      roughness: 0.6,
      metalness: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const orbitoMat = new THREE.MeshStandardMaterial({
      map: orbitoTex,
      transparent: true,
      roughness: 0.6,
      metalness: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const frontBrand = new THREE.Mesh(decalGeom, flexiqMat);
    frontBrand.position.set(0, 0.323, 2.68);
    this.frameGroup.add(frontBrand);

    const backBrand = new THREE.Mesh(decalGeom, flexiqMat);
    backBrand.position.set(0, 0.323, -2.68);
    backBrand.rotation.y = Math.PI;
    this.frameGroup.add(backBrand);

    const rightBrand = new THREE.Mesh(decalGeom, orbitoMat);
    rightBrand.position.set(2.68, 0.323, 0);
    rightBrand.rotation.y = Math.PI / 2;
    this.frameGroup.add(rightBrand);

    const leftBrand = new THREE.Mesh(decalGeom, orbitoMat);
    leftBrand.position.set(-2.68, 0.323, 0);
    leftBrand.rotation.y = -Math.PI / 2;
    this.frameGroup.add(leftBrand);

    this.disposables.push(frameGeom, ventGeom, decalGeom, flexiqMat, orbitoMat);

    // =========================================================================
    // 3. RECESSED TRACK CHANNELS + PLAYING SURFACE WITH 16 EYEDROP SLOTS
    // =========================================================================
    // Solid lower track bed beneath recessed teardrop slots (trackMat)
    const trackFloorShape = this.createRoundedRectShape(2.44, 2.44, 0.16);
    const trackFloorGeom = new THREE.ExtrudeGeometry(trackFloorShape, {
      depth: 0.075,
      bevelEnabled: false,
    });
    trackFloorGeom.rotateX(-Math.PI / 2);
    const trackFloorMesh = new THREE.Mesh(trackFloorGeom, this.trackMat);
    trackFloorMesh.name = 'RecessedTrackFloor';
    trackFloorMesh.position.y = BOARD_TOP_Y - 0.145;
    trackFloorMesh.receiveShadow = true;
    this.trackGroup.add(trackFloorMesh);

    // Outer recessed orbital square channel groove connecting the 12 outer slots
    const outerGrooveShape = this.createRoundedRectShape(2.08, 2.08, 0.24);
    outerGrooveShape.holes.push(this.createRoundedRectHolePath(1.46, 1.46, 0.16));
    const outerGrooveGeom = new THREE.ExtrudeGeometry(outerGrooveShape, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    outerGrooveGeom.rotateX(-Math.PI / 2);
    const outerGrooveMesh = new THREE.Mesh(outerGrooveGeom, this.trackMat);
    outerGrooveMesh.name = 'OuterOrbitRecessedGroove';
    outerGrooveMesh.position.y = BOARD_TOP_Y - 0.068;
    outerGrooveMesh.receiveShadow = true;
    this.trackGroup.add(outerGrooveMesh);

    // Inner recessed orbital square channel groove connecting the 4 inner slots
    const innerGrooveShape = this.createRoundedRectShape(0.86, 0.86, 0.14);
    innerGrooveShape.holes.push(this.createRoundedRectHolePath(0.38, 0.38, 0.08));
    const innerGrooveGeom = new THREE.ExtrudeGeometry(innerGrooveShape, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    innerGrooveGeom.rotateX(-Math.PI / 2);
    const innerGrooveMesh = new THREE.Mesh(innerGrooveGeom, this.trackMat);
    innerGrooveMesh.name = 'InnerOrbitRecessedGroove';
    innerGrooveMesh.position.y = BOARD_TOP_Y - 0.068;
    innerGrooveMesh.receiveShadow = true;
    this.trackGroup.add(innerGrooveMesh);

    // Raised square playing deck with 16 directional teardrop ("eyedrop") cutouts
    const deckShape = this.createRoundedRectShape(2.43, 2.43, 0.16);
    deckShape.holes.push(this.createRoundedRectHolePath(0.36, 0.36, 0.08)); // Center button well
    for (let i = 0; i < 16; i++) {
      const pos = CELL_POSITIONS[i];
      const flowAngle = getSlotFlowAngle(i);
      deckShape.holes.push(
        this.createTeardropHolePath(pos.x, -pos.z, 0.325, 0.48, flowAngle)
      );
    }

    const deckGeom = new THREE.ExtrudeGeometry(deckShape, {
      depth: 0.078,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 12,
    });
    deckGeom.rotateX(-Math.PI / 2);
    const deckMesh = new THREE.Mesh(deckGeom, this.surfaceMat);
    deckMesh.name = 'PlayingSurfaceDeck';
    deckMesh.position.y = BOARD_TOP_Y - 0.078;
    deckMesh.castShadow = !this.isSoftwareGl;
    deckMesh.receiveShadow = true;
    this.surfaceGroup.add(deckMesh);

    // Raised molded separation frame between outer orbit (12) and inner orbit (4)
    const innerDividerShape = this.createRoundedRectShape(1.22, 1.22, 0.12);
    innerDividerShape.holes.push(this.createRoundedRectHolePath(1.09, 1.09, 0.09));
    const innerDividerGeom = new THREE.ExtrudeGeometry(innerDividerShape, {
      depth: 0.068,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    innerDividerGeom.rotateX(-Math.PI / 2);
    const innerDividerMesh = new THREE.Mesh(innerDividerGeom, this.surfaceMat);
    innerDividerMesh.name = 'OrbitSeparationDividerWall';
    innerDividerMesh.position.y = BOARD_TOP_Y - 0.008;
    innerDividerMesh.castShadow = !this.isSoftwareGl;
    innerDividerMesh.receiveShadow = true;
    this.surfaceGroup.add(innerDividerMesh);

    // 4 molded structural cross ribs linking center button pedestal to inner wall
    const ribGeom = new THREE.BoxGeometry(0.11, 0.045, 0.8);
    const ribAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
    ribAngles.forEach((ang, idx) => {
      const rib = new THREE.Mesh(ribGeom, this.surfaceMat);
      rib.name = `CenterSupportRib_${idx + 1}`;
      rib.position.set(Math.sin(ang) * 0.72, BOARD_TOP_Y - 0.015, Math.cos(ang) * 0.72);
      rib.rotation.y = ang;
      rib.receiveShadow = true;
      this.surfaceGroup.add(rib);
    });

    this.disposables.push(
      trackFloorGeom,
      outerGrooveGeom,
      innerGrooveGeom,
      deckGeom,
      innerDividerGeom,
      ribGeom
    );

    // =========================================================================
    // 4. 16 DIRECTIONAL TEARDROP POCKETS + HINGE FLAPS + INDICATOR RINGS
    // =========================================================================
    const flapShape = this.createTeardropShape(0.265, 0.37, 0);
    const flapGeom = new THREE.ExtrudeGeometry(flapShape, {
      depth: 0.02,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
    });
    flapGeom.rotateX(-Math.PI / 2);

    const aoPlaneGeom = new THREE.PlaneGeometry(0.95, 0.78);
    aoPlaneGeom.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: slotAoTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.76,
    });

    const slotRingGeom = new THREE.RingGeometry(0.328, 0.372, 32);
    slotRingGeom.rotateX(-Math.PI / 2);

    const hitGeom = new THREE.CylinderGeometry(0.45, 0.45, 0.3, 20);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    this.disposables.push(
      flapGeom,
      aoPlaneGeom,
      aoMat,
      slotRingGeom,
      hitGeom,
      hitMat
    );

    for (let i = 0; i < 16; i++) {
      const pos = CELL_POSITIONS[i];
      const flowAngle = getSlotFlowAngle(i);

      // Soft ambient occlusion centered over the teardrop pocket
      const aoPlane = new THREE.Mesh(aoPlaneGeom, aoMat);
      aoPlane.position.set(pos.x, BOARD_TOP_Y - 0.072, pos.z);
      aoPlane.rotation.y = flowAngle;
      // Offset AO slightly so cup center (0.36 * 0.95 = 0.342 from left = -0.133) aligns with marble (0,0)
      aoPlane.translateX(0.13);
      this.trackGroup.add(aoPlane);

      // Hinged wood flap inside each teardrop recess that tilts downward on marble weight / orbit
      const flapRoot = new THREE.Group();
      flapRoot.name = `TeardropFlapRoot_${i}`;
      flapRoot.position.set(pos.x, BOARD_TOP_Y - 0.036, pos.z);
      flapRoot.rotation.y = flowAngle;

      const flapPivot = new THREE.Group();
      flapPivot.name = `TeardropFlapPivot_${i}`;
      // Pivot located at tail tip so the cup end hinges downward like the real Orbito flap
      flapPivot.position.set(0.36, 0, 0);

      const flapMesh = new THREE.Mesh(flapGeom, this.trackMat);
      flapMesh.name = `TeardropHingeFlap_${i}`;
      flapMesh.position.set(-0.36, 0, 0);
      flapMesh.receiveShadow = true;
      flapPivot.add(flapMesh);

      flapRoot.add(flapPivot);
      this.trackGroup.add(flapRoot);

      this.flapStates.push({
        pivot: flapPivot,
        currentLift: 1,
        velLift: 0,
        targetLift: 1,
      });

      // Flush slot indicator ring (transparent at rest, illuminates for valid moves / win)
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.5,
        metalness: 0.0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const ring = new THREE.Mesh(slotRingGeom, ringMat);
      ring.name = `SlotIndicator_${i}`;
      ring.position.set(pos.x, BOARD_TOP_Y + 0.008, pos.z);
      this.surfaceGroup.add(ring);
      this.slotRingMeshes.push(ring);
      this.disposables.push(ringMat);

      // Raycast hit proxy (layer 1)
      const hitMesh = new THREE.Mesh(hitGeom, hitMat);
      hitMesh.position.set(pos.x, BOARD_TOP_Y + 0.14, pos.z);
      hitMesh.layers.set(1);
      hitMesh.userData = { kind: 'cell', index: i };
      this.boardGroup.add(hitMesh);
      this.cellHitMeshes.push(hitMesh);
    }

    // =========================================================================
    // 5. CENTRAL PUSH BUTTON (Raised circular cap + fluted column + CCW mark)
    // =========================================================================
    const wellCollarShape = this.createRoundedRectShape(0.41, 0.41, 0.09);
    wellCollarShape.holes.push(this.createRoundedRectHolePath(0.28, 0.28, 0.06));
    const wellCollarGeom = new THREE.ExtrudeGeometry(wellCollarShape, {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    wellCollarGeom.rotateX(-Math.PI / 2);
    const wellCollar = new THREE.Mesh(wellCollarGeom, this.surfaceMat);
    wellCollar.name = 'CenterButtonPedestal';
    wellCollar.position.y = BOARD_TOP_Y - 0.02;
    wellCollar.castShadow = !this.isSoftwareGl;
    wellCollar.receiveShadow = true;
    this.surfaceGroup.add(wellCollar);

    // Movable plunger assembly
    const plungerStemGeom = new THREE.CylinderGeometry(0.15, 0.17, 0.34, 16);
    const plungerStem = new THREE.Mesh(plungerStemGeom, this.buttonMat);
    plungerStem.name = 'CentralButtonStem';
    plungerStem.position.y = BOARD_TOP_Y + 0.06;
    plungerStem.castShadow = !this.isSoftwareGl;
    plungerStem.receiveShadow = true;
    this.centralButtonGroup.add(plungerStem);

    // Fluted ribs around plunger shaft matching original Orbito stem
    const stemRibGeom = new THREE.BoxGeometry(0.045, 0.26, 0.36);
    const ribA = new THREE.Mesh(stemRibGeom, this.bodyMat);
    ribA.position.y = BOARD_TOP_Y + 0.03;
    this.centralButtonGroup.add(ribA);
    const ribB = new THREE.Mesh(stemRibGeom, this.bodyMat);
    ribB.position.y = BOARD_TOP_Y + 0.03;
    ribB.rotation.y = Math.PI / 2;
    this.centralButtonGroup.add(ribB);

    // Concave rounded button cap via LatheGeometry
    const capProfile = [
      new THREE.Vector2(0.0, 0.025),
      new THREE.Vector2(0.16, 0.02),
      new THREE.Vector2(0.32, 0.042),
      new THREE.Vector2(0.37, 0.056),
      new THREE.Vector2(0.385, 0.04),
      new THREE.Vector2(0.375, -0.025),
      new THREE.Vector2(0.15, -0.055),
      new THREE.Vector2(0.0, -0.055),
    ];
    const capGeom = new THREE.LatheGeometry(capProfile, 40);
    const capMesh = new THREE.Mesh(capGeom, this.buttonMat);
    capMesh.name = 'CentralButtonCap';
    capMesh.position.y = BOARD_TOP_Y + 0.23;
    capMesh.castShadow = !this.isSoftwareGl;
    capMesh.receiveShadow = true;
    this.centralButtonGroup.add(capMesh);

    // Subtle embossed counterclockwise arrow overlay on top of cap
    const ccwOverlayGeom = new THREE.CircleGeometry(0.33, 32);
    ccwOverlayGeom.rotateX(-Math.PI / 2);
    const ccwOverlayMat = new THREE.MeshStandardMaterial({
      map: ccwCapTex,
      transparent: true,
      roughness: 0.45,
      metalness: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const ccwOverlay = new THREE.Mesh(ccwOverlayGeom, ccwOverlayMat);
    ccwOverlay.name = 'CentralButtonArrowEmblem';
    ccwOverlay.position.y = BOARD_TOP_Y + 0.282;
    this.centralButtonGroup.add(ccwOverlay);

    // Orbit-ready indicator ring around button pedestal
    const btnGlowGeom = new THREE.TorusGeometry(0.41, 0.018, 12, 40);
    btnGlowGeom.rotateX(Math.PI / 2);
    this.buttonGlowRingMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      transparent: true,
      opacity: 0,
      roughness: 0.45,
      metalness: 0.0,
    });
    const btnGlowRing = new THREE.Mesh(btnGlowGeom, this.buttonGlowRingMat);
    btnGlowRing.name = 'CentralButtonOrbitReadyRing';
    btnGlowRing.position.y = BOARD_TOP_Y + 0.072;
    this.surfaceGroup.add(btnGlowRing);

    const btnHitGeom = new THREE.CylinderGeometry(0.46, 0.46, 0.56, 24);
    this.orbitButtonHitMesh = new THREE.Mesh(btnHitGeom, hitMat);
    this.orbitButtonHitMesh.position.y = BOARD_TOP_Y + 0.22;
    this.orbitButtonHitMesh.layers.set(1);
    this.orbitButtonHitMesh.userData = { kind: 'orbit' };
    this.boardGroup.add(this.orbitButtonHitMesh);

    this.disposables.push(
      wellCollarGeom,
      plungerStemGeom,
      stemRibGeom,
      capGeom,
      ccwOverlayGeom,
      ccwOverlayMat,
      btnGlowGeom,
      this.buttonGlowRingMat,
      btnHitGeom
    );
  }

  private buildMarbleAssets(): void {
    this.marbleGeom = new THREE.SphereGeometry(MARBLE_RADIUS, 36, 28);
    this.haloGeom = new THREE.RingGeometry(0.31, 0.37, 36);
    this.haloGeom.rotateX(-Math.PI / 2);

    this.whiteMarbleMat = new THREE.MeshPhysicalMaterial({
      name: 'Marble_White',
      color: 0xf7f4ee,
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 0.94,
    });

    this.blackMarbleMat = new THREE.MeshPhysicalMaterial({
      name: 'Marble_Black',
      color: 0x141518,
      roughness: 0.08,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      specularIntensity: 1.0,
      specularColor: new THREE.Color(0xffffff),
    });

    this.disposables.push(
      this.marbleGeom,
      this.haloGeom,
      this.whiteMarbleMat,
      this.blackMarbleMat
    );
  }

  private buildConfetti(): void {
    const geom = new THREE.BoxGeometry(0.11, 0.025, 0.065);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.45,
      metalness: 0.05,
    });
    this.confettiMesh = new THREE.InstancedMesh(geom, mat, CONFETTI_COUNT);
    this.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.confettiMesh.frustumCulled = false;
    this.confettiMesh.visible = false;

    const color = new THREE.Color();
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      color.setHex(CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
      this.confettiMesh.setColorAt(i, color);
      this.confettiPieces.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 1,
      });
    }
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }

    this.scene.add(this.confettiMesh);
    this.disposables.push(geom, mat);
  }

  /**
   * Exports a clean 176×176 mm real-world meters GLB replica of the board + 16 marbles.
   */
  public async exportBoardGlb(): Promise<Blob> {
    const exportRoot = new THREE.Group();
    exportRoot.name = 'FlexiQ_Orbito_176mm';
    exportRoot.scale.setScalar(SCENE_UNITS_TO_METERS);

    exportRoot.add(this.baseBodyGroup.clone(true));
    exportRoot.add(this.frameGroup.clone(true));

    const surfaceExport = this.surfaceGroup.clone(true);
    for (let i = surfaceExport.children.length - 1; i >= 0; i--) {
      const child = surfaceExport.children[i];
      if (
        child.name.startsWith('SlotIndicator_') ||
        child.name === 'CentralButtonOrbitReadyRing'
      ) {
        surfaceExport.remove(child);
      }
    }
    exportRoot.add(surfaceExport);

    exportRoot.add(this.trackGroup.clone(true));
    exportRoot.add(this.centralButtonGroup.clone(true));

    const marblesOut = new THREE.Group();
    marblesOut.name = 'Marbles';
    for (let i = 0; i < 16; i++) {
      const isWhite = i < 8;
      const m = new THREE.Mesh(
        this.marbleGeom,
        isWhite ? this.whiteMarbleMat : this.blackMarbleMat
      );
      m.name = `Marble_${isWhite ? 'White' : 'Black'}_${(i % 8) + 1}`;
      m.position.copy(CELL_POSITIONS[i]);
      marblesOut.add(m);
    }
    exportRoot.add(marblesOut);

    const exporter = new GLTFExporter();
    return new Promise((resolve, reject) => {
      exporter.parse(
        exportRoot,
        (result) => {
          if (result instanceof ArrayBuffer) {
            resolve(new Blob([result], { type: 'model/gltf-binary' }));
          } else {
            resolve(
              new Blob([JSON.stringify(result)], { type: 'model/gltf+json' })
            );
          }
        },
        (error) => reject(error),
        { binary: true }
      );
    });
  }

  private spawnMarbleEntity(cellIndex: number, color: 'white' | 'black'): MarbleEntity {
    const group = new THREE.Group();
    const baseMat = color === 'white' ? this.whiteMarbleMat : this.blackMarbleMat;
    const sphereMat = baseMat.clone();
    const sphere = new THREE.Mesh(this.marbleGeom, sphereMat);
    sphere.name = `Marble_${color}_${cellIndex}`;
    sphere.castShadow = !this.isSoftwareGl;
    sphere.receiveShadow = true;
    group.add(sphere);

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xd97706,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(this.haloGeom, haloMat);
    halo.position.y = -MARBLE_RADIUS + 0.04;
    group.add(halo);

    const targetPos = CELL_POSITIONS[cellIndex];
    group.position.copy(targetPos);
    this.marbleGroup.add(group);

    const entity: MarbleEntity = {
      group,
      sphere,
      halo,
      color,
      cellIndex,
      animType: 'none',
      animElapsed: 0,
      animDuration: 0,
      fromPos: targetPos.clone(),
      toPos: targetPos.clone(),
      dropSquishedFlap: false,
      prevWorldPos: targetPos.clone(),
    };
    this.marbles.push(entity);
    return entity;
  }

  private clearAllMarbles(): void {
    for (const m of this.marbles) {
      this.marbleGroup.remove(m.group);
      (m.sphere.material as THREE.Material).dispose();
      (m.halo.material as THREE.Material).dispose();
    }
    this.marbles = [];
  }

  private syncFlapTargetsFromBoard(board: readonly CellValue[], instant = false): void {
    for (let i = 0; i < 16; i++) {
      const occupied = board[i] !== 'empty';
      this.occupiedSlots[i] = occupied;
      const f = this.flapStates[i];
      if (!f) continue;
      f.targetLift = occupied ? 0 : 1;
      if (instant) {
        f.currentLift = f.targetLift;
        f.velLift = 0;
        this.applyFlapPose(f);
      }
    }
  }

  private applyFlapPose(f: HingeFlapState): void {
    // Tilts cup end downward smoothly within the recessed pocket without clipping below the track floor
    const depression = 1 - f.currentLift;
    f.pivot.rotation.z = depression * 0.075;
    f.pivot.position.y = -depression * 0.003;
  }

  private clearConfettiTimer(): void {
    if (this.confettiTimerId !== null) {
      window.clearTimeout(this.confettiTimerId);
      this.confettiTimerId = null;
    }
  }

  private syncBoardInstant(board: readonly CellValue[]): void {
    this.clearConfettiTimer();
    this.orbitAnimElapsed = -1;
    this.buttonPressOffset = 0;
    this.orbitPulseWave = 0;
    this.centralButtonGroup.position.y = 0;
    this.clearAllMarbles();
    for (let i = 0; i < 16; i++) {
      const val = board[i];
      if (val === 'white' || val === 'black') {
        this.spawnMarbleEntity(i, val);
      }
    }
    this.syncFlapTargetsFromBoard(board, true);
  }

  private seedTitleDemo(): void {
    this.titleBoard = Array<CellValue>(16).fill('empty');
    this.titleBoard[0] = 'white';
    this.titleBoard[2] = 'black';
    this.titleBoard[7] = 'white';
    this.titleBoard[15] = 'black';
    this.titleBoard[13] = 'white';
    this.titleBoard[12] = 'black';
    this.titleBoard[5] = 'white';
    this.titleBoard[10] = 'black';
    this.syncBoardInstant(this.titleBoard);
  }

  private triggerConfettiBurst(): void {
    this.confettiActive = true;
    this.confettiMesh.visible = true;
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      const p = this.confettiPieces[i];
      p.active = true;
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.4 + Math.random() * 3.1;
      p.pos.set(
        (Math.random() - 0.5) * 1.4,
        BOARD_TOP_Y + 0.55 + Math.random() * 0.35,
        (Math.random() - 0.5) * 1.4
      );
      p.vel.set(
        Math.cos(angle) * speed,
        4.4 + Math.random() * 3.2,
        Math.sin(angle) * speed
      );
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.rotVel.set(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9
      );
      p.scale = 0.75 + Math.random() * 0.65;
    }
  }

  public updateState(next: SceneVisualState): void {
    this.visualState = next;

    if (next.isTitleMode) {
      if (!this.wasTitleMode) {
        this.wasTitleMode = true;
        this.confettiActive = false;
        this.confettiMesh.visible = false;
        this.titleTimer = 0;
        this.seedTitleDemo();
      }
      this.updateSlotIndicators();
      return;
    }

    if (this.wasTitleMode) {
      this.wasTitleMode = false;
      this.lastProcessedSeq = -1;
      this.confettiActive = false;
      this.confettiMesh.visible = false;
      this.syncBoardInstant(next.gameState.board);
    }

    const gs = next.gameState;
    if (gs.actionSeq !== this.lastProcessedSeq) {
      const prevSeq = this.lastProcessedSeq;
      this.lastProcessedSeq = gs.actionSeq;

      if (gs.actionSeq === 0 || prevSeq === -1 || Math.abs(gs.actionSeq - prevSeq) > 1) {
        this.confettiActive = false;
        this.confettiMesh.visible = false;
        this.syncBoardInstant(gs.board);
      } else if (gs.lastAction) {
        if (gs.lastAction.type === 'place') {
          const { cell, player } = gs.lastAction;
          const existing = this.marbles.find((m) => m.cellIndex === cell);
          if (!existing) {
            const entity = this.spawnMarbleEntity(cell, player);
            entity.fromPos.copy(CELL_POSITIONS[cell]).add(_vec3A.set(0, 1.4, 0));
            entity.toPos.copy(CELL_POSITIONS[cell]);
            entity.group.position.copy(entity.fromPos);
            entity.prevWorldPos.copy(entity.fromPos);
            entity.animType = 'drop';
            entity.animElapsed = 0;
            entity.animDuration = 0.3;
            entity.dropSquishedFlap = false;
            this.occupiedSlots[cell] = true;
          }
        } else if (gs.lastAction.type === 'move') {
          const { from, to } = gs.lastAction;
          const entity = this.marbles.find((m) => m.cellIndex === from);
          if (entity) {
            entity.cellIndex = to;
            entity.fromPos.copy(entity.group.position);
            entity.toPos.copy(CELL_POSITIONS[to]);
            entity.prevWorldPos.copy(entity.group.position);
            entity.animType = 'slide';
            entity.animElapsed = 0;
            entity.animDuration = 0.28;
            this.occupiedSlots[from] = false;
            this.occupiedSlots[to] = true;
            if (this.flapStates[from]) this.flapStates[from].targetLift = 1;
            if (this.flapStates[to]) this.flapStates[to].targetLift = 0;
          } else {
            this.syncBoardInstant(gs.board);
          }
        } else if (gs.lastAction.type === 'orbit') {
          this.animateOrbitTransition(gs.board);
          if (gs.winner && gs.winner !== 'draw') {
            this.clearConfettiTimer();
            this.confettiTimerId = window.setTimeout(() => {
              this.confettiTimerId = null;
              if (!this.disposed && this.visualState?.gameState.winner) {
                this.triggerConfettiBurst();
              }
            }, 620);
          }
        }
      }
    }

    this.updateSlotIndicators();
  }

  private animateOrbitTransition(targetBoard?: readonly CellValue[]): void {
    this.orbitAnimElapsed = 0;
    this.orbitPulseWave = 1.0;

    if (targetBoard) {
      for (let i = 0; i < 16; i++) {
        this.occupiedSlots[i] = targetBoard[i] !== 'empty';
      }
    }

    for (const m of this.marbles) {
      let nextCell = m.cellIndex;
      if (isInnerCell(m.cellIndex)) {
        const idx = getInnerRingSlotIndex(m.cellIndex);
        if (idx !== -1) {
          nextCell = INNER_RING[(idx + 1) % INNER_RING.length];
        }
      } else {
        const idx = getOuterRingSlotIndex(m.cellIndex);
        if (idx !== -1) {
          nextCell = OUTER_RING[(idx + 1) % OUTER_RING.length];
        }
      }
      m.fromPos.copy(CELL_POSITIONS[m.cellIndex]);
      m.cellIndex = nextCell;
      m.toPos.copy(CELL_POSITIONS[nextCell]);
      m.group.position.copy(m.fromPos);
      m.sphere.scale.set(1, 1, 1);
      m.prevWorldPos.copy(m.fromPos);
      m.animType = 'orbit';
      m.animElapsed = 0;
      m.animDuration = 0.4;
    }
  }

  private updateSlotIndicators(): void {
    const isTitle = !this.visualState || this.visualState.isTitleMode;
    const gs = this.visualState?.gameState;
    const canInteract = Boolean(this.visualState?.canInteract);

    const validPlaceSet = new Set<number>();
    const validOppMoveSet = new Set<number>();
    const validTargetSet = new Set<number>();
    const winningCellSet = new Set<number>();

    if (!isTitle && gs) {
      for (const line of gs.winningLines) {
        for (const c of line) winningCellSet.add(c);
      }

      if (canInteract && gs.winner === null && gs.turnStep === 'action') {
        if (gs.selectedOpponentCell !== null) {
          for (const t of getAdjacentEmptyCells(gs.board, gs.selectedOpponentCell)) {
            validTargetSet.add(t);
          }
        } else {
          for (const c of getValidEmptyCells(gs)) validPlaceSet.add(c);
          for (let i = 0; i < 16; i++) {
            if (canSelectOpponentMarble(gs, i)) validOppMoveSet.add(i);
          }
        }
      }
    }

    for (let i = 0; i < 16; i++) {
      const mat = this.slotRingMeshes[i].material as THREE.MeshStandardMaterial;
      const isHovered =
        this.hoveredTarget?.kind === 'cell' && this.hoveredTarget.index === i;

      if (winningCellSet.has(i)) {
        mat.color.setHex(0xf2c15a);
        mat.emissive.setHex(0xd49428);
        mat.emissiveIntensity = 0.72;
        mat.opacity = 0.92;
      } else if (!isTitle && gs?.selectedOpponentCell === i) {
        mat.color.setHex(0xf59e0b);
        mat.emissive.setHex(0xd97706);
        mat.emissiveIntensity = 0.65;
        mat.opacity = 0.9;
      } else if (validTargetSet.has(i)) {
        mat.color.setHex(0xf59e0b);
        mat.emissive.setHex(0xb45309);
        mat.emissiveIntensity = isHovered ? 0.68 : 0.4;
        mat.opacity = isHovered ? 0.85 : 0.55;
      } else if (validPlaceSet.has(i)) {
        mat.color.setHex(0xffffff);
        mat.emissive.setHex(0xe5e7eb);
        mat.emissiveIntensity = isHovered ? 0.52 : 0.14;
        mat.opacity = isHovered ? 0.62 : 0.16;
      } else if (validOppMoveSet.has(i)) {
        mat.color.setHex(0xfbbf24);
        mat.emissive.setHex(0xb45309);
        mat.emissiveIntensity = isHovered ? 0.52 : 0.18;
        mat.opacity = isHovered ? 0.72 : 0.25;
      } else {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
        mat.opacity = 0;
      }
    }
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    const updateNdc = (clientX: number, clientY: number) => {
      const rect = dom.getBoundingClientRect();
      _mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickTarget = ():
      | { kind: 'cell'; index: number }
      | { kind: 'orbit' }
      | null => {
      this.raycaster.layers.set(1);
      this.raycaster.setFromCamera(_mouse, this.camera);
      const targets = [...this.cellHitMeshes, this.orbitButtonHitMesh];
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length === 0) return null;
      return hits[0].object.userData as
        | { kind: 'cell'; index: number }
        | { kind: 'orbit' };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointerDownPos = { x: e.clientX, y: e.clientY, active: true };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!this.pointerDownPos.active) return;
      this.pointerDownPos.active = false;
      const dist = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (dist >= 7) return;

      if (!this.visualState || this.visualState.isTitleMode || !this.visualState.canInteract) {
        return;
      }
      updateNdc(e.clientX, e.clientY);
      const hit = pickTarget();
      if (!hit) return;

      if (hit.kind === 'orbit') {
        this.callbacks.onOrbitClick();
      } else if (hit.kind === 'cell') {
        this.callbacks.onCellClick(hit.index);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - this.lastMoveCheck < 40) return;
      this.lastMoveCheck = now;

      if (!this.visualState || this.visualState.isTitleMode || !this.visualState.canInteract) {
        if (this.hoveredTarget !== null) {
          this.hoveredTarget = null;
          dom.style.cursor = 'grab';
          this.updateSlotIndicators();
        }
        return;
      }

      updateNdc(e.clientX, e.clientY);
      const hit = pickTarget();
      const changed =
        hit?.kind !== this.hoveredTarget?.kind ||
        (hit?.kind === 'cell' &&
          this.hoveredTarget?.kind === 'cell' &&
          hit.index !== this.hoveredTarget.index);

      if (changed) {
        this.hoveredTarget = hit;
        dom.style.cursor = hit ? 'pointer' : 'grab';
        this.updateSlotIndicators();
      }
    };

    const onResize = () => {
      if (this.disposed) return;
      const w = Math.max(this.container.clientWidth, 300);
      const h = Math.max(this.container.clientHeight, 300);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.updateCameraFraming(w, h, false);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      this.callbacks.onContextLost?.();
    };

    const onContextRestored = () => {
      this.callbacks.onContextRestored?.();
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('webglcontextlost', onContextLost);
    dom.addEventListener('webglcontextrestored', onContextRestored);
    window.addEventListener('resize', onResize);

    this.disposables.push({
      dispose: () => {
        dom.removeEventListener('pointerdown', onPointerDown);
        dom.removeEventListener('pointerup', onPointerUp);
        dom.removeEventListener('pointermove', onPointerMove);
        dom.removeEventListener('webglcontextlost', onContextLost);
        dom.removeEventListener('webglcontextrestored', onContextRestored);
        window.removeEventListener('resize', onResize);
      },
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = this.clock.elapsedTime;

    if (this.activeShakeOffset.lengthSq() > 0) {
      this.camera.position.sub(this.activeShakeOffset);
      this.activeShakeOffset.set(0, 0, 0);
    }

    // 1. Title idle orbit demo (counterclockwise along both outer and inner square tracks)
    if (this.wasTitleMode && this.orbitAnimElapsed < 0) {
      this.titleTimer += dt;
      if (this.titleTimer >= 2.2) {
        this.titleTimer = 0;
        const nextTitleBoard = [...this.titleBoard];
        for (let i = 0; i < OUTER_RING.length; i++) {
          const from = OUTER_RING[i];
          const to = OUTER_RING[(i + 1) % OUTER_RING.length];
          nextTitleBoard[to] = this.titleBoard[from];
        }
        for (let i = 0; i < INNER_RING.length; i++) {
          const from = INNER_RING[i];
          const to = INNER_RING[(i + 1) % INNER_RING.length];
          nextTitleBoard[to] = this.titleBoard[from];
        }
        this.titleBoard = nextTitleBoard;
        this.animateOrbitTransition(this.titleBoard);
      }
    }

    if (this.cameraTransitioning) {
      this.camera.position.x = THREE.MathUtils.damp(
        this.camera.position.x,
        this.cameraTargetPos.x,
        7,
        dt
      );
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        this.cameraTargetPos.y,
        7,
        dt
      );
      this.camera.position.z = THREE.MathUtils.damp(
        this.camera.position.z,
        this.cameraTargetPos.z,
        7,
        dt
      );
      if (this.camera.position.distanceTo(this.cameraTargetPos) < 0.02) {
        this.camera.position.copy(this.cameraTargetPos);
        this.cameraTransitioning = false;
      }
    }
    this.controls.update();

    if (this.camShakeElapsed >= 0) {
      this.camShakeElapsed += dt;
      if (this.camShakeElapsed >= this.camShakeDuration) {
        this.camShakeElapsed = -1;
      } else {
        const decay = 1 - this.camShakeElapsed / this.camShakeDuration;
        const amp = this.camShakeAmplitude * decay;
        this.activeShakeOffset.set(
          Math.sin(elapsed * 95) * amp,
          Math.cos(elapsed * 115) * amp * 0.7,
          Math.sin(elapsed * 82 + 1.1) * amp
        );
        this.camera.position.add(this.activeShakeOffset);
      }
    }

    // 2. Central Button press + Counterclockwise Orbit animation (0.0s -> 0.6s)
    this.orbitPulseWave = Math.max(0, this.orbitPulseWave - dt * 1.6);
    if (this.orbitAnimElapsed >= 0) {
      this.orbitAnimElapsed += dt;
      const t = Math.min(this.orbitAnimElapsed, 0.6);

      if (t <= 0.1) {
        const p1 = easeOutCubic(t / 0.1);
        this.buttonPressOffset = -0.115 * p1;
        for (const f of this.flapStates) {
          f.targetLift = 0;
        }
        for (const m of this.marbles) {
          if (m.animType === 'orbit') {
            m.group.position.copy(m.fromPos);
            m.prevWorldPos.copy(m.fromPos);
          }
        }
      } else {
        if (t <= 0.5) {
          this.buttonPressOffset = -0.115;
        } else {
          const p4 = easeOutCubic((t - 0.5) / 0.1);
          this.buttonPressOffset = -0.115 * (1 - p4);
          for (let i = 0; i < 16; i++) {
            const f = this.flapStates[i];
            if (f) f.targetLift = this.occupiedSlots[i] ? 0 : 1;
          }
        }

        const moveProgress = THREE.MathUtils.clamp((t - 0.1) / 0.4, 0, 1);
        const moveT = easeInOutCubic(moveProgress);
        for (const m of this.marbles) {
          if (m.animType !== 'orbit') continue;
          m.group.position.lerpVectors(m.fromPos, m.toPos, moveT);
          m.group.position.y = MARBLE_REST_Y;

          _vec3B.subVectors(m.group.position, m.prevWorldPos);
          _vec3B.y = 0;
          const dist = _vec3B.length();
          if (dist > 0.0001) {
            _rollAxis.crossVectors(_upAxis, _vec3B).normalize();
            _deltaQuat.setFromAxisAngle(_rollAxis, dist / MARBLE_RADIUS);
            m.sphere.quaternion.premultiply(_deltaQuat);
          }
          m.prevWorldPos.copy(m.group.position);

          if (moveProgress >= 1) {
            m.animType = 'none';
            m.group.position.copy(m.toPos);
            m.prevWorldPos.copy(m.toPos);
          }
        }
      }

      if (this.orbitAnimElapsed >= 0.6) {
        this.buttonPressOffset = 0;
        this.orbitAnimElapsed = -1;
        for (const m of this.marbles) {
          if (m.animType === 'orbit') {
            m.animType = 'none';
            m.group.position.copy(m.toPos);
            m.prevWorldPos.copy(m.toPos);
          }
        }
      }
    }

    this.centralButtonGroup.position.y = this.buttonPressOffset;

    // 3. Teardrop hinged flaps spring physics (sub-stepped for unconditional stability across all FPS / SoftwareGL)
    const flapStiffness = 1400;
    const flapDamping = 42;
    const flapSubSteps = Math.max(1, Math.ceil(dt / 0.004));
    const flapSubDt = dt / flapSubSteps;
    for (let i = 0; i < this.flapStates.length; i++) {
      const f = this.flapStates[i];
      for (let s = 0; s < flapSubSteps; s++) {
        const force = -flapStiffness * (f.currentLift - f.targetLift);
        f.velLift += (force - flapDamping * f.velLift) * flapSubDt;
        f.currentLift += f.velLift * flapSubDt;
      }
      f.currentLift = THREE.MathUtils.clamp(f.currentLift, -0.15, 1.15);
      this.applyFlapPose(f);
    }

    // 4. Center Button Orbit-Ready rim glow (Step 2 only)
    const isOrbitStep =
      !this.wasTitleMode &&
      this.visualState?.gameState.turnStep === 'orbit' &&
      this.visualState?.gameState.winner === null;
    const isOrbitGlow = isOrbitStep && Boolean(this.visualState?.canInteract);

    if (isOrbitGlow) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 4.5);
      this.buttonGlowRingMat.opacity = 0.85;
      this.buttonGlowRingMat.emissiveIntensity = pulse * 0.72;
      this.orbitButtonAccentLight.intensity = 0.42 + 0.25 * Math.sin(elapsed * 4.5);
    } else if (isOrbitStep) {
      this.buttonGlowRingMat.opacity = 0.4;
      this.buttonGlowRingMat.emissiveIntensity = 0.28;
      this.orbitButtonAccentLight.intensity = 0.22;
    } else {
      this.buttonGlowRingMat.opacity = 0;
      this.buttonGlowRingMat.emissiveIntensity = 0;
      this.orbitButtonAccentLight.intensity = 0.14 + this.orbitPulseWave * 0.25;
    }

    // 5. Slot hover scale micro-animation
    for (let i = 0; i < 16; i++) {
      const isHovered =
        this.hoveredTarget?.kind === 'cell' && this.hoveredTarget.index === i;
      const targetScale = isHovered ? 1.07 : 1.0;
      this.slotPulsePhases[i] = THREE.MathUtils.damp(
        this.slotPulsePhases[i] || 1,
        targetScale,
        14,
        dt
      );
      this.slotRingMeshes[i].scale.setScalar(this.slotPulsePhases[i]);
    }

    // 6. Marble drop-in & slide animations
    const gs = this.visualState?.gameState;
    const winningCells = new Set<number>();
    if (!this.wasTitleMode && gs) {
      for (const line of gs.winningLines) {
        for (const idx of line) winningCells.add(idx);
      }
    }

    for (const m of this.marbles) {
      if (m.animType === 'drop') {
        m.animElapsed += dt;
        const t = Math.min(m.animElapsed / m.animDuration, 1);

        if (t <= 0.52) {
          const fallP = t / 0.52;
          m.group.position.lerpVectors(m.fromPos, m.toPos, fallP * fallP);
          m.sphere.scale.set(1, 1, 1);
        } else {
          if (!m.dropSquishedFlap) {
            m.dropSquishedFlap = true;
            const f = this.flapStates[m.cellIndex];
            if (f) f.targetLift = 0;
            this.camShakeElapsed = 0;
          }
          const b = (t - 0.52) / 0.48;
          m.group.position.copy(m.toPos);
          m.group.position.y = MARBLE_REST_Y - Math.sin(b * Math.PI) * 0.025;

          let s = 1.0;
          if (b < 0.33) {
            s = THREE.MathUtils.lerp(1.0, 1.1, b / 0.33);
          } else if (b < 0.68) {
            s = THREE.MathUtils.lerp(1.1, 0.95, (b - 0.33) / 0.35);
          } else {
            s = THREE.MathUtils.lerp(0.95, 1.0, (b - 0.68) / 0.32);
          }
          m.sphere.scale.set(s, 2 - s, s);
        }

        if (t >= 1) {
          m.animType = 'none';
          m.group.position.copy(m.toPos);
          m.sphere.scale.set(1, 1, 1);
        }
      } else if (m.animType === 'slide') {
        m.animElapsed += dt;
        const t = Math.min(m.animElapsed / m.animDuration, 1);
        const eased = easeInOutCubic(t);
        m.group.position.lerpVectors(m.fromPos, m.toPos, eased);
        m.group.position.y = MARBLE_REST_Y + Math.sin(t * Math.PI) * 0.1;

        _vec3B.subVectors(m.group.position, m.prevWorldPos);
        _vec3B.y = 0;
        const dist = _vec3B.length();
        if (dist > 0.0001) {
          _rollAxis.crossVectors(_upAxis, _vec3B).normalize();
          _deltaQuat.setFromAxisAngle(_rollAxis, dist / MARBLE_RADIUS);
          m.sphere.quaternion.premultiply(_deltaQuat);
        }
        m.prevWorldPos.copy(m.group.position);

        if (t >= 1) {
          m.animType = 'none';
          m.group.position.copy(m.toPos);
          m.sphere.scale.set(1, 1, 1);
        }
      }

      const isSelected = !this.wasTitleMode && gs?.selectedOpponentCell === m.cellIndex;
      const isWinning = !this.wasTitleMode && winningCells.has(m.cellIndex);
      const sphereMat = m.sphere.material as THREE.MeshPhysicalMaterial;
      const haloMat = m.halo.material as THREE.MeshBasicMaterial;

      if (m.animType === 'none') {
        const targetY = isWinning
          ? MARBLE_REST_Y + 0.28 + Math.sin(elapsed * 3.2 + m.cellIndex * 0.7) * 0.04
          : isSelected
            ? MARBLE_REST_Y + 0.16 + Math.sin(elapsed * 4) * 0.025
            : MARBLE_REST_Y;
        m.group.position.y = THREE.MathUtils.damp(m.group.position.y, targetY, 12, dt);
        m.sphere.scale.x = THREE.MathUtils.damp(m.sphere.scale.x, 1, 14, dt);
        m.sphere.scale.y = THREE.MathUtils.damp(m.sphere.scale.y, 1, 14, dt);
        m.sphere.scale.z = THREE.MathUtils.damp(m.sphere.scale.z, 1, 14, dt);
      }

      if (isWinning) {
        sphereMat.emissive.setHex(0xb8862b);
        sphereMat.emissiveIntensity = 0.28 + 0.16 * Math.sin(elapsed * 4.5);
        haloMat.color.setHex(0xd4a039);
        haloMat.opacity = 0.85;
      } else if (isSelected) {
        sphereMat.emissive.setHex(0xb45309);
        sphereMat.emissiveIntensity = 0.25;
        haloMat.color.setHex(0xd97706);
        haloMat.opacity = 0.9;
      } else {
        sphereMat.emissive.setHex(0x000000);
        sphereMat.emissiveIntensity = 0;
        haloMat.opacity = 0;
      }
    }

    // 7. Confetti simulation
    if (this.confettiActive) {
      let anyAlive = false;
      for (let i = 0; i < CONFETTI_COUNT; i++) {
        const p = this.confettiPieces[i];
        if (!p.active) continue;
        p.vel.y -= 8.8 * dt;
        p.vel.multiplyScalar(1 - 0.85 * dt);
        p.pos.addScaledVector(p.vel, dt);
        p.rot.x += p.rotVel.x * dt;
        p.rot.y += p.rotVel.y * dt;
        p.rot.z += p.rotVel.z * dt;

        if (p.pos.y < -0.15) {
          p.pos.y = -0.15;
          p.vel.y *= -0.3;
          p.vel.x *= 0.65;
          p.vel.z *= 0.65;
          p.scale *= 0.95;
          if (p.scale < 0.12) p.active = false;
        }
        if (p.active) anyAlive = true;

        _quat.setFromEuler(p.rot);
        _scaleVec.setScalar(p.active ? p.scale : 0);
        _mat4.compose(p.pos, _quat, _scaleVec);
        this.confettiMesh.setMatrixAt(i, _mat4);
      }
      this.confettiMesh.instanceMatrix.needsUpdate = true;
      if (!anyAlive) {
        this.confettiActive = false;
        this.confettiMesh.visible = false;
      }
    }

    this.renderer.render(this.scene, this.camera);

    if (!this.hasSignaledReady) {
      this.hasSignaledReady = true;
      this.callbacks.onReady?.();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearConfettiTimer();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.controls.dispose();
    this.clearAllMarbles();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
