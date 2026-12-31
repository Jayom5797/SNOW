'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  Film,
  Grid3X3,
  Layers,
  Lock,
  MousePointer2,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { WorkspaceBar } from '@/components/layout/workspace-bar';
import { ColorField } from '@/components/snow-studio/color-field';
import { ContactSheet, FxPanel, QaPanel, Waveform } from '@/components/snow-studio/studio-panels';
import { runQa } from '@/lib/studio/qa';
import { SceneLayers } from '@/components/snow-studio/scene-layers';
import { designVideo, requestSceneDesign } from '@/lib/design-client';
import { generationLabel } from '@/lib/generation-label';
import { compileDraw } from '@/lib/studio/sandbox';
import { ComponentInspector } from '@/components/snow-studio/component-inspector';
import { componentBox, corners, drawSelection, hitComponent, type Box } from '@/lib/studio/art-edit';
import type { ArtComponent } from '@/lib/studio/scene-art';
import { finalizeExport } from '@/lib/export-client';
import { LAYER_COLORS, resolveStylePack } from '@/lib/studio/settings';
import { ThinkingOrb } from '@/components/ui/thinking-orb';
import { generateRemotionReactExport, stripExportsForEval } from '@/lib/react-video-codegen';
import {
  buildSceneTimings,
  resolveAtmosphere,
  DEFAULT_BG_PROPS,
  DEFAULT_COMPASS_PROPS,
  DEFAULT_LIGHTHOUSE_PROPS,
  DEFAULT_MOON_PROPS,
  DEFAULT_SHIP_PROPS,
  DEFAULT_STARS_PROPS,
  DEFAULT_TITLE_TEXT_PROPS,
  DEFAULT_WAVES_PROPS,
  hitTestVisualLayer,
  renderStoryboardFrame,
  type AtmosphereMode,
  type OverlayRenderState,
  type PalettePreset,
  type SceneFxOptions,
  type ShipComponentProps,
} from '@/lib/scene-renderer';
import type { SceneLayout, Storyboard, StoryboardScene, StudioJob } from '@/lib/schemas';
import { formatTimecode, safeId } from '@/lib/utils';

interface JobSummary {
  id: string;
  title: string;
  theme: string;
  durationSec: number;
  aspectRatio: '16:9' | '9:16';
  hasAudio: boolean;
}

const LAYOUT_COLORS: Record<SceneLayout, string> = {
  'title-card': '#E9AD52',
  'diagram-flow': '#57C4D8',
  'key-points': '#5BC092',
  comparison: '#E07A5F',
  'code-focus': '#8B80F9',
  'quote-stat': '#F2C14E',
  'image-showcase': '#5AA9E6',
  'closing-cta': '#C95D63',
};

const LAYOUT_OPTIONS: SceneLayout[] = [
  'title-card',
  'key-points',
  'diagram-flow',
  'comparison',
  'code-focus',
  'quote-stat',
  'image-showcase',
  'closing-cta',
];

const CAMERA_OPTIONS: StoryboardScene['cameraMove'][] = [
  'push-in',
  'pan-left',
  'pan-right',
  'hold',
  'zoom-out',
];

const TRANSITION_OPTIONS: StoryboardScene['transition'][] = [
  'crossfade',
  'slide-left',
  'wipe-up',
  'iris',
  'cut',
];

type LayerComponentId =
  | 'ship'
  | 'moon'
  | 'lighthouse'
  | 'waves'
  | 'compass'
  | 'stars'
  | 'text'
  | 'caption'
  | 'background';

const DEFAULT_SHIP_CODE = `// PirateShip.tsx — Edit directly to customize or replace the ship!
// Toggle "Use Custom Ship Code" above to render this override live.
export function renderPirateShip(ctx, props, state) {
  const { x, y, scale, pitch, timeSec } = state;
  ctx.save();
  ctx.translate(x, y - 4 * scale);
  ctx.rotate(props.direction === 'left' ? -pitch : pitch);
  ctx.scale(props.direction === 'left' ? -scale : scale, scale);

  // Curved hull
  ctx.fillStyle = props.hullColor;
  ctx.beginPath();
  ctx.moveTo(-98, -32);
  ctx.lineTo(-92, 16);
  ctx.quadraticCurveTo(0, 28, 86, -12);
  ctx.lineTo(74, -18);
  ctx.lineTo(-56, -24);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = props.lanternColor;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Masts & glowing sails
  const wave = Math.sin(timeSec * 3.5) * 6;
  for (let i = 0; i < props.masts; i++) {
    const mx = (i - (props.masts - 1) / 2) * 44;
    ctx.fillStyle = '#0B131E';
    ctx.fillRect(mx - 3, -142, 6, 130);

    ctx.fillStyle = props.sailColor;
    ctx.beginPath();
    ctx.moveTo(mx - 20, -112);
    ctx.quadraticCurveTo(mx + 22 + wave, -78, mx - 18, -42);
    ctx.lineTo(mx + 20, -42);
    ctx.quadraticCurveTo(mx + 34 + wave, -78, mx + 20, -112);
    ctx.closePath();
    ctx.fill();
  }

  // Flag pennant
  ctx.fillStyle = props.flagColor;
  ctx.beginPath();
  ctx.moveTo(0, -144);
  ctx.lineTo(-42, -134 + wave * 0.7);
  ctx.lineTo(0, -124);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}`;

function extractShipDrawFn(source: string): ShipComponentProps['customDraw'] | undefined {
  try {
    const js = stripExportsForEval(source);
    const factory = new Function(
      `${js}\nreturn typeof renderPirateShip === 'function' ? renderPirateShip : null;`
    );
    const fn = factory();
    return typeof fn === 'function' ? fn : undefined;
  } catch {
    return undefined;
  }
}

function extractOverlayFn(
  source: string
): ((ctx: CanvasRenderingContext2D, state: OverlayRenderState) => void) | undefined {
  try {
    const js = stripExportsForEval(source);
    const factory = new Function(
      `${js}\nreturn typeof drawOverlay === 'function' ? drawOverlay : null;`
    );
    const fn = factory();
    return typeof fn === 'function' ? fn : undefined;
  } catch {
    return undefined;
  }
}

export function CodeStudioClient() {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [activeJob, setActiveJob] = useState<StudioJob | null>(null);
  const [storyboard, setStoryboard] = useState<Storyboard | null>(null);
  const [historyStack, setHistoryStack] = useState<Storyboard[]>([]);

  const [selectedSceneIdx, setSelectedSceneIdx] = useState<number>(0);
  const [selectedLayer, setSelectedLayer] = useState<LayerComponentId | null>(null);
  const [editorMode, setEditorMode] = useState<'preview' | 'edit'>('edit');
  const [lockedLayers, setLockedLayers] = useState<Record<LayerComponentId, boolean>>({
    ship: false,
    moon: false,
    lighthouse: false,
    waves: false,
    compass: false,
    stars: false,
    text: false,
    caption: false,
    background: false,
  });
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    layer: LayerComponentId;
  } | null>(null);
  const dragRef = useRef<{
    layer: LayerComponentId;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [soloScene, setSoloScene] = useState<boolean>(false);
  const [inspectorTab, setInspectorTab] = useState<'props' | 'fx' | 'code' | 'ai'>('props');
  const [showQa, setShowQa] = useState(false);
  const [showSheet, setShowSheet] = useState(false);
  const [editAll, setEditAll] = useState(false);
  const [artIndex, setArtIndex] = useState(-1);
  const artBoxRef = useRef<Box | null>(null);
  const artDragRef = useRef<{ mode: 'move' | 'resize'; startX: number; startY: number; origin: ArtComponent; cx: number; cy: number; before: Storyboard; moved: boolean } | null>(null);
  const [artDraft, setArtDraft] = useState<string | null>(null);
  const [designing, setDesigning] = useState<string | null>(null);
  const [chats, setChats] = useState<Record<string, string[]>>({});
  const [codeView, setCodeView] = useState<'overlay' | 'ship' | 'remotion'>('overlay');

  const [overlayCode, setOverlayCode] = useState('');
  const [shipCode, setShipCode] = useState(DEFAULT_SHIP_CODE);
  const [useCustomShipCode, setUseCustomShipCode] = useState(false);
  const [remotionCode, setRemotionCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  const [fx, setFx] = useState<SceneFxOptions>({
    atmosphere: 'auto',
    palettePreset: 'auto',
    intensity: 'cinematic',
    grain: true,
    vignette: true,
    compassOverlay: true,
    particles: true,
    ship: { ...DEFAULT_SHIP_PROPS },
    moon: { ...DEFAULT_MOON_PROPS },
    lighthouse: { ...DEFAULT_LIGHTHOUSE_PROPS },
    waves: { ...DEFAULT_WAVES_PROPS },
    compass: { ...DEFAULT_COMPASS_PROPS },
    stars: { ...DEFAULT_STARS_PROPS },
    background: { ...DEFAULT_BG_PROPS },
    titleText: { ...DEFAULT_TITLE_TEXT_PROPS },
  });

  const [fps, setFps] = useState<24 | 30>(30);
  const [playing, setPlaying] = useState(false);
  const [looping, setLooping] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<0.5 | 1 | 1.5 | 2>(1);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [muted, setMuted] = useState(false);
  const [activeTime, setActiveTime] = useState(0);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [copied, setCopied] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportMsg, setExportMsg] = useState('');
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const overlayFn = useMemo(() => {
    if (!overlayCode.trim()) return undefined;
    return extractOverlayFn(overlayCode);
  }, [overlayCode]);

  const [highlightSelected, setHighlightSelected] = useState(true);

  const toggleLayerLock = (layer: LayerComponentId) => {
    setLockedLayers((prev) => ({ ...prev, [layer]: !prev[layer] }));
  };

  const isSelectedLayerLocked = selectedLayer ? Boolean(lockedLayers[selectedLayer]) : false;

  const effectiveFx = useMemo<SceneFxOptions>(() => {
    const showHighlight = editorMode === 'edit' && highlightSelected;
    const base: SceneFxOptions = {
      ...fx,
      selectedLayer: showHighlight ? selectedLayer : null,
      selectedLayerLocked: isSelectedLayerLocked,
    };
    if (!useCustomShipCode) return base;
    const customDraw = extractShipDrawFn(shipCode);
    return {
      ...base,
      ship: {
        ...DEFAULT_SHIP_PROPS,
        ...fx.ship,
        customDraw,
      },
    };
  }, [fx, useCustomShipCode, shipCode, selectedLayer, highlightSelected, editorMode, isSelectedLayerLocked]);

  const loadJob = useCallback(async (jobId?: string) => {
    setLoading(true);
    setCodeError(null);
    setAiMsg(null);
    try {
      const qs = jobId ? `?jobId=${encodeURIComponent(jobId)}` : '';
      const res = await fetch(`/api/code-studio${qs}`);
      const data = await res.json();
      setJobs(data.jobs || []);
      const job = (data.activeJob as StudioJob) || null;
      setActiveJob(job);
      setStoryboard(job?.storyboard ?? null);
      const savedLayers = (job?.storyboard.studio?.layers || {}) as Record<string, object>;
      setFx((prev) => {
        const next = { ...prev } as Record<string, unknown>;
        for (const [key, value] of Object.entries(savedLayers)) {
          next[key] = value && typeof value === 'object' ? { ...(next[key] as object), ...value } : value;
        }
        return next as SceneFxOptions;
      });
      setLockedLayers((prev) => ({ ...prev, ...job?.storyboard.studio?.lockedLayers }));
      setHistoryStack([]);
      setSelectedSceneIdx(0);
      setSoloScene(false);
      setActiveTime(0);
      setDownloadUrl(job?.outputVideoUrl ?? null);

      const defaultOverlay = `// Custom frame-level React/Canvas overlay hook
// Runs inside every frame at ${fps}fps. Edit and watch live!
export function drawOverlay(ctx, state) {
  const { width, height, timeSec, sceneIndex, palette } = state;
  ctx.save();
  // Subtle pulsing live indicator dot
  const pulse = 0.5 + Math.sin(timeSec * 3.5) * 0.35;
  ctx.fillStyle = palette.accent;
  ctx.globalAlpha = pulse;
  ctx.beginPath();
  ctx.arc(width - 44, height - 44, 4, 0, Math.PI * 2);
  ctx.fill();
  // Light scan shimmer on Scene 1
  if (sceneIndex === 0) {
    const y = ((timeSec * 70) % (height * 0.65)) + height * 0.14;
    const g = ctx.createLinearGradient(0, y - 14, 0, y + 14);
    g.addColorStop(0, 'rgba(233,173,82,0)');
    g.addColorStop(0.5, 'rgba(233,173,82,0.08)');
    g.addColorStop(1, 'rgba(233,173,82,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 14, width, 28);
  }
  ctx.restore();
}`;
      setOverlayCode(
        typeof data.code === 'string' && data.code.includes('drawOverlay')
          ? data.code.slice(data.code.lastIndexOf('export function drawOverlay'))
          : defaultOverlay
      );
      if (job) {
        setRemotionCode(generateRemotionReactExport(job.storyboard));
      }
    } finally {
      setLoading(false);
    }
  }, [fps]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    void loadJob(sp.get('job') || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep Remotion export synchronized with every component prop edit
  useEffect(() => {
    if (storyboard) {
      setRemotionCode(generateRemotionReactExport(storyboard));
    }
  }, [storyboard]);

  // Immutable state updater with Undo stack
  const commitStoryboard = useCallback(
    (updater: (prev: Storyboard) => Storyboard) => {
      setStoryboard((prev) => {
        if (!prev) return prev;
        setHistoryStack((h) => [...h.slice(-19), prev]);
        const next = updater(prev);
        const fixedScenes = next.scenes.map((s, idx) => ({ ...s, index: idx }));
        const totalDurationSec = Math.max(
          5,
          fixedScenes.reduce((acc, s) => acc + Math.max(2, s.durationSec), 0)
        );
        return { ...next, scenes: fixedScenes, totalDurationSec };
      });
    },
    []
  );

  const handleUndo = () => {
    setHistoryStack((prev) => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      setStoryboard(last);
      return prev.slice(0, -1);
    });
  };

  const timings = useMemo(() => (storyboard ? buildSceneTimings(storyboard) : []), [storyboard]);
  const totalDuration = timings[timings.length - 1]?.endSec || storyboard?.totalDurationSec || 45;
  const activeTiming =
    timings.find((t) => activeTime >= t.startSec && activeTime < t.endSec) ??
    timings[timings.length - 1] ??
    null;

  const qaResults = useMemo(() => (storyboard ? runQa(storyboard) : []), [storyboard]);
  const selectedScene = storyboard?.scenes[selectedSceneIdx] ?? null;
  const selectedTiming = timings[selectedSceneIdx] ?? null;

  const usedLayers = new Set<string>(['caption']);
  if (storyboard && selectedScene && resolveStylePack(storyboard) !== 'arena-fps') {
    usedLayers.add('text').add('background');
    if (resolveStylePack(storyboard) === 'none' && resolveAtmosphere(storyboard, fx.atmosphere) === 'night-sea') {
      for (const layer of ['ship', 'moon', 'lighthouse', 'waves', 'stars']) usedLayers.add(layer);
      if (selectedScene.layout === 'title-card' || selectedScene.layout === 'closing-cta') usedLayers.add('compass');
    }
  }

  const rangeStart = soloScene && selectedTiming ? selectedTiming.startSec : 0;
  const rangeEnd = soloScene && selectedTiming ? selectedTiming.endSec : totalDuration;
  const currentFrame = Math.floor(activeTime * fps);
  const totalFrames = Math.max(1, Math.round(totalDuration * fps));

  const portrait = storyboard?.aspectRatio === '9:16';
  const canvasW = portrait ? 720 : 1280;
  const canvasH = portrait ? 1280 : 720;

  const drawFrame = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas || !storyboard) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const sceneId = storyboard.scenes[selectedSceneIdx]?.id;
      const art = sceneId ? storyboard.studio?.art?.[sceneId]?.components : undefined;
      const editingArt = editorMode === 'edit' && !playing && Boolean(art?.length);
      renderStoryboardFrame({
        ctx,
        width: canvasW,
        height: canvasH,
        // Camera recipes are paused while editing so the selection box lines up with the art.
        storyboard: editingArt ? { ...storyboard, studio: { ...storyboard.studio, recipes: {} } } : storyboard,
        currentTimeSec: t,
        showSubtitles,
        fx: effectiveFx,
        customOverlay: overlayFn,
      });
      artBoxRef.current = null;
      const chosen = editingArt ? art?.[artIndex] : undefined;
      const timing = timings[selectedSceneIdx];
      if (chosen && !chosen.hidden && timing && t >= timing.startSec && t < timing.endSec) {
        const box = componentBox(chosen, storyboard, selectedSceneIdx, t - timing.startSec, canvasW, canvasH);
        if (box) {
          artBoxRef.current = box;
          drawSelection(ctx, box, chosen.name, Boolean(chosen.locked));
        }
      }

      if (showSafeZones) {
        ctx.save();
        ctx.strokeStyle = 'rgba(87, 196, 216, 0.45)';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(canvasW * 0.05, canvasH * 0.05, canvasW * 0.9, canvasH * 0.9);
        ctx.strokeStyle = 'rgba(233, 173, 82, 0.45)';
        ctx.strokeRect(canvasW * 0.1, canvasH * 0.1, canvasW * 0.8, canvasH * 0.8);
        ctx.restore();
      }
    },
    [storyboard, canvasW, canvasH, showSubtitles, effectiveFx, overlayFn, showSafeZones, selectedSceneIdx, artIndex, editorMode, playing, timings]
  );

  useEffect(() => {
    drawFrame(activeTime);
  }, [activeTime, drawFrame]);

  // Real-time Remotion-like frame clock
  useEffect(() => {
    if (!playing || !storyboard) {
      audioRef.current?.pause();
      return;
    }

    const audio = audioRef.current;
    if (audio && activeJob?.narrationAudioUrl && !muted) {
      audio.playbackRate = playbackRate;
      audio.currentTime = Math.min(activeTime, audio.duration || activeTime);
      void audio.play().catch(() => undefined);
    }

    let rafId = 0;
    let last = performance.now();
    let cur = activeTime < rangeStart || activeTime >= rangeEnd ? rangeStart : activeTime;

    const tick = (now: number) => {
      cur += ((now - last) / 1000) * playbackRate;
      last = now;
      if (cur >= rangeEnd) {
        if (looping) {
          cur = rangeStart;
          if (audio && !muted) {
            audio.currentTime = Math.min(rangeStart, audio.duration || 0);
          }
        } else {
          setActiveTime(rangeEnd);
          drawFrame(rangeEnd);
          setPlaying(false);
          return;
        }
      }
      setActiveTime(cur);
      drawFrame(cur);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, rangeStart, rangeEnd, looping, playbackRate, muted]);

  // Keyboard shortcuts (Space = Play/Pause, ArrowLeft/Right = step 1 frame)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPlaying(false);
        setActiveTime((t) => Math.min(totalDuration, t + 1 / fps));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPlaying(false);
        setActiveTime((t) => Math.max(0, t - 1 / fps));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fps, totalDuration]);

  const updateSelectedScene = (patch: Partial<StoryboardScene>) => {
    commitStoryboard((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s, idx) =>
        idx === selectedSceneIdx ? { ...s, ...patch } : s
      ),
    }));
  };

  const applyTimingAndMotionToAll = () => {
    if (!selectedScene) return;
    commitStoryboard((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => ({
        ...s,
        durationSec: selectedScene.durationSec,
        cameraMove: selectedScene.cameraMove,
        transition: selectedScene.transition,
      })),
    }));
    setAiMsg(`Applied ${selectedScene.durationSec}s / ${selectedScene.cameraMove} / ${selectedScene.transition} to all scenes.`);
    setTimeout(() => setAiMsg(null), 2600);
  };

  const applyLayoutToAll = () => {
    if (!selectedScene) return;
    commitStoryboard((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => ({
        ...s,
        layout: selectedScene.layout,
      })),
    }));
    setAiMsg(`Applied "${selectedScene.layout}" layout to all scenes.`);
    setTimeout(() => setAiMsg(null), 2600);
  };

  const handleToggleVisibility = async () => {
    if (!activeJob) return;
    const nextPublic = activeJob.isPublic === false ? true : false;
    const res = await fetch(`/api/jobs/${activeJob.id}/engage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'visibility', isPublic: nextPublic }),
    });
    if (res.ok) {
      setActiveJob((prev) => (prev ? { ...prev, isPublic: nextPublic } : prev));
      setAiMsg(nextPublic ? 'Published to the Gallery.' : 'Unpublished. Only you can see it.');
      setTimeout(() => setAiMsg(null), 2200);
    }
  };

  const handleSelectClip = (idx: number) => {
    setSelectedLayer(null);
    setSelectedSceneIdx(idx);
    const t = timings[idx];
    if (t) {
      setPlaying(false);
      setActiveTime(t.startSec + 0.8);
    }
  };

  const handleSelectLayer = (layer: LayerComponentId) => {
    setSelectedLayer(layer);
    setInspectorTab('props');
    if (layer === 'ship') setCodeView('ship');
  };

  const handleMoveScene = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (!storyboard || target < 0 || target >= storyboard.scenes.length) return;
    commitStoryboard((prev) => {
      const next = [...prev.scenes];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, scenes: next };
    });
    setSelectedSceneIdx(target);
  };

  const handleAddScene = () => {
    commitStoryboard((prev) => {
      const nextScene: StoryboardScene = {
        id: safeId('scene'),
        index: prev.scenes.length,
        title: `Component ${prev.scenes.length + 1}`,
        kicker: `${String(prev.scenes.length + 1).padStart(2, '0')} / BEAT`,
        durationSec: 8,
        layout: 'key-points',
        headline: 'New Scene Title',
        subline: 'Edit props in the right inspector.',
        narration: 'Describe what happens in this new beat.',
        bullets: ['Visual point one', 'Visual point two', 'Visual point three'],
        cameraMove: 'push-in',
        transition: 'crossfade',
        visualPrompt: 'Custom editable scene component.',
        snowCueAction: 'Reveal cleanly along the left reading edge.',
      };
      return { ...prev, scenes: [...prev.scenes, nextScene] };
    });
    if (storyboard) setSelectedSceneIdx(storyboard.scenes.length);
  };

  const handleDeleteScene = (idx: number) => {
    if (!storyboard || storyboard.scenes.length <= 2) return;
    commitStoryboard((prev) => ({
      ...prev,
      scenes: prev.scenes.filter((_, i) => i !== idx),
    }));
    setSelectedSceneIdx(Math.max(0, idx - 1));
  };

  const handleTimelineScrub = (clientX: number) => {
    const el = timelineRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setActiveTime(ratio * totalDuration);
  };

  /** Storyboard plus the live layer settings, so colors and locks survive reload and export. */
  const withStudioLayers = (base: Storyboard): Storyboard => {
    const layers: Record<string, unknown> = { ...base.studio?.layers };
    for (const [key, value] of Object.entries(fx)) {
      if (key === 'selectedLayer' || key === 'selectedLayerLocked') continue;
      if (key === 'captions') continue;
      if (value && typeof value === 'object') {
        const { customDraw: _customDraw, ...rest } = value as Record<string, unknown>;
        void _customDraw;
        layers[key] = rest;
      } else layers[key] = value;
    }
    return { ...base, studio: { ...base.studio, layers, lockedLayers } };
  };

  const handleSave = async () => {
    if (!activeJob || !storyboard) return;
    setSaving(true);
    try {
      const fullCode = `// Snow Studio · Component Config\nexport const VIDEO_CONFIG = ${JSON.stringify(
        {
          title: storyboard.projectTitle,
          themeId: storyboard.selectedThemeId,
          themeTitle: storyboard.selectedThemeTitle,
          videoType: storyboard.selectedType,
          look: storyboard.selectedLook,
          aspectRatio: storyboard.aspectRatio,
          fps,
          totalDurationSec: storyboard.totalDurationSec,
          palette: storyboard.palette,
        },
        null,
        2
      )};\n\nexport const SCENES = ${JSON.stringify(storyboard.scenes, null, 2)};\n\n${overlayCode}`;

      const res = await fetch('/api/code-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          jobId: activeJob.id,
          code: fullCode,
          storyboard: withStudioLayers(storyboard),
        }),
      });
      if (res.ok) {
        setSavedFlag(true);
        setTimeout(() => setSavedFlag(false), 1800);
      } else {
        const data = await res.json().catch(() => ({}));
        setAiMsg(data.error || 'Save failed.');
        setTimeout(() => setAiMsg(null), 2600);
      }
    } finally {
      setSaving(false);
    }
  };

  /** Has the AI write (or rewrite) the drawing components of the given scenes. */
  const designScenes = async (sceneIds: string[], instruction?: string) => {
    if (!activeJob || !storyboard) return;
    setAiBusy(true);
    setAiMsg(null);
    setCodeError(null);
    try {
      // The server designs from the saved storyboard.
      await handleSave();
      const used: string[] = [];
      let art: Awaited<ReturnType<typeof designVideo>>['art'] = {};
      let missing = 0;
      if (sceneIds.length === 1) {
        setDesigning('Designing this scene...');
        const components = await requestSceneDesign(activeJob.id, storyboard, sceneIds[0], instruction, (info) =>
          used.push(generationLabel(info))
        );
        art = { [sceneIds[0]]: { components } };
      } else {
        setDesigning(`Designing ${sceneIds.length} scenes...`);
        ({ art, missing } = await designVideo(activeJob.id, storyboard, sceneIds, instruction, (line) => {
          used.push(line);
          setDesigning(line);
        }));
      }
      const next = { ...storyboard, studio: { ...storyboard.studio, art: { ...storyboard.studio?.art, ...art } } };
      commitStoryboard((prev) => ({ ...prev, studio: { ...prev.studio, art: { ...prev.studio?.art, ...art } } }));
      if (sceneIds.length > 1) {
        const res = await fetch(`/api/jobs/${activeJob.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ storyboard: withStudioLayers(next) }),
        });
        if (!res.ok) throw new Error('The new designs could not be saved. Press Save to try again.');
      }
      setArtDraft(null);
      setAiPrompt('');
      setAiMsg(
        missing
          ? `${missing} scene(s) could not be redrawn and were left as they were.`
          : `AI rewrote ${sceneIds.length === 1 ? 'this scene' : `${sceneIds.length} scenes`}: ${used.join(' | ')}`
      );
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Scene design failed.');
    } finally {
      setDesigning(null);
      setAiBusy(false);
    }
  };

  /** Chat for one component: only its code is rewritten. */
  const askComponent = async (name: string, request: string) => {
    if (!activeJob || !storyboard || !selectedScene) return;
    const sceneId = selectedScene.id;
    const chatKey = `${sceneId}/${name}`;
    const say = (line: string) => setChats((prev) => ({ ...prev, [chatKey]: [...(prev[chatKey] || []), line] }));
    say(`You: ${request}`);
    setAiBusy(true);
    try {
      await handleSave();
      let used = '';
      const components = await requestSceneDesign(activeJob.id, storyboard, sceneId, request, (info) => (used = generationLabel(info)), name);
      commitStoryboard((prev) => ({
        ...prev,
        studio: { ...prev.studio, art: { ...prev.studio?.art, [sceneId]: { components } } },
      }));
      say(`AI: updated (${used}). Undo reverts it.`);
    } catch (err) {
      say(`AI: ${err instanceof Error ? err.message : 'could not change it.'}`);
    } finally {
      setAiBusy(false);
    }
  };

  const handleAiEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || !storyboard) return;
    const ids = editAll ? storyboard.scenes.map((s) => s.id) : selectedScene ? [selectedScene.id] : [];
    await designScenes(ids, aiPrompt.trim());
  };

  const artComponents = selectedScene ? storyboard?.studio?.art?.[selectedScene.id]?.components : undefined;
  const setComponents = (
    change: (list: ArtComponent[]) => ArtComponent[],
    apply: (update: (prev: Storyboard) => Storyboard) => void = commitStoryboard
  ) => {
    if (!selectedScene) return;
    const sceneId = selectedScene.id;
    apply((prev) => {
      const components = change(prev.studio?.art?.[sceneId]?.components || []);
      return { ...prev, studio: { ...prev.studio, art: { ...prev.studio?.art, [sceneId]: { components } } } };
    });
  };
  const patchArt = (index: number, patch: Partial<ArtComponent>, set: (update: (prev: Storyboard) => Storyboard) => void) =>
    setComponents(
      (list) => list.map((c, i) => (i === index ? { ...c, ...patch } : c)),
      set
    );
  const updateArt = (index: number, patch: Partial<ArtComponent>) =>
    setComponents((list) =>
      list.map((c, i) => (i === index ? { ...c, ...patch } : c))
    );
  /** A whole drag becomes a single undo step. */
  const endArtDrag = () => {
    const drag = artDragRef.current;
    artDragRef.current = null;
    if (drag?.moved) setHistoryStack((h) => [...h.slice(-19), drag.before]);
  };
  const moveArt = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    setComponents((list) => {
      if (target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setArtIndex(target);
  };
  const applyArtCode = () => {
    if (artDraft === null) return;
    try {
      compileDraw(artDraft);
      updateArt(artIndex, { code: artDraft });
      setArtDraft(null);
      setCodeError(null);
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Invalid code.');
    }
  };

  const handleExportMp4 = async () => {
    if (!activeJob || !storyboard) return;
    setPlaying(false);
    setExporting(true);
    setExportPct(0);
    setExportMsg('Rendering Remotion-style timeline frames...');

    try {
      // The server mixes audio from the saved storyboard, so save current edits first.
      await handleSave();
      const total = Math.max(1, Math.round(totalDuration * fps));
      const off = document.createElement('canvas');
      off.width = canvasW;
      off.height = canvasH;
      const octx = off.getContext('2d');
      if (!octx) throw new Error('Canvas unavailable');

      const batchSize = 24;
      let batch: Array<{ name: string; blob: Blob }> = [];
      let isFirst = true;

      const flush = async () => {
        if (!batch.length) return;
        const form = new FormData();
        if (isFirst) {
          form.append('reset', 'true');
          isFirst = false;
        }
        batch.forEach((item) => form.append('frames', item.blob, item.name));
        const res = await fetch(`/api/jobs/${activeJob.id}/export`, { method: 'POST', body: form });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Frame upload failed');
        }
        batch = [];
      };

      for (let f = 0; f < total; f++) {
        renderStoryboardFrame({
          ctx: octx,
          width: canvasW,
          height: canvasH,
          storyboard,
          currentTimeSec: f / fps,
          showSubtitles,
          // Always strip editor selection box from exported MP4!
          fx: { ...effectiveFx, selectedLayer: null },
          customOverlay: overlayFn,
        });
        const blob = await new Promise<Blob>((resolve, reject) => {
          off.toBlob((b) => (b ? resolve(b) : reject(new Error('Encode error'))), 'image/jpeg', 0.88);
        });
        batch.push({ name: `frame_${String(f).padStart(5, '0')}.jpg`, blob });
        if (batch.length >= batchSize) {
          await flush();
          setExportPct(Math.round(((f + 1) / total) * 85));
          setExportMsg(`Rendering frame ${f + 1} / ${total}...`);
        }
      }
      await flush();
      setExportPct(92);
      setExportMsg('Muxing H.264 MP4 with FFmpeg 9.1...');
      const finData = await finalizeExport(activeJob.id, { fps, totalDurationSec: totalDuration });
      setDownloadUrl(finData.videoUrl);
      setExportPct(100);
      setExportMsg('Export complete.');
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <WorkspaceBar title="Snow Studio" />
        <div className="flex h-[75vh] flex-col items-center justify-center gap-3">
          <ThinkingOrb state="analyzing" size={50} />
          <p className="text-sm text-[var(--fg-muted)]">Booting Remotion-style Component Studio...</p>
        </div>
      </div>
    );
  }

  if (!storyboard || !activeJob) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <WorkspaceBar title="Snow Studio" />
        <div className="mx-auto max-w-lg px-6 py-24 text-center">
          <Code2 className="mx-auto mb-3 h-10 w-10 text-[var(--accent)]" />
          <h1 className="font-display text-xl font-bold">No compositions yet</h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">
            Create a video in Studio first, then open it here to edit components and timeline sequences.
          </p>
          <a
            href="/"
            className="mt-4 inline-flex rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-fg)]"
          >
            Open Studio
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#090D13] text-[#EDF2F7] lg:h-screen lg:overflow-hidden">
      <WorkspaceBar title="Snow Studio" />

      {/* Top Studio Action Bar (Remotion Studio style) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D2736] bg-[#0D131C] px-4 py-2">
        <div className="flex items-center gap-2.5">
          <span className="flex items-center gap-1.5 rounded-md bg-[#162130] px-2.5 py-1 font-mono-code text-[11px] font-semibold text-[#57C4D8]">
            <Layers className="h-3.5 w-3.5" />
            SNOW STUDIO
          </span>
          <span className="rounded-md border border-[#E9AD52]/40 bg-[#E9AD52]/12 px-2 py-1 font-mono-code text-[10px] font-semibold text-[#E9AD52]">
            {activeJob.isPublic !== false ? 'PUBLISHED' : 'DRAFT'}
          </span>
          <select
            value={activeJob.id}
            onChange={(e) => void loadJob(e.target.value)}
            aria-label="Select composition"
            className="rounded-md border border-[#243245] bg-[#090F17] px-2.5 py-1 text-xs text-white"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title} ({j.durationSec}s)
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Two Editor Modes: Preview vs Edit */}
          <div className="mr-1 flex items-center rounded-md border border-[#243245] bg-[#090F17] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setEditorMode('preview')}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium transition-colors ${
                editorMode === 'preview'
                  ? 'bg-[#3AB7C0] text-[#051B1E]'
                  : 'text-[#9FB3C8] hover:text-white'
              }`}
            >
              <Play className="h-3 w-3" /> Preview
            </button>
            <button
              type="button"
              onClick={() => setEditorMode('edit')}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium transition-colors ${
                editorMode === 'edit'
                  ? 'bg-[#E9AD52] text-[#11151B]'
                  : 'text-[#9FB3C8] hover:text-white'
              }`}
            >
              <MousePointer2 className="h-3 w-3" /> Edit
            </button>
          </div>

          <button
            type="button"
            disabled={!historyStack.length}
            onClick={handleUndo}
            title="Undo last edit"
            className="inline-flex items-center gap-1 rounded-md border border-[#243245] bg-[#121A26] px-2.5 py-1.5 text-xs text-[#C7D6E6] hover:bg-[#1B2637] disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo
          </button>

          <button
            type="button"
            onClick={() => setSoloScene((s) => !s)}
            className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${
              soloScene
                ? 'border-[#E9AD52] bg-[#E9AD52]/15 text-[#E9AD52]'
                : 'border-[#243245] bg-[#121A26] text-[#9FB3C8]'
            }`}
          >
            {soloScene ? 'Solo Scene' : 'Full Video'}
          </button>

          <button type="button" onClick={() => setShowQa((v) => !v)} className="rounded-md border border-[#243245] bg-[#121A26] px-2.5 py-1.5 text-xs text-[#C7D6E6]">
            Run QA
          </button>
          <button type="button" onClick={() => setShowSheet(true)} className="rounded-md border border-[#243245] bg-[#121A26] px-2.5 py-1.5 text-xs text-[#C7D6E6]">
            Contact Sheet
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2B3B50] bg-[#152030] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D2B40]"
          >
            {savedFlag ? <Check className="h-3.5 w-3.5 text-[#5BC092]" /> : <Save className="h-3.5 w-3.5" />}
            {savedFlag ? 'Saved' : saving ? 'Saving...' : 'Save'}
          </button>

          <button
            type="button"
            onClick={() => void handleToggleVisibility()}
            className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${
              activeJob.isPublic !== false
                ? 'border-[#5BC092]/50 bg-[#5BC092]/15 text-[#5BC092]'
                : 'border-[#243245] bg-[#121A26] text-[#9FB3C8]'
            }`}
          >
            {activeJob.isPublic !== false ? 'Published ✓' : 'Publish'}
          </button>

          <a
            href={`/export/${encodeURIComponent(activeJob.id)}`}
            className="inline-flex items-center gap-1 rounded-md border border-[#E9AD52]/40 bg-[#E9AD52]/10 px-2.5 py-1.5 text-xs font-semibold text-[#E9AD52] hover:bg-[#E9AD52]/20"
          >
            Watch / Export
          </a>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportMp4()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#3AB7C0] px-3.5 py-1.5 text-xs font-semibold text-[#051B1E] hover:opacity-90 disabled:opacity-50"
          >
            <Film className="h-3.5 w-3.5" />
            {exporting ? `Exporting ${exportPct}%` : 'Render MP4'}
          </button>

          {downloadUrl && (
            <a
              href={`${downloadUrl}?download=1`}
              className="inline-flex items-center gap-1 rounded-md border border-[#5BC092]/50 bg-[#5BC092]/15 px-2.5 py-1.5 text-xs font-semibold text-[#5BC092]"
            >
              <Download className="h-3.5 w-3.5" /> MP4
            </a>
          )}
        </div>
      </div>

      {/* Main 3-Column IDE Workspace */}
      <div className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[220px_minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)]">
        {/* LEFT PANE: Component Tree */}
        <aside className="border-b border-[#1D2736] bg-[#0B1018] lg:relative lg:border-r lg:border-b-0">
          {/* Absolute on desktop so long lists scroll here and never push the preview. */}
          <div className="flex flex-col lg:absolute lg:inset-0 lg:overflow-y-auto">
          <div className="flex items-center justify-between border-b border-[#1D2736] px-3 py-2.5">
            <span className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[#8EA3BA]">
              Components ({storyboard.scenes.length})
            </span>
            <button
              type="button"
              onClick={handleAddScene}
              title="Add new scene component"
              className="flex h-6 w-6 items-center justify-center rounded bg-[#182332] text-[#57C4D8] hover:bg-[#223146]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="min-h-[200px] flex-1 space-y-1 overflow-y-auto p-2">
            {timings.map((t, idx) => {
              const selected = idx === selectedSceneIdx;
              const isPlayingHere = activeTiming?.index === idx;
              const dot = LAYOUT_COLORS[t.scene.layout] || '#57C4D8';
              return (
                <div
                  key={t.scene.id}
                  onClick={() => handleSelectClip(idx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handleSelectClip(idx);
                  }}
                  className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? 'bg-[#192638] text-white ring-1 ring-[#3AB7C0]/60'
                      : 'text-[#9EB3C8] hover:bg-[#121B27]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: dot }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium">
                        {String(idx + 1).padStart(2, '0')} · {t.scene.title}
                      </div>
                      <div className="font-mono-code text-[10px] text-[#6F859C]">
                        {t.scene.layout} · {t.durationSec}s
                        {isPlayingHere ? ' · ●' : ''}
                      </div>
                    </div>
                  </div>
                  <div className="hidden items-center gap-0.5 group-hover:flex">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveScene(idx, -1);
                      }}
                      className="rounded p-0.5 hover:bg-[#25354A]"
                      aria-label="Move up"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveScene(idx, 1);
                      }}
                      className="rounded p-0.5 hover:bg-[#25354A]"
                      aria-label="Move down"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteScene(idx);
                      }}
                      className="rounded p-0.5 text-[#E2746C] hover:bg-[#2A1A1D]"
                      aria-label="Delete scene"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Visual Layers (Remotion-style clickable React components) */}
          <div className="border-t border-[#1D2736] p-2">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#6F859C]">
                Scene Components
              </span>
              <button
                type="button"
                onClick={() => setHighlightSelected((h) => !h)}
                title="Highlight selected layer in preview"
                className={`rounded px-1.5 py-0.5 font-mono-code text-[9.5px] ${
                  highlightSelected
                    ? 'bg-[#3AB7C0]/20 text-[#57C4D8]'
                    : 'bg-[#182230] text-[#6F859C]'
                }`}
              >
                {highlightSelected ? 'highlight on' : 'highlight off'}
              </button>
            </div>
            <SceneLayers
              components={artComponents}
              selected={artIndex}
              designing={designing}
              busy={aiBusy}
              onSelect={(i) => {
                setArtIndex(i);
                setArtDraft(null);
                setSelectedLayer(null);
                // Show the scene so the selection box is visible.
                if (selectedTiming && (activeTime < selectedTiming.startSec || activeTime >= selectedTiming.endSec)) {
                  setPlaying(false);
                  setActiveTime(selectedTiming.startSec + Math.min(3, selectedTiming.durationSec / 2));
                }
                if (inspectorTab !== 'code') setInspectorTab('props');
              }}
              onToggle={(i, hidden) => updateArt(i, { hidden })}
              onDesignScene={() => selectedScene && void designScenes([selectedScene.id])}
              onDesignAll={() => void designScenes(storyboard.scenes.map((x) => x.id))}
            />
            {!artComponents?.length && (
            <div className="space-y-1">
              {(
                [
                  ['ship', 'PirateShip.tsx', '#E9AD52', fx.ship?.visible !== false],
                  ['moon', 'Moon.tsx', '#DCEAF4', fx.moon?.visible !== false],
                  ['lighthouse', 'Lighthouse.tsx', '#F2C14E', fx.lighthouse?.visible !== false],
                  ['waves', 'OceanWaves.tsx', '#57C4D8', fx.waves?.visible !== false],
                  ['compass', 'CompassRose.tsx', '#5BC092', fx.compass?.visible !== false],
                  ['stars', 'Stars.tsx', '#A8C7E8', fx.stars?.visible !== false],
                  ['text', 'TitleText.tsx', '#F5D08A', true],
                  ['caption', 'Captions.tsx', '#5BC092', showSubtitles],
                  ['background', 'Background.tsx', '#7AA6D8', true],
                ] as const
              )
                .filter(([id]) => usedLayers.has(id))
                .map(([id, label, color, visible]) => {
                const active = selectedLayer === id;
                const locked = lockedLayers[id];
                return (
                  <div
                    key={id}
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors ${
                      active
                        ? 'bg-[#1D2C40] font-semibold text-white ring-1 ring-[#E9AD52]/70'
                        : 'text-[#9EB3C8] hover:bg-[#121B27]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectLayer(id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: locked ? '#E07A5F' : color, opacity: visible ? 1 : 0.3 }}
                      />
                      <span className="truncate font-mono-code text-[11px]">{label}</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleLayerLock(id)}
                        title={locked ? 'Unlock layer style' : 'Lock layer style'}
                        aria-label={locked ? `Unlock ${label}` : `Lock ${label}`}
                        className={`rounded p-1 transition-colors ${
                          locked
                            ? 'bg-[#E07A5F]/20 text-[#E07A5F]'
                            : 'text-[#6F859C] hover:bg-[#223146] hover:text-white'
                        }`}
                      >
                        {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                      </button>
                      <span className="text-[10px] text-[#6F859C]">
                        {visible ? 'on' : 'off'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>

          {/* Global Composition Atmosphere Controls */}
          <div className="space-y-2 border-t border-[#1D2736] p-3 text-[11px]">
            <div className="font-mono-code uppercase tracking-wider text-[#6F859C]">
              Composition FX
            </div>
            <select
              value={fx.atmosphere ?? 'auto'}
              onChange={(e) =>
                setFx((p) => ({ ...p, atmosphere: e.target.value as AtmosphereMode }))
              }
              className="w-full rounded border border-[#243245] bg-[#0F1722] px-2 py-1 text-xs text-white"
            >
              <option value="auto">Auto Backdrop</option>
              <option value="night-sea">Night Sea + Galleon</option>
              <option value="midnight-studio">Midnight Studio Grid</option>
              <option value="particles">Ambient Particles</option>
              <option value="minimal">Minimal</option>
            </select>
            <select
              value={fx.palettePreset ?? 'auto'}
              onChange={(e) =>
                setFx((p) => ({ ...p, palettePreset: e.target.value as PalettePreset }))
              }
              className="w-full rounded border border-[#243245] bg-[#0F1722] px-2 py-1 text-xs text-white"
            >
              <option value="auto">Auto Contrast Lock</option>
              <option value="night-sea">Night Sea (Gold + Teal)</option>
              <option value="crimson-abyss">Crimson Abyss</option>
              <option value="emerald-radar">Emerald Radar</option>
              <option value="warm-parchment">Warm Parchment</option>
            </select>
          </div>
          </div>
        </aside>

        {/* CENTER PANE: Frame-Accurate Preview Stage */}
        <main className="flex min-h-0 min-w-0 flex-col bg-[#060A0F]">
          {activeJob.narrationAudioUrl && (
            <audio
              ref={audioRef}
              src={activeJob.narrationAudioUrl}
              muted={muted}
              preload="auto"
            />
          )}

          <div className="flex min-h-0 flex-1 flex-col items-center gap-2 p-3">
            <div className="flex w-full max-w-[920px] items-center justify-between px-1 font-mono-code text-[10.5px]">
              {editorMode === 'edit' ? (
                <span className="text-[#E9AD52]">
                  ● EDIT MODE · Click a component to select it, drag to move, drag a corner to resize
                </span>
              ) : (
                <span className="text-[#57C4D8]">
                  ● PREVIEW MODE · Click canvas to Play / Pause (clean output)
                </span>
              )}
              {selectedLayer && editorMode === 'edit' && (
                <span className={lockedLayers[selectedLayer] ? 'text-[#E07A5F]' : 'text-[#5BC092]'}>
                  Selected: &lt;{selectedLayer} /&gt;{lockedLayers[selectedLayer] ? ' (LOCKED)' : ''}
                </span>
              )}
            </div>
            {/* The canvas takes whatever height is left, keeping its shape. */}
            <div className="flex w-full items-center justify-center lg:min-h-0 lg:flex-1 lg:[container-type:size]">
              <canvas
                style={{ width: `min(100%, ${canvasW}px, ${(canvasW / canvasH) * 100}cqh)`, aspectRatio: `${canvasW} / ${canvasH}` }}
                className={`rounded-xl border bg-black shadow-2xl ${editorMode === 'edit' ? 'border-[#E9AD52]/45' : 'border-[#1E2B3C]'}`}
                ref={canvasRef}
                width={canvasW}
                height={canvasH}
                onMouseDown={(e) => {
                  setContextMenu(null);
                  if (e.button !== 0 || editorMode !== 'edit' || !activeTiming) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const cx = ((e.clientX - rect.left) / rect.width) * canvasW;
                  const cy = ((e.clientY - rect.top) / rect.height) * canvasH;
                  const art = storyboard.studio?.art?.[activeTiming.scene.id]?.components;
                  if (art?.length) {
                    const sceneIndex = activeTiming.index;
                    const local = Math.max(0, activeTime - activeTiming.startSec);
                    const box = artBoxRef.current;
                    const onHandle = box && sceneIndex === selectedSceneIdx && corners(box).some(([x, y]) => Math.hypot(cx - Math.max(6, Math.min(canvasW - 6, x)), cy - Math.max(6, Math.min(canvasH - 6, y))) < 18);
                    const index = onHandle ? artIndex : hitComponent(art, storyboard, sceneIndex, local, canvasW, canvasH, cx, cy);
                    setPlaying(false);
                    setSelectedSceneIdx(sceneIndex);
                    setSelectedLayer(null);
                    setArtIndex(index);
                    setArtDraft(null);
                    if (index < 0) return;
                    setInspectorTab('props');
                    let origin = art[index];
                    if (origin.locked) return;
                    const bounds = componentBox(origin, storyboard, sceneIndex, local, canvasW, canvasH);
                    if (!bounds) return;
                    const centerX = bounds.x + bounds.w / 2;
                    const centerY = bounds.y + bounds.h / 2;
                    // First adjustment: pivot on the component's own center so it resizes in place.
                    if (origin.pivotX === undefined && !origin.x && !origin.y && (origin.scale ?? 1) === 1 && !origin.rotate) {
                      origin = { ...origin, pivotX: centerX / canvasW, pivotY: centerY / canvasH };
                    }
                    artDragRef.current = { mode: onHandle ? 'resize' : 'move', startX: cx, startY: cy, origin, cx: centerX, cy: centerY, before: storyboard, moved: false };
                    return;
                  }
                  const hit = hitTestVisualLayer(
                    cx,
                    cy,
                    canvasW,
                    canvasH,
                    activeTiming.scene,
                    effectiveFx,
                    activeTime,
                    showSubtitles
                  );
                  if (!hit) {
                    setSelectedLayer(null);
                    return;
                  }
                  handleSelectLayer(hit);
                  if (lockedLayers[hit]) return;
                  if (hit === 'ship') {
                    dragRef.current = {
                      layer: 'ship',
                      startX: cx,
                      startY: cy,
                      origX: fx.ship?.xPercent ?? DEFAULT_SHIP_PROPS.xPercent,
                      origY: 0,
                    };
                  } else if (hit === 'moon') {
                    dragRef.current = {
                      layer: 'moon',
                      startX: cx,
                      startY: cy,
                      origX: fx.moon?.xPercent ?? DEFAULT_MOON_PROPS.xPercent,
                      origY: fx.moon?.yPercent ?? DEFAULT_MOON_PROPS.yPercent,
                    };
                  } else if (hit === 'lighthouse') {
                    dragRef.current = {
                      layer: 'lighthouse',
                      startX: cx,
                      startY: cy,
                      origX: fx.lighthouse?.xPercent ?? DEFAULT_LIGHTHOUSE_PROPS.xPercent,
                      origY: 0,
                    };
                  } else if (hit === 'text') {
                    dragRef.current = {
                      layer: 'text',
                      startX: cx,
                      startY: cy,
                      origX: fx.titleText?.offsetX ?? 0,
                      origY: fx.titleText?.offsetY ?? 0,
                    };
                  }
                }}
                onMouseMove={(e) => {
                  const drag = artDragRef.current;
                  if (drag && editorMode === 'edit') {
                    const bounds = e.currentTarget.getBoundingClientRect();
                    const px = ((e.clientX - bounds.left) / bounds.width) * canvasW;
                    const py = ((e.clientY - bounds.top) / bounds.height) * canvasH;
                    if (!drag.moved && Math.hypot(px - drag.startX, py - drag.startY) < 3) return;
                    drag.moved = true;
                    const patch =
                      drag.mode === 'move'
                        ? { x: (drag.origin.x ?? 0) + (px - drag.startX) / canvasW, y: (drag.origin.y ?? 0) + (py - drag.startY) / canvasH }
                        : { scale: Math.max(0.1, Math.min(6, ((drag.origin.scale ?? 1) * Math.hypot(px - drag.cx, py - drag.cy)) / Math.max(20, Math.hypot(drag.startX - drag.cx, drag.startY - drag.cy)))) };
                    patchArt(artIndex, { pivotX: drag.origin.pivotX, pivotY: drag.origin.pivotY, ...patch }, (update) => setStoryboard((prev) => (prev ? update(prev) : prev)));
                    return;
                  }
                  const d = dragRef.current;
                  if (!d || editorMode !== 'edit') return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const cx = ((e.clientX - rect.left) / rect.width) * canvasW;
                  const cy = ((e.clientY - rect.top) / rect.height) * canvasH;
                  const dx = cx - d.startX;
                  const dy = cy - d.startY;
                  if (d.layer === 'ship') {
                    const nextX = Math.max(0.08, Math.min(0.92, d.origX + dx / canvasW));
                    setFx((p) => ({ ...p, ship: { ...DEFAULT_SHIP_PROPS, ...p.ship, xPercent: nextX } }));
                  } else if (d.layer === 'moon') {
                    const nextX = Math.max(0.08, Math.min(0.92, d.origX + dx / canvasW));
                    const nextY = Math.max(0.08, Math.min(0.56, d.origY + dy / canvasH));
                    setFx((p) => ({ ...p, moon: { ...DEFAULT_MOON_PROPS, ...p.moon, xPercent: nextX, yPercent: nextY } }));
                  } else if (d.layer === 'lighthouse') {
                    const nextX = Math.max(0.08, Math.min(0.9, d.origX + dx / canvasW));
                    setFx((p) => ({ ...p, lighthouse: { ...DEFAULT_LIGHTHOUSE_PROPS, ...p.lighthouse, xPercent: nextX } }));
                  } else if (d.layer === 'text') {
                    setFx((p) => ({
                      ...p,
                      titleText: {
                        ...DEFAULT_TITLE_TEXT_PROPS,
                        ...p.titleText,
                        offsetX: d.origX + dx,
                        offsetY: d.origY + dy,
                      },
                    }));
                  }
                }}
                onMouseUp={() => {
                  dragRef.current = null;
                  endArtDrag();
                }}
                onMouseLeave={() => {
                  dragRef.current = null;
                  endArtDrag();
                }}
                onClick={() => {
                  if (editorMode === 'preview') {
                    setPlaying((p) => !p);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!activeTiming) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const cx = ((e.clientX - rect.left) / rect.width) * canvasW;
                  const cy = ((e.clientY - rect.top) / rect.height) * canvasH;
                  const hit =
                    hitTestVisualLayer(
                      cx,
                      cy,
                      canvasW,
                      canvasH,
                      activeTiming.scene,
                      effectiveFx,
                      activeTime,
                      showSubtitles
                    ) || 'background';
                  handleSelectLayer(hit);
                  setContextMenu({ x: e.clientX, y: e.clientY, layer: hit });
                }}
              />
            </div>
          </div>

          {exporting && (
            <div className="mx-4 mb-2 rounded-lg border border-[#223447] bg-[#0D1622] px-3 py-2 text-xs">
              <div className="mb-1 flex justify-between">
                <span>{exportMsg}</span>
                <span className="font-mono-code text-[#3AB7C0]">{exportPct}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[#1C2A3B]">
                <div className="h-full bg-[#3AB7C0]" style={{ width: `${exportPct}%` }} />
              </div>
            </div>
          )}

          {/* Remotion Transport Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1D2736] bg-[#0C121B] px-4 py-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setActiveTime((t) => Math.max(0, t - 1 / fps));
                }}
                aria-label="Previous frame"
                className="flex h-8 w-8 items-center justify-center rounded border border-[#243245] bg-[#121B28] hover:bg-[#1C283B]"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? 'Pause' : 'Play'}
                className="flex h-9 w-9 items-center justify-center rounded-md bg-[#3AB7C0] text-[#051B1E]"
              >
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setActiveTime((t) => Math.min(totalDuration, t + 1 / fps));
                }}
                aria-label="Next frame"
                className="flex h-8 w-8 items-center justify-center rounded border border-[#243245] bg-[#121B28] hover:bg-[#1C283B]"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setActiveTime(0);
                }}
                aria-label="Restart"
                className="flex h-8 w-8 items-center justify-center rounded border border-[#243245] bg-[#121B28] hover:bg-[#1C283B]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="font-mono-code text-xs text-[#C7D6E6]">
              <span className="font-semibold text-[#57C4D8]">
                {String(currentFrame).padStart(4, '0')}
              </span>{' '}
              / {totalFrames} f &nbsp;·&nbsp; {formatTimecode(activeTime)} / {formatTimecode(totalDuration)}
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <select
                value={playbackRate}
                onChange={(e) => setPlaybackRate(Number(e.target.value) as 0.5 | 1 | 1.5 | 2)}
                aria-label="Playback speed"
                className="rounded border border-[#243245] bg-[#121B28] px-2 py-1 font-mono-code text-[11px]"
              >
                <option value={0.5}>0.5x</option>
                <option value={1}>1x</option>
                <option value={1.5}>1.5x</option>
                <option value={2}>2x</option>
              </select>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value) as 24 | 30)}
                aria-label="Composition FPS"
                className="rounded border border-[#243245] bg-[#121B28] px-2 py-1 font-mono-code text-[11px]"
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
              </select>
              <button
                type="button"
                onClick={() => setLooping((l) => !l)}
                title="Toggle loop"
                className={`flex h-8 w-8 items-center justify-center rounded border ${
                  looping ? 'border-[#3AB7C0] bg-[#3AB7C0]/15 text-[#3AB7C0]' : 'border-[#243245] bg-[#121B28] text-[#8EA3BA]'
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowSafeZones((s) => !s)}
                title="Toggle safe zones"
                className={`flex h-8 w-8 items-center justify-center rounded border ${
                  showSafeZones ? 'border-[#E9AD52] bg-[#E9AD52]/15 text-[#E9AD52]' : 'border-[#243245] bg-[#121B28] text-[#8EA3BA]'
                }`}
              >
                <Grid3X3 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label="Toggle mute"
                className="flex h-8 w-8 items-center justify-center rounded border border-[#243245] bg-[#121B28]"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </main>

        {/* RIGHT PANE: Remotion Props / Component Code / AI Inspector */}
        <aside className="border-t border-[#1D2736] bg-[#0B1018] lg:relative lg:border-t-0 lg:border-l">
          <div className="flex flex-col lg:absolute lg:inset-0">
          <div className="grid grid-cols-4 border-b border-[#1D2736] bg-[#0D131D] text-xs font-medium">
            {(
              [
                ['props', 'Props', SlidersHorizontal],
                ['fx', 'FX', Film],
                ['code', 'Code', Code2],
                ['ai', 'AI Edit', Sparkles],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setInspectorTab(id)}
                className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 transition-colors ${
                  inspectorTab === id
                    ? 'border-[#3AB7C0] bg-[#121C29] text-[#57C4D8]'
                    : 'border-transparent text-[#8EA3BA] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5">
            {inspectorTab === 'props' && !selectedLayer && artComponents?.[artIndex] && (
              <div className="mb-3 border-b border-[#1D2736] pb-3">
                <ComponentInspector
                  chat={chats[`${selectedScene?.id}/${artComponents[artIndex].name}`] || []}
                  busy={aiBusy}
                  onAsk={(request) => void askComponent(artComponents[artIndex].name, request)}
                  component={artComponents[artIndex]}
                  index={artIndex}
                  total={artComponents.length}
                  onChange={(patch) => updateArt(artIndex, patch)}
                  onMove={(direction) => moveArt(artIndex, direction)}
                  onDuplicate={() => {
                    const copy = artComponents[artIndex];
                    setComponents((list) => [...list, { ...copy, name: `${copy.name}Copy`.slice(0, 40), locked: false, x: (copy.x ?? 0) + 0.04, y: (copy.y ?? 0) + 0.04 }]);
                    setArtIndex(artComponents.length);
                  }}
                  onDelete={() => {
                    setComponents((list) => list.filter((_, i) => i !== artIndex));
                    setArtIndex(-1);
                  }}
                />
              </div>
            )}

            {inspectorTab === 'props' && selectedLayer && (
              <div className="mb-3 flex items-center justify-between rounded-lg border border-[#243245] bg-[#101824] px-2.5 py-2 text-xs">
                <span className={isSelectedLayerLocked ? 'font-semibold text-[#E07A5F]' : 'text-[#9FB3C8]'}>
                  {isSelectedLayerLocked ? 'Style Locked (read-only)' : 'Style Unlocked (editable)'}
                </span>
                <button
                  type="button"
                  onClick={() => toggleLayerLock(selectedLayer)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${
                    isSelectedLayerLocked
                      ? 'bg-[#E07A5F]/20 text-[#E07A5F]'
                      : 'bg-[#1D2B3E] text-[#57C4D8]'
                  }`}
                >
                  {isSelectedLayerLocked ? (
                    <>
                      <Unlock className="h-3 w-3" /> Unlock
                    </>
                  ) : (
                    <>
                      <Lock className="h-3 w-3" /> Lock Style
                    </>
                  )}
                </button>
              </div>
            )}

            <fieldset
              disabled={inspectorTab === 'props' && isSelectedLayerLocked}
              className="space-y-3 disabled:opacity-55"
            >
            {inspectorTab === 'fx' && selectedScene && (
              <FxPanel storyboard={storyboard} sceneId={selectedScene.id} onChange={commitStoryboard} />
            )}

            {inspectorTab === 'props' && selectedLayer && LAYER_COLORS[selectedLayer] && (
              <div className="mb-3 space-y-1.5 rounded-lg border border-[#1D2736] p-2">
                <div className="text-[11px] font-semibold text-white">Colors</div>
                {LAYER_COLORS[selectedLayer].colors.map((c) => {
                  const prop = LAYER_COLORS[selectedLayer].prop as keyof SceneFxOptions;
                  const current = (fx[prop] || {}) as Record<string, string | undefined>;
                  return (
                    <ColorField
                      key={c.key}
                      label={c.label}
                      fallback={c.fallback}
                      value={current[c.key] === c.fallback ? undefined : current[c.key] || undefined}
                      disabled={isSelectedLayerLocked}
                      onChange={(v) => setFx((p) => ({ ...p, [prop]: { ...(p[prop] as object), [c.key]: v ?? c.fallback } }))}
                    />
                  );
                })}
              </div>
            )}

            {inspectorTab === 'props' && selectedLayer === 'ship' && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[11px] font-semibold text-[#E9AD52]">
                    &lt;PirateShip /&gt; Props
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedLayer(null)}
                    className="text-[10px] text-[#8EA3BA] hover:text-white"
                  >
                    Back to Scene
                  </button>
                </div>

                <label className="flex items-center justify-between rounded-md border border-[#1E2C3E] bg-[#0F1722] px-2.5 py-2">
                  <span className="text-[#C7D6E6]">Visible</span>
                  <input
                    type="checkbox"
                    checked={fx.ship?.visible !== false}
                    onChange={(e) =>
                      setFx((p) => ({
                        ...p,
                        ship: { ...DEFAULT_SHIP_PROPS, ...p.ship, visible: e.target.checked },
                      }))
                    }
                  />
                </label>

                <label className="flex items-center justify-between rounded-md border border-[#1E2C3E] bg-[#0F1722] px-2.5 py-2">
                  <span className="text-[#E9AD52]">Use Custom Ship Code</span>
                  <input
                    type="checkbox"
                    checked={useCustomShipCode}
                    onChange={(e) => setUseCustomShipCode(e.target.checked)}
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[#8EA3BA]">Masts</span>
                    <select
                      value={fx.ship?.masts ?? 3}
                      onChange={(e) =>
                        setFx((p) => ({
                          ...p,
                          ship: {
                            ...DEFAULT_SHIP_PROPS,
                            ...p.ship,
                            masts: Number(e.target.value) as 1 | 2 | 3,
                          },
                        }))
                      }
                      className="w-full rounded border border-[#243245] bg-[#101824] px-2 py-1.5 text-white"
                    >
                      <option value={1}>1 Mast (Sloop)</option>
                      <option value={2}>2 Masts (Brig)</option>
                      <option value={3}>3 Masts (Galleon)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#8EA3BA]">Direction</span>
                    <select
                      value={fx.ship?.direction ?? 'right'}
                      onChange={(e) =>
                        setFx((p) => ({
                          ...p,
                          ship: {
                            ...DEFAULT_SHIP_PROPS,
                            ...p.ship,
                            direction: e.target.value as 'right' | 'left',
                          },
                        }))
                      }
                      className="w-full rounded border border-[#243245] bg-[#101824] px-2 py-1.5 text-white"
                    >
                      <option value="right">Sail Right</option>
                      <option value="left">Sail Left</option>
                    </select>
                  </label>
                </div>

                {(
                  [
                    ['xPercent', 'Horizontal Position', 0.12, 0.88, 0.01],
                    ['scale', 'Ship Scale', 0.5, 2.0, 0.05],
                    ['speed', 'Wave / Sail Speed', 0.1, 3.0, 0.1],
                  ] as const
                ).map(([key, label, min, max, step]) => {
                  const val = fx.ship?.[key] ?? DEFAULT_SHIP_PROPS[key];
                  return (
                    <label key={key} className="block space-y-1">
                      <div className="flex justify-between text-[#8EA3BA]">
                        <span>{label}</span>
                        <span className="font-mono-code text-[#57C4D8]">{val.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={val}
                        onChange={(e) =>
                          setFx((p) => ({
                            ...p,
                            ship: {
                              ...DEFAULT_SHIP_PROPS,
                              ...p.ship,
                              [key]: Number(e.target.value),
                            },
                          }))
                        }
                        className="studio-slider"
                      />
                    </label>
                  );
                })}

                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Flag Emblem</span>
                  <select
                    value={fx.ship?.flagEmblem ?? 'skull'}
                    onChange={(e) =>
                      setFx((p) => ({
                        ...p,
                        ship: {
                          ...DEFAULT_SHIP_PROPS,
                          ...p.ship,
                          flagEmblem: e.target.value as 'skull' | 'diamond' | 'none',
                        },
                      }))
                    }
                    className="w-full rounded border border-[#243245] bg-[#101824] px-2 py-1.5 text-white"
                  >
                    <option value="skull">Jolly Roger Skull</option>
                    <option value="diamond">Diamond Mark</option>
                    <option value="none">Plain Pennant</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#1E2C3E] bg-[#0F1722] p-2.5">
                  {(
                    [
                      ['hullColor', 'Hull'],
                      ['sailColor', 'Sails'],
                      ['flagColor', 'Flag'],
                      ['lanternColor', 'Lantern'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-[11px] text-[#C7D6E6]">
                      <input
                        type="color"
                        value={fx.ship?.[key] ?? DEFAULT_SHIP_PROPS[key]}
                        onChange={(e) =>
                          setFx((p) => ({
                            ...p,
                            ship: {
                              ...DEFAULT_SHIP_PROPS,
                              ...p.ship,
                              [key]: e.target.value,
                            },
                          }))
                        }
                        className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCodeView('ship');
                    setInspectorTab('code');
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E9AD52]/40 bg-[#E9AD52]/10 py-2 text-xs font-semibold text-[#E9AD52]"
                >
                  <Code2 className="h-3.5 w-3.5" /> Edit PirateShip.tsx Code
                </button>
              </div>
            )}

            {inspectorTab === 'props' && selectedLayer === 'moon' && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[11px] font-semibold text-[#DCEAF4]">
                    &lt;Moon /&gt; Props
                  </span>
                  <button type="button" onClick={() => setSelectedLayer(null)} className="text-[10px] text-[#8EA3BA]">
                    Back
                  </button>
                </div>
                <label className="flex items-center justify-between rounded-md border border-[#1E2C3E] bg-[#0F1722] px-2.5 py-2">
                  <span>Visible</span>
                  <input
                    type="checkbox"
                    checked={fx.moon?.visible !== false}
                    onChange={(e) =>
                      setFx((p) => ({ ...p, moon: { ...DEFAULT_MOON_PROPS, ...p.moon, visible: e.target.checked } }))
                    }
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Phase</span>
                  <select
                    value={fx.moon?.phase ?? 'full'}
                    onChange={(e) =>
                      setFx((p) => ({
                        ...p,
                        moon: { ...DEFAULT_MOON_PROPS, ...p.moon, phase: e.target.value as 'full' | 'crescent' | 'blood' },
                      }))
                    }
                    className="w-full rounded border border-[#243245] bg-[#101824] px-2 py-1.5 text-white"
                  >
                    <option value="full">Full Moon</option>
                    <option value="crescent">Crescent Moon</option>
                    <option value="blood">Blood Moon (Crimson)</option>
                  </select>
                </label>
                {(
                  [
                    ['xPercent', 'X Position', 0.1, 0.92, 0.01],
                    ['yPercent', 'Y Position', 0.1, 0.52, 0.01],
                    ['scale', 'Scale', 0.4, 2.2, 0.05],
                  ] as const
                ).map(([key, label, min, max, step]) => (
                  <label key={key} className="block space-y-1">
                    <div className="flex justify-between text-[#8EA3BA]">
                      <span>{label}</span>
                      <span className="font-mono-code text-[#57C4D8]">
                        {(fx.moon?.[key] ?? DEFAULT_MOON_PROPS[key]).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      step={step}
                      value={fx.moon?.[key] ?? DEFAULT_MOON_PROPS[key]}
                      onChange={(e) =>
                        setFx((p) => ({ ...p, moon: { ...DEFAULT_MOON_PROPS, ...p.moon, [key]: Number(e.target.value) } }))
                      }
                      className="studio-slider"
                    />
                  </label>
                ))}
              </div>
            )}

            {inspectorTab === 'props' && (selectedLayer === 'lighthouse' || selectedLayer === 'waves' || selectedLayer === 'compass') && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[11px] font-semibold text-[#57C4D8]">
                    &lt;{selectedLayer} /&gt; Props
                  </span>
                  <button type="button" onClick={() => setSelectedLayer(null)} className="text-[10px] text-[#8EA3BA]">
                    Back
                  </button>
                </div>

                {selectedLayer === 'lighthouse' && (
                  <>
                    <label className="flex items-center justify-between rounded border border-[#1E2C3E] bg-[#0F1722] px-2.5 py-2">
                      <span>Visible</span>
                      <input
                        type="checkbox"
                        checked={fx.lighthouse?.visible !== false}
                        onChange={(e) =>
                          setFx((p) => ({ ...p, lighthouse: { ...DEFAULT_LIGHTHOUSE_PROPS, ...p.lighthouse, visible: e.target.checked } }))
                        }
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[#8EA3BA]">Beam Color</span>
                      <input
                        type="color"
                        value={fx.lighthouse?.beamColor ?? DEFAULT_LIGHTHOUSE_PROPS.beamColor}
                        onChange={(e) =>
                          setFx((p) => ({ ...p, lighthouse: { ...DEFAULT_LIGHTHOUSE_PROPS, ...p.lighthouse, beamColor: e.target.value } }))
                        }
                        className="h-8 w-full cursor-pointer rounded border-0 bg-transparent"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[#8EA3BA]">Sweep Speed</span>
                      <input
                        type="range"
                        min={0.1}
                        max={3}
                        step={0.1}
                        value={fx.lighthouse?.beamSpeed ?? DEFAULT_LIGHTHOUSE_PROPS.beamSpeed}
                        onChange={(e) =>
                          setFx((p) => ({ ...p, lighthouse: { ...DEFAULT_LIGHTHOUSE_PROPS, ...p.lighthouse, beamSpeed: Number(e.target.value) } }))
                        }
                        className="studio-slider"
                      />
                    </label>
                  </>
                )}

                {selectedLayer === 'waves' && (
                  <>
                    <label className="block space-y-1">
                      <span className="text-[#8EA3BA]">Storm Wave Height</span>
                      <input
                        type="range"
                        min={0.2}
                        max={2.4}
                        step={0.1}
                        value={fx.waves?.amplitude ?? DEFAULT_WAVES_PROPS.amplitude}
                        onChange={(e) =>
                          setFx((p) => ({ ...p, waves: { ...DEFAULT_WAVES_PROPS, ...p.waves, amplitude: Number(e.target.value) } }))
                        }
                        className="studio-slider"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[#8EA3BA]">Wave Speed</span>
                      <input
                        type="range"
                        min={0.2}
                        max={3}
                        step={0.1}
                        value={fx.waves?.speed ?? DEFAULT_WAVES_PROPS.speed}
                        onChange={(e) =>
                          setFx((p) => ({ ...p, waves: { ...DEFAULT_WAVES_PROPS, ...p.waves, speed: Number(e.target.value) } }))
                        }
                        className="studio-slider"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[#8EA3BA]">Horizon Ocean Color</span>
                      <input
                        type="color"
                        value={fx.waves?.color ?? DEFAULT_WAVES_PROPS.color}
                        onChange={(e) =>
                          setFx((p) => ({ ...p, waves: { ...DEFAULT_WAVES_PROPS, ...p.waves, color: e.target.value } }))
                        }
                        className="h-8 w-full cursor-pointer rounded border-0 bg-transparent"
                      />
                    </label>
                  </>
                )}

                {selectedLayer === 'compass' && (
                  <div className="space-y-3">
                    <label className="flex items-center justify-between rounded border border-[#1E2C3E] bg-[#0F1722] px-2.5 py-2">
                      <span>Show Compass Rose</span>
                      <input
                        type="checkbox"
                        checked={fx.compass?.visible !== false}
                        onChange={(e) =>
                          setFx((p) => ({
                            ...p,
                            compass: { ...DEFAULT_COMPASS_PROPS, ...p.compass, visible: e.target.checked },
                          }))
                        }
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[#8EA3BA]">
                        <span>Scale</span>
                        <span className="font-mono-code text-[#57C4D8]">
                          {(fx.compass?.scale ?? DEFAULT_COMPASS_PROPS.scale).toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={1.8}
                        step={0.05}
                        value={fx.compass?.scale ?? DEFAULT_COMPASS_PROPS.scale}
                        onChange={(e) =>
                          setFx((p) => ({
                            ...p,
                            compass: { ...DEFAULT_COMPASS_PROPS, ...p.compass, scale: Number(e.target.value) },
                          }))
                        }
                        className="studio-slider"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[#8EA3BA]">
                        <span>Opacity</span>
                        <span className="font-mono-code text-[#57C4D8]">
                          {Math.round((fx.compass?.opacity ?? DEFAULT_COMPASS_PROPS.opacity) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={0.85}
                        step={0.05}
                        value={fx.compass?.opacity ?? DEFAULT_COMPASS_PROPS.opacity}
                        onChange={(e) =>
                          setFx((p) => ({
                            ...p,
                            compass: { ...DEFAULT_COMPASS_PROPS, ...p.compass, opacity: Number(e.target.value) },
                          }))
                        }
                        className="studio-slider"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[#8EA3BA]">
                        <span>Spin Speed</span>
                        <span className="font-mono-code text-[#57C4D8]">
                          {(fx.compass?.spinSpeed ?? DEFAULT_COMPASS_PROPS.spinSpeed).toFixed(1)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={4}
                        step={0.1}
                        value={fx.compass?.spinSpeed ?? DEFAULT_COMPASS_PROPS.spinSpeed}
                        onChange={(e) =>
                          setFx((p) => ({
                            ...p,
                            compass: { ...DEFAULT_COMPASS_PROPS, ...p.compass, spinSpeed: Number(e.target.value) },
                          }))
                        }
                        className="studio-slider"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[#8EA3BA]">Rose Color</span>
                      <input
                        type="color"
                        value={fx.compass?.color ?? DEFAULT_COMPASS_PROPS.color}
                        onChange={(e) =>
                          setFx((p) => ({
                            ...p,
                            compass: { ...DEFAULT_COMPASS_PROPS, ...p.compass, color: e.target.value },
                          }))
                        }
                        className="h-8 w-full cursor-pointer rounded border-0 bg-transparent"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {inspectorTab === 'props' && selectedLayer === 'stars' && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[11px] font-semibold text-[#A8C7E8]">
                    &lt;Stars /&gt; Props
                  </span>
                  <button type="button" onClick={() => setSelectedLayer(null)} className="text-[10px] text-[#8EA3BA]">Back</button>
                </div>
                <label className="flex items-center justify-between rounded border border-[#1E2C3E] bg-[#0F1722] px-2.5 py-2">
                  <span>Show Stars</span>
                  <input
                    type="checkbox"
                    checked={fx.stars?.visible !== false}
                    onChange={(e) =>
                      setFx((p) => ({ ...p, stars: { ...DEFAULT_STARS_PROPS, ...p.stars, visible: e.target.checked } }))
                    }
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[#8EA3BA]">
                    <span>Star Density</span>
                    <span className="font-mono-code text-[#57C4D8]">{fx.stars?.count ?? DEFAULT_STARS_PROPS.count}</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={220}
                    step={5}
                    value={fx.stars?.count ?? DEFAULT_STARS_PROPS.count}
                    onChange={(e) =>
                      setFx((p) => ({ ...p, stars: { ...DEFAULT_STARS_PROPS, ...p.stars, count: Number(e.target.value) } }))
                    }
                    className="studio-slider"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[#8EA3BA]">
                    <span>Twinkle Speed</span>
                    <span className="font-mono-code text-[#57C4D8]">
                      {(fx.stars?.twinkleSpeed ?? 1).toFixed(1)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={3.5}
                    step={0.1}
                    value={fx.stars?.twinkleSpeed ?? 1}
                    onChange={(e) =>
                      setFx((p) => ({ ...p, stars: { ...DEFAULT_STARS_PROPS, ...p.stars, twinkleSpeed: Number(e.target.value) } }))
                    }
                    className="studio-slider"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Star Color</span>
                  <input
                    type="color"
                    value={fx.stars?.color ?? DEFAULT_STARS_PROPS.color}
                    onChange={(e) =>
                      setFx((p) => ({ ...p, stars: { ...DEFAULT_STARS_PROPS, ...p.stars, color: e.target.value } }))
                    }
                    className="h-8 w-full cursor-pointer rounded border-0 bg-transparent"
                  />
                </label>
              </div>
            )}

            {inspectorTab === 'props' && selectedLayer === 'text' && selectedScene && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[11px] font-semibold text-[#F5D08A]">
                    &lt;TitleText /&gt; Props
                  </span>
                  <button type="button" onClick={() => setSelectedLayer(null)} className="text-[10px] text-[#8EA3BA]">Back</button>
                </div>
                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Headline Text</span>
                  <input
                    type="text"
                    value={selectedScene.headline}
                    onChange={(e) => updateSelectedScene({ headline: e.target.value })}
                    className="w-full rounded border border-[#243245] bg-[#101824] px-2.5 py-2 text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Subline Text</span>
                  <input
                    type="text"
                    value={selectedScene.subline}
                    onChange={(e) => updateSelectedScene({ subline: e.target.value })}
                    className="w-full rounded border border-[#243245] bg-[#101824] px-2.5 py-2 text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[#8EA3BA]">
                    <span>Font Scale</span>
                    <span className="font-mono-code text-[#57C4D8]">
                      {(fx.titleText?.scale ?? 1).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={fx.titleText?.scale ?? 1}
                    onChange={(e) =>
                      setFx((p) => ({ ...p, titleText: { ...DEFAULT_TITLE_TEXT_PROPS, ...p.titleText, scale: Number(e.target.value) } }))
                    }
                    className="studio-slider"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[#8EA3BA]">Headline Color</span>
                    <input
                      type="color"
                      value={fx.titleText?.color || '#F3F7FC'}
                      onChange={(e) =>
                        setFx((p) => ({ ...p, titleText: { ...DEFAULT_TITLE_TEXT_PROPS, ...p.titleText, color: e.target.value } }))
                      }
                      className="h-8 w-full cursor-pointer rounded border-0 bg-transparent"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#8EA3BA]">Subline Color</span>
                    <input
                      type="color"
                      value={fx.titleText?.sublineColor || '#9FB6CD'}
                      onChange={(e) =>
                        setFx((p) => ({ ...p, titleText: { ...DEFAULT_TITLE_TEXT_PROPS, ...p.titleText, sublineColor: e.target.value } }))
                      }
                      className="h-8 w-full cursor-pointer rounded border-0 bg-transparent"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFx((p) => ({ ...p, titleText: { ...DEFAULT_TITLE_TEXT_PROPS, ...p.titleText, offsetX: 0, offsetY: 0 } }))
                  }
                  className="w-full rounded border border-[#243245] py-1.5 text-[11px] text-[#9FB3C8] hover:bg-[#192638]"
                >
                  Reset Text Position
                </button>
              </div>
            )}

            {inspectorTab === 'props' && selectedLayer === 'caption' && selectedScene && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[11px] font-semibold text-[#5BC092]">
                    &lt;Captions /&gt; Props
                  </span>
                  <button type="button" onClick={() => setSelectedLayer(null)} className="text-[10px] text-[#8EA3BA]">Back</button>
                </div>
                <label className="flex items-center justify-between rounded border border-[#1E2C3E] bg-[#0F1722] px-3 py-2.5">
                  <span className="font-semibold text-white">Captions ON / OFF</span>
                  <input
                    type="checkbox"
                    checked={showSubtitles}
                    onChange={(e) => setShowSubtitles(e.target.checked)}
                    className="h-4 w-4 accent-[#3AB7C0]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Scene Narration / Subtitle</span>
                  <textarea
                    rows={4}
                    value={selectedScene.narration}
                    onChange={(e) => updateSelectedScene({ narration: e.target.value })}
                    className="w-full rounded border border-[#243245] bg-[#101824] p-2.5 text-white"
                  />
                </label>
              </div>
            )}

            {inspectorTab === 'props' && selectedLayer === 'background' && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[11px] font-semibold text-[#7AA6D8]">
                    &lt;BackgroundTheme /&gt; Props
                  </span>
                  <button type="button" onClick={() => setSelectedLayer(null)} className="text-[10px] text-[#8EA3BA]">Back</button>
                </div>
                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Atmosphere</span>
                  <select
                    value={fx.atmosphere ?? 'auto'}
                    onChange={(e) => setFx((p) => ({ ...p, atmosphere: e.target.value as AtmosphereMode }))}
                    className="w-full rounded border border-[#243245] bg-[#101824] px-2.5 py-2 text-white"
                  >
                    <option value="auto">Auto Backdrop</option>
                    <option value="night-sea">Night Sea + Galleon</option>
                    <option value="midnight-studio">Midnight Studio Grid</option>
                    <option value="particles">Ambient Particles</option>
                    <option value="minimal">Minimal</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Color & Typography Preset</span>
                  <select
                    value={fx.palettePreset ?? 'auto'}
                    onChange={(e) => setFx((p) => ({ ...p, palettePreset: e.target.value as PalettePreset }))}
                    className="w-full rounded border border-[#243245] bg-[#101824] px-2.5 py-2 text-white"
                  >
                    <option value="auto">Auto Contrast Lock</option>
                    <option value="night-sea">Night Sea (Gold + Teal)</option>
                    <option value="crimson-abyss">Crimson Abyss</option>
                    <option value="emerald-radar">Emerald Radar</option>
                    <option value="warm-parchment">Warm Parchment</option>
                  </select>
                </label>
                <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#1E2C3E] bg-[#0F1722] p-2.5">
                  {(
                    [
                      ['skyTop', 'Sky Top'],
                      ['skyMid', 'Sky Mid'],
                      ['skyHorizon', 'Horizon'],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="space-y-1 text-center text-[10px] text-[#9FB3C8]">
                      <input
                        type="color"
                        value={fx.background?.[k] ?? DEFAULT_BG_PROPS[k]}
                        onChange={(e) =>
                          setFx((p) => ({ ...p, background: { ...DEFAULT_BG_PROPS, ...p.background, [k]: e.target.value } }))
                        }
                        className="mx-auto h-7 w-full cursor-pointer rounded border-0 bg-transparent"
                      />
                      <div>{label}</div>
                    </label>
                  ))}
                </div>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[#8EA3BA]">
                    <span>Horizon Height</span>
                    <span className="font-mono-code text-[#57C4D8]">
                      {Math.round((fx.background?.horizonRatio ?? DEFAULT_BG_PROPS.horizonRatio) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.45}
                    max={0.85}
                    step={0.01}
                    value={fx.background?.horizonRatio ?? DEFAULT_BG_PROPS.horizonRatio}
                    onChange={(e) =>
                      setFx((p) => ({ ...p, background: { ...DEFAULT_BG_PROPS, ...p.background, horizonRatio: Number(e.target.value) } }))
                    }
                    className="studio-slider"
                  />
                </label>
              </div>
            )}

            {inspectorTab === 'props' && !selectedLayer && selectedScene && (
              <div className="space-y-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[11px] font-semibold text-[#57C4D8]">
                    Scene {selectedSceneIdx + 1} Props
                  </span>
                  <label className="flex items-center gap-1.5 text-[11px] text-[#9FB3C8]">
                    <input
                      type="checkbox"
                      checked={showSubtitles}
                      onChange={(e) => setShowSubtitles(e.target.checked)}
                    />
                    Captions
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Component Layout</span>
                  <select
                    value={selectedScene.layout}
                    onChange={(e) =>
                      updateSelectedScene({ layout: e.target.value as SceneLayout })
                    }
                    className="w-full rounded-md border border-[#243245] bg-[#101824] px-2.5 py-2 text-xs text-white"
                  >
                    {LAYOUT_OPTIONS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Headline</span>
                  <input
                    type="text"
                    value={selectedScene.headline}
                    onChange={(e) => updateSelectedScene({ headline: e.target.value })}
                    className="w-full rounded-md border border-[#243245] bg-[#101824] px-2.5 py-2 text-xs text-white"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Subline</span>
                  <input
                    type="text"
                    value={selectedScene.subline}
                    onChange={(e) => updateSelectedScene({ subline: e.target.value })}
                    className="w-full rounded-md border border-[#243245] bg-[#101824] px-2.5 py-2 text-xs text-white"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Kicker</span>
                  <input
                    type="text"
                    value={selectedScene.kicker}
                    onChange={(e) => updateSelectedScene({ kicker: e.target.value })}
                    className="w-full rounded-md border border-[#243245] bg-[#101824] px-2.5 py-1.5 font-mono-code text-xs text-white"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[#8EA3BA]">Duration (s)</span>
                    <input
                      type="number"
                      min={3}
                      max={20}
                      value={selectedScene.durationSec}
                      onChange={(e) =>
                        updateSelectedScene({
                          durationSec: Math.max(3, Math.min(20, Number(e.target.value) || 8)),
                        })
                      }
                      className="w-full rounded-md border border-[#243245] bg-[#101824] px-2.5 py-1.5 font-mono-code text-xs text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#8EA3BA]">Camera</span>
                    <select
                      value={selectedScene.cameraMove}
                      onChange={(e) =>
                        updateSelectedScene({
                          cameraMove: e.target.value as StoryboardScene['cameraMove'],
                        })
                      }
                      className="w-full rounded-md border border-[#243245] bg-[#101824] px-2 py-1.5 text-xs text-white"
                    >
                      {CAMERA_OPTIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Transition</span>
                  <select
                    value={selectedScene.transition}
                    onChange={(e) =>
                      updateSelectedScene({
                        transition: e.target.value as StoryboardScene['transition'],
                      })
                    }
                    className="w-full rounded-md border border-[#243245] bg-[#101824] px-2.5 py-1.5 text-xs text-white"
                  >
                    {TRANSITION_OPTIONS.map((tr) => (
                      <option key={tr} value={tr}>
                        {tr}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Apply to All Scenes actions (eliminates repetitive edits!) */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={applyTimingAndMotionToAll}
                    className="rounded-md border border-[#3AB7C0]/40 bg-[#3AB7C0]/12 px-2 py-2 text-[11px] font-semibold text-[#57C4D8] hover:bg-[#3AB7C0]/20"
                  >
                    Apply Timing to All
                  </button>
                  <button
                    type="button"
                    onClick={applyLayoutToAll}
                    className="rounded-md border border-[#E9AD52]/40 bg-[#E9AD52]/12 px-2 py-2 text-[11px] font-semibold text-[#E9AD52] hover:bg-[#E9AD52]/20"
                  >
                    Apply Layout to All
                  </button>
                </div>

                {aiMsg && (
                  <p className="rounded bg-[#132920] px-2.5 py-1.5 text-[11px] text-[#5BC092]">
                    {aiMsg}
                  </p>
                )}

                {/* Bullets editor for key-points layout */}
                {selectedScene.layout === 'key-points' && (
                  <div className="space-y-1.5 rounded-lg border border-[#1E2C3E] bg-[#0F1722] p-2.5">
                    <span className="font-mono-code text-[10px] uppercase text-[#5BC092]">
                      Visual Feature Cards
                    </span>
                    {(selectedScene.bullets || ['Point 1', 'Point 2', 'Point 3']).map((b, bi) => (
                      <input
                        key={bi}
                        value={b}
                        onChange={(e) => {
                          const next = [...(selectedScene.bullets || ['Point 1', 'Point 2', 'Point 3'])];
                          next[bi] = e.target.value;
                          updateSelectedScene({ bullets: next });
                        }}
                        className="w-full rounded border border-[#243245] bg-[#090F17] px-2 py-1 text-[11px] text-white"
                      />
                    ))}
                  </div>
                )}

                {/* Comparison editor */}
                {selectedScene.layout === 'comparison' && (
                  <div className="space-y-2 rounded-lg border border-[#1E2C3E] bg-[#0F1722] p-2.5">
                    <span className="font-mono-code text-[10px] uppercase text-[#E07A5F]">
                      Versus Comparison Sides
                    </span>
                    <input
                      value={selectedScene.comparisonLeft?.label || 'Side A'}
                      onChange={(e) =>
                        updateSelectedScene({
                          comparisonLeft: {
                            label: e.target.value,
                            points: selectedScene.comparisonLeft?.points || ['Fast', 'Agile'],
                          },
                        })
                      }
                      className="w-full rounded border border-[#243245] bg-[#090F17] px-2 py-1 text-[11px] text-[#57C4D8]"
                    />
                    <input
                      value={selectedScene.comparisonRight?.label || 'Side B'}
                      onChange={(e) =>
                        updateSelectedScene({
                          comparisonRight: {
                            label: e.target.value,
                            points: selectedScene.comparisonRight?.points || ['Heavy', 'Strong'],
                          },
                        })
                      }
                      className="w-full rounded border border-[#243245] bg-[#090F17] px-2 py-1 text-[11px] text-[#E9AD52]"
                    />
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-[#8EA3BA]">Narration / Caption</span>
                  <textarea
                    rows={3}
                    value={selectedScene.narration}
                    onChange={(e) => updateSelectedScene({ narration: e.target.value })}
                    className="w-full rounded-md border border-[#243245] bg-[#101824] px-2.5 py-2 text-xs text-white"
                  />
                </label>

                {/* Diagram Nodes inline editor */}
                {selectedScene.layout === 'diagram-flow' && (
                  <div className="space-y-2 rounded-lg border border-[#1E2C3E] bg-[#0F1722] p-2.5">
                    <span className="font-mono-code text-[10px] uppercase text-[#57C4D8]">
                      Diagram Nodes
                    </span>
                    {(selectedScene.diagramNodes || []).map((node, ni) => (
                      <div key={node.id} className="grid grid-cols-2 gap-1.5">
                        <input
                          value={node.label}
                          onChange={(e) => {
                            const next = [...(selectedScene.diagramNodes || [])];
                            next[ni] = { ...node, label: e.target.value };
                            updateSelectedScene({ diagramNodes: next });
                          }}
                          className="rounded border border-[#243245] bg-[#090F17] px-2 py-1 text-[11px] text-white"
                        />
                        <input
                          value={node.sublabel || ''}
                          placeholder="Sublabel"
                          onChange={(e) => {
                            const next = [...(selectedScene.diagramNodes || [])];
                            next[ni] = { ...node, sublabel: e.target.value };
                            updateSelectedScene({ diagramNodes: next });
                          }}
                          className="rounded border border-[#243245] bg-[#090F17] px-2 py-1 text-[11px] text-[#9FB3C8]"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Palette quick swatches */}
                <div className="space-y-2 rounded-lg border border-[#1E2C3E] bg-[#0F1722] p-2.5">
                  <span className="font-mono-code text-[10px] uppercase text-[#E9AD52]">
                    Theme Colors
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(['background', 'accent', 'accentAlt'] as const).map((key) => (
                      <label key={key} className="flex items-center gap-1.5 text-[10px] text-[#9FB3C8]">
                        <input
                          type="color"
                          value={storyboard.palette[key]}
                          onChange={(e) =>
                            commitStoryboard((prev) => ({
                              ...prev,
                              palette: { ...prev.palette, [key]: e.target.value },
                            }))
                          }
                          className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                        />
                        <span>{key}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {inspectorTab === 'code' && artComponents?.[artIndex] && (
              <div className="flex h-full flex-col space-y-2">
                <div className="font-mono-code text-[11px] text-[#57C4D8]">{artComponents[artIndex].name}.js · written by AI for this scene</div>
                <textarea
                  value={artDraft ?? artComponents[artIndex].code}
                  onChange={(e) => setArtDraft(e.target.value)}
                  spellCheck={false}
                  aria-label="Component code"
                  className="min-h-[360px] flex-1 rounded-lg border border-[#1E2C3E] bg-[#070B11] p-2.5 font-mono-code text-[11px] leading-5 text-[#E5EDF6] outline-none"
                />
                <button type="button" disabled={artDraft === null} onClick={applyArtCode} className="rounded-lg bg-[#3AB7C0] px-3 py-1.5 text-xs font-semibold text-[#051B1E] disabled:opacity-40">
                  Apply code
                </button>
                {codeError && <p className="rounded bg-[#2A1517] px-2.5 py-1.5 text-[11px] text-[#F29B96]">{codeError}</p>}
              </div>
            )}

            {inspectorTab === 'code' && !artComponents?.[artIndex] && (
              <div className="flex h-full flex-col space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setCodeView('ship')}
                      className={`rounded px-2 py-1 font-mono-code text-[11px] ${
                        codeView === 'ship'
                          ? 'bg-[#2A2416] text-[#E9AD52]'
                          : 'text-[#8EA3BA]'
                      }`}
                    >
                      PirateShip.tsx
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeView('overlay')}
                      className={`rounded px-2 py-1 font-mono-code text-[11px] ${
                        codeView === 'overlay'
                          ? 'bg-[#1D2B3E] text-[#57C4D8]'
                          : 'text-[#8EA3BA]'
                      }`}
                    >
                      Overlay.tsx
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeView('remotion')}
                      className={`rounded px-2 py-1 font-mono-code text-[11px] ${
                        codeView === 'remotion'
                          ? 'bg-[#1D2B3E] text-[#57C4D8]'
                          : 'text-[#8EA3BA]'
                      }`}
                    >
                      Remotion.tsx
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const txt =
                        codeView === 'ship'
                          ? shipCode
                          : codeView === 'overlay'
                            ? overlayCode
                            : remotionCode;
                      await navigator.clipboard.writeText(txt);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#9FB3C8] hover:bg-[#192638]"
                  >
                    {copied ? <Check className="h-3 w-3 text-[#5BC092]" /> : <Copy className="h-3 w-3" />}
                    Copy
                  </button>
                </div>

                {codeView === 'ship' && (
                  <label className="flex items-center justify-between rounded border border-[#E9AD52]/30 bg-[#1B1710] px-2.5 py-1.5 text-[11px] text-[#E9AD52]">
                    <span>Render custom PirateShip.tsx override live</span>
                    <input
                      type="checkbox"
                      checked={useCustomShipCode}
                      onChange={(e) => setUseCustomShipCode(e.target.checked)}
                    />
                  </label>
                )}

                <textarea
                  value={
                    codeView === 'ship'
                      ? shipCode
                      : codeView === 'overlay'
                        ? overlayCode
                        : remotionCode
                  }
                  readOnly={codeView === 'remotion'}
                  spellCheck={false}
                  onChange={(e) => {
                    if (codeView === 'ship') {
                      setShipCode(e.target.value);
                      if (!useCustomShipCode) setUseCustomShipCode(true);
                    } else if (codeView === 'overlay') {
                      setOverlayCode(e.target.value);
                    }
                  }}
                  className="min-h-[360px] flex-1 rounded-lg border border-[#1E2C3E] bg-[#070B11] p-2.5 font-mono-code text-[11px] leading-5 text-[#E5EDF6] outline-none"
                />
                {codeError && (
                  <p className="rounded bg-[#2A1517] px-2.5 py-1.5 text-[11px] text-[#F29B96]">
                    {codeError}
                  </p>
                )}
              </div>
            )}

            {inspectorTab === 'ai' && (
              <form onSubmit={handleAiEdit} className="space-y-3 text-xs">
                <label className="flex items-center gap-2 text-[#9FB3C8]">
                  <input type="checkbox" checked={editAll} onChange={(e) => setEditAll(e.target.checked)} />
                  Apply to all scenes
                </label>
                {designing && <p className="text-[#E9AD52]">{designing}</p>}
                <p className="text-[#9FB3C8]">
                  Describe what you want. The AI rewrites the drawing components, following this video's SKILL.md guides.
                </p>
                <textarea
                  rows={4}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Examples: Make Scene 1 more dramatic, add rising golden spark particles inside drawOverlay, or switch comparison colors to cyan vs crimson."
                  className="w-full rounded-lg border border-[#243245] bg-[#101824] p-2.5 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={aiBusy || !aiPrompt.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#E9AD52] py-2.5 font-semibold text-[#11151B] disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {aiBusy ? 'Updating composition...' : 'Apply AI Edit'}
                </button>
                {aiMsg && (
                  <p className="rounded bg-[#132920] px-2.5 py-2 text-[#5BC092]">{aiMsg}</p>
                )}
                {codeError && (
                  <p className="rounded bg-[#2A1517] px-2.5 py-2 text-[#F29B96]">{codeError}</p>
                )}
              </form>
            )}
            </fieldset>
          </div>
          </div>
        </aside>
      </div>

      {/* BOTTOM PANE: Remotion-Style Multi-Track Sequence Timeline */}
      <footer className="shrink-0 border-t border-[#1D2736] bg-[#0B1018] px-4 py-2">
        <div className="mb-1.5 flex items-center justify-between font-mono-code text-[10px] text-[#7890A8]">
          <span>SEQUENCE TIMELINE ({totalDuration}s · {totalFrames} FRAMES @ {fps} FPS)</span>
          <span>Click or drag ruler to scrub · Click any clip to inspect</span>
        </div>

        <div className="relative flex gap-3">
          {/* Track labels */}
          <div className="hidden w-28 shrink-0 space-y-1.5 pt-5 font-mono-code text-[10px] text-[#7C93AA] sm:block">
            <div className="flex h-8 items-center">Sequences</div>
            <div className="flex h-6 items-center">Audio (TTS)</div>
          </div>

          {/* Scrubbable tracks */}
          <div
            ref={timelineRef}
            onMouseDown={(e) => handleTimelineScrub(e.clientX)}
            className="relative flex-1 cursor-ew-resize select-none"
          >
            {/* Frame ruler */}
            <div className="mb-1 flex h-4 items-end justify-between border-b border-[#1E2B3C] font-mono-code text-[9.5px] text-[#647A92]">
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
                <span key={frac}>{formatTimecode(totalDuration * frac)}</span>
              ))}
            </div>

            {/* Track 1: Scene Sequence Clips */}
            <div className="relative mb-1.5 flex h-8 w-full gap-[2px]">
              {timings.map((t, idx) => {
                const widthPct = (t.durationSec / Math.max(1, totalDuration)) * 100;
                const color = LAYOUT_COLORS[t.scene.layout] || '#57C4D8';
                const selected = idx === selectedSceneIdx;
                return (
                  <button
                    key={t.scene.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      handleSelectClip(idx);
                    }}
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: `${color}28`,
                      borderColor: selected ? color : `${color}66`,
                    }}
                    className={`flex h-full min-w-[36px] items-center overflow-hidden rounded border px-2 text-left transition-all ${
                      selected ? 'ring-1 ring-white/50' : ''
                    }`}
                  >
                    {showQa && qaResults[idx]?.status !== 'pass' && (
                      <span
                        title={qaResults[idx]?.issues.map((x) => x.message).join(' ')}
                        className="mr-1 h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: qaResults[idx]?.status === 'fail' ? '#F29B96' : '#E9AD52' }}
                      />
                    )}
                    <span className="truncate font-mono-code text-[10px] font-semibold text-white">
                      {idx + 1}. {t.scene.title} ({t.durationSec}s)
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Track 3: Audio Track */}
            <div className="flex h-6 w-full items-center rounded border border-[#243245] bg-[#0F1B24] px-2 font-mono-code text-[10px]">
              {activeJob.narrationAudioUrl ? (
                <Waveform url={activeJob.narrationAudioUrl} />
              ) : (
                <span className="text-[#647A92]">No TTS audio attached</span>
              )}
            </div>

            {/* Playhead Needle */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-10 w-[2px] bg-[#E9AD52]"
              style={{ left: `${Math.min(100, (activeTime / Math.max(1, totalDuration)) * 100)}%` }}
            >
              <div className="absolute -top-1 -left-[5px] h-2.5 w-3 rounded-xs bg-[#E9AD52]" />
            </div>
          </div>
        </div>
      </footer>
      {showQa && (
        <QaPanel storyboard={storyboard} onChange={commitStoryboard} onSelect={handleSelectClip} onClose={() => setShowQa(false)} />
      )}
      {showSheet && <ContactSheet storyboard={withStudioLayers(storyboard)} onClose={() => setShowSheet(false)} />}
      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setContextMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu(null);
          }}
        >
          <div
            style={{
              left: Math.min(contextMenu.x, typeof window !== 'undefined' ? window.innerWidth - 230 : contextMenu.x),
              top: Math.min(contextMenu.y, typeof window !== 'undefined' ? window.innerHeight - 290 : contextMenu.y),
            }}
            onClick={(e) => e.stopPropagation()}
            className="fixed w-56 rounded-xl border border-[#2B3B50] bg-[#0D141F] p-1.5 text-xs text-[#E5EDF6] shadow-2xl"
          >
            <div className="mb-1 border-b border-[#1D2939] px-2.5 py-1 font-mono-code text-[10px] font-semibold uppercase text-[#E9AD52]">
              &lt;{contextMenu.layer} /&gt;
            </div>

            <button
              type="button"
              onClick={() => {
                handleSelectLayer(contextMenu.layer);
                setInspectorTab('props');
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-[#192638]"
            >
              <span>Edit Props</span>
            </button>

            <button
              type="button"
              onClick={() => {
                toggleLayerLock(contextMenu.layer);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-[#192638]"
            >
              <span>{lockedLayers[contextMenu.layer] ? 'Unlock Style' : 'Lock Style'}</span>
            </button>

            {contextMenu.layer === 'ship' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setFx((p) => ({
                      ...p,
                      ship: {
                        ...DEFAULT_SHIP_PROPS,
                        ...p.ship,
                        direction: p.ship?.direction === 'left' ? 'right' : 'left',
                      },
                    }));
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-[#192638]"
                >
                  <span>Flip Ship Direction</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCodeView('ship');
                    setInspectorTab('code');
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[#E9AD52] hover:bg-[#192638]"
                >
                  <span>Edit PirateShip.tsx Code</span>
                </button>
              </>
            )}

            {contextMenu.layer === 'moon' && (
              <button
                type="button"
                onClick={() => {
                  const phases: Array<'full' | 'crescent' | 'blood'> = ['full', 'crescent', 'blood'];
                  const cur = fx.moon?.phase ?? 'full';
                  const next = phases[(phases.indexOf(cur) + 1) % phases.length];
                  setFx((p) => ({ ...p, moon: { ...DEFAULT_MOON_PROPS, ...p.moon, phase: next } }));
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-[#192638]"
              >
                <span>Cycle Moon Phase</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowSubtitles((s) => !s);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-[#192638]"
            >
              <span>Captions: {showSubtitles ? 'Turn Off' : 'Turn On'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                applyTimingAndMotionToAll();
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[#57C4D8] hover:bg-[#192638]"
            >
              <span>Apply Timing to All Scenes</span>
            </button>

            <div className="my-1 border-t border-[#1D2939]" />

            <button
              type="button"
              onClick={() => {
                setPlaying((p) => !p);
                setContextMenu(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left hover:bg-[#192638]"
            >
              <span>{playing ? 'Pause Video' : 'Play Video'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
