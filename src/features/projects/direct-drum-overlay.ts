import type { AudioEngineContract } from "../../core/audio.types";
import type { CursorController } from "../../design-system/components/cursor.types";
import type { DrumScrollPhysics } from "./drum-scroll-physics";
import { initEmailCopy } from "./email-copy";
import { LogoMagneticController } from "./logo-magnetic-fx";
import { PROJECT_COUNT, PROJECTS, type ProjectItem } from "./project-data";

export const createDirectKeyHandler = (
  root: HTMLElement,
  viewport: HTMLElement | null,
  physics: DrumScrollPhysics,
  onInteract: (step: number) => void,
  onOpen: () => void,
): ((e: KeyboardEvent) => void) => {
  return (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    if (active !== viewport && !root.contains(active)) return;
    if ((e.key === "Enter" || e.key === " ") && active === viewport) {
      e.preventDefault();
      onOpen();
      return;
    }
    const step = physics.applyKeyNavigation(e.key, PROJECT_COUNT);
    if (step !== 0) {
      e.preventDefault();
      onInteract(step);
    }
  };
};

export interface DirectDrumOverlayHandle {
  readonly syncProject: (index: number) => ProjectItem;
  readonly syncSound: () => void;
  readonly openActive: () => void;
  readonly setVisible: (visible: boolean) => void;
  readonly dispose: () => void;
}

export const bindDirectDrumOverlay = (
  root: HTMLElement,
  audio: AudioEngineContract,
  cursor: CursorController,
  onUiHoverChange: (hovering: boolean) => void,
  onSwitchToStudio: (soundEnabled: boolean) => void,
): DirectDrumOverlayHandle => {
  const overlay = root.querySelector<HTMLElement>("[data-direct-overlay]");
  const titleEl = root.querySelector<HTMLElement>("[data-direct-title]");
  const yearEl = root.querySelector<HTMLElement>("[data-direct-year]");
  const metaLink = root.querySelector<HTMLAnchorElement>("[data-direct-project-link]");
  const indexEl = root.querySelector<HTMLElement>("[data-direct-index]");
  const thumbEl = root.querySelector<HTMLElement>("[data-direct-thumb]");
  const soundBtn = root.querySelector<HTMLButtonElement>("[data-direct-sound]");
  const studioBtn = root.querySelector<HTMLButtonElement>("[data-direct-studio]");
  const logoFx = LogoMagneticController.fromRoot(root);
  const cleanupEmail = initEmailCopy(root);

  const syncProject = (index: number): ProjectItem => {
    const safeIdx = ((index % PROJECT_COUNT) + PROJECT_COUNT) % PROJECT_COUNT;
    const project = PROJECTS[safeIdx] ?? PROJECTS[0];
    if (titleEl) titleEl.textContent = project.title;
    if (yearEl) yearEl.textContent = project.year;
    if (metaLink) metaLink.href = project.externalUrl ?? `/proyectos/${project.slug}`;
    if (indexEl) indexEl.textContent = String(safeIdx + 1).padStart(2, "0");
    if (thumbEl) {
      thumbEl.style.width = `${100 / PROJECT_COUNT}%`;
      thumbEl.style.transform = `translateX(${safeIdx * 100}%)`;
    }
    return project;
  };

  const syncSound = (): void => {
    if (!soundBtn) return;
    const on = !audio.isMuted();
    soundBtn.textContent = `Sonido ${on ? "[ON]" : "[OFF]"}`;
    soundBtn.setAttribute("aria-pressed", String(!on));
  };

  const applySoundCursor = (): void => {
    if (!audio.isMuted()) {
      cursor.setExpanded(false);
      cursor.setMuted(true);
    } else {
      cursor.setMuted(false);
      cursor.setExpanded(true, "Activar");
    }
  };
  const onSound = (): void => {
    audio.toggleMute();
    syncSound();
    applySoundCursor();
  };
  const onStudio = (): void => onSwitchToStudio(!audio.isMuted());
  const onUiEnter = (event: PointerEvent): void => {
    onUiHoverChange(true);
    if (event.currentTarget === soundBtn) applySoundCursor();
    else if (event.currentTarget === metaLink) {
      cursor.setMuted(false);
      cursor.setExpanded(true, "Ver");
    } else {
      cursor.setMuted(false);
      cursor.setExpanded(false);
    }
  };
  const onUiLeave = (): void => {
    onUiHoverChange(false);
    cursor.setMuted(false);
    cursor.setExpanded(false);
  };

  const uiControls = root.querySelectorAll<HTMLElement>("[data-direct-overlay] a, button");
  for (const el of uiControls) {
    el.addEventListener("pointerenter", onUiEnter);
    el.addEventListener("pointerleave", onUiLeave);
  }
  soundBtn?.addEventListener("click", onSound);
  studioBtn?.addEventListener("click", onStudio);

  return {
    syncProject,
    syncSound,
    openActive: () => metaLink?.click(),
    setVisible: (visible) => {
      if (overlay) overlay.hidden = !visible;
    },
    dispose: () => {
      logoFx?.destroy();
      cleanupEmail();
      soundBtn?.removeEventListener("click", onSound);
      studioBtn?.removeEventListener("click", onStudio);
      for (const el of uiControls) {
        el.removeEventListener("pointerenter", onUiEnter);
        el.removeEventListener("pointerleave", onUiLeave);
      }
      if (overlay) overlay.hidden = true;
    },
  };
};
