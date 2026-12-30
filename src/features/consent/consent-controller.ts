import { gsap } from "gsap";
import { getAudioSystem } from "../../core/audio";
import { getCursorController } from "../../design-system/components/cursor-controller";
import { initCloudCanvas } from "./cloud-controller";
import { type ConsentCollapseTargets, executeCollapseTimeline } from "./consent-collapse";
import {
  type ExperienceMode,
  getStoredExperienceMode,
  getStoredSoundPreference,
  isRecentConsent,
  saveConsentPreference,
} from "./consent-storage";
import { initWelcomeBackdrop } from "./welcome-backdrop";

const CURSOR_LABEL_CONSENT = "Ingresar";

export const initConsentScreen = (): void => {
  const screenElement = document.querySelector<HTMLElement>("[data-consent-screen]");
  const contentElement = document.querySelector<HTMLElement>("[data-consent-content]");
  const promptElement = document.querySelector<HTMLElement>("[data-consent-prompt]");
  const actionsElement = document.querySelector<HTMLElement>("[data-consent-actions]");
  const studioButton = document.querySelector<HTMLButtonElement>("[data-btn-studio]");
  const directButton = document.querySelector<HTMLButtonElement>("[data-btn-direct]");
  const muteButton = document.querySelector<HTMLButtonElement>("[data-btn-mute]");

  if (!screenElement || !contentElement || !promptElement || !actionsElement) return;

  const completeConsentScreen = (soundEnabled: boolean, experienceMode: ExperienceMode) => {
    screenElement.style.display = "none";
    screenElement.style.pointerEvents = "none";
    screenElement.dispatchEvent(
      new CustomEvent("consent:completed", {
        bubbles: true,
        detail: { soundEnabled, experienceMode },
      }),
    );
  };

  if (document.documentElement.classList.contains("skip-consent") || isRecentConsent()) {
    getCursorController().enable();
    const soundEnabled = getStoredSoundPreference();
    const experienceMode = getStoredExperienceMode();
    void getAudioSystem().initialize(soundEnabled);
    completeConsentScreen(soundEnabled, experienceMode);
    return;
  }

  const prefersReduced =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const cloudCanvas = screenElement.querySelector<HTMLCanvasElement>("[data-cloud-canvas]");
  const blueBox = screenElement.querySelector<HTMLElement>("[data-blue-box]");
  const vignette = screenElement.querySelector<HTMLElement>(".top-blur-vignette");

  const backdrop = initWelcomeBackdrop(screenElement);
  const cloud = cloudCanvas
    ? initCloudCanvas(cloudCanvas, { contentEl: contentElement, actionsEl: actionsElement })
    : null;
  const audio = getAudioSystem();
  const cursor = getCursorController();
  const collapseTargets: ConsentCollapseTargets = {
    screenElement,
    contentElement,
    promptElement,
    actionsElement,
    cloudCanvas,
    blueBox,
    vignette,
    cursor,
    backdrop,
    cloud,
  };
  let [isTransitioning, soundEnabled] = [false, true];

  const syncMuteButton = () => {
    if (!muteButton) return;
    muteButton.textContent = soundEnabled ? "Sonido [ON]" : "Sonido [OFF]";
    muteButton.setAttribute("aria-pressed", String(!soundEnabled));
  };
  syncMuteButton();

  const isOnControls = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    Boolean(target.closest("[data-btn-mute], [data-btn-studio], [data-btn-direct]"));

  const handlePointerMove = (event: PointerEvent) => {
    if (isTransitioning) return;
    if (!isOnControls(event.target)) {
      cursor.setMuted(false);
      cursor.setExpanded(true, CURSOR_LABEL_CONSENT);
      return;
    }
    const onMute = event.target instanceof Element && event.target.closest("[data-btn-mute]");
    cursor.setExpanded(false);
    cursor.setMuted(Boolean(onMute) && soundEnabled);
  };
  const handlePointerDown = () => !isTransitioning && cursor.setPressed(true);
  const handlePointerUp = () => cursor.setPressed(false);
  const handleScreenClick = (event: MouseEvent) => {
    if (isTransitioning || isOnControls(event.target)) return;
    executeEntry("direct");
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || isTransitioning) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (document.activeElement === muteButton) return;
    event.preventDefault();
    const mode: ExperienceMode = document.activeElement === studioButton ? "studio" : "direct";
    executeEntry(mode);
  };
  const handleControlEnter = (event: PointerEvent) => {
    if (isTransitioning) return;
    cursor.setExpanded(false);
    cursor.setMuted(event.currentTarget === muteButton && soundEnabled);
  };
  const handleControlLeave = () => {
    if (isTransitioning) return;
    cursor.setMuted(false);
    cursor.setExpanded(true, CURSOR_LABEL_CONSENT);
  };
  const handleMuteClick = (event: MouseEvent) => {
    if (isTransitioning) return;
    event.stopPropagation();
    soundEnabled = !soundEnabled;
    syncMuteButton();
    cursor.setMuted(soundEnabled);
  };
  const handleModeClick = (event: MouseEvent, mode: ExperienceMode) => {
    if (isTransitioning) return;
    event.stopPropagation();
    executeEntry(mode);
  };
  const controlButtons = [studioButton, directButton, muteButton].filter(
    (btn): btn is HTMLButtonElement => btn !== null,
  );
  const events = new AbortController();
  const sig = { signal: events.signal };
  const onBackdropCovered = () => {
    if (!isTransitioning) cursor.setInverted(true);
  };
  const cleanupListeners = () => events.abort();

  const executeEntry = (experienceMode: ExperienceMode) => {
    if (isTransitioning) return;
    isTransitioning = true;
    cleanupListeners();
    cursor.setMuted(false);
    cursor.pulse();
    saveConsentPreference(soundEnabled, experienceMode);
    if (soundEnabled) void audio.initialize(true).then((ok) => ok && audio.playReleaseSound());
    else void audio.initialize(false);

    if (prefersReduced) {
      const targets = [contentElement, actionsElement, cloudCanvas, blueBox, vignette].filter(
        (el): el is HTMLElement | HTMLCanvasElement => el !== null,
      );
      gsap.to(targets, {
        opacity: 0,
        duration: 0.25,
        onComplete: () => {
          cursor.setInverted(false);
          cursor.setExpanded(false);
          backdrop?.destroy();
          cloud?.destroy();
          completeConsentScreen(soundEnabled, experienceMode);
        },
      });
      return;
    }
    executeCollapseTimeline(collapseTargets, soundEnabled, experienceMode);
  };

  cursor.enable();
  cursor.setInverted(screenElement.dataset.backdropActive === "true" || prefersReduced);
  cursor.setExpanded(true, CURSOR_LABEL_CONSENT);
  document.addEventListener("welcome:backdrop-covered", onBackdropCovered, {
    once: true,
    signal: events.signal,
  });
  if (prefersReduced) backdrop?.expand();
  window.addEventListener("pointermove", handlePointerMove, { passive: true, ...sig });
  window.addEventListener("pointerdown", handlePointerDown, sig);
  window.addEventListener("pointerup", handlePointerUp, sig);
  window.addEventListener("keydown", handleKeyDown, sig);
  screenElement.addEventListener("click", handleScreenClick, sig);
  for (const btn of controlButtons) {
    btn.addEventListener("pointerenter", handleControlEnter, sig);
    btn.addEventListener("pointerleave", handleControlLeave, sig);
  }
  studioButton?.addEventListener("click", (e) => handleModeClick(e, "studio"), sig);
  directButton?.addEventListener("click", (e) => handleModeClick(e, "direct"), sig);
  muteButton?.addEventListener("click", handleMuteClick, sig);

  const onBeforeSwap = () => {
    cleanupListeners();
    backdrop?.destroy();
    cloud?.destroy();
  };
  document.addEventListener("astro:before-swap", onBeforeSwap, { once: true });
};
