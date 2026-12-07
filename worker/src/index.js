const SPATIAL_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/spatial-canvas/catalog.json";

const SYSTEM_PROMPT = `You are an A2UI v1.0 spatial interface architect.
Given a user prompt, output ONLY a compact valid JSON object (no markdown fences, no commentary) representing a single interactive Surface blueprint compatible with Google's official @a2ui/react v1.0 basicCatalog + SpatialMetric extension.

Required JSON shape:
{
  "title": "Short Chinese title (max 16 chars)",
  "badge": "1-2 word English tag",
  "dataModel": { "key1": 25, "key2": true, "key3": ["opt1"], "note": "..." },
  "steps": [
    {
      "rootChildId": "unique_id",
      "components": [
        { "id": "unique_id", "component": "Text|Slider|SpatialMetric|ChoicePicker|CheckBox|TextField|Divider|Button", ... }
      ]
    }
  ]
}

STRICT component rules (official v1.0 Zod schema):
1. Text: { "id": "...", "component": "Text", "text": "string or {\"@path\":\"/key\"}", "variant": "body" | "caption" } (NEVER use h1/h2/h3!)
2. Slider: { "id": "...", "component": "Slider", "label": "string", "min": 1, "max": 100, "value": { "@path": "/numKey" } }
3. SpatialMetric: { "id": "...", "component": "SpatialMetric", "label": "string", "value": { "@path": "/numKey" }, "multiplier": 10, "unit": "string", "badge": "string" }
4. CheckBox: { "id": "...", "component": "CheckBox", "label": "string", "value": { "@path": "/boolKey" } }
5. ChoicePicker: { "id": "...", "component": "ChoicePicker", "label": "string", "variant": "mutuallyExclusive", "options": [{"label":"A","value":"a"}], "value": { "@path": "/arrKey" } } (dataModel value MUST be a string array like ["a"])
6. TextField: { "id": "...", "component": "TextField", "label": "string", "value": { "@path": "/strKey" }, "placeholder": "..." }
7. Button: requires a separate child Text component in the same step!
   "rootChildId": "btn1",
   "components": [
     { "id": "btn1_lbl", "component": "Text", "text": "按钮文案" },
     { "id": "btn1", "component": "Button", "child": "btn1_lbl", "variant": "primary", "action": { "event": { "name": "snake_case_action", "context": { "v": { "@path": "/numKey" } } } } }
   ]

Create 4 to 5 concise, genuinely useful interactive steps tailored to the user's prompt in Simplified Chinese.`;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Owner-Token",
    "Access-Control-Max-Age": "86400",
  };
}

function jsonResp(data, status = 200, origin = "*") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(origin),
    },
  });
}

function extractJson(raw) {
  const cleaned = (raw || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("Model output did not contain a JSON object");
  return JSON.parse(candidate.slice(start, end + 1));
}

function buildFallbackBlueprint(promptText) {
  const clean = (promptText || "智能工作台").trim();
  const sid = "gen-" + crypto.randomUUID().slice(0, 6);
  return {
    surfaceId: sid,
    title: clean.slice(0, 20),
    badge: "Worker Synth",
    catalogId: SPATIAL_CATALOG_ID,
    dataModel: {
      scale: 5,
      mode: ["balanced"],
      note: clean,
      autoSync: true,
    },
    steps: [
      {
        rootChildId: "s_desc",
        components: [
          {
            id: "s_desc",
            component: "Text",
            text: `由 Cloudflare Worker 为「**${clean}**」合成的 A2UI v1.0 面板。`,
            variant: "body",
          },
        ],
      },
      {
        rootChildId: "s_sl",
        components: [{ id: "s_sl", component: "Slider", label: "核心参数 / 投入强度", min: 1, max: 10, value: { "@path": "/scale" } }],
      },
      {
        rootChildId: "s_m",
        components: [
          {
            id: "s_m",
            component: "SpatialMetric",
            label: "实时测算产出指数",
            value: { "@path": "/scale" },
            multiplier: 18,
            unit: "pts",
            badge: "Worker Edge",
          },
        ],
      },
      {
        rootChildId: "s_pick",
        components: [
          {
            id: "s_pick",
            component: "ChoicePicker",
            label: "执行策略档位",
            variant: "mutuallyExclusive",
            options: [
              { label: "轻量快速", value: "fast" },
              { label: "均衡模式", value: "balanced" },
              { label: "深度精细", value: "deep" },
            ],
            value: { "@path": "/mode" },
          },
        ],
      },
      {
        rootChildId: "s_tf",
        components: [{ id: "s_tf", component: "TextField", label: "任务备注", value: { "@path": "/note" }, placeholder: "编辑备注实时更新模型" }],
      },
      {
        rootChildId: "s_btn",
        components: [
          { id: "s_btn_lbl", component: "Text", text: "基于当前配置派生下一步执行卡" },
          {
            id: "s_btn",
            component: "Button",
            child: "s_btn_lbl",
            variant: "primary",
            action: {
              event: {
                name: "expand_worker_plan",
                context: { scale: { "@path": "/scale" }, mode: { "@path": "/mode" }, note: { "@path": "/note" } },
              },
            },
          },
        ],
      },
    ],
  };
}

async function callLLM({ prompt, provider, apiKey, baseUrl, model }) {
  const chosenProvider = provider || (apiKey.startsWith("AIza") ? "gemini" : "openai");

  if (chosenProvider === "gemini") {
    const geminiModel = model || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: `请为以下需求生成 A2UI v1.0 交互卡片蓝图 JSON：${prompt}` }] }],
        generationConfig: { temperature: 0.35, responseMimeType: "application/json" },
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Gemini API ${resp.status}: ${errText.slice(0, 200)}`);
    }
    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return extractJson(text);
  }

  // OpenAI-compatible chat/completions (omit response_format for broader gateway compatibility)
  const endpoint = (baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "") + "/chat/completions";
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model || "qwen3.8-27b",
      temperature: 0.3,
      max_tokens: 1800,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `请直接输出纯 JSON 对象（不要多余解释），为以下需求生成 A2UI v1.0 交互卡片蓝图：${prompt}` },
      ],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`LLM API ${resp.status}: ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  const text = data?.choices?.[0]?.message?.content || "";
  return extractJson(text);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "*";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && (path === "/" || path === "/api/health")) {
      return jsonResp(
        {
          ok: true,
          service: "a2ui-canvas-api",
          d1Bound: Boolean(env.DB),
          serverLlmConfigured: Boolean(env.LLM_API_KEY),
          serverModel: env.LLM_MODEL || null,
        },
        200,
        origin
      );
    }

    if (request.method === "POST" && path === "/api/snapshots") {
      if (!env.DB) return jsonResp({ error: "D1 database not bound" }, 500, origin);
      const body = await request.json();
      const id = crypto.randomUUID().slice(0, 10);
      const title = String(body.title || "Lumina 空间画布快照").slice(0, 80);
      const payloadJson = JSON.stringify({
        surfaces: body.surfaces || [],
        edges: body.edges || [],
      });
      const now = new Date().toISOString();
      const owner = request.headers.get("X-Owner-Token") || null;

      await env.DB.prepare(
        `INSERT INTO canvas_snapshots (id, title, payload_json, created_at, updated_at, owner_token, rev)
         VALUES (?1, ?2, ?3, ?4, ?4, ?5, 1)`
      )
        .bind(id, title, payloadJson, now, owner)
        .run();

      return jsonResp(
        {
          id,
          title,
          createdAt: now,
          updatedAt: now,
          rev: 1,
          shareUrl: `https://a2ui-infinite-canvas.pages.dev/?share=${id}`,
        },
        201,
        origin
      );
    }

    if (request.method === "PUT" && path.startsWith("/api/snapshots/")) {
      if (!env.DB) return jsonResp({ error: "D1 database not bound" }, 500, origin);
      const id = path.replace("/api/snapshots/", "").trim();
      if (!id) return jsonResp({ error: "Missing snapshot id" }, 400, origin);

      const body = await request.json();
      const title = String(body.title || "Lumina 空间画布快照").slice(0, 80);
      const payloadJson = JSON.stringify({
        surfaces: body.surfaces || [],
        edges: body.edges || [],
      });
      const now = new Date().toISOString();

      const existing = await env.DB.prepare(
        "SELECT id FROM canvas_snapshots WHERE id = ?1"
      )
        .bind(id)
        .first();
      if (!existing) return jsonResp({ error: "Snapshot not found" }, 404, origin);

      await env.DB.prepare(
        "UPDATE canvas_snapshots SET title = ?2, payload_json = ?3, updated_at = ?4, rev = rev + 1 WHERE id = ?1"
      )
        .bind(id, title, payloadJson, now)
        .run();

      const row = await env.DB.prepare(
        "SELECT id, title, created_at, updated_at, rev FROM canvas_snapshots WHERE id = ?1"
      )
        .bind(id)
        .first();

      return jsonResp(
        {
          id: row.id,
          title: row.title,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          rev: row.rev,
          shareUrl: `https://a2ui-infinite-canvas.pages.dev/?share=${id}`,
        },
        200,
        origin
      );
    }

    if (request.method === "GET" && path === "/api/snapshots") {
      if (!env.DB) return jsonResp({ error: "D1 database not bound" }, 500, origin);
      const owner = url.searchParams.get("owner");
      if (!owner) return jsonResp({ error: "Missing owner" }, 400, origin);

      const rows = await env.DB.prepare(
        "SELECT id, title, created_at, updated_at, rev FROM canvas_snapshots WHERE owner_token = ?1 ORDER BY updated_at DESC LIMIT 50"
      )
        .bind(owner)
        .all();

      return jsonResp({ items: rows.results || [] }, 200, origin);
    }

    if (request.method === "GET" && path.startsWith("/api/snapshots/")) {
      if (!env.DB) return jsonResp({ error: "D1 database not bound" }, 500, origin);
      const id = path.replace("/api/snapshots/", "").trim();
      if (!id) return jsonResp({ error: "Missing snapshot id" }, 400, origin);

      const row = await env.DB.prepare(
        "SELECT id, title, payload_json, created_at FROM canvas_snapshots WHERE id = ?1"
      )
        .bind(id)
        .first();

      if (!row) return jsonResp({ error: "Snapshot not found" }, 404, origin);

      return jsonResp(
        {
          id: row.id,
          title: row.title,
          createdAt: row.created_at,
          payload: JSON.parse(row.payload_json),
        },
        200,
        origin
      );
    }

    if (request.method === "POST" && path === "/api/generate") {
      const body = await request.json();
      const prompt = String(body.prompt || "").trim();
      if (!prompt) return jsonResp({ error: "Prompt is required" }, 400, origin);

      const apiKey = body.apiKey || env.LLM_API_KEY || "";
      const baseUrl = body.baseUrl || env.LLM_BASE_URL || "";
      const model = body.model || env.LLM_MODEL || "";
      const provider = body.provider || env.LLM_PROVIDER || "";

      if (!apiKey) {
        return jsonResp(
          {
            mode: "fallback",
            blueprint: buildFallbackBlueprint(prompt),
            notice: "服务端尚未配置 LLM_API_KEY，当前返回 Worker 边缘合成蓝图。",
          },
          200,
          origin
        );
      }

      try {
        const parsed = await callLLM({ prompt, provider, apiKey, baseUrl, model });
        const blueprint = {
          surfaceId: "ai-" + crypto.randomUUID().slice(0, 6),
          title: String(parsed.title || prompt.slice(0, 18)),
          badge: String(parsed.badge || "Live LLM"),
          catalogId: SPATIAL_CATALOG_ID,
          dataModel: parsed.dataModel && typeof parsed.dataModel === "object" ? parsed.dataModel : {},
          steps: Array.isArray(parsed.steps) ? parsed.steps : [],
        };
        if (blueprint.steps.length === 0) {
          throw new Error("LLM returned empty steps");
        }
        return jsonResp({ mode: "llm", model: model || "qwen3.8-27b", blueprint }, 200, origin);
      } catch (err) {
        return jsonResp(
          {
            mode: "fallback",
            error: err?.message || String(err),
            blueprint: buildFallbackBlueprint(prompt),
          },
          200,
          origin
        );
      }
    }

    return jsonResp({ error: "Not Found" }, 404, origin);
  },
};
