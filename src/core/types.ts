export type GameScreen = 'LOADING' | 'ERROR' | 'WORLD_MAP' | 'LESSON';

export type LessonFsmState =
  | 'IDLE'
  | 'THINKING'
  | 'RUNNING'
  | 'STEP_SCAN'
  | 'INFINITE_PANIC'
  | 'ERROR_PANIC'
  | 'STAGE_VICTORY';

export type PyBotPose = 'idle' | 'thinking' | 'working' | 'step' | 'panic' | 'happy';

export type ZoneId = 1 | 2 | 3 | 4 | 5;

export type TrajectoryType = 'linear' | 'parabolic' | 'homing' | 'beam';

export type CrateDataType = 'int' | 'float' | 'str' | 'bool' | 'list' | 'def';

export type GradingTier = 1 | 2 | 3;

export interface BlockItem {
  id: string;
  code: string;
  category: 'init' | 'loop' | 'body' | 'update' | 'trap' | 'io' | 'func';
  indentAfterBlock?: boolean;
}

export interface DebugLineSpec {
  lineNo: number;
  text: string;
  editable?: boolean;
  correct?: string;
  options?: string[];
}

export interface LessonSpec {
  id: number; // 16..30
  zone: ZoneId;
  wp: number;
  shortTitle: string;
  fullTitle: string;
  subtitle: string;
  mechanicSummary: string;
  crateType: CrateDataType;
  trajectory: TrajectoryType;
  soon?: boolean;
  stage1: {
    mission: string;
    hint: string;
    blocks: BlockItem[];
    expectedOrderHint?: string[];
  };
  stage2: {
    mission: string;
    hint: string;
    lines: DebugLineSpec[];
  };
  stage3: {
    mission: string;
    hint: string;
    starterCode: string;
    quickKeys: string[];
  };
  goalLabel: string;
  targetOutput: string;
  targetValue?: number;
  supportsInfiniteLoop?: boolean;
}

export interface TraceStep {
  step: number;
  lineIdx: number;
  varsSnapshot: string;
  conditionText: string;
  outputText: string;
  action: string;
  crateValue: string;
  crateType: CrateDataType;
  progressRatio: number; // 0..1
  isInfinite?: boolean;
  isDone?: boolean;
}

export interface EvaluationResult {
  tier: GradingTier;
  passed: boolean;
  isInfiniteLoop: boolean;
  errorLineIdx?: number;
  errorCode?: string;
  feedbackTitle: string;
  feedbackMessage: string;
  actualSummary: string;
  expectedSummary: string;
  steps: TraceStep[];
}

export interface SaveDataV1 {
  version: 1;
  /** Per-lesson, per-stage earned stars (0..3 each, max 9 per lesson, 117 total) */
  stageStars: Record<number, [number, number, number]>;
  currentLessonId: number;
  teacherMode: boolean;
  soundEnabled: boolean;
  reducedMotionOverride: boolean;
  updatedAt: number;
}
