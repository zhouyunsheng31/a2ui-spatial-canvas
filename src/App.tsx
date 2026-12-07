import React, { useEffect, useRef, useState, useCallback } from 'react';
import { MessageProcessor, SurfaceModel } from '@a2ui/web_core';
import { A2uiSurface, MarkdownComponentContext } from '@a2ui/react';
import {
  Terminal,
  ZoomIn,
  ZoomOut,
  Maximize2,
  LayoutGrid,
  RotateCcw,
  Sparkles,
  X,
  Crosshair,
  Share2,
  Copy,
  Check,
  Cpu,
} from 'lucide-react';
import { spatialCatalog, A2uiMarkdownView, SPATIAL_CATALOG_ID } from './catalog';
import { ensureWebMCP } from './webmcp';
import {
  SurfaceBlueprint,
  buildWelcomeBlueprint,
  buildCloudArchScenario,
  buildTripScenario,
  buildAiOsScenario,
  buildCustomPromptBlueprint,
  buildActionDerivedBlueprint,
} from './scenarios';

const API_BASE = 'https://a2ui-canvas-api.zhouyunsheng31.workers.dev';

const AUTOSAVE_DELAY_MS = 2000;
const DRAFT_KEY = 'lumina:canvas:draft:v1';
const OWNER_KEY = 'lumina:canvas:owner:v1';

function getOwnerToken(): string {
  try {
    let token = localStorage.getItem(OWNER_KEY);
    if (!token) {
      token = crypto.randomUUID();
      localStorage.setItem(OWNER_KEY, token);
    }
    return token;
  } catch {
    return 'anonymous';
  }
}

function readDraft(): any | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeDraft(payload: any) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
  } catch {
    // 配额不足时静默降级，不打断编辑
  }
}

function syncSnapshotUrl(id: string) {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('share') === id) return;
    url.searchParams.set('share', id);
    window.history.replaceState(null, '', url.toString());
  } catch {
    // ignore
  }
}

type CameraMode = 'IDLE' | 'PRE_FOCUS' | 'STREAM_FOLLOW' | 'PANORAMIC' | 'USER_OVERRIDE';

interface SurfaceMeta {
  id: string;
  title: string;
  badge: string;
  x: number;
  y: number;
  width: number;
  height: number;
  streaming: boolean;
  blueprint: SurfaceBlueprint;
}

interface EdgeItem {
  id: string;
  from: string;
  to: string;
  label: string;
}

interface WireLogEntry {
  id: number;
  direction: 'DOWNSTREAM' | 'UPSTREAM';
  tag: string;
  time: string;
  payload: any;
}

interface BeaconState {
  x: number;
  y: number;
}

const SAMPLE_MCP_ARGS: Record<string, any> = {
  get_canvas_state: {},
  find_free_canvas_spot: { preferredDir: 'right' },
  spawn_a2ui_surface: { title: 'WebMCP 工具直调面板', topic: '边缘缓存命中率与延迟调优' },
  focus_camera_on_surfaces: { target: 'all' },
  connect_surfaces: { label: 'WebMCP 语义关联' },
  arrange_canvas_layout: { mode: 'grid', columns: 2 },
};

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  gap: number
) {
  return !(
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function App() {
  const [surfaceModels, setSurfaceModels] = useState<SurfaceModel<any>[]>([]);
  const [surfaceMetaMap, setSurfaceMetaMap] = useState<Record<string, SurfaceMeta>>({});
  const surfaceMetaRef = useRef<Record<string, SurfaceMeta>>({});

  const [edges, setEdges] = useState<EdgeItem[]>([]);
  const edgesRef = useRef<EdgeItem[]>([]);

  const [beacon, setBeacon] = useState<BeaconState | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(() => window.innerWidth >= 1280);
  const [activeTab, setActiveTab] = useState<'a2ui' | 'webmcp' | 'camera' | 'llm'>('a2ui');
  const [promptInput, setPromptInput] = useState('');
  const [generating, setGenerating] = useState(false);

  const [camMode, setCamMode] = useState<CameraMode>('IDLE');
  const [camLabel, setCamLabel] = useState('待命巡航 (Idle)');
  const [autoCam, setAutoCam] = useState(true);
  const [stiffness, setStiffness] = useState(120);
  const [safeMargin, setSafeMargin] = useState(84);
  const [streamDelayMs, setStreamDelayMs] = useState(170);
  const [panoramicOnEnd, setPanoramicOnEnd] = useState(true);
  const [zoomPct, setZoomPct] = useState(96);
  const [hudCoords, setHudCoords] = useState('x: 0, y: 0, z: 0.96');

  const [wireLogs, setWireLogs] = useState<WireLogEntry[]>([]);
  const logSeqRef = useRef(0);

  const [mcpNative, setMcpNative] = useState(false);
  const [mcpTools, setMcpTools] = useState<Array<{ name: string; description: string }>>([]);
  const [selectedTool, setSelectedTool] = useState('get_canvas_state');
  const [toolArgsText, setToolArgsText] = useState('{}');
  const [toolOutputText, setToolOutputText] = useState('// 点击上方按钮实测调用结果');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Worker + D1 + LLM Config state
  const [workerOnline, setWorkerOnline] = useState<boolean | null>(null);
  const [serverLlmReady, setServerLlmReady] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [shareUrlModal, setShareUrlModal] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  // 持久化：当前快照 id 与自动保存就绪标记
  const [snapshotId, setSnapshotId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('share'));
  const snapshotIdRef = useRef<string | null>(snapshotId);
  const autosaveReadyRef = useRef(false);
  const userInteractedRef = useRef(false);

  const [llmProvider, setLlmProvider] = useState<'gemini' | 'openai'>('gemini');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmBaseUrl, setLlmBaseUrl] = useState('https://api.openai.com/v1');
  const [llmModel, setLlmModel] = useState('gemini-2.5-flash');

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const minimapScaleRef = useRef({ minX: -600, minY: -400, scale: 0.1 });

  const cameraRef = useRef({
    x: window.innerWidth / 2,
    y: window.innerHeight / 2 - 20,
    zoom: 0.96,
    vx: 0,
    vy: 0,
    vz: 0,
    targetX: window.innerWidth / 2,
    targetY: window.innerHeight / 2 - 20,
    targetZoom: 0.96,
    animating: false,
    mode: 'IDLE' as CameraMode,
    autoEnabled: true,
    stiffness: 120,
    safeMargin: 84,
    streamDelayMs: 170,
    panoramicOnFinish: true,
    activeFocusSurfaceId: null as string | null,
    activeStreamingCount: 0,
  });

  useEffect(() => {
    cameraRef.current.autoEnabled = autoCam;
  }, [autoCam]);
  useEffect(() => {
    cameraRef.current.stiffness = stiffness;
  }, [stiffness]);
  useEffect(() => {
    cameraRef.current.safeMargin = safeMargin;
  }, [safeMargin]);
  useEffect(() => {
    cameraRef.current.streamDelayMs = streamDelayMs;
  }, [streamDelayMs]);
  useEffect(() => {
    cameraRef.current.panoramicOnFinish = panoramicOnEnd;
  }, [panoramicOnEnd]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const pushLog = useCallback((direction: 'DOWNSTREAM' | 'UPSTREAM', payload: any) => {
    logSeqRef.current += 1;
    const tag = Object.keys(payload).find((k) => k !== 'version') || 'msg';
    setWireLogs((prev) => [
      {
        id: logSeqRef.current,
        direction,
        tag,
        time: new Date().toLocaleTimeString(),
        payload,
      },
      ...prev.slice(0, 44),
    ]);
  }, []);

  const updateCameraBadge = useCallback((mode: CameraMode, customText?: string) => {
    cameraRef.current.mode = mode;
    setCamMode(mode);
    const defaults: Record<CameraMode, string> = {
      IDLE: '待命巡航 (Idle)',
      PRE_FOCUS: '预落位推镜 (Pre-Focus)',
      STREAM_FOLLOW: '防抖生长跟随 (Safe-Margin)',
      PANORAMIC: '联合包围盒收镜 (Panoramic)',
      USER_OVERRIDE: '手动自由浏览 (User Override)',
    };
    setCamLabel(customText || defaults[mode]);
  }, []);

  const drawMinimap = useCallback(() => {
    const cvs = minimapRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    const cw = cvs.width;
    const ch = cvs.height;
    ctx.clearRect(0, 0, cw, ch);

    const cam = cameraRef.current;
    let minX = -450,
      minY = -320,
      maxX = 650,
      maxY = 420;
    Object.values(surfaceMetaRef.current).forEach((s) => {
      minX = Math.min(minX, s.x - 120);
      minY = Math.min(minY, s.y - 120);
      maxX = Math.max(maxX, s.x + s.width + 120);
      maxY = Math.max(maxY, s.y + s.height + 120);
    });

    const vwWorld = window.innerWidth / cam.zoom;
    const vhWorld = window.innerHeight / cam.zoom;
    const vxWorld = -cam.x / cam.zoom;
    const vyWorld = -cam.y / cam.zoom;

    minX = Math.min(minX, vxWorld - 60);
    minY = Math.min(minY, vyWorld - 60);
    maxX = Math.max(maxX, vxWorld + vwWorld + 60);
    maxY = Math.max(maxY, vyWorld + vhWorld + 60);

    const spanW = Math.max(900, maxX - minX);
    const spanH = Math.max(540, maxY - minY);
    const scale = Math.min((cw - 12) / spanW, (ch - 12) / spanH);
    minimapScaleRef.current = { minX, minY, scale };

    Object.values(surfaceMetaRef.current).forEach((s) => {
      const sx = 6 + (s.x - minX) * scale;
      const sy = 6 + (s.y - minY) * scale;
      const sw = Math.max(7, s.width * scale);
      const sh = Math.max(6, s.height * scale);
      ctx.fillStyle = s.id === cam.activeFocusSurfaceId ? 'rgba(56, 189, 248, 0.78)' : 'rgba(148, 163, 184, 0.48)';
      ctx.fillRect(sx, sy, sw, sh);
    });

    const rx = 6 + (vxWorld - minX) * scale;
    const ry = 6 + (vyWorld - minY) * scale;
    const rw = Math.max(10, vwWorld * scale);
    const rh = Math.max(8, vhWorld * scale);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, ry, rw, rh);
  }, []);

  const applyViewportTransform = useCallback(() => {
    const cam = cameraRef.current;
    if (worldRef.current) {
      worldRef.current.style.transform = `translate3d(${cam.x.toFixed(2)}px, ${cam.y.toFixed(2)}px, 0) scale(${cam.zoom.toFixed(4)})`;
    }
    if (viewportRef.current) {
      const grid = Math.max(14, 28 * cam.zoom);
      viewportRef.current.style.backgroundSize = `${grid.toFixed(1)}px ${grid.toFixed(1)}px`;
      viewportRef.current.style.backgroundPosition = `${cam.x.toFixed(1)}px ${cam.y.toFixed(1)}px`;
    }
    setZoomPct(Math.round(cam.zoom * 100));
    const cx = Math.round((window.innerWidth / 2 - cam.x) / cam.zoom);
    const cy = Math.round((window.innerHeight / 2 - cam.y) / cam.zoom);
    setHudCoords(`x: ${cx}, y: ${cy}, z: ${cam.zoom.toFixed(2)}`);
    drawMinimap();
  }, [drawMinimap]);

  const flyCameraToWorldBox = useCallback(
    (box: { x: number; y: number; width: number; height: number }, mode: CameraMode, customLabel?: string) => {
      const cam = cameraRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const usableW = drawerOpen && vw >= 768 ? vw - 404 : vw;
      const padX = Math.max(cam.safeMargin, 72);
      const padTop = 94;
      const padBottom = 138;

      const availW = Math.max(260, usableW - padX * 2);
      const availH = Math.max(220, vh - padTop - padBottom);
      const fitZoom = Math.min(availW / Math.max(box.width, 320), availH / Math.max(box.height, 220));
      const clampedZoom = Math.max(0.36, Math.min(1.04, fitZoom));

      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const screenCenterX = usableW / 2;
      const screenCenterY = padTop + availH / 2;

      cam.targetZoom = clampedZoom;
      cam.targetX = screenCenterX - cx * clampedZoom;
      cam.targetY = screenCenterY - cy * clampedZoom;
      cam.animating = true;
      updateCameraBadge(mode, customLabel);
    },
    [drawerOpen, updateCameraBadge]
  );

  const ensureSurfaceInsideSafeMargin = useCallback(
    (meta: SurfaceMeta) => {
      const cam = cameraRef.current;
      if (!cam.autoEnabled || cam.mode === 'USER_OVERRIDE') return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rightLimit = (drawerOpen && vw >= 768 ? vw - 408 : vw) - cam.safeMargin;
      const bottomLimit = vh - Math.max(cam.safeMargin, 132);
      const topLimit = 84;
      const leftLimit = 68;

      const activeZoom = cam.animating ? cam.targetZoom : cam.zoom;
      const baseX = cam.animating ? cam.targetX : cam.x;
      const baseY = cam.animating ? cam.targetY : cam.y;

      const screenLeft = meta.x * activeZoom + baseX;
      const screenRight = (meta.x + meta.width) * activeZoom + baseX;
      const screenTop = meta.y * activeZoom + baseY;
      const screenBottom = (meta.y + meta.height) * activeZoom + baseY;

      if (meta.height * activeZoom > bottomLimit - topLimit) {
        flyCameraToWorldBox(meta, 'STREAM_FOLLOW', '防抖缩出适配高度 (Safe-Fit)');
        return;
      }

      let dx = 0;
      let dy = 0;
      if (screenBottom > bottomLimit) dy = bottomLimit - screenBottom - 18;
      else if (screenTop < topLimit) dy = topLimit - screenTop + 16;
      if (screenRight > rightLimit) dx = rightLimit - screenRight - 18;
      else if (screenLeft < leftLimit) dx = leftLimit - screenLeft + 16;

      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        cam.targetX = baseX + dx;
        cam.targetY = baseY + dy;
        cam.targetZoom = activeZoom;
        cam.animating = true;
        updateCameraBadge('STREAM_FOLLOW');
      }
    },
    [drawerOpen, flyCameraToWorldBox, updateCameraBadge]
  );

  const findFreeCanvasSpot = useCallback(
    (anchorSurfaceId?: string | null, preferredDir: 'right' | 'below' = 'right', estW = 392, estH = 380) => {
      const existing = Object.values(surfaceMetaRef.current);
      if (existing.length === 0) return { x: -196, y: -180 };

      const anchor = (anchorSurfaceId && surfaceMetaRef.current[anchorSurfaceId]) || existing[existing.length - 1];
      const candidates: Array<{ x: number; y: number }> = [];
      if (preferredDir === 'below') {
        candidates.push({ x: anchor.x, y: anchor.y + anchor.height + 68 });
        candidates.push({ x: anchor.x + estW + 76, y: anchor.y });
      } else {
        candidates.push({ x: anchor.x + anchor.width + 76, y: anchor.y });
        candidates.push({ x: anchor.x, y: anchor.y + anchor.height + 68 });
      }
      for (let ring = 1; ring <= 8; ring++) {
        for (let dx = -ring; dx <= ring; dx++) {
          for (let dy = -ring; dy <= ring; dy++) {
            if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
            candidates.push({ x: anchor.x + dx * (estW + 76), y: anchor.y + dy * (estH + 72) });
          }
        }
      }
      for (const c of candidates) {
        const box = { x: c.x, y: c.y, width: estW, height: estH };
        if (!existing.some((s) => boxesOverlap(box, s, 54))) {
          return { x: Math.round(c.x), y: Math.round(c.y) };
        }
      }
      return { x: Math.round(anchor.x + estW + 84), y: Math.round(anchor.y) };
    },
    []
  );

  const fitSurfaceCluster = useCallback(
    (ids?: string[], label?: string) => {
      const all = Object.values(surfaceMetaRef.current);
      const list = ids?.length ? all.filter((s) => ids.includes(s.id)) : all;
      if (!list.length) return;
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      list.forEach((s) => {
        minX = Math.min(minX, s.x);
        minY = Math.min(minY, s.y);
        maxX = Math.max(maxX, s.x + s.width);
        maxY = Math.max(maxY, s.y + s.height);
      });
      flyCameraToWorldBox({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, 'PANORAMIC', label || '联合包围盒全景收镜');
    },
    [flyCameraToWorldBox]
  );

  const streamSurfaceRef = useRef<
    (
      bp: SurfaceBlueprint,
      opts?: { coords?: { x: number; y: number }; parentId?: string; dir?: 'right' | 'below'; edgeLabel?: string; instant?: boolean }
    ) => Promise<string>
  >(async () => '');

  const [processor] = useState(() => {
    return new MessageProcessor([spatialCatalog] as any, async (actionEvent: any) => {
      pushLog('UPSTREAM', { version: '1.0', action: actionEvent });
      const name = actionEvent?.name || 'user_action';
      const parentId = actionEvent?.surfaceId;
      const ctx = actionEvent?.context || {};
      showToast(`捕获官方 A2UI Action：${name}`);
      const childBp = buildActionDerivedBlueprint(name, ctx);
      await streamSurfaceRef.current(childBp, {
        parentId,
        dir: 'right',
        edgeLabel: name,
      });
    });
  });

  useEffect(() => {
    const sync = () => setSurfaceModels(Array.from(processor.model.surfacesMap.values()));
    const sub1 = processor.onSurfaceCreated(sync);
    const sub2 = processor.onSurfaceDeleted(sync);
    return () => {
      sub1.unsubscribe();
      sub2.unsubscribe();
    };
  }, [processor]);

  const streamSurface = useCallback(
    async (
      bp: SurfaceBlueprint,
      opts?: { coords?: { x: number; y: number }; parentId?: string; dir?: 'right' | 'below'; edgeLabel?: string; instant?: boolean }
    ) => {
      const cam = cameraRef.current;
      const isInstant = Boolean(opts?.instant);
      if (!isInstant) cam.activeStreamingCount += 1;
      const spot = opts?.coords || findFreeCanvasSpot(opts?.parentId, opts?.dir || 'right', 392, 380);

      if (!isInstant) {
        setBeacon(spot);
        cam.activeFocusSurfaceId = bp.surfaceId;
        if (cam.autoEnabled && cam.mode !== 'USER_OVERRIDE') {
          flyCameraToWorldBox({ x: spot.x, y: spot.y, width: 392, height: 300 }, 'PRE_FOCUS', `预落位推镜 · ${bp.title}`);
        }
        await sleep(Math.max(160, cam.streamDelayMs));
        setBeacon(null);
      }

      const meta: SurfaceMeta = {
        id: bp.surfaceId,
        title: bp.title,
        badge: bp.badge,
        x: spot.x,
        y: spot.y,
        width: 392,
        height: 180,
        streaming: !isInstant,
        blueprint: bp,
      };
      surfaceMetaRef.current = { ...surfaceMetaRef.current, [bp.surfaceId]: meta };
      setSurfaceMetaMap({ ...surfaceMetaRef.current });

      if (opts?.parentId) {
        const edge: EdgeItem = {
          id: `${opts.parentId}->${bp.surfaceId}`,
          from: opts.parentId,
          to: bp.surfaceId,
          label: opts.edgeLabel || '联动派生',
        };
        edgesRef.current = [...edgesRef.current, edge];
        setEdges(edgesRef.current);
      }

      const createMsg = {
        version: '1.0' as const,
        createSurface: {
          surfaceId: bp.surfaceId,
          catalogId: bp.catalogId || SPATIAL_CATALOG_ID,
        },
      };
      const dataMsg = {
        version: '1.0' as const,
        updateDataModel: {
          surfaceId: bp.surfaceId,
          path: '/',
          value: JSON.parse(JSON.stringify(bp.dataModel || {})),
        },
      };

      processor.processMessages([createMsg, dataMsg]);
      pushLog('DOWNSTREAM', createMsg);
      pushLog('DOWNSTREAM', dataMsg);

      const rootChildren: string[] = [];
      const accumulatedComponents: Array<Record<string, any>> = [];

      if (isInstant) {
        for (const step of bp.steps) {
          if (step.rootChildId) rootChildren.push(step.rootChildId);
          accumulatedComponents.push(...step.components);
        }
        processor.processMessages([
          {
            version: '1.0' as const,
            updateComponents: {
              surfaceId: bp.surfaceId,
              components: [{ id: 'root', component: 'Column', children: rootChildren }, ...accumulatedComponents],
            },
          },
        ]);
      } else {
        for (const step of bp.steps) {
          if (step.rootChildId) rootChildren.push(step.rootChildId);
          accumulatedComponents.push(...step.components);
          const updMsg = {
            version: '1.0' as const,
            updateComponents: {
              surfaceId: bp.surfaceId,
              components: [{ id: 'root', component: 'Column', children: rootChildren.slice() }, ...accumulatedComponents],
            },
          };
          processor.processMessages([updMsg]);
          pushLog('DOWNSTREAM', {
            version: '1.0',
            updateComponents: {
              surfaceId: bp.surfaceId,
              components: [{ id: 'root', component: 'Column', children: rootChildren.slice() }, ...step.components],
            },
          });
          await sleep(cam.streamDelayMs);
        }
      }

      if (surfaceMetaRef.current[bp.surfaceId]) {
        surfaceMetaRef.current[bp.surfaceId] = { ...surfaceMetaRef.current[bp.surfaceId], streaming: false };
        setSurfaceMetaMap({ ...surfaceMetaRef.current });
      }
      if (!isInstant) {
        cam.activeStreamingCount = Math.max(0, cam.activeStreamingCount - 1);
        if (cam.activeStreamingCount === 0 && cam.mode !== 'USER_OVERRIDE') {
          updateCameraBadge('IDLE');
        }
      }
      return bp.surfaceId;
    },
    [findFreeCanvasSpot, flyCameraToWorldBox, processor, pushLog, updateCameraBadge]
  );

  streamSurfaceRef.current = streamSurface;

  // 60fps Critically-Damped Spring Camera Loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const cam = cameraRef.current;
      if (cam.animating) {
        const k = cam.stiffness;
        const damping = 2 * Math.sqrt(k);
        const ax = -k * (cam.x - cam.targetX) - damping * cam.vx;
        const ay = -k * (cam.y - cam.targetY) - damping * cam.vy;
        const az = -k * (cam.zoom - cam.targetZoom) - damping * cam.vz;

        cam.vx += ax * dt;
        cam.vy += ay * dt;
        cam.vz += az * dt;
        cam.x += cam.vx * dt;
        cam.y += cam.vy * dt;
        cam.zoom += cam.vz * dt;

        const settled =
          Math.abs(cam.x - cam.targetX) < 0.35 &&
          Math.abs(cam.y - cam.targetY) < 0.35 &&
          Math.abs(cam.zoom - cam.targetZoom) < 0.0015 &&
          Math.abs(cam.vx) < 2 &&
          Math.abs(cam.vy) < 2;

        if (settled) {
          cam.x = cam.targetX;
          cam.y = cam.targetY;
          cam.zoom = cam.targetZoom;
          cam.vx = 0;
          cam.vy = 0;
          cam.vz = 0;
          cam.animating = false;
          if (cam.mode !== 'USER_OVERRIDE' && cam.activeStreamingCount === 0) {
            updateCameraBadge('IDLE');
          }
        }
        applyViewportTransform();
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [applyViewportTransform, updateCameraBadge]);

  // Boot: Check Worker Health, Register WebMCP Tools, Restore ?share= D1 Snapshot or Welcome
  const bootedRef = useRef(false);
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;

    const { isNative, modelContext } = ensureWebMCP();
    setMcpNative(isNative);

    (async () => {
      // Check Cloudflare Worker API health
      try {
        const hResp = await fetch(`${API_BASE}/api/health`);
        if (hResp.ok) {
          const hData = await hResp.json();
          setWorkerOnline(Boolean(hData.ok));
          setServerLlmReady(Boolean(hData.serverLlmConfigured));
        } else {
          setWorkerOnline(false);
        }
      } catch {
        setWorkerOnline(false);
      }

      await modelContext.registerTool({
        name: 'get_canvas_state',
        description: '获取无限画布当前相机视口坐标、缩放倍率以及所有官方 A2UI Surface 的空间包围盒。',
        inputSchema: { type: 'object', properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () => ({
          viewport: {
            panX: Math.round(cameraRef.current.x),
            panY: Math.round(cameraRef.current.y),
            zoom: Number(cameraRef.current.zoom.toFixed(3)),
            mode: cameraRef.current.mode,
          },
          surfaceCount: Object.keys(surfaceMetaRef.current).length,
          surfaces: Object.values(surfaceMetaRef.current).map(({ blueprint: _bp, ...rest }) => rest),
        }),
      });

      await modelContext.registerTool({
        name: 'find_free_canvas_spot',
        description: '在无限画布上执行无碰撞空间搜索，返回不遮挡现有卡片的世界坐标。',
        inputSchema: {
          type: 'object',
          properties: { anchorSurfaceId: { type: 'string' }, preferredDir: { type: 'string', enum: ['right', 'below'] } },
        },
        annotations: { readOnlyHint: true },
        execute: async (args) => findFreeCanvasSpot(args?.anchorSurfaceId, args?.preferredDir || 'right'),
      });

      await modelContext.registerTool({
        name: 'spawn_a2ui_surface',
        description: '调用官方 @a2ui/react 引擎在无碰撞空位流式创建一张新的交互卡片并触发自动运镜。',
        inputSchema: {
          type: 'object',
          properties: { title: { type: 'string' }, topic: { type: 'string' } },
          required: ['title'],
        },
        execute: async (args) => {
          const bp = buildCustomPromptBlueprint(args?.topic || args?.title || 'WebMCP 动态面板');
          if (args?.title) bp.title = args.title;
          bp.badge = 'WebMCP';
          const sid = await streamSurfaceRef.current(bp);
          const m = surfaceMetaRef.current[sid];
          return { createdSurfaceId: sid, x: m?.x, y: m?.y };
        },
      });

      await modelContext.registerTool({
        name: 'focus_camera_on_surfaces',
        description: '驱动临界阻尼弹簧相机聚焦到指定 surfaceId 或全部卡片（target="all"）。',
        inputSchema: { type: 'object', properties: { target: { type: 'string' } }, required: ['target'] },
        execute: async (args) => {
          const t = args?.target || 'all';
          if (t === 'all') {
            fitSurfaceCluster(undefined, 'WebMCP 指令 · 全景对焦');
            return { focused: 'all', count: Object.keys(surfaceMetaRef.current).length };
          }
          const m = surfaceMetaRef.current[t];
          if (!m) return { error: `未找到 surfaceId: ${t}` };
          flyCameraToWorldBox(m, 'PRE_FOCUS', `WebMCP 推镜 · ${m.title}`);
          return { focused: t };
        },
      });

      await modelContext.registerTool({
        name: 'connect_surfaces',
        description: '在画布两张 A2UI Surface 卡片之间建立带语义标签的动态流光连线。',
        inputSchema: {
          type: 'object',
          properties: { fromSurfaceId: { type: 'string' }, toSurfaceId: { type: 'string' }, label: { type: 'string' } },
        },
        execute: async (args) => {
          const ids = Object.keys(surfaceMetaRef.current);
          const fromId = args?.fromSurfaceId || ids[0];
          const toId = args?.toSurfaceId || ids[ids.length - 1];
          if (!fromId || !toId || fromId === toId) return { status: 'skipped', reason: '画布至少需要 2 张不同卡片' };
          const edge: EdgeItem = { id: `${fromId}->${toId}-${Date.now()}`, from: fromId, to: toId, label: args?.label || 'WebMCP 关联' };
          edgesRef.current = [...edgesRef.current, edge];
          setEdges(edgesRef.current);
          return { connected: [fromId, toId] };
        },
      });

      await modelContext.registerTool({
        name: 'arrange_canvas_layout',
        description: '将画布上所有官方 A2UI Surface 卡片自动整理为整齐网格并平滑收镜。',
        inputSchema: {
          type: 'object',
          properties: { mode: { type: 'string', enum: ['grid', 'horizontal'] }, columns: { type: 'number' } },
        },
        execute: async (args) => {
          const list = Object.values(surfaceMetaRef.current);
          const cols = args?.mode === 'horizontal' ? Math.max(1, list.length) : Math.max(1, Number(args?.columns) || 3);
          const nextMap: Record<string, SurfaceMeta> = {};
          const colW = 460;
          const rowH = 480;
          list.forEach((s, idx) => {
            const c = idx % cols;
            const r = Math.floor(idx / cols);
            nextMap[s.id] = {
              ...s,
              x: c * colW - Math.floor(((Math.min(cols, list.length) - 1) * colW) / 2) - 196,
              y: r * rowH - 180,
            };
          });
          surfaceMetaRef.current = nextMap;
          setSurfaceMetaMap(nextMap);
          fitSurfaceCluster(undefined, 'WebMCP 网格自动整理完成');
          return { arrangedCount: list.length, columns: cols };
        },
      });

      const tools = await modelContext.getTools();
      setMcpTools(tools.map((t) => ({ name: t.name, description: t.description })));
      if (tools[0]) {
        setSelectedTool(tools[0].name);
        setToolArgsText(JSON.stringify(SAMPLE_MCP_ARGS[tools[0].name] || {}, null, 2));
      }

      applyViewportTransform();

      // Check ?share=<snapshotId> to restore snapshot from Cloudflare D1!
      const params = new URLSearchParams(window.location.search);
      const shareId = params.get('share');
      if (shareId) {
        try {
          const resp = await fetch(`${API_BASE}/api/snapshots/${encodeURIComponent(shareId)}`);
          if (resp.ok) {
            const data = await resp.json();
            const savedSurfaces = data?.payload?.surfaces || [];
            const savedEdges = data?.payload?.edges || [];
            for (const item of savedSurfaces) {
              if (item?.blueprint) {
                await streamSurfaceRef.current(item.blueprint, {
                  coords: { x: item.x ?? 0, y: item.y ?? 0 },
                  instant: true,
                });
              }
            }
            edgesRef.current = savedEdges;
            setEdges(savedEdges);
            await sleep(220);
            fitSurfaceCluster(undefined, `已从 D1 还原分享快照 (${shareId})`);
            snapshotIdRef.current = shareId;
            setSnapshotId(shareId);
            showToast(`已从 Cloudflare D1 还原画布快照 #${shareId}`);
            return;
          }
        } catch {
          showToast('读取分享快照失败，已载入默认中枢面板');
        }
      }

      // 没有分享参数时，优先恢复本地草稿，避免刷新丢画布
      const draft = readDraft();
      const draftSurfaces = draft?.surfaces || [];
      if (draftSurfaces.length > 0) {
        for (const item of draftSurfaces) {
          if (item?.blueprint) {
            await streamSurfaceRef.current(item.blueprint, {
              coords: { x: item.x ?? 0, y: item.y ?? 0 },
              instant: true,
            });
          }
        }
        edgesRef.current = draft?.edges || [];
        setEdges(edgesRef.current);
        if (draft?.snapshotId) {
          snapshotIdRef.current = draft.snapshotId;
          setSnapshotId(draft.snapshotId);
        }
        await sleep(220);
        fitSurfaceCluster(undefined, '已恢复本地草稿');
        showToast('已恢复上次未保存的画布');
        return;
      }

      await streamSurfaceRef.current(buildWelcomeBlueprint(), { coords: { x: -196, y: -190 } });
    })();
  }, [applyViewportTransform, findFreeCanvasSpot, fitSurfaceCluster, flyCameraToWorldBox, showToast]);

  // Pan & Wheel Zoom
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    let panning = false;
    let sx = 0,
      sy = 0,
      cx0 = 0,
      cy0 = 0;

    const triggerManualOverride = () => {
      const cam = cameraRef.current;
      cam.animating = false;
      cam.vx = 0;
      cam.vy = 0;
      cam.vz = 0;
      if (cam.activeStreamingCount > 0) updateCameraBadge('USER_OVERRIDE');
      else updateCameraBadge('IDLE', '手动浏览 (Manual)');
    };

    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('.a2ui-surface-card')) return;
      panning = true;
      sx = e.clientX;
      sy = e.clientY;
      cx0 = cameraRef.current.x;
      cy0 = cameraRef.current.y;
      vp.classList.add('dragging');
      triggerManualOverride();
      vp.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!panning) return;
      cameraRef.current.x = cx0 + (e.clientX - sx);
      cameraRef.current.y = cy0 + (e.clientY - sy);
      applyViewportTransform();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!panning) return;
      panning = false;
      vp.classList.remove('dragging');
      try {
        vp.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.custom-scroll')) return;
      e.preventDefault();
      triggerManualOverride();
      const cam = cameraRef.current;
      const factor = Math.exp(-e.deltaY * 0.0014);
      const nextZoom = Math.max(0.28, Math.min(2.2, cam.zoom * factor));
      const wx = (e.clientX - cam.x) / cam.zoom;
      const wy = (e.clientY - cam.y) / cam.zoom;
      cam.zoom = nextZoom;
      cam.x = e.clientX - wx * nextZoom;
      cam.y = e.clientY - wy * nextZoom;
      applyViewportTransform();
    };

    vp.addEventListener('pointerdown', onPointerDown);
    vp.addEventListener('pointermove', onPointerMove);
    vp.addEventListener('pointerup', onPointerUp);
    vp.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', applyViewportTransform);
    return () => {
      vp.removeEventListener('pointerdown', onPointerDown);
      vp.removeEventListener('pointermove', onPointerMove);
      vp.removeEventListener('pointerup', onPointerUp);
      vp.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', applyViewportTransform);
    };
  }, [applyViewportTransform, updateCameraBadge]);

  const handleSurfaceResize = useCallback(
    (id: string, width: number, height: number) => {
      const prev = surfaceMetaRef.current[id];
      if (!prev || (Math.abs(prev.height - height) < 3 && Math.abs(prev.width - width) < 3)) return;
      const updated = { ...prev, width, height };
      surfaceMetaRef.current = { ...surfaceMetaRef.current, [id]: updated };
      setSurfaceMetaMap({ ...surfaceMetaRef.current });
      if (updated.streaming) ensureSurfaceInsideSafeMargin(updated);
      else drawMinimap();
    },
    [drawMinimap, ensureSurfaceInsideSafeMargin]
  );

  const handleSurfaceDrag = useCallback(
    (id: string, newX: number, newY: number) => {
      const prev = surfaceMetaRef.current[id];
      if (!prev) return;
      surfaceMetaRef.current = { ...surfaceMetaRef.current, [id]: { ...prev, x: newX, y: newY } };
      setSurfaceMetaMap({ ...surfaceMetaRef.current });
      drawMinimap();
    },
    [drawMinimap]
  );

  const runScenario = async (kind: 'cloud' | 'trip' | 'aios') => {
    if (cameraRef.current.autoEnabled) cameraRef.current.mode = 'PRE_FOCUS';
    const items = kind === 'cloud' ? buildCloudArchScenario() : kind === 'trip' ? buildTripScenario() : buildAiOsScenario();
    const createdIds: string[] = [];
    let prevId: string | undefined;
    for (const item of items) {
      const sid = await streamSurface(item.blueprint, {
        parentId: prevId,
        dir: item.dir || 'right',
        edgeLabel: item.edgeLabel,
      });
      createdIds.push(sid);
      prevId = sid;
    }
    if (createdIds.length > 1 && cameraRef.current.autoEnabled && cameraRef.current.panoramicOnFinish && cameraRef.current.mode !== 'USER_OVERRIDE') {
      await sleep(340);
      fitSurfaceCluster(createdIds, '多面板生成完毕 · 自动全景收镜');
    }
  };

  const handlePromptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = promptInput.trim();
    if (!text || generating) {
      if (!text) showToast('请输入任意界面主题，或直接点上方预设剧本体验');
      return;
    }
    setPromptInput('');
    setGenerating(true);
    if (cameraRef.current.autoEnabled) cameraRef.current.mode = 'PRE_FOCUS';

    const existingIds = Object.keys(surfaceMetaRef.current);
    const parentId = existingIds[existingIds.length - 1];

    try {
      const resp = await fetch(`${API_BASE}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: text,
          provider: llmProvider,
          apiKey: llmApiKey.trim() || undefined,
          baseUrl: llmProvider === 'openai' ? llmBaseUrl.trim() : undefined,
          model: llmModel.trim() || undefined,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.blueprint?.steps?.length) {
          if (data.mode === 'llm') {
            showToast('真大模型已返回 A2UI v1.0 蓝图，开始流式渲染！');
          } else if (data.error) {
            showToast(`模型调用降级：${data.error.slice(0, 60)}`);
          } else {
            showToast('由 Cloudflare Worker 合成（可在「AI 模型」填入 Key 切换真大模型）');
          }
          await streamSurface(data.blueprint, { parentId, dir: 'right', edgeLabel: data.mode === 'llm' ? 'LLM 生成' : 'Worker 合成' });
          setGenerating(false);
          return;
        }
      }
    } catch {
      // fallback locally
    }

    await streamSurface(buildCustomPromptBlueprint(text), { parentId, dir: 'right', edgeLabel: 'Prompt 生成' });
    setGenerating(false);
  };

  const buildSnapshotPayload = useCallback(() => {
    const surfacesPayload = Object.values(surfaceMetaRef.current).map((m) => {
      const liveModel = processor.model.surfacesMap.get(m.id)?.dataModel;
      let snapshotData = m.blueprint.dataModel;
      try {
        const liveRaw = liveModel?.get('/');
        if (liveRaw && typeof liveRaw === 'object') {
          snapshotData = JSON.parse(JSON.stringify(liveRaw));
        }
      } catch {
        // keep blueprint dataModel
      }
      return {
        id: m.id,
        x: m.x,
        y: m.y,
        blueprint: {
          ...m.blueprint,
          dataModel: snapshotData,
        },
      };
    });
    return {
      title: `Lumina 画布 (${surfacesPayload.length} 张卡片)`,
      surfaces: surfacesPayload,
      edges: edgesRef.current,
    };
  }, [processor]);

  const persistSnapshot = useCallback(async (opts?: { silent?: boolean }) => {
    const payload = buildSnapshotPayload();
    writeDraft({ ...payload, snapshotId: snapshotIdRef.current });

    const isUpdate = Boolean(snapshotIdRef.current);
    // 陌生访客只落本地草稿，不创建服务端快照，避免垃圾数据
    if (!isUpdate && !userInteractedRef.current) {
      return { id: null, shareUrl: null, localOnly: true } as any;
    }
    const endpoint = isUpdate
      ? `${API_BASE}/api/snapshots/${encodeURIComponent(snapshotIdRef.current as string)}`
      : `${API_BASE}/api/snapshots`;

    const resp = await fetch(endpoint, {
      method: isUpdate ? 'PUT' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Owner-Token': getOwnerToken(),
      },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    if (!isUpdate) {
      snapshotIdRef.current = data.id;
      setSnapshotId(data.id);
    }
    syncSnapshotUrl(data.id);

    if (!opts?.silent) {
      setShareUrlModal(data.shareUrl);
      setCopiedShare(false);
    }
    return data;
  }, [buildSnapshotPayload]);

  const handleSaveD1Snapshot = async () => {
    if (savingSnapshot) return;
    setSavingSnapshot(true);
    try {
      const data = await persistSnapshot();
      showToast(`已持久化到 Cloudflare D1（快照 #${data.id}）`);
    } catch (err: any) {
      showToast(`保存快照失败：${err?.message || '请检查网络'}`);
    } finally {
      setSavingSnapshot(false);
    }
  };

  // 用户真正操作过画布后，才允许自动创建服务端快照
  useEffect(() => {
    const mark = () => {
      userInteractedRef.current = true;
    };
    window.addEventListener('pointerdown', mark, { once: true });
    window.addEventListener('keydown', mark, { once: true });
    return () => {
      window.removeEventListener('pointerdown', mark);
      window.removeEventListener('keydown', mark);
    };
  }, []);

  // 防抖自动保存：卡片位置、数据模型或连线变化后 2 秒落库
  useEffect(() => {
    if (!autosaveReadyRef.current) {
      autosaveReadyRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      persistSnapshot({ silent: true }).catch((err) => {
        showToast(`自动保存失败：${err?.message || '请检查网络'}`);
      });
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [surfaceMetaMap, edges, surfaceModels, persistSnapshot]);

  const copyShareUrl = async () => {
    if (!shareUrlModal) return;
    try {
      await navigator.clipboard.writeText(shareUrlModal);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareUrlModal;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedShare(true);
    showToast('分享链接已复制到剪贴板！');
  };

  const handleResetCanvas = async () => {
    const ids = Array.from(processor.model.surfacesMap.keys());
    ids.forEach((sid) => {
      try {
        processor.processMessages([{ version: '1.0', deleteSurface: { surfaceId: sid } }]);
      } catch {
        // ignore
      }
    });
    surfaceMetaRef.current = {};
    setSurfaceMetaMap({});
    edgesRef.current = [];
    setEdges([]);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    await streamSurface(buildWelcomeBlueprint(), { coords: { x: -196, y: -190 } });
    showToast('已重置至官方 @a2ui/react 初始工作台');
  };

  const runSelectedMcpTool = async () => {
    try {
      const args = toolArgsText.trim() ? JSON.parse(toolArgsText) : {};
      const res = await document.modelContext?.executeTool(selectedTool, args);
      setToolOutputText(JSON.stringify(res, null, 2));
      showToast(`WebMCP 工具 ${selectedTool} 执行成功`);
    } catch (err: any) {
      setToolOutputText(`执行报错: ${err?.message || String(err)}`);
    }
  };

  const zoomBy = (factor: number) => {
    const cam = cameraRef.current;
    const nz = Math.max(0.3, Math.min(2.0, cam.zoom * factor));
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const wx = (cx - cam.x) / cam.zoom;
    const wy = (cy - cam.y) / cam.zoom;
    cam.targetZoom = nz;
    cam.targetX = cx - wx * nz;
    cam.targetY = cy - wy * nz;
    cam.animating = true;
  };

  const camDotColor: Record<CameraMode, string> = {
    IDLE: 'bg-emerald-400 shadow-[0_0_10px_#34d399]',
    PRE_FOCUS: 'bg-sky-400 shadow-[0_0_12px_#38bdf8]',
    STREAM_FOLLOW: 'bg-indigo-400 shadow-[0_0_12px_#818cf8]',
    PANORAMIC: 'bg-violet-400 shadow-[0_0_12px_#a78bfa]',
    USER_OVERRIDE: 'bg-amber-400 shadow-[0_0_10px_#fbbf24]',
  };

  return (
    <MarkdownComponentContext.Provider value={A2uiMarkdownView}>
      <div className="relative w-full h-full overflow-hidden">
        {/* Infinite Canvas */}
        <div ref={viewportRef} className="canvas-viewport">
          <div ref={worldRef} className="canvas-world">
            <svg
              style={{
                position: 'absolute',
                top: -10000,
                left: -10000,
                width: 20000,
                height: 20000,
                pointerEvents: 'none',
                overflow: 'visible',
              }}
            >
              <defs>
                <linearGradient id="edgeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.88" />
                  <stop offset="100%" stopColor="#818cf8" stopOpacity="0.88" />
                </linearGradient>
              </defs>
              {edges.map((edge) => {
                const s1 = surfaceMetaMap[edge.from];
                const s2 = surfaceMetaMap[edge.to];
                if (!s1 || !s2) return null;
                const off = 10000;
                let x1 = s1.x + s1.width;
                let y1 = s1.y + Math.min(96, s1.height / 2);
                let x2 = s2.x;
                let y2 = s2.y + Math.min(96, s2.height / 2);
                let vertical = false;

                if (Math.abs(s2.x - s1.x) < 200 && s2.y > s1.y + s1.height * 0.55) {
                  vertical = true;
                  x1 = s1.x + s1.width / 2;
                  y1 = s1.y + s1.height;
                  x2 = s2.x + s2.width / 2;
                  y2 = s2.y;
                } else if (s2.x + s2.width < s1.x) {
                  x1 = s1.x;
                  x2 = s2.x + s2.width;
                }

                const cx1 = vertical ? x1 : x1 + (x2 - x1) * 0.5;
                const cy1 = vertical ? y1 + (y2 - y1) * 0.5 : y1;
                const cx2 = vertical ? x2 : x1 + (x2 - x1) * 0.5;
                const cy2 = vertical ? y1 + (y2 - y1) * 0.5 : y2;
                const d = `M ${x1 + off} ${y1 + off} C ${cx1 + off} ${cy1 + off}, ${cx2 + off} ${cy2 + off}, ${x2 + off} ${y2 + off}`;
                const midX = (x1 + x2) / 2 + off;
                const midY = (y1 + y2) / 2 + off;
                const pillW = edge.label.length * 11 + 20;

                return (
                  <g key={edge.id}>
                    <path d={d} fill="none" stroke="rgba(148,163,184,0.24)" strokeWidth={2} />
                    <path d={d} fill="none" stroke="url(#edgeGrad)" strokeWidth={2.2} className="edge-glow" />
                    {edge.label ? (
                      <>
                        <rect x={midX - pillW / 2} y={midY - 11} width={pillW} height={22} rx={11} fill="#0f172a" stroke="rgba(56,189,248,0.45)" />
                        <text x={midX} y={midY + 4} textAnchor="middle" fill="#bae6fd" fontSize="11">
                          {edge.label}
                        </text>
                      </>
                    ) : null}
                  </g>
                );
              })}
            </svg>

            {beacon ? <div className="spot-beacon" style={{ left: beacon.x, top: beacon.y }} /> : null}

            {surfaceModels.map((surface) => {
              const meta = surfaceMetaMap[surface.id];
              if (!meta) return null;
              return (
                <SurfaceCardWrapper
                  key={surface.id}
                  surface={surface}
                  meta={meta}
                  zoomGetter={() => cameraRef.current.zoom}
                  onResize={handleSurfaceResize}
                  onDrag={handleSurfaceDrag}
                  onFocusSelf={() => {
                    cameraRef.current.activeFocusSurfaceId = meta.id;
                    flyCameraToWorldBox(meta, 'PRE_FOCUS', `定点聚焦 · ${meta.title}`);
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Top HUD */}
        <header className="fixed top-3 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="glass-panel rounded-2xl px-3.5 py-2 flex items-center gap-3 pointer-events-auto shadow-lg">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-slate-950 font-bold text-sm shadow">
              A2
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm tracking-tight text-white">Lumina 无限画布</span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-400/25">
                  @a2ui/react v1.0
                </span>
                <span className="hidden sm:inline-flex text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                  {workerOnline ? 'Worker + D1 在线' : '边缘连接中'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                官方 @a2ui/web_core · Cloudflare Worker AI 生成 · D1 快照分享 · WebMCP
              </p>
            </div>
          </div>

          <div className="glass-panel rounded-2xl px-3 py-2 flex items-center gap-2 pointer-events-auto shadow-lg">
            <span className={`w-2.5 h-2.5 rounded-full ${camDotColor[camMode]}`} />
            <span className="text-xs font-medium text-slate-100 hidden md:inline">{camLabel}</span>
            <label className="flex items-center gap-1 text-xs text-slate-300 cursor-pointer pl-1">
              <input type="checkbox" checked={autoCam} onChange={(e) => setAutoCam(e.target.checked)} className="accent-sky-400" />
              <span>运镜</span>
            </label>
            <div className="h-3.5 w-px bg-slate-700" />
            <button
              type="button"
              onClick={handleSaveD1Snapshot}
              disabled={savingSnapshot}
              className="px-2.5 py-1 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 text-xs text-indigo-200 border border-indigo-400/35 transition flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5 text-indigo-300" />
              <span>{savingSnapshot ? '保存中...' : 'D1 快照分享'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('llm');
                setDrawerOpen(true);
              }}
              className="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 transition flex items-center gap-1.5"
            >
              <Cpu className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">{serverLlmReady || llmApiKey ? '真模型已就绪' : '配置模型'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              className="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 transition flex items-center gap-1.5"
            >
              <Terminal className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">控制台</span>
              <span className="px-1.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px]">{wireLogs.length}</span>
            </button>
          </div>
        </header>

        {/* Share URL Modal */}
        {shareUrlModal ? (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="glass-panel rounded-2xl max-w-md w-full p-5 space-y-4 border border-sky-400/30 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">已保存至 Cloudflare D1 数据库</h3>
                <button type="button" onClick={() => setShareUrlModal(null)} className="text-slate-400 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                当前画布上的全部卡片布局、交互状态和连线已持久化到 D1。打开下方链接即可在任意设备还原此画布：
              </p>
              <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl p-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrlModal}
                  className="flex-1 bg-transparent text-xs font-mono text-sky-300 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={copyShareUrl}
                  className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                >
                  {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedShare ? '已复制' : '复制'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Manual Override Return Pill */}
        {camMode === 'USER_OVERRIDE' ? (
          <button
            type="button"
            onClick={() => {
              const sid = cameraRef.current.activeFocusSurfaceId;
              const m = sid ? surfaceMetaRef.current[sid] : null;
              if (m) flyCameraToWorldBox(m, 'STREAM_FOLLOW', '已恢复跟随 AI 焦点');
              else fitSurfaceCluster(undefined, '回到全局焦点');
            }}
            className="fixed top-20 left-1/2 -translate-x-1/2 z-30 glass-panel px-4 py-2 rounded-full text-xs font-medium text-sky-300 border border-sky-400/40 shadow-xl hover:bg-sky-500/20 transition flex items-center gap-2"
          >
            <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping" />
            <span>已切换手动浏览 · 点击回到 AI 生成焦点</span>
          </button>
        ) : null}

        {/* Left Quick Toolbar */}
        <aside className="fixed left-3 top-1/2 -translate-y-1/2 z-20 glass-panel rounded-2xl p-1.5 flex flex-col gap-1 shadow-xl">
          <button type="button" title="放大" onClick={() => zoomBy(1.25)} className="p-2 rounded-xl hover:bg-slate-800 text-slate-300 hover:text-white transition">
            <ZoomIn className="w-4 h-4" />
          </button>
          <div className="text-[10px] text-center text-slate-400 font-mono py-0.5">{zoomPct}%</div>
          <button type="button" title="缩小" onClick={() => zoomBy(0.8)} className="p-2 rounded-xl hover:bg-slate-800 text-slate-300 hover:text-white transition">
            <ZoomOut className="w-4 h-4" />
          </button>
          <div className="h-px bg-slate-700/70 my-0.5" />
          <button
            type="button"
            title="全景框选所有卡片"
            onClick={() => fitSurfaceCluster(undefined, '全景框选全部节点')}
            className="p-2 rounded-xl hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="自动整理网格"
            onClick={() => {
              document.modelContext?.executeTool('arrange_canvas_layout', { mode: 'grid', columns: 3 });
              showToast('已通过 WebMCP 工具自动排列网格');
            }}
            className="p-2 rounded-xl hover:bg-slate-800 text-slate-300 hover:text-indigo-300 transition"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="重置画布"
            onClick={handleResetCanvas}
            className="p-2 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-rose-400 transition"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </aside>

        {/* Right Developer Inspector Drawer */}
        <aside
          className={`fixed top-16 right-3 bottom-28 w-[calc(100vw-1.5rem)] sm:w-96 z-30 glass-panel rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-transform duration-300 ${
            drawerOpen ? 'translate-x-0' : 'translate-x-[112%]'
          }`}
        >
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-800">
            <div className="flex items-center gap-1 bg-slate-900/90 p-1 rounded-xl border border-slate-800">
              {(
                [
                  ['a2ui', 'A2UI流'],
                  ['webmcp', 'WebMCP'],
                  ['camera', '运镜'],
                  ['llm', 'AI模型'],
                ] as const
              ).map(([key, lbl]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition ${
                    activeTab === key ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setDrawerOpen(false)} className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>

          {activeTab === 'a2ui' ? (
            <div className="flex-1 flex flex-col overflow-hidden p-3 gap-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>官方 MessageProcessor 实时消息</span>
                <button type="button" onClick={() => setWireLogs([])} className="text-sky-400 hover:underline">
                  清空日志
                </button>
              </div>
              <div className="flex-1 overflow-y-auto custom-scroll space-y-2 font-mono text-[11px]">
                {wireLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-xl p-2 border ${
                      entry.direction === 'UPSTREAM'
                        ? 'bg-indigo-950/50 border-indigo-500/35 text-indigo-200'
                        : 'bg-slate-950/90 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] mb-1">
                      <span className={`font-semibold ${entry.direction === 'UPSTREAM' ? 'text-indigo-300' : 'text-sky-300'}`}>
                        {entry.direction === 'UPSTREAM' ? '↑ OFFICIAL ACTION' : `↓ A2UI v1.0 · ${entry.tag}`}
                      </span>
                      <span className="text-slate-500">{entry.time}</span>
                    </div>
                    <pre className="overflow-x-auto custom-scroll text-[10px] leading-snug">{JSON.stringify(entry.payload, null, 2)}</pre>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {activeTab === 'webmcp' ? (
            <div className="flex-1 flex flex-col overflow-y-auto custom-scroll p-3 gap-3">
              <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-emerald-300">document.modelContext 状态</span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                    {mcpNative ? 'Chrome 原生 API' : '兼容 Polyfill 已挂载'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">已注册 {mcpTools.length} 个空间控制工具，可供浏览器内 AI 代理直接发现和调用。</p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-slate-300 font-medium">选择已注册的 WebMCP 工具</label>
                <select
                  value={selectedTool}
                  onChange={(e) => {
                    setSelectedTool(e.target.value);
                    setToolArgsText(JSON.stringify(SAMPLE_MCP_ARGS[e.target.value] || {}, null, 2));
                  }}
                  className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
                >
                  {mcpTools.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-400">{mcpTools.find((t) => t.name === selectedTool)?.description}</p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-slate-300 font-medium">调用参数 (inputObject JSON)</label>
                <textarea
                  rows={4}
                  value={toolArgsText}
                  onChange={(e) => setToolArgsText(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 p-2.5 font-mono text-[11px] text-sky-200 focus:outline-none focus:border-sky-400"
                />
              </div>

              <button
                type="button"
                onClick={runSelectedMcpTool}
                className="w-full py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-sky-500 text-slate-950 font-semibold text-xs hover:opacity-95 transition shadow"
              >
                调用 document.modelContext.executeTool()
              </button>

              <div className="space-y-1">
                <div className="text-[11px] text-slate-400">返回结果 (output)</div>
                <pre className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 font-mono text-[11px] text-emerald-300 overflow-x-auto max-h-40 custom-scroll">
                  {toolOutputText}
                </pre>
              </div>
            </div>
          ) : null}

          {activeTab === 'camera' ? (
            <div className="flex-1 flex flex-col overflow-y-auto custom-scroll p-3 gap-3.5 text-xs">
              <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-1">
                <div className="font-medium text-sky-300">临界阻尼弹簧导演引擎</div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  由官方 <code className="text-sky-300">createSurface</code> 触发预落位推镜，组件流式增长时经 ResizeObserver 监测安全边距防抖跟镜，收尾自动框选联合包围盒。
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-300">弹簧刚度 (Stiffness k)</span>
                  <span className="font-mono text-sky-300">{stiffness}</span>
                </div>
                <input type="range" min={45} max={240} value={stiffness} onChange={(e) => setStiffness(Number(e.target.value))} className="w-full accent-sky-400" />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-300">防眩晕安全边距</span>
                  <span className="font-mono text-sky-300">{safeMargin} px</span>
                </div>
                <input type="range" min={32} max={160} value={safeMargin} onChange={(e) => setSafeMargin(Number(e.target.value))} className="w-full accent-sky-400" />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-300">A2UI 流式渲染步长</span>
                  <span className="font-mono text-sky-300">{streamDelayMs} ms</span>
                </div>
                <input type="range" min={60} max={420} step={10} value={streamDelayMs} onChange={(e) => setStreamDelayMs(Number(e.target.value))} className="w-full accent-sky-400" />
              </div>
              <label className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/60 border border-slate-800 cursor-pointer">
                <span className="text-slate-300">多卡片生成完毕自动全景取景</span>
                <input type="checkbox" checked={panoramicOnEnd} onChange={(e) => setPanoramicOnEnd(e.target.checked)} className="accent-sky-400" />
              </label>
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 font-mono text-[11px] text-slate-400 space-y-1">
                <div>视口坐标: <span className="text-slate-200">{hudCoords}</span></div>
                <div>画布节点数: <span className="text-slate-200">{surfaceModels.length}</span></div>
              </div>
            </div>
          ) : null}

          {activeTab === 'llm' ? (
            <div className="flex-1 flex flex-col overflow-y-auto custom-scroll p-3 gap-3 text-xs">
              <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-sky-300">Cloudflare Worker 后端状态</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded ${workerOnline ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                    {workerOnline ? 'API 在线' : '未连通'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  服务端密钥：{serverLlmReady ? '已配置加密 Secret（开箱即用）' : '尚未注入 Secret。你可在此临时填入 API Key（仅存当前内存），或把 Key 发给我写入 Worker Secret。'}
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-slate-300 font-medium">模型提供商</label>
                <select
                  value={llmProvider}
                  onChange={(e) => {
                    const p = e.target.value as 'gemini' | 'openai';
                    setLlmProvider(p);
                    setLlmModel(p === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini');
                  }}
                  className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-100"
                >
                  <option value="gemini">Google Gemini API</option>
                  <option value="openai">OpenAI / DeepSeek / 兼容接口</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-slate-300 font-medium">API Key（仅当前会话内存使用）</label>
                <input
                  type="password"
                  value={llmApiKey}
                  onChange={(e) => setLlmApiKey(e.target.value)}
                  placeholder={llmProvider === 'gemini' ? 'AIza...' : 'sk-...'}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-mono text-sky-200 focus:outline-none focus:border-sky-400"
                />
              </div>

              {llmProvider === 'openai' ? (
                <div className="space-y-1">
                  <label className="text-slate-300 font-medium">Base URL</label>
                  <input
                    type="text"
                    value={llmBaseUrl}
                    onChange={(e) => setLlmBaseUrl(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-mono text-slate-200"
                  />
                </div>
              ) : null}

              <div className="space-y-1">
                <label className="text-slate-300 font-medium">模型名称 (Model)</label>
                <input
                  type="text"
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-mono text-slate-200"
                />
              </div>

              <button
                type="button"
                onClick={() => showToast(llmApiKey ? '已启用临时真模型 Key，直接在底部输入需求试试！' : '未填写 Key，将继续使用 Worker 合成模式')}
                className="w-full py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/35 font-medium transition"
              >
                应用当前模型配置
              </button>
            </div>
          ) : null}
        </aside>

        {/* Bottom-Right Spatial Minimap */}
        <div className="hidden md:block fixed right-3 bottom-28 z-20 glass-panel rounded-2xl p-2 shadow-xl">
          <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1 px-1">
            <span>空间鹰眼雷达</span>
            <span className="font-mono">点击飞跃</span>
          </div>
          <canvas
            ref={minimapRef}
            width={176}
            height={112}
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const mx = e.clientX - rect.left - 6;
              const my = e.clientY - rect.top - 6;
              const { minX, minY, scale } = minimapScaleRef.current;
              const wx = minX + mx / scale;
              const wy = minY + my / scale;
              const cam = cameraRef.current;
              cam.targetX = window.innerWidth / 2 - wx * cam.zoom;
              cam.targetY = window.innerHeight / 2 - wy * cam.zoom;
              cam.targetZoom = cam.zoom;
              cam.animating = true;
              updateCameraBadge('PRE_FOCUS', '鹰眼雷达定点巡航');
            }}
            className="rounded-xl bg-slate-950/90 border border-slate-800 cursor-crosshair block"
          />
        </div>

        {/* Bottom Prompt Bar */}
        <footer className="fixed bottom-3 left-3 right-3 z-30 flex justify-center pointer-events-none">
          <div className="w-full max-w-3xl glass-panel rounded-2xl p-2.5 shadow-2xl pointer-events-auto space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto custom-scroll pb-0.5">
              <span className="text-[11px] text-slate-400 shrink-0 pl-1">官方组件流式推演：</span>
              <button
                type="button"
                onClick={() => runScenario('cloud')}
                className="shrink-0 text-xs px-2.5 py-1 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-400/25 transition"
              >
                🚀 微服务三联面板 + 全景运镜
              </button>
              <button
                type="button"
                onClick={() => runScenario('trip')}
                className="shrink-0 text-xs px-2.5 py-1 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-400/25 transition"
              >
                🗾 关西行程与预算联动台
              </button>
              <button
                type="button"
                onClick={() => runScenario('aios')}
                className="shrink-0 text-xs px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-400/25 transition"
              >
                🧠 AI-Native WebOS 内核舱
              </button>
            </div>
            <form onSubmit={handlePromptSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="输入任意需求，经由 Cloudflare Worker 动态编译官方 A2UI v1.0 组件并自动运镜..."
                className="flex-1 bg-slate-900/90 border border-slate-700/80 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                disabled={generating}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-400 to-indigo-500 text-slate-950 font-semibold text-xs sm:text-sm hover:opacity-95 transition shrink-0 flex items-center gap-1.5 shadow disabled:opacity-60"
              >
                <span>{generating ? '生成中...' : '流式生成'}</span>
                <Sparkles className="w-4 h-4" />
              </button>
            </form>
          </div>
        </footer>

        {toastMsg ? (
          <div className="fixed top-20 right-4 z-50 glass-panel px-3.5 py-2 rounded-xl text-xs shadow-xl border border-sky-400/40 text-sky-100">
            {toastMsg}
          </div>
        ) : null}
      </div>
    </MarkdownComponentContext.Provider>
  );
}

interface SurfaceCardWrapperProps {
  surface: SurfaceModel<any>;
  meta: SurfaceMeta;
  zoomGetter: () => number;
  onResize: (id: string, w: number, h: number) => void;
  onDrag: (id: string, x: number, y: number) => void;
  onFocusSelf: () => void;
}

const SurfaceCardWrapper: React.FC<SurfaceCardWrapperProps> = ({ surface, meta, zoomGetter, onResize, onDrag, onFocusSelf }) => {
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      onResize(meta.id, el.offsetWidth || 392, el.offsetHeight || 200);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [meta.id, onResize]);

  const onHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = meta.x;
    const origY = meta.y;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const z = zoomGetter() || 1;
      onDrag(meta.id, Math.round(origX + (ev.clientX - startX) / z), Math.round(origY + (ev.clientY - startY) / z));
    };
    const onUp = (ev: PointerEvent) => {
      try {
        target.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
  };

  return (
    <div
      ref={cardRef}
      className={`a2ui-surface-card ${meta.streaming ? 'streaming' : ''}`}
      style={{ left: meta.x, top: meta.y }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        onPointerDown={onHeaderPointerDown}
        className="px-4 py-3 border-b border-slate-800/90 flex items-center justify-between cursor-move select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
          <span className="font-semibold text-xs sm:text-sm text-white truncate">{meta.title}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-sky-300 border border-slate-700">
            {meta.badge}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFocusSelf();
            }}
            title="聚焦此卡片"
            className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-sky-300 transition"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-4 a2ui-official-body">
        <A2uiSurface surface={surface} />
      </div>
    </div>
  );
};
