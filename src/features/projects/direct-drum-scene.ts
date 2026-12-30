import {
  Color,
  Group,
  HalfFloatType,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { createDrumLensPostPass } from "./drum-glass-shader";
import { DRUM_SLOTS, PROJECTS } from "./project-data";

export interface DirectDrumBounds {
  readonly widthRatio: number;
  readonly heightRatio: number;
}

export interface DirectDrumSceneHandle {
  readonly resize: (widthPx: number, heightPx: number) => void;
  readonly render: (slotPosition: number, scrollVelocity: number) => void;
  readonly isPointOverFrontCard: (clientX: number, clientY: number, rect: DOMRect) => boolean;
  readonly dispose: () => void;
}

const BACKGROUND_HEX = 0xffffff;
const CARD_WIDTH = 2.8;
const CARD_GAP = 0.04;
const CARD_HEIGHT_PER_VIEW_HALF = 0.85;
const CAMERA_FOV_DEG = 36;
const TAN_HALF_FOV = Math.tan(MathUtils.degToRad(CAMERA_FOV_DEG / 2));
const CARD_WIDTH_RATIO_MAX = 0.84;
const CARD_WIDTH_RATIO_MIN = 0.34;
const SLOT_ANGLE = (2 * Math.PI) / DRUM_SLOTS;

const fitTextureCover = (tex: Texture, cardAspect: number): void => {
  const img = tex.image as { width: number; height: number } | undefined;
  if (!img?.width || !img.height) return;
  const isWider = img.width / img.height > cardAspect;
  const ratio = cardAspect / (img.width / img.height);
  tex.repeat.set(isWider ? ratio : 1, isWider ? 1 : 1 / ratio);
  tex.offset.set((1 - tex.repeat.x) / 2, (1 - tex.repeat.y) / 2);
  tex.needsUpdate = true;
};

export const createDirectDrumScene = (
  canvas: HTMLCanvasElement,
  onTextureReady: () => void,
  onContextLost?: (error: Error) => void,
): DirectDrumSceneHandle | null => {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(dpr);
  } catch (err) {
    console.warn("[DirectDrumScene] WebGL initialization failed:", err);
    return null;
  }

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    console.warn("[DirectDrumScene] WebGL context lost");
    onContextLost?.(new Error("WebGL context lost"));
  };
  canvas.addEventListener("webglcontextlost", handleContextLost);

  const scene = new Scene();
  scene.background = new Color(BACKGROUND_HEX);
  const camera = new PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.1, 100);
  const drumGroup = new Group();
  scene.add(drumGroup);

  let cardAspect = 1;
  let disposed = false;
  let frontBounds: DirectDrumBounds = { widthRatio: 0, heightRatio: 0 };

  const texLoader = new TextureLoader();
  const textures = PROJECTS.map((project) => {
    const tex = texLoader.load(
      project.imageSrc,
      (loaded) => {
        if (disposed) return;
        fitTextureCover(loaded, cardAspect);
        onTextureReady();
      },
      undefined,
      (err) => console.warn(`[DirectDrumScene] Texture load failed: ${project.imageSrc}`, err),
    );
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  });

  const cardGeometry = new PlaneGeometry(CARD_WIDTH, 1);
  const materials = textures.map((map) => new MeshBasicMaterial({ map, toneMapped: false }));
  const meshes: Mesh[] = [];
  for (let i = 0; i < DRUM_SLOTS; i++) {
    const mat = materials[i % materials.length];
    if (!mat) continue;
    const mesh = new Mesh(cardGeometry, mat);
    mesh.rotation.x = i * SLOT_ANGLE;
    drumGroup.add(mesh);
    meshes.push(mesh);
  }

  const renderTarget = new WebGLRenderTarget(1, 1, { samples: 4, type: HalfFloatType });
  const postPass = createDrumLensPostPass(renderTarget);

  const resize = (widthPx: number, heightPx: number): void => {
    const width = Math.max(1, widthPx);
    const height = Math.max(1, heightPx);
    const aspect = width / height;
    renderer.setSize(width, height, false);
    renderTarget.setSize(
      Math.max(1, Math.round(width * dpr)),
      Math.max(1, Math.round(height * dpr)),
    );

    const widthRatio = MathUtils.clamp(
      CARD_WIDTH_RATIO_MAX - (aspect - 0.5) * 0.4,
      CARD_WIDTH_RATIO_MIN,
      CARD_WIDTH_RATIO_MAX,
    );
    const halfHeight = CARD_WIDTH / widthRatio / 2 / aspect;
    const cardHeight = CARD_HEIGHT_PER_VIEW_HALF * halfHeight;
    cardAspect = CARD_WIDTH / cardHeight;
    const radius = (cardHeight + CARD_GAP) / (2 * Math.sin(SLOT_ANGLE / 2));

    camera.aspect = aspect;
    camera.position.z = halfHeight / TAN_HALF_FOV;
    camera.updateProjectionMatrix();

    drumGroup.position.z = -radius;
    meshes.forEach((mesh, i) => {
      mesh.scale.set(1, cardHeight, 1);
      mesh.position.set(0, -radius * Math.sin(i * SLOT_ANGLE), radius * Math.cos(i * SLOT_ANGLE));
    });
    for (const tex of textures) fitTextureCover(tex, cardAspect);
    frontBounds = {
      widthRatio: CARD_WIDTH / (2 * halfHeight * aspect),
      heightRatio: cardHeight / (2 * halfHeight),
    };
  };

  const render = (slotPosition: number, scrollVelocity: number): void => {
    drumGroup.rotation.x = -slotPosition * SLOT_ANGLE;
    postPass.updateUniforms(scrollVelocity, 1);
    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postPass.scene, postPass.camera);
  };

  const isPointOverFrontCard = (clientX: number, clientY: number, rect: DOMRect): boolean => {
    if (rect.width <= 0 || rect.height <= 0) return false;
    const nx = Math.abs((clientX - rect.left) / rect.width - 0.5);
    const ny = Math.abs((clientY - rect.top) / rect.height - 0.5);
    return nx <= frontBounds.widthRatio * 0.5 && ny <= frontBounds.heightRatio * 0.5;
  };

  const dispose = (): void => {
    disposed = true;
    canvas.removeEventListener("webglcontextlost", handleContextLost);
    for (const mat of materials) mat.dispose();
    for (const tex of textures) tex.dispose();
    cardGeometry.dispose();
    postPass.dispose();
    renderTarget.dispose();
    renderer.dispose();
  };

  return { resize, render, isPointOverFrontCard, dispose };
};
