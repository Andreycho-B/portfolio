export interface GyroSample {
  readonly normX: number;
  readonly normY: number;
  readonly velocityX: number;
  readonly velocityY: number;
}

interface PermissionCapableDeviceOrientation {
  readonly requestPermission?: () => Promise<PermissionState>;
}

const MAX_TILT_DEG = 24;
const CALIBRATION_SAMPLES = 4;
const SMOOTH_FACTOR = 0.16;
const NOISE_DEADZONE = 0.008;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const getOrientationAngle = (): number => {
  if (typeof window === "undefined") return 0;
  const apiAngle = window.screen?.orientation?.angle;
  if (typeof apiAngle === "number" && Number.isFinite(apiAngle)) return apiAngle;
  return 0;
};

const remapAxes = (betaDelta: number, gammaDelta: number, angle: number): [number, number] => {
  const normalized = (((Math.round(angle / 90) * 90) % 360) + 360) % 360;
  if (normalized === 90) return [betaDelta, -gammaDelta];
  if (normalized === 180) return [-gammaDelta, -betaDelta];
  if (normalized === 270) return [-betaDelta, gammaDelta];
  return [gammaDelta, betaDelta];
};

const getRequestPermission = (): (() => Promise<PermissionState>) | null => {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") return null;
  const ctor = DeviceOrientationEvent as unknown as PermissionCapableDeviceOrientation;
  return typeof ctor.requestPermission === "function" ? ctor.requestPermission.bind(ctor) : null;
};

export const initMascotGyroscope = (
  onSample: (sample: GyroSample) => void,
): (() => void) | null => {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") return null;
  if (navigator.maxTouchPoints <= 0) return null;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;

  const events = new AbortController();
  const sig = { signal: events.signal };
  let [disposed, listening, requesting] = [false, false, false];
  let [calibCount, baseBetaSum, baseGammaSum, baseBeta, baseGamma] = [0, 0, 0, 0, 0];
  let [smoothX, smoothY, prevX, prevY, rafId, lastMs] = [0, 0, 0, 0, null as number | null, 0];
  let pending: { readonly x: number; readonly y: number } | null = null;

  const resetCalibration = (): void => {
    [calibCount, baseBetaSum, baseGammaSum] = [0, 0, 0];
  };

  const flush = (): void => {
    rafId = null;
    if (disposed || !pending) return;
    const now = performance.now();
    const dt = Math.max(now - lastMs, 16);
    lastMs = now;
    const nextX = smoothX + (pending.x - smoothX) * SMOOTH_FACTOR;
    const nextY = smoothY + (pending.y - smoothY) * SMOOTH_FACTOR;
    if (Math.abs(nextX - smoothX) < NOISE_DEADZONE && Math.abs(nextY - smoothY) < NOISE_DEADZONE) {
      return;
    }
    smoothX = nextX;
    smoothY = nextY;
    const velocityX = clamp(((smoothX - prevX) / dt) * 180, -2.5, 2.5);
    const velocityY = clamp(((smoothY - prevY) / dt) * 180, -2.5, 2.5);
    [prevX, prevY] = [smoothX, smoothY];
    onSample({ normX: smoothX, normY: -smoothY, velocityX, velocityY });
  };

  const handleOrientation = (e: DeviceOrientationEvent): void => {
    if (disposed || e.beta === null || e.gamma === null) return;
    if (calibCount < CALIBRATION_SAMPLES) {
      calibCount += 1;
      baseBetaSum += e.beta;
      baseGammaSum += e.gamma;
      if (calibCount === CALIBRATION_SAMPLES) {
        baseBeta = baseBetaSum / CALIBRATION_SAMPLES;
        baseGamma = baseGammaSum / CALIBRATION_SAMPLES;
      }
      return;
    }
    const [rx, ry] = remapAxes(e.beta - baseBeta, e.gamma - baseGamma, getOrientationAngle());
    pending = {
      x: clamp(rx / MAX_TILT_DEG, -1, 1),
      y: clamp(ry / MAX_TILT_DEG, -1, 1),
    };
    if (rafId === null) rafId = requestAnimationFrame(flush);
  };

  const startListening = (): void => {
    if (disposed || listening) return;
    listening = true;
    lastMs = performance.now();
    window.addEventListener("deviceorientation", handleOrientation, { passive: true, ...sig });
    window.addEventListener("orientationchange", resetCalibration, { passive: true, ...sig });
    window.screen?.orientation?.addEventListener?.("change", resetCalibration, {
      passive: true,
      ...sig,
    });
  };

  const requestPerm = getRequestPermission();
  if (requestPerm) {
    const onGesture = (): void => {
      if (disposed || listening || requesting) return;
      requesting = true;
      void requestPerm()
        .then((state) => {
          if (state === "granted") startListening();
        })
        .catch((err: unknown) => {
          if (!(err instanceof DOMException)) {
            console.warn("[MascotGyroscope] Permission request failed:", err);
          }
        })
        .finally(() => {
          requesting = false;
        });
    };
    window.addEventListener("click", onGesture, { once: true, passive: true, ...sig });
  } else {
    startListening();
  }

  return () => {
    disposed = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    events.abort();
  };
};
