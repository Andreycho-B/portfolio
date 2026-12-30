export type AudioMode = "uninitialized" | "pending_gesture" | "active" | "muted";
export type ChairBreathAction = "preload" | "play" | "stop";

export type TactileFeedbackType =
  | "wheel_tick"
  | "jelly_pop"
  | "click"
  | "tick"
  | "crt_power_off"
  | "crt_power_on"
  | "crt_glass_tap"
  | "hover_hotspot"
  | "hover_button"
  | "tv_zap"
  | "dvd_corner";

export interface AudioEngineContract {
  readonly getMode: () => AudioMode;
  readonly isMuted: () => boolean;
  readonly initialize: (enableSound: boolean) => Promise<boolean>;
  readonly toggleMute: () => boolean;
  readonly setMasterVolume: (level: number) => void;
  readonly playReleaseSound: () => void;
  readonly playProjectArrivalSound: () => void;
  readonly playTactileFeedback: (type: TactileFeedbackType, velocity?: number) => void;
  readonly triggerProximityAura: (intensity?: number) => void;
  readonly triggerChairBreath: (action: ChairBreathAction) => void;
  readonly runSynthesis: (task: (ctx: AudioContext, destination: GainNode) => void) => void;
  readonly stop: () => void;
}

export interface GlassHarmonicSpec {
  readonly ratio: number;
  readonly gainRatio: number;
  readonly decayDuration: number;
}

export interface AmbientTextureHandle {
  readonly gainNode: GainNode;
  readonly triggerProximityAura?: (intensity?: number) => void;
  readonly stop: () => void;
}
