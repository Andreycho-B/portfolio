import { saveExperienceMode } from "../consent/consent-storage";
import type { DirectDrumHandle } from "./direct-drum-controller";

interface DirectMountOptions {
  readonly root: HTMLElement;
  readonly preloaderEl: HTMLElement | null;
  readonly onSwitchToStudio: (freshCanvas: HTMLCanvasElement, soundEnabled: boolean) => void;
  readonly onFallback: () => void;
}

export const replaceDrumCanvas = (root: HTMLElement): HTMLCanvasElement | null => {
  const current = root.querySelector<HTMLCanvasElement>("[data-drum-canvas]");
  if (!current) return null;
  const fresh = current.cloneNode(false) as HTMLCanvasElement;
  current.replaceWith(fresh);
  return fresh;
};

export const dismissStudioPreloader = (preloaderEl: HTMLElement | null): void => {
  document.documentElement.classList.add("direct-mode");
  if (!preloaderEl) return;
  preloaderEl.dataset.dismissed = "true";
  delete preloaderEl.dataset.active;
};

export const mountDirectMode = (options: DirectMountOptions): (() => void) => {
  const { root, preloaderEl, onSwitchToStudio, onFallback } = options;
  dismissStudioPreloader(preloaderEl);
  root.dataset.stageMode = "direct";
  const canvas = root.querySelector<HTMLCanvasElement>("[data-drum-canvas]");
  if (!canvas) {
    onFallback();
    root.hidden = false;
    return () => {};
  }

  let cancelled = false;
  let activeHandle: DirectDrumHandle | null = null;

  void import("./direct-drum-controller")
    .then(({ mountDirectDrum }) => {
      if (cancelled) return;
      const handle = mountDirectDrum(
        root,
        canvas,
        (nextSoundEnabled) => {
          handle?.destroy();
          activeHandle = null;
          saveExperienceMode("studio");
          document.documentElement.classList.remove("direct-mode");
          root.dataset.stageMode = "studio";
          const freshCanvas = replaceDrumCanvas(root);
          if (freshCanvas) onSwitchToStudio(freshCanvas, nextSoundEnabled);
        },
        (err) => {
          console.warn("[DirectMount] WebGL fallback triggered:", err);
          onFallback();
        },
      );
      if (!handle) {
        onFallback();
        root.hidden = false;
        return;
      }
      activeHandle = handle;
    })
    .catch((err: unknown) => {
      if (cancelled) return;
      console.warn("[DirectMount] Direct drum load error:", err);
      onFallback();
      root.hidden = false;
    });

  return () => {
    cancelled = true;
    activeHandle?.destroy();
    activeHandle = null;
  };
};
