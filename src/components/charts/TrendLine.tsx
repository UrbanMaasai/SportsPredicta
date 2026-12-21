import { useEffect, useState } from "react";
import * as d3 from "./d3";
import { C, useD3 } from "./useD3";

export interface Series {
  name: string;
  color: string;
  /** `hollow` points render as open circles (e.g. modelled rather than observed values). */
  values: { x: number; y: number; hollow?: boolean }[];
}

/** Multi-series line chart with a labelled y-axis and optional x tick formatter. */
export function TrendLine({
  series,
  width: fallbackWidth = 560,
  height: baseHeight = 180,
  yDomain,
  xFormat,
  yFormat = (v) => String(v),
  label,
}: {
  series: Series[];
  width?: number;
  height?: number;
  yDomain?: [number, number];
  xFormat?: (v: number) => string;
  yFormat?: (v: number) => string;
  label: string;
}) {
  // Draw at the width the chart really has, so axis labels stay readable on a phone instead of being scaled
  // down from a desktop-sized drawing. `width` is the size used until the space is measured.
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? fallbackWidth;
  // Taller when wide, shorter when narrow, within limits, so the shape stays readable at any size.
  const height = Math.round(baseHeight * Math.min(1.6, Math.max(0.8, width / fallbackWidth)));
  const ref = useD3(
    (svg) => {
      const m = { t: 10, r: 12, b: 22, l: 40 };
      const all = series.flatMap((s) => s.values);
      if (all.length === 0) return;
      const x = d3.scaleLinear().domain(d3.extent(all, (d) => d.x) as [number, number]).range([m.l, width - m.r]);
      const ext = yDomain ?? (d3.extent(all, (d) => d.y) as [number, number]);
      const pad = yDomain ? 0 : (ext[1] - ext[0]) * 0.1 || 0.1;
      const y = d3.scaleLinear().domain([ext[0] - pad, ext[1] + pad]).nice().range([height - m.b, m.t]);
      const yAxis = svg.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat((v) => yFormat(Number(v))).tickSize(-(width - m.l - m.r)));
      yAxis.select(".domain").remove();
      yAxis.selectAll("line").attr("stroke", C.line);
      yAxis.selectAll("text").attr("fill", C.ink3).attr("font-family", "JetBrains Mono").attr("font-size", 10);
      const xAxis = svg
        .append("g")
        .attr("transform", `translate(0,${height - m.b})`)
        // x values are always whole (legs, rounds, slips): never label a half step.
        .call(d3.axisBottom(x).tickValues(x.ticks(Math.min(8, all.length)).filter(Number.isInteger)).tickFormat((v) => (xFormat ? xFormat(Number(v)) : String(v))).tickSize(0).tickPadding(8));
      xAxis.select(".domain").attr("stroke", C.line);
      xAxis.selectAll("text").attr("fill", C.ink3).attr("font-family", "JetBrains Mono").attr("font-size", 10);
      for (const s of series) {
        svg
          .append("path")
          .datum(s.values)
          .attr("fill", "none")
          .attr("stroke", s.color)
          .attr("stroke-width", 2)
          .attr("d", d3.line<{ x: number; y: number }>().x((d) => x(d.x)).y((d) => y(d.y)).curve(d3.curveMonotoneX));
        svg
          .append("g")
          .selectAll("circle")
          .data(s.values)
          .join("circle")
          .attr("cx", (d) => x(d.x))
          .attr("cy", (d) => y(d.y))
          .attr("r", (d) => (d.hollow ? 2 : 3))
          .attr("fill", (d) => (d.hollow ? C.surface : s.color))
          .attr("stroke", s.color)
          .attr("stroke-width", (d) => (d.hollow ? 1 : 0))
          .append("title")
          .text((d) => `${s.name}: ${yFormat(d.y)}`);
      }
    },
    [JSON.stringify(series), width, height, yDomain?.join(",")],
  );
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      // The content box: clientWidth would include the container's padding and overstate the space.
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setMeasured((cur) => (cur !== null && Math.abs(cur - w) < 4 ? cur : w));
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, [ref]);
  return <svg ref={ref} viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={label} />;
}
