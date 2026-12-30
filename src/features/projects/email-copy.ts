import { gsap } from "gsap";
import { PROFILE } from "../../core/profile";

export const initEmailCopy = (root: HTMLElement): (() => void) => {
  const link = root.querySelector<HTMLElement>("[data-email-link], [data-direct-email]");
  const textEl = root.querySelector<HTMLElement>("[data-email-text], [data-direct-email-text]");
  if (!link || !textEl) return () => {};

  const defaultText = textEl.textContent || PROFILE.email.toUpperCase();
  let timeoutId: number | null = null;
  let disposed = false;
  const prefersReduced =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const swapText = (next: string, ease: string, duration: number): void => {
    gsap.killTweensOf(textEl);
    gsap
      .timeline()
      .to(textEl, {
        y: -6,
        opacity: 0,
        duration: 0.12,
        ease: "power2.in",
        onComplete: () => {
          textEl.textContent = next;
          gsap.set(textEl, { y: 6, opacity: 0 });
        },
      })
      .to(textEl, { y: 0, opacity: 1, duration, ease });
  };

  const handleClick = (e: MouseEvent): void => {
    e.preventDefault();
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(PROFILE.email).catch((err: unknown) => {
      console.warn("[EmailCopy] Clipboard write failed:", err);
    });

    if (timeoutId !== null) window.clearTimeout(timeoutId);
    if (prefersReduced) {
      textEl.textContent = "COPIADO";
      timeoutId = window.setTimeout(() => {
        if (!disposed) textEl.textContent = defaultText;
        timeoutId = null;
      }, 2000);
      return;
    }

    swapText("COPIADO", "back.out(2.2)", 0.24);
    timeoutId = window.setTimeout(() => {
      if (!disposed) swapText(defaultText, "power2.out", 0.2);
      timeoutId = null;
    }, 2000);
  };

  link.addEventListener("click", handleClick);
  return () => {
    disposed = true;
    if (timeoutId !== null) window.clearTimeout(timeoutId);
    gsap.killTweensOf(textEl);
    link.removeEventListener("click", handleClick);
  };
};
