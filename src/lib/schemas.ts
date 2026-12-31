import { z } from 'zod';
import { StudioSchema } from './studio/settings';

export const VideoTypeSchema = z.enum([
  'auto',
  'explainer',
  'product-launch',
  'architecture-walkthrough',
  'data-story',
  'news-brief',
  'visual-narrative',
]);

export type VideoType = z.infer<typeof VideoTypeSchema>;

export const AspectRatioSchema = z.enum(['16:9', '9:16']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const RenderEngineSchema = z.enum(['free-motion', 'paid-omni']);
export type RenderEngine = z.infer<typeof RenderEngineSchema>;

export const ResolutionSchema = z.enum(['360p', '720p', '1080p']);
export type Resolution = z.infer<typeof ResolutionSchema>;

export const SceneLayoutSchema = z.enum([
  'title-card',
  'key-points',
  'diagram-flow',
  'comparison',
  'code-focus',
  'quote-stat',
  'image-showcase',
  'closing-cta',
]);

export type SceneLayout = z.infer<typeof SceneLayoutSchema>;

export const CameraMoveSchema = z.enum([
  'push-in',
  'pan-left',
  'pan-right',
  'hold',
  'zoom-out',
]);

export const TransitionStyleSchema = z.enum([
  'crossfade',
  'slide-left',
  'wipe-up',
  'iris',
  'cut',
]);

export const DiagramNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  sublabel: z.string().optional(),
  kind: z.enum(['source', 'process', 'store', 'output', 'highlight']).optional(),
});

export const DiagramEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
});

export const SceneSchema = z.object({
  id: z.string(),
  index: z.number().int().min(0),
  title: z.string(),
  kicker: z.string(),
  durationSec: z.number().min(4).max(15),
  layout: SceneLayoutSchema,
  headline: z.string(),
  subline: z.string(),
  narration: z.string(),
  bullets: z.array(z.string()).max(4).optional(),
  codeSnippet: z.string().optional(),
  codeHighlightLine: z.number().int().min(0).optional(),
  comparisonLeft: z
    .object({ label: z.string(), points: z.array(z.string()).max(4) })
    .optional(),
  comparisonRight: z
    .object({ label: z.string(), points: z.array(z.string()).max(4) })
    .optional(),
  statValue: z.string().optional(),
  statLabel: z.string().optional(),
  diagramNodes: z.array(DiagramNodeSchema).max(6).optional(),
  diagramEdges: z.array(DiagramEdgeSchema).max(8).optional(),
  imageResourceId: z.string().optional(),
  cameraMove: CameraMoveSchema,
  transition: TransitionStyleSchema,
  visualPrompt: z.string(),
  snowCueAction: z.string(),
  audioPath: z.string().optional(),
  audioDurationSec: z.number().optional(),
});

export type StoryboardScene = z.infer<typeof SceneSchema>;

export const PaletteSchema = z.object({
  background: z.string(),
  surface: z.string(),
  text: z.string(),
  muted: z.string(),
  accent: z.string(),
  accentAlt: z.string(),
});

export type StudioPalette = z.infer<typeof PaletteSchema>;

export const StoryboardSchema = z.object({
  projectTitle: z.string(),
  summary: z.string(),
  selectedType: z.string(),
  selectedTypeReason: z.string(),
  selectedThemeId: z.string(),
  selectedThemeTitle: z.string(),
  selectedThemeReason: z.string(),
  selectedLook: z.enum(['calm', 'lively', 'punchy']),
  selectedProductionSkillIds: z.array(z.string()).max(5),
  totalDurationSec: z.number().min(30).max(90),
  aspectRatio: AspectRatioSchema,
  palette: PaletteSchema,
  scenes: z.array(SceneSchema).min(2).max(9),
  studio: StudioSchema.optional(),
});

export type Storyboard = z.infer<typeof StoryboardSchema>;

export const ResourceItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  size: z.number(),
  kind: z.enum(['text', 'image', 'pdf', 'code', 'json']),
  textPreview: z.string().optional(),
  storedPath: z.string(),
  publicUrl: z.string().optional(),
});

export type ResourceItem = z.infer<typeof ResourceItemSchema>;

export const PlanRequestSchema = z.object({
  prompt: z.string().min(3, 'Please describe the video you want to create.'),
  resources: z.array(ResourceItemSchema).default([]),
  videoType: VideoTypeSchema.default('auto'),
  themeId: z.string().default('auto'),
  durationSec: z.number().int().min(30).max(90).default(45),
  aspectRatio: AspectRatioSchema.default('16:9'),
  renderEngine: RenderEngineSchema.default('free-motion'),
  resolution: ResolutionSchema.default('720p'),
  includeNarration: z.boolean().default(true),
  ttsVoice: z.string().default('Kore'),
  pastedContext: z.string().optional(),
  /** The user-approved direction from the review step. */
  direction: z
    .object({
      title: z.string().max(120),
      themeId: z.string().max(80),
      productionIds: z.array(z.string().max(80)).max(4),
      palette: z.object({
        background: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        surface: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        text: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        muted: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        accentAlt: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      }),
      tone: z.string().max(200),
      audience: z.string().max(200),
      outline: z.array(z.object({ title: z.string().max(120), idea: z.string().max(400) })).max(9),
      reason: z.string().max(400),
    })
    .optional(),
});

export type PlanRequest = z.infer<typeof PlanRequestSchema>;

export type JobStatus =
  | 'planned'
  | 'voicing'
  | 'rendering'
  | 'muxing'
  | 'completed'
  | 'failed';

export interface JobComment {
  id: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface ExportReport {
  status: 'pass' | 'warn';
  problems: string[];
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string;
  fps: number;
  durationSec: number;
  audioDurationSec: number;
  sizeBytes: number;
}

export interface StudioJob {
  /** Position of the API key this video is generated with. */
  keyNumber?: number;
  id: string;
  createdAt: string;
  updatedAt: string;
  status: JobStatus;
  stageMessage: string;
  progress: number;
  renderEngine: RenderEngine;
  resolution: Resolution;
  includeNarration: boolean;
  ttsVoice: string;
  prompt: string;
  resources: ResourceItem[];
  storyboard: Storyboard;
  outputVideoPath?: string;
  outputVideoUrl?: string;
  narrationAudioPath?: string;
  narrationAudioUrl?: string;
  error?: string;
  usedFallbackPlanner?: boolean;
  // Product platform metadata (Gallery, Watch/Export, Auth)
  isPublic?: boolean;
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  views?: number;
  likes?: number;
  comments?: JobComment[];
  exportReport?: ExportReport;
}
