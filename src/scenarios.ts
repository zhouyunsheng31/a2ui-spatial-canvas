import { SPATIAL_CATALOG_ID } from './catalog';

export interface SurfaceBlueprint {
  surfaceId: string;
  title: string;
  badge: string;
  catalogId?: string;
  dataModel: Record<string, any>;
  /** Progressive steps: each item is a batch of component definitions appended to root's children */
  steps: Array<{
    rootChildId?: string;
    components: Array<Record<string, any>>;
  }>;
}

export function buildWelcomeBlueprint(): SurfaceBlueprint {
  return {
    surfaceId: 'hub-welcome',
    title: '官方 @a2ui/react v1.0 空间中枢',
    badge: 'Official SDK',
    catalogId: SPATIAL_CATALOG_ID,
    dataModel: {
      intro:
        '本画布由 Google 官方 **`@a2ui/web_core` + `@a2ui/react`** 驱动渲染，内置官方 v1.0 基础目录全部 18 种标准组件，并扩展了自定义 `SpatialMetric` 指标卡。',
      step1: false,
      step2: false,
      step3: false,
      region: ['nrt'],
    },
    steps: [
      {
        rootChildId: 'w_intro',
        components: [{ id: 'w_intro', component: 'Text', text: { '@path': '/intro' }, variant: 'body' }],
      },
      {
        rootChildId: 'w_tabs',
        components: [
          {
            id: 'w_tabs',
            component: 'Tabs',
            tabs: [
              { title: '体验清单', child: 'tab_checklist' },
              { title: '节点偏好', child: 'tab_region' },
            ],
          },
          {
            id: 'tab_checklist',
            component: 'Column',
            children: ['chk_1', 'chk_2', 'chk_3'],
          },
          { id: 'chk_1', component: 'CheckBox', label: '点下方「微服务三联面板」看官方组件流式生长 + 自动收镜', value: { '@path': '/step1' } },
          { id: 'chk_2', component: 'CheckBox', label: '生成途中滚轮缩放或拖拽背景，体验手动让权不抢镜', value: { '@path': '/step2' } },
          { id: 'chk_3', component: 'CheckBox', label: '打开右上角「协议与 WebMCP 台」实测 6 个空间工具', value: { '@path': '/step3' } },
          {
            id: 'tab_region',
            component: 'ChoicePicker',
            label: '首选 Cloudflare 边缘测试节点',
            variant: 'mutuallyExclusive',
            options: [
              { label: '东京 (NRT)', value: 'nrt' },
              { label: '新加坡 (SIN)', value: 'sin' },
              { label: '美西 (SJC)', value: 'sjc' },
            ],
            value: { '@path': '/region' },
          },
        ],
      },
      {
        rootChildId: 'w_div',
        components: [{ id: 'w_div', component: 'Divider', axis: 'horizontal' }],
      },
      {
        rootChildId: 'w_btn',
        components: [
          { id: 'w_btn_txt', component: 'Text', text: '触发官方 Action 事件 → 向右派生子卡片' },
          {
            id: 'w_btn',
            component: 'Button',
            child: 'w_btn_txt',
            variant: 'primary',
            action: {
              event: {
                name: 'spawn_demo_child',
                context: {
                  region: { '@path': '/region' },
                  step1: { '@path': '/step1' },
                },
              },
            },
          },
        ],
      },
    ],
  };
}

export function buildCloudArchScenario(): Array<{ blueprint: SurfaceBlueprint; edgeLabel?: string; dir?: 'right' | 'below' }> {
  const tag = Date.now().toString(36).slice(-3);
  return [
    {
      blueprint: {
        surfaceId: `cf-edge-${tag}`,
        title: '1. Cloudflare 边缘网关配置',
        badge: 'Workers',
        catalogId: SPATIAL_CATALOG_ID,
        dataModel: {
          qps: 180,
          route: '/api/v1/stream',
          waf: true,
        },
        steps: [
          {
            rootChildId: 'e_desc',
            components: [
              {
                id: 'e_desc',
                component: 'Text',
                text: '使用官方 `Slider`、`TextField`、`CheckBox` 与扩展 `SpatialMetric` 实时联动测算边缘吞吐。',
                variant: 'caption',
              },
            ],
          },
          {
            rootChildId: 'e_slider',
            components: [{ id: 'e_slider', component: 'Slider', label: '预估峰值并发 (req/s)', min: 20, max: 600, value: { '@path': '/qps' } }],
          },
          {
            rootChildId: 'e_metric',
            components: [
              {
                id: 'e_metric',
                component: 'SpatialMetric',
                label: '日均边缘请求估算',
                value: { '@path': '/qps' },
                multiplier: 86.4,
                unit: 'k / day',
                badge: '0ms 冷启动',
              },
            ],
          },
          {
            rootChildId: 'e_tf',
            components: [{ id: 'e_tf', component: 'TextField', label: 'A2UI 流式路由路径', value: { '@path': '/route' }, placeholder: '/api/v1/stream' }],
          },
          {
            rootChildId: 'e_chk',
            components: [{ id: 'e_chk', component: 'CheckBox', label: '开启自动速率限制与边缘缓存', value: { '@path': '/waf' } }],
          },
          {
            rootChildId: 'e_btn',
            components: [
              { id: 'e_btn_lbl', component: 'Text', text: '基于当前参数派生 WAF 防护策略卡' },
              {
                id: 'e_btn',
                component: 'Button',
                child: 'e_btn_lbl',
                variant: 'primary',
                action: {
                  event: {
                    name: 'derive_waf_policy',
                    context: { qps: { '@path': '/qps' }, route: { '@path': '/route' }, waf: { '@path': '/waf' } },
                  },
                },
              },
            ],
          },
        ],
      },
    },
    {
      edgeLabel: 'D1 SQL 绑定',
      dir: 'right',
      blueprint: {
        surfaceId: `cf-d1-${tag}`,
        title: '2. D1 边缘数据库容量规划',
        badge: 'D1 SQLite',
        catalogId: SPATIAL_CATALOG_ID,
        dataModel: {
          days: 30,
          mode: ['read_replica'],
        },
        steps: [
          {
            rootChildId: 'd_desc',
            components: [
              { id: 'd_desc', component: 'Text', text: '拖动日志保留天数，通过官方 `GenericBinder` 实时刷新预估体积。', variant: 'caption' },
            ],
          },
          {
            rootChildId: 'd_slider',
            components: [{ id: 'd_slider', component: 'Slider', label: '快照保留天数', min: 7, max: 90, value: { '@path': '/days' } }],
          },
          {
            rootChildId: 'd_metric',
            components: [
              {
                id: 'd_metric',
                component: 'SpatialMetric',
                label: '预估 D1 占用空间',
                value: { '@path': '/days' },
                multiplier: 2.5,
                unit: 'MB',
                badge: 'Free 5GB',
              },
            ],
          },
          {
            rootChildId: 'd_pick',
            components: [
              {
                id: 'd_pick',
                component: 'ChoicePicker',
                label: '一致性读写模式',
                variant: 'mutuallyExclusive',
                options: [
                  { label: '全球只读副本加速', value: 'read_replica' },
                  { label: '主库强一致直写', value: 'primary_only' },
                ],
                value: { '@path': '/mode' },
              },
            ],
          },
        ],
      },
    },
    {
      edgeLabel: '监控闭环',
      dir: 'below',
      blueprint: {
        surfaceId: `cf-obs-${tag}`,
        title: '3. WebMCP 边缘可观测面板',
        badge: 'Observability',
        catalogId: SPATIAL_CATALOG_ID,
        dataModel: {
          sampleRate: 25,
          enableTrace: true,
          enableAlert: false,
        },
        steps: [
          {
            rootChildId: 'o_tabs',
            components: [
              {
                id: 'o_tabs',
                component: 'Tabs',
                tabs: [
                  { title: '采样策略', child: 'o_tab1' },
                  { title: '告警开关', child: 'o_tab2' },
                ],
              },
              {
                id: 'o_tab1',
                component: 'Column',
                children: ['o_sl', 'o_m'],
              },
              { id: 'o_sl', component: 'Slider', label: '链路追踪采样率 (%)', min: 5, max: 100, value: { '@path': '/sampleRate' } },
              {
                id: 'o_m',
                component: 'SpatialMetric',
                label: '预计每日 Trace 条数',
                value: { '@path': '/sampleRate' },
                multiplier: 1.8,
                unit: '万条',
                badge: 'Workers Logs',
              },
              {
                id: 'o_tab2',
                component: 'Column',
                children: ['o_c1', 'o_c2'],
              },
              { id: 'o_c1', component: 'CheckBox', label: '记录 WebMCP 工具执行耗时', value: { '@path': '/enableTrace' } },
              { id: 'o_c2', component: 'CheckBox', label: 'P99 超 150ms 触发 Webhook 告警', value: { '@path': '/enableAlert' } },
            ],
          },
        ],
      },
    },
  ];
}

export function buildTripScenario(): Array<{ blueprint: SurfaceBlueprint; edgeLabel?: string; dir?: 'right' | 'below' }> {
  const tag = Date.now().toString(36).slice(-3);
  return [
    {
      blueprint: {
        surfaceId: `trip-main-${tag}`,
        title: '关西 5 日漫游交互控制台',
        badge: 'Itinerary',
        catalogId: SPATIAL_CATALOG_ID,
        dataModel: {
          days: 5,
          pace: ['balanced'],
          kyoto: true,
          uji: false,
          osaka: false,
        },
        steps: [
          {
            rootChildId: 't_sl',
            components: [{ id: 't_sl', component: 'Slider', label: '行程天数', min: 2, max: 10, value: { '@path': '/days' } }],
          },
          {
            rootChildId: 't_m',
            components: [
              {
                id: 't_m',
                component: 'SpatialMetric',
                label: '参考预算估算 (按 ¥18,000/天)',
                value: { '@path': '/days' },
                multiplier: 18000,
                unit: 'JPY',
                badge: '双人可调',
              },
            ],
          },
          {
            rootChildId: 't_pick',
            components: [
              {
                id: 't_pick',
                component: 'ChoicePicker',
                label: '出行节奏偏好',
                variant: 'mutuallyExclusive',
                options: [
                  { label: '悠闲散步', value: 'relaxed' },
                  { label: '经典均衡', value: 'balanced' },
                  { label: '特种兵打卡', value: 'intense' },
                ],
                value: { '@path': '/pace' },
              },
            ],
          },
          {
            rootChildId: 't_chk_col',
            components: [
              { id: 't_chk_col', component: 'Column', children: ['tc1', 'tc2', 'tc3'] },
              { id: 'tc1', component: 'CheckBox', label: '京都伏见稻荷清晨错峰巡礼', value: { '@path': '/kyoto' } },
              { id: 'tc2', component: 'CheckBox', label: '宇治平等院与抹茶工坊', value: { '@path': '/uji' } },
              { id: 'tc3', component: 'CheckBox', label: '大阪中之岛美术馆夜游', value: { '@path': '/osaka' } },
            ],
          },
          {
            rootChildId: 't_btn',
            components: [
              { id: 't_btn_l', component: 'Text', text: '派生行前装备与交通卡核对单' },
              {
                id: 't_btn',
                component: 'Button',
                child: 't_btn_l',
                variant: 'primary',
                action: {
                  event: {
                    name: 'spawn_packing_card',
                    context: { days: { '@path': '/days' }, pace: { '@path': '/pace' } },
                  },
                },
              },
            ],
          },
        ],
      },
    },
    {
      edgeLabel: '交通联动',
      dir: 'right',
      blueprint: {
        surfaceId: `trip-rail-${tag}`,
        title: '关西城际铁路与接驳备注',
        badge: 'Transit',
        catalogId: SPATIAL_CATALOG_ID,
        dataModel: {
          hotel: '京都站八条口附近',
          icoca: true,
        },
        steps: [
          {
            rootChildId: 'r_desc',
            components: [
              { id: 'r_desc', component: 'Text', text: '填写落脚酒店后，Agent 可基于位置动态推荐机场 Haruka 特急与电铁换乘。', variant: 'caption' },
            ],
          },
          {
            rootChildId: 'r_tf',
            components: [{ id: 'r_tf', component: 'TextField', label: '住宿片区 / 酒店', value: { '@path': '/hotel' }, placeholder: '输入片区名称' }],
          },
          {
            rootChildId: 'r_cb',
            components: [{ id: 'r_cb', component: 'CheckBox', label: '已绑定 Apple Pay 西瓜卡 / ICOCA', value: { '@path': '/icoca' } }],
          },
        ],
      },
    },
  ];
}

export function buildAiOsScenario(): Array<{ blueprint: SurfaceBlueprint; edgeLabel?: string; dir?: 'right' | 'below' }> {
  const tag = Date.now().toString(36).slice(-3);
  return [
    {
      blueprint: {
        surfaceId: `webos-kernel-${tag}`,
        title: 'AI-Native WebOS 状态树内核舱',
        badge: 'Kernel',
        catalogId: SPATIAL_CATALOG_ID,
        dataModel: {
          agents: 4,
          sandboxMode: ['isolated'],
          snap: true,
          mcp: true,
        },
        steps: [
          {
            rootChildId: 'k_sl',
            components: [{ id: 'k_sl', component: 'Slider', label: '并发运行 Agent 容器数', min: 1, max: 12, value: { '@path': '/agents' } }],
          },
          {
            rootChildId: 'k_m',
            components: [
              {
                id: 'k_m',
                component: 'SpatialMetric',
                label: '状态树预估内存占用',
                value: { '@path': '/agents' },
                multiplier: 32,
                unit: 'MB',
                badge: '60fps 预算',
              },
            ],
          },
          {
            rootChildId: 'k_pick',
            components: [
              {
                id: 'k_pick',
                component: 'ChoicePicker',
                label: '容器隔离策略',
                variant: 'mutuallyExclusive',
                options: [
                  { label: 'Worker Isolate 轻量沙箱', value: 'isolated' },
                  { label: '共享内存高速总线', value: 'shared' },
                ],
                value: { '@path': '/sandboxMode' },
              },
            ],
          },
          {
            rootChildId: 'k_c1',
            components: [{ id: 'k_c1', component: 'CheckBox', label: '开启 document.modelContext 空间工具桥', value: { '@path': '/mcp' } }],
          },
          {
            rootChildId: 'k_c2',
            components: [{ id: 'k_c2', component: 'CheckBox', label: '自动将画布状态树快照同步至 D1', value: { '@path': '/snap' } }],
          },
          {
            rootChildId: 'k_btn',
            components: [
              { id: 'k_btn_t', component: 'Text', text: '派生子容器调试面板' },
              {
                id: 'k_btn',
                component: 'Button',
                child: 'k_btn_t',
                variant: 'primary',
                action: {
                  event: {
                    name: 'inspect_sub_container',
                    context: { agents: { '@path': '/agents' }, mode: { '@path': '/sandboxMode' } },
                  },
                },
              },
            ],
          },
        ],
      },
    },
  ];
}

export function buildCustomPromptBlueprint(promptText: string): SurfaceBlueprint {
  const clean = promptText.trim();
  const sid = 'custom-' + Date.now().toString(36).slice(-4);
  return {
    surfaceId: sid,
    title: clean.slice(0, 22),
    badge: 'A2UI v1.0',
    catalogId: SPATIAL_CATALOG_ID,
    dataModel: {
      level: 4,
      note: clean,
      mode: ['auto'],
      ready: true,
    },
    steps: [
      {
        rootChildId: 'u_desc',
        components: [
          {
            id: 'u_desc',
            component: 'Text',
            text: `已通过官方 \`MessageProcessor\` 为「**${clean}**」流式构建交互 Surface。`,
            variant: 'body',
          },
        ],
      },
      {
        rootChildId: 'u_sl',
        components: [{ id: 'u_sl', component: 'Slider', label: '规模 / 优先级权重', min: 1, max: 10, value: { '@path': '/level' } }],
      },
      {
        rootChildId: 'u_m',
        components: [
          {
            id: 'u_m',
            component: 'SpatialMetric',
            label: '动态预估产出分值',
            value: { '@path': '/level' },
            multiplier: 15,
            unit: 'pts',
            badge: '双向绑定',
          },
        ],
      },
      {
        rootChildId: 'u_tf',
        components: [{ id: 'u_tf', component: 'TextField', label: '核心主题 / 备注', value: { '@path': '/note' }, placeholder: '编辑内容实时同步至数据模型' }],
      },
      {
        rootChildId: 'u_cb',
        components: [{ id: 'u_cb', component: 'CheckBox', label: '允许 WebMCP 工具自动微调此面板', value: { '@path': '/ready' } }],
      },
      {
        rootChildId: 'u_btn',
        components: [
          { id: 'u_btn_l', component: 'Text', text: '基于此面板继续向右拆分执行子任务' },
          {
            id: 'u_btn',
            component: 'Button',
            child: 'u_btn_l',
            variant: 'primary',
            action: {
              event: {
                name: 'expand_custom_subtask',
                context: { level: { '@path': '/level' }, note: { '@path': '/note' } },
              },
            },
          },
        ],
      },
    ],
  };
}

export function buildActionDerivedBlueprint(actionName: string, contextObj: Record<string, any>): SurfaceBlueprint {
  const sid = 'act-' + Date.now().toString(36).slice(-4);
  const summaryLines = Object.entries(contextObj || {})
    .map(([k, v]) => `\`${k}\`: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');

  return {
    surfaceId: sid,
    title: `Action 派生 · ${actionName}`,
    badge: 'Event Spawn',
    catalogId: SPATIAL_CATALOG_ID,
    dataModel: {
      scale: 2,
      confirm: false,
      detail: summaryLines || '无附加上下文',
    },
    steps: [
      {
        rootChildId: 'a_txt',
        components: [
          {
            id: 'a_txt',
            component: 'Text',
            text: `上游官方组件触发了 \`${actionName}\` 动作，携带解析后的上下文：${summaryLines || '空'}`,
            variant: 'body',
          },
        ],
      },
      {
        rootChildId: 'a_sl',
        components: [{ id: 'a_sl', component: 'Slider', label: '冗余系数 / 副本数', min: 1, max: 5, value: { '@path': '/scale' } }],
      },
      {
        rootChildId: 'a_m',
        components: [
          {
            id: 'a_m',
            component: 'SpatialMetric',
            label: '分配算力单元',
            value: { '@path': '/scale' },
            multiplier: 12,
            unit: 'CU',
            badge: 'Live Sync',
          },
        ],
      },
      {
        rootChildId: 'a_cb',
        components: [{ id: 'a_cb', component: 'CheckBox', label: '确认写入下一次画布快照', value: { '@path': '/confirm' } }],
      },
    ],
  };
}
