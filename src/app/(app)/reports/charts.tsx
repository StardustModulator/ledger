"use client";

import { sankey as layoutSankey, sankeyLinkHorizontal } from "d3-sankey";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

/** Fixed colour order; a slice beyond the seventh must already be folded into "Other". */
export const SERIES = [1, 2, 3, 4, 5, 6, 7].map((n) => `var(--series-${n})`);
export const colorAt = (index: number, name?: string) =>
  name?.startsWith("Other") ? "var(--series-other)" : (SERIES[index] ?? "var(--series-other)");

const axis = { fontSize: 11, fill: "var(--muted)" };
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function TooltipBox({
  title,
  lines,
}: {
  title?: string;
  lines: { label: string; value: string; color?: string }[];
}) {
  return (
    <div className="border-border bg-elevated shadow-card rounded-lg border px-3 py-2 text-xs">
      {title && <p className="text-text mb-1 font-medium">{title}</p>}
      {lines.map((l) => (
        <p key={l.label} className="text-muted flex items-center gap-2">
          {l.color && <span className="size-2 rounded-full" style={{ background: l.color }} />}
          <span>{l.label}</span>
          <span className="num text-text ml-auto pl-3 font-medium">{l.value}</span>
        </p>
      ))}
    </div>
  );
}

export type Slice = { name: string; value: number; label: string; share: number };

/** Donut with a legend that carries name, amount and share (identity is never colour alone). */
export function Donut({ data, total }: { data: Slice[]; total: string }) {
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div
        className="relative size-52 shrink-0"
        role="img"
        aria-label={`Spending by category, total ${total}`}
      >
        <ResponsiveContainer>
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="100%"
              paddingAngle={data.length > 1 ? 1.5 : 0}
              stroke="var(--surface)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {data.map((d, i) => (
                <Cell key={d.name} fill={colorAt(i, d.name)} />
              ))}
            </Pie>
            <Tooltip
              content={({ payload }) => {
                const d = payload?.[0]?.payload as Slice | undefined;
                return d ? (
                  <TooltipBox lines={[{ label: d.name, value: `${d.label} · ${d.share}%` }]} />
                ) : null;
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-muted text-xs">Total</p>
            <p className="num text-lg font-semibold">{total}</p>
          </div>
        </div>
      </div>
      <ul className="grid w-full gap-1.5 text-sm">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: colorAt(i, d.name) }}
            />
            <span className="min-w-0 flex-1 truncate">{d.name}</span>
            <span className="num text-muted">{d.share}%</span>
            <span className="num w-24 text-right font-medium">{d.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type BarDatum = { name: string } & Record<string, number | string>;

/** Vertical bars for one or two series sharing one axis. */
export function Bars({
  data,
  series,
  ariaLabel,
}: {
  data: BarDatum[];
  series: { key: string; label: string; color: string }[];
  ariaLabel: string;
}) {
  return (
    <div>
      <div className="h-56" role="img" aria-label={ariaLabel}>
        <ResponsiveContainer>
          <BarChart
            data={data}
            barGap={2}
            barCategoryGap="28%"
            margin={{ top: 8, right: 4, left: -12, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 4" />
            <XAxis
              dataKey="name"
              tick={axis}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
            />
            <YAxis
              tick={axis}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => compact.format(v)}
              width={48}
            />
            <Tooltip
              cursor={{ fill: "var(--elevated)" }}
              content={({ payload, label }) =>
                payload?.length ? (
                  <TooltipBox
                    title={String(label)}
                    lines={series.map((s) => ({
                      label: s.label,
                      value: String((payload[0].payload as BarDatum)[`${s.key}Label`] ?? ""),
                      color: s.color,
                    }))}
                  />
                ) : null
              }
            />
            {series.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                fill={s.color}
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {series.length > 1 && (
        <ul className="text-muted mt-2 flex flex-wrap gap-4 text-xs">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: s.color }} /> {s.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TrendLine({
  data,
  ariaLabel,
}: {
  data: { name: string; value: number; label: string }[];
  ariaLabel: string;
}) {
  return (
    <div className="h-56" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 4" />
          <XAxis
            dataKey="name"
            tick={axis}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            minTickGap={24}
          />
          <YAxis
            tick={axis}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => compact.format(v)}
            width={48}
            domain={["auto", "auto"]}
          />
          <Tooltip
            cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3" }}
            content={({ payload, label }) =>
              payload?.length ? (
                <TooltipBox
                  title={String(label)}
                  lines={[
                    { label: "Net worth", value: (payload[0].payload as { label: string }).label },
                  ]}
                />
              ) : null
            }
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="var(--series-1)"
            strokeWidth={2}
            dot={
              data.length <= 14
                ? { r: 3, fill: "var(--series-1)", stroke: "var(--surface)", strokeWidth: 2 }
                : false
            }
            activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

type SNode = { id: string; name: string; side: "source" | "hub" | "target"; label: string };
type SLink = { source: string; target: string; value: number; label: string };

/** Income → spending flow. Every band is labelled with its name and amount. */
export function SankeyChart({ nodes, links }: { nodes: SNode[]; links: SLink[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 400;
  const height = Math.max(
    240,
    Math.max(
      nodes.filter((n) => n.side === "source").length,
      nodes.filter((n) => n.side === "target").length,
    ) * 44,
  );
  const graph = layoutSankey<SNode, SLink>()
    .nodeId((d) => d.id)
    .nodeWidth(10)
    .nodePadding(14)
    .extent([
      [104, 6],
      [width - 104, height - 6],
    ])({ nodes: nodes.map((n) => ({ ...n })), links: links.map((l) => ({ ...l })) });
  const path = sankeyLinkHorizontal();
  const targets = nodes.filter((n) => n.side === "target");

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mx-auto w-full max-w-xl"
        role="img"
        aria-label="Flow of money from income sources to spending groups"
      >
        {graph.links.map((link, i) => {
          const target = link.target as SNode & { id: string };
          const source = link.source as SNode & { id: string };
          const outIndex = targets.findIndex((n) => n.id === target.id);
          // Income is green; drawing on savings is neutral; each spending group keeps its series colour.
          const color =
            source.name === "From savings"
              ? "var(--muted)"
              : source.side === "source" || target.name === "Saved"
                ? "var(--positive)"
                : colorAt(outIndex);
          return (
            <path
              key={i}
              d={path(link as never) ?? undefined}
              fill="none"
              stroke={color}
              strokeWidth={Math.max(1.5, link.width ?? 1)}
              strokeOpacity={hover === null ? 0.4 : hover === i ? 0.75 : 0.15}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <title>{`${source.name} → ${target.name}: ${link.label}`}</title>
            </path>
          );
        })}
        {graph.nodes.map((node) => {
          const left = node.side === "source";
          const mid = ((node.y0 ?? 0) + (node.y1 ?? 0)) / 2;
          return (
            <g key={node.id}>
              <rect
                x={node.x0}
                y={node.y0}
                width={(node.x1 ?? 0) - (node.x0 ?? 0)}
                height={Math.max(2, (node.y1 ?? 0) - (node.y0 ?? 0))}
                rx={3}
                fill={node.side === "hub" ? "var(--muted)" : "var(--text)"}
                opacity={node.side === "hub" ? 0.5 : 0.75}
              />
              {node.side !== "hub" && (
                <text
                  x={left ? (node.x0 ?? 0) - 8 : (node.x1 ?? 0) + 8}
                  y={mid}
                  textAnchor={left ? "end" : "start"}
                  dominantBaseline="middle"
                  fontSize="11"
                >
                  <tspan fill="var(--text)" fontWeight="500">
                    {node.name.length > 16 ? `${node.name.slice(0, 15)}…` : node.name}
                  </tspan>
                  <tspan
                    x={left ? (node.x0 ?? 0) - 8 : (node.x1 ?? 0) + 8}
                    dy="13"
                    fill="var(--muted)"
                  >
                    {node.label}
                  </tspan>
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const HEAT = [
  "var(--elevated)",
  "color-mix(in srgb, var(--series-1) 25%, var(--surface))",
  "color-mix(in srgb, var(--series-1) 50%, var(--surface))",
  "color-mix(in srgb, var(--series-1) 75%, var(--surface))",
  "var(--series-1)",
];

/** One month per block, Monday-first; darker = more spent that day (one hue, light → dark). */
export function HeatCalendar({
  months,
}: {
  months: {
    label: string;
    offset: number;
    days: { day: number; level: 0 | 1 | 2 | 3 | 4; title: string }[];
  }[];
}) {
  return (
    <div>
      <div className="flex flex-wrap gap-5">
        {months.map((m) => (
          <div key={m.label}>
            <p className="text-muted mb-1.5 text-xs font-medium">{m.label}</p>
            <div
              className="grid grid-cols-7 gap-1"
              role="img"
              aria-label={`Daily spending, ${m.label}`}
            >
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                <span key={`head-${i}`} className="text-muted text-center text-[10px]">
                  {d}
                </span>
              ))}
              {Array.from({ length: m.offset }, (_, i) => (
                <span key={`pad-${i}`} className="size-5" />
              ))}
              {m.days.map((d) => (
                <span
                  key={d.day}
                  title={d.title}
                  className="size-5 rounded"
                  style={{ background: HEAT[d.level] }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="text-muted mt-3 flex items-center gap-1.5 text-xs">
        Less
        {HEAT.map((c, i) => (
          <span key={i} className="size-3 rounded-sm" style={{ background: c }} />
        ))}
        More
      </p>
    </div>
  );
}
