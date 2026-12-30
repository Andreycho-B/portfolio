import { getAudioSystem } from "../../core/audio";
import { getCursorController } from "../../design-system/components/cursor-controller";
import { bindDirectDrumOverlay, createDirectKeyHandler } from "./direct-drum-overlay";
import { createDirectDrumScene } from "./direct-drum-scene";
import { consumeDetentStep, observeCanvasResize } from "./drum.types";
import { DrumAutoplayController } from "./drum-autoplay";
import { DrumScrollPhysics } from "./drum-scroll-physics";
import { PROJECT_COUNT, PROJECTS } from "./project-data";

export interface DirectDrumHandle {
  readonly destroy: () => void;
}

const [WHEEL_DIVISOR, WHEEL_LINE_PX, SNAP_IDLE_MS, CLICK_TOL_PX] = [180, 16, 240, 6];
const wrapIdx = (slot: number): number =>
  ((Math.round(slot) % PROJECT_COUNT) + PROJECT_COUNT) % PROJECT_COUNT;

export const mountDirectDrum = (
  root: HTMLElement,
  canvas: HTMLCanvasElement,
  onSwitchToStudio: (soundEnabled: boolean) => void,
  onContextLost?: (error: Error) => void,
): DirectDrumHandle | null => {
  const audio = getAudioSystem();
  const cursor = getCursorController();
  const physics = new DrumScrollPhysics();
  const detent = { prevPos: 0, lastDetentPos: 0 };
  const viewport = root.querySelector<HTMLElement>("[data-drum-viewport]");

  let [disposed, rafId, lastMs, lastIdx] = [false, null as number | null, performance.now(), -1];
  let wheelSnapTimer: number | null = null;
  let [hoverCard, hoverUi] = [false, false];
  let canvasRect = canvas.getBoundingClientRect();
  const drag = { id: null as number | null, startY: 0, maxDist: 0, startSlot: 0 };

  const wake = (): void => {
    if (disposed || rafId !== null || document.hidden) return;
    lastMs = performance.now();
    rafId = requestAnimationFrame(tick);
  };
  const scene = createDirectDrumScene(canvas, wake, onContextLost);
  if (!scene) return null;
  const autoplay = new DrumAutoplayController({ onWake: wake });
  const setCardHover = (hover: boolean): void => {
    if (hover === hoverCard) return;
    hoverCard = hover;
    cursor.setExpanded(hover, hover ? "Ver" : undefined);
    cursor.setInverted(hover && PROJECTS[lastIdx]?.theme === "dark");
    if (hover) audio.triggerProximityAura(0.75);
  };
  const overlay = bindDirectDrumOverlay(
    root,
    audio,
    cursor,
    (isHovering) => {
      hoverUi = isHovering;
      if (isHovering) setCardHover(false);
      else wake();
    },
    onSwitchToStudio,
  );
  const syncActive = (): void => {
    const idx = wrapIdx(physics.currentPosition);
    if (idx === lastIdx) return;
    lastIdx = idx;
    const project = overlay.syncProject(idx);
    if (hoverCard) cursor.setInverted(project.theme === "dark");
  };
  const tick = (now: number): void => {
    rafId = null;
    if (disposed || document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
    lastMs = now;
    const drift = autoplay.update(dt, hoverUi || hoverCard || drag.id !== null);
    if (drift !== 0) physics.addContinuousDrift(drift);
    const settled = physics.update(dt) && drag.id === null && !autoplay.isDrifting();
    syncActive();
    if (consumeDetentStep(physics.currentPosition, detent) && autoplay.isUserInteracting()) {
      audio.playTactileFeedback("wheel_tick", physics.scrollVelocity);
    }
    scene.render(physics.currentPosition, physics.scrollVelocity);
    if (!settled) wake();
  };
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const raw = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * WHEEL_LINE_PX : e.deltaY;
    const delta = raw / WHEEL_DIVISOR;
    autoplay.notifyUserInteraction(delta);
    physics.addDeltaSlots(delta);
    if (wheelSnapTimer !== null) window.clearTimeout(wheelSnapTimer);
    wheelSnapTimer = window.setTimeout(() => {
      wheelSnapTimer = null;
      physics.snapToNearestSlot();
      wake();
    }, SNAP_IDLE_MS);
    wake();
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || drag.id !== null) return;
    if (e.target instanceof Element && e.target.closest("a,button")) return;
    autoplay.notifyUserInteraction();
    physics.beginDrag();
    drag.id = e.pointerId;
    [drag.startY, drag.maxDist, drag.startSlot] = [e.clientY, 0, physics.currentPosition];
    canvas.setPointerCapture(e.pointerId);
    cursor.setPressed(true);
    wake();
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== drag.id) {
      if (e.pointerType === "mouse" && !hoverUi)
        setCardHover(scene.isPointOverFrontCard(e.clientX, e.clientY, canvasRect));
      return;
    }
    const dy = e.clientY - drag.startY;
    drag.maxDist = Math.max(drag.maxDist, Math.abs(dy));
    physics.setDirectPosition(drag.startSlot - dy / WHEEL_DIVISOR);
    setCardHover(false);
    wake();
  };
  const onPointerEnd = (e: PointerEvent): void => {
    if (e.pointerId !== drag.id) return;
    const isClick = e.type === "pointerup" && drag.maxDist < CLICK_TOL_PX;
    drag.id = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    cursor.setPressed(false);
    physics.endDrag();
    if (physics.scrollVelocity !== 0) autoplay.setDirection(physics.scrollVelocity > 0 ? 1 : -1);
    const overCard = scene.isPointOverFrontCard(e.clientX, e.clientY, canvasRect);
    if (isClick && Math.abs(physics.targetPosition - physics.currentPosition) < 0.25) {
      if (overCard) overlay.openActive();
      else {
        const step = e.clientY < canvasRect.top + canvasRect.height / 2 ? -1 : 1;
        autoplay.notifyUserInteraction(step);
        physics.stepSlots(step);
        wake();
      }
      return;
    }
    physics.snapToNearestSlot();
    if (e.pointerType === "mouse" && !hoverUi) setCardHover(overCard);
    wake();
  };
  const onKeyDown = createDirectKeyHandler(
    root,
    viewport,
    physics,
    (step) => {
      autoplay.notifyUserInteraction(step);
      wake();
    },
    () => overlay.openActive(),
  );
  const onVisibility = (): void => {
    if (document.hidden && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    } else wake();
  };
  const onCanvasLeave = (): void => {
    if (drag.id === null) setCardHover(false);
  };
  const syncSize = (rect?: DOMRect): void => {
    canvasRect = rect ?? canvas.getBoundingClientRect();
    scene.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight);
    wake();
  };
  const [events, cleanResize] = [new AbortController(), observeCanvasResize(canvas, syncSize)];
  const sig = { signal: events.signal };
  overlay.setVisible(true);
  root.hidden = false;
  root.dataset.stageMode = "direct";
  [overlay.syncSound(), syncActive(), syncSize()];
  canvas.addEventListener("wheel", onWheel, { passive: false, ...sig });
  canvas.addEventListener("pointerdown", onPointerDown, sig);
  canvas.addEventListener("pointermove", onPointerMove, sig);
  canvas.addEventListener("pointerup", onPointerEnd, sig);
  canvas.addEventListener("pointercancel", onPointerEnd, sig);
  canvas.addEventListener("pointerleave", onCanvasLeave, sig);
  document.addEventListener("visibilitychange", onVisibility, sig);
  window.addEventListener("keydown", onKeyDown, sig);
  cursor.setInverted(false);
  cursor.setExpanded(false);
  wake();
  return {
    destroy: (): void => {
      disposed = true;
      setCardHover(false);
      cursor.setMuted(false);
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (wheelSnapTimer !== null) window.clearTimeout(wheelSnapTimer);
      cleanResize();
      events.abort();
      overlay.dispose();
      autoplay.dispose();
      physics.dispose();
      scene.dispose();
    },
  };
};
