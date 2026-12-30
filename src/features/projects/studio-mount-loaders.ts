import type { StudioSceneHandle } from "./studio.types";

export const activateWebGLFallback = (root: HTMLElement | null): void => {
  if (!root) return;
  root.classList.add("has-webgl-fallback");
  const fallback = root.querySelector<HTMLElement>("[data-drum-fallback]");
  if (!fallback) return;
  fallback.removeAttribute("aria-hidden");
  for (const card of fallback.querySelectorAll<HTMLAnchorElement>(".fallback-card")) {
    card.removeAttribute("tabindex");
  }
};

export const loadStudioController = async (): Promise<
  typeof import("./studio-controller") | null
> => {
  try {
    return await import("./studio-controller");
  } catch (err) {
    console.warn("[ProjectsMount] Studio controller load error:", err);
    return null;
  }
};

export const loadStudioScene = async (
  canvas: HTMLCanvasElement,
  onAssetLoaded: () => void,
): Promise<StudioSceneHandle | null> => {
  try {
    const { createStudioWebGLScene } = await import("./studio-webgl-scene");
    const scene = createStudioWebGLScene(
      canvas,
      (err) => {
        console.warn("[ProjectsMount] Studio WebGL fallback triggered:", err);
        activateWebGLFallback(document.querySelector<HTMLElement>("[data-projects-section]"));
      },
      onAssetLoaded,
    );
    if (!scene) return null;
    scene.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight);
    return scene;
  } catch (err) {
    console.warn("[ProjectsMount] Studio WebGL load error:", err);
    return null;
  }
};
