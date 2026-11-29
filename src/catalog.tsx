import React from 'react';
import { z } from 'zod';
import { Catalog } from '@a2ui/web_core';
import { CommonSchemas } from '@a2ui/web_core/v1_0';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import { createComponentImplementation } from '@a2ui/react';

/**
 * Custom A2UI v1.0 Extension Component built with official createComponentImplementation + Zod schema.
 * Demonstrates extending Google's official Basic Catalog with domain-specific spatial KPI widgets.
 */
const SpatialMetricApi = {
  name: 'SpatialMetric',
  schema: z.object({
    label: CommonSchemas.DynamicString,
    value: CommonSchemas.DynamicNumber,
    multiplier: CommonSchemas.DynamicNumber.optional(),
    unit: CommonSchemas.DynamicString.optional(),
    badge: CommonSchemas.DynamicString.optional(),
  }),
};

export const SpatialMetric = createComponentImplementation(SpatialMetricApi, ({ props }) => {
  const raw = typeof props.value === 'number' ? props.value : 0;
  const mult = typeof props.multiplier === 'number' ? props.multiplier : 1;
  const computed = Math.round(raw * mult * 10) / 10;

  return (
    <div className="rounded-xl bg-slate-900/90 border border-slate-700/70 px-3.5 py-2.5 flex items-center justify-between gap-2 my-1">
      <div>
        <div className="text-[11px] text-slate-400">{props.label ?? '实时指标'}</div>
        <div className="text-base font-semibold text-sky-300 font-mono mt-0.5">
          {computed.toLocaleString()}
          {props.unit ? <span className="text-xs text-slate-400 ml-1">{props.unit}</span> : null}
        </div>
      </div>
      {props.badge ? (
        <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 font-mono">
          {props.badge}
        </span>
      ) : null}
    </div>
  );
});

export const SPATIAL_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/spatial-canvas/catalog.json';

/**
 * Official Basic Catalog (18 W3C standard A2UI v1.0 components) + SpatialMetric extension
 */
export const spatialCatalog = new Catalog(
  SPATIAL_CATALOG_ID,
  '1.0',
  [...Array.from(basicCatalog.components.values()), SpatialMetric] as any,
  Array.from(basicCatalog.functions.values()) as any
);

/**
 * Clean lightweight Markdown renderer passed to official @a2ui/react MarkdownComponentContext
 */
export const A2uiMarkdownView: React.FC<{ markdown: string }> = ({ markdown }) => {
  const text = markdown || '';
  if (text.startsWith('### ')) {
    return <h3 className="text-sm font-semibold text-white tracking-tight mb-1">{text.slice(4)}</h3>;
  }
  if (text.startsWith('## ')) {
    return <h2 className="text-base font-semibold text-white tracking-tight mb-1">{text.slice(3)}</h2>;
  }
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <p className="text-xs text-slate-200 leading-relaxed m-0">
      {parts.map((part, idx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={idx} className="font-semibold text-sky-200">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code key={idx} className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 font-mono text-[11px]">
              {part.slice(1, -1)}
            </code>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </p>
  );
};
