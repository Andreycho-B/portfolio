import { getAudioSystem } from "../../core/audio";
import { getStudioTvBridge } from "../../core/tv-portal-bridge";
import { getCursorController } from "../../design-system/components/cursor-controller";
import {
  type ExperienceMode,
  getStoredExperienceMode,
  getStoredSoundPreference,
  saveExperienceMode,
} from "../consent/consent-storage";
import { initIncomingFluidWipe } from "../transitions/fluid-transition-controller";
import { mountDirectMode, replaceDrumCanvas } from "./direct-drum-mount";
import type { StudioSceneHandle } from "./studio.types";
import type { StudioController } from "./studio-controller";
import {
  activateWebGLFallback,
  loadStudioController,
  loadStudioScene,
} from "./studio-mount-loaders";
import { createStudioPreloader, type StudioPreloaderHandle } from "./studio-preloader";

let activeStudioController: StudioController | null = null;
const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

const runConstructEntry = (
  root: HTMLElement,
  canvas: HTMLCanvasElement | null,
  preloader: StudioPreloaderHandle | null,
  soundEnabled: boolean,
): (() => void) => {
  let cancelled = false;
  let loadedScene: StudioSceneHandle | null = null;
  let ownedController: StudioController | null = null;

  void (async () => {
    await nextFrame();
    if (cancelled) return;
    const [studioScene, studioCtrlMod] = await Promise.all([
      canvas ? loadStudioScene(canvas, () => activeStudioController?.requestFrame()) : null,
      canvas ? loadStudioController() : null,
    ]);
    if (cancelled) {
      studioScene?.dispose();
      return;
    }
    loadedScene = studioScene;
    if (!studioScene || !canvas || !studioCtrlMod) {
      studioScene?.dispose();
      loadedScene = null;
      activateWebGLFallback(root);
      await preloader?.finishAndReveal(() => {
        root.hidden = false;
      });
      return;
    }
    const unsub = studioScene.onLoadProgress((state) => preloader?.update(state));
    await studioScene.whenReady();
    unsub();
    if (cancelled) {
      studioScene.dispose();
      return;
    }
    if (root.dataset.initialized === "true") return;
    ownedController = new studioCtrlMod.StudioController(canvas, studioScene, Boolean(preloader));
    activeStudioController = ownedController;
    root.dataset.initialized = "true";
    studioScene.playIntroOrbit();
    root.hidden = false;
    canvas.style.opacity = "1";
    studioScene.render();
    const startIntroReveal = (): void => {
      ownedController?.playIntroSettling(-1.2);
      if (soundEnabled) getAudioSystem().playProjectArrivalSound();
      ownedController?.requestFrame();
    };
    if (preloader) await preloader.finishAndReveal(startIntroReveal);
    else startIntroReveal();
  })();

  return () => {
    cancelled = true;
    preloader?.dispose();
    if (ownedController) {
      ownedController.destroy();
      if (activeStudioController === ownedController) activeStudioController = null;
      ownedController = null;
      delete root.dataset.initialized;
    } else if (loadedScene) {
      loadedScene.dispose();
      loadedScene = null;
    }
  };
};

export const mountProjectsScreen = (): void => {
  const tvBridge = getStudioTvBridge();
  if (tvBridge) {
    tvBridge.closeToDrum();
    return;
  }
  const root = document.querySelector<HTMLElement>("[data-projects-section]");
  if (!root) return;
  const cursor = getCursorController();
  cursor.setExpanded(false);
  cursor.setPressed(false);
  cursor.setInverted(false);
  initIncomingFluidWipe();

  const preloaderEl = document.querySelector<HTMLElement>("[data-studio-preloader]");
  const directBtn = root.querySelector<HTMLButtonElement>("[data-studio-direct-btn]");
  const consentScreen = document.querySelector<HTMLElement>("[data-consent-screen]");
  const isSkipConsent =
    !consentScreen ||
    consentScreen.style.display === "none" ||
    document.documentElement.classList.contains("skip-consent");

  let preloader: StudioPreloaderHandle | null = null;
  let isLoadingStarted = false;
  let cancelActive: (() => void) | null = null;

  const startStudio = (canvas: HTMLCanvasElement | null, soundEnabled: boolean): void => {
    cancelActive?.();
    cancelActive = null;
    document.documentElement.classList.remove("direct-mode");
    root.dataset.stageMode = "studio";
    preloader ??= createStudioPreloader(preloaderEl);
    cancelActive = runConstructEntry(root, canvas, preloader, soundEnabled);
    preloader = null;
  };
  const startDirect = (): void => {
    cancelActive?.();
    cancelActive = mountDirectMode({
      root,
      preloaderEl,
      onSwitchToStudio: (freshCanvas, nextSound) => startStudio(freshCanvas, nextSound),
      onFallback: () => activateWebGLFallback(root),
    });
  };
  const onDirectSwitch = (event: MouseEvent): void => {
    event.stopPropagation();
    cursor.setMuted(false);
    cursor.setExpanded(false);
    cursor.pulse();
    saveExperienceMode("direct");
    cancelActive?.();
    cancelActive = null;
    replaceDrumCanvas(root);
    startDirect();
  };
  const onDirectBtnEnter = (): void => {
    cursor.setMuted(false);
    cursor.setExpanded(false);
  };
  const onDirectBtnLeave = (): void => cursor.setMuted(false);
  directBtn?.addEventListener("click", onDirectSwitch);
  directBtn?.addEventListener("pointerenter", onDirectBtnEnter);
  directBtn?.addEventListener("pointerleave", onDirectBtnLeave);

  const teardown = (): void => {
    directBtn?.removeEventListener("click", onDirectSwitch);
    directBtn?.removeEventListener("pointerenter", onDirectBtnEnter);
    directBtn?.removeEventListener("pointerleave", onDirectBtnLeave);
    document.removeEventListener("consent:reveal", handleReveal);
    document.removeEventListener("consent:completed", handleCompleted);
    cancelActive?.();
    cancelActive = null;
    preloader?.dispose();
    preloader = null;
  };
  const handleReveal = (event: Event): void => {
    const mode = (event as CustomEvent<{ experienceMode?: ExperienceMode }>).detail?.experienceMode;
    if (mode !== "direct") preloader ??= createStudioPreloader(preloaderEl);
  };
  const handleCompleted = (event: Event): void => {
    if (isLoadingStarted) return;
    isLoadingStarted = true;
    const detail = (
      event as CustomEvent<{ soundEnabled?: boolean; experienceMode?: ExperienceMode }>
    ).detail;
    if ((detail?.experienceMode ?? "direct") === "direct") startDirect();
    else {
      startStudio(
        root.querySelector<HTMLCanvasElement>("[data-drum-canvas]"),
        detail?.soundEnabled ?? false,
      );
    }
  };
  if (isSkipConsent) {
    if (getStoredExperienceMode() === "direct") startDirect();
    else startStudio(root.querySelector("[data-drum-canvas]"), getStoredSoundPreference());
  } else {
    document.addEventListener("consent:reveal", handleReveal);
    document.addEventListener("consent:completed", handleCompleted);
  }
  document.addEventListener("astro:before-swap", teardown, { once: true });
};
