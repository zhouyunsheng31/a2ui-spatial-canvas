export interface WebMCPToolDef {
  name: string;
  title?: string;
  description: string;
  inputSchema?: Record<string, unknown> | null;
  outputSchema?: Record<string, unknown> | null;
  annotations?: Record<string, unknown> | null;
  execute: (input: any, ctx: { signal: AbortSignal }) => Promise<any> | any;
}

export interface ModelContextLike {
  __isPolyfill?: boolean;
  registerTool: (tool: WebMCPToolDef, opts?: { signal?: AbortSignal }) => Promise<void>;
  getTools: () => Promise<Array<Omit<WebMCPToolDef, 'execute'> & { origin?: string; source?: Window }>>;
  executeTool: (toolOrName: string | { name: string }, inputObject?: any) => Promise<any>;
  addEventListener?: (type: string, listener: (ev: any) => void) => void;
}

declare global {
  interface Document {
    modelContext?: ModelContextLike;
  }
}

export function ensureWebMCP(): { isNative: boolean; modelContext: ModelContextLike } {
  if (document.modelContext && typeof document.modelContext.registerTool === 'function') {
    return { isNative: !document.modelContext.__isPolyfill, modelContext: document.modelContext };
  }

  const registry = new Map<string, WebMCPToolDef & { origin: string; source: Window }>();
  const listeners: Record<string, Array<(ev: any) => void>> = { toolactivated: [], toolcancel: [] };

  const polyfill: ModelContextLike = {
    __isPolyfill: true,
    addEventListener(type, fn) {
      if (listeners[type]) listeners[type].push(fn);
    },
    registerTool(toolDef, opts) {
      return new Promise((resolve, reject) => {
        if (!toolDef?.name || typeof toolDef.execute !== 'function') {
          reject(new Error('Invalid WebMCP tool definition'));
          return;
        }
        registry.set(toolDef.name, {
          ...toolDef,
          origin: window.location.origin,
          source: window,
        });
        if (opts?.signal) {
          opts.signal.addEventListener('abort', () => registry.delete(toolDef.name));
        }
        resolve();
      });
    },
    async getTools() {
      return Array.from(registry.values()).map(({ execute: _exec, ...meta }) => meta);
    },
    async executeTool(toolOrName, inputObject) {
      const name = typeof toolOrName === 'string' ? toolOrName : toolOrName?.name;
      const rec = name ? registry.get(name) : undefined;
      if (!rec) throw new Error(`WebMCP tool not found: ${name}`);
      const parsed = typeof inputObject === 'string' ? JSON.parse(inputObject) : inputObject ?? {};
      const ctrl = new AbortController();
      listeners.toolactivated.forEach((fn) => {
        try {
          fn({ toolName: name });
        } catch {
          // ignore listener errors
        }
      });
      return await rec.execute(parsed, { signal: ctrl.signal });
    },
  };

  try {
    Object.defineProperty(document, 'modelContext', {
      value: polyfill,
      configurable: true,
    });
  } catch {
    document.modelContext = polyfill;
  }

  return { isNative: false, modelContext: polyfill };
}
