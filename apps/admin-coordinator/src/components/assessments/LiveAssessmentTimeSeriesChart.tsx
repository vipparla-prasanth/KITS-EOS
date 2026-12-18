import { useState, useMemo, useId } from 'react';
import { TrendingUp, Clock } from 'lucide-react';
import type { Assessment } from '@kits-eos/shared';

export interface AssessmentAttemptLike {
  id: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED' | 'TERMINATED' | string;
  created_at?: string;
  started_at?: string;
  submitted_at?: string | null;
  deadline?: string | null;
  updated_at?: string;
}

export interface LiveAssessmentTimeSeriesChartProps {
  assessment: Assessment | null;
  attempts: AssessmentAttemptLike[];
  isLive?: boolean;
  className?: string;
}

export interface TimeSeriesPoint {
  timeLabel: string;
  timestamp: number;
  inProgress: number;
  submitted: number;
  expiredOrTerminated: number;
  totalActive: number;
}

/**
 * Derives a continuous time-series of candidate attempts across the examination window.
 * Handles both active live testing and final closed assessment audit states.
 * Standardizes on 9 evenly distributed checkpoints matching institutional dashboards.
 */
export function deriveAssessmentTimeSeries(
  assessment: Assessment | null,
  attempts: AssessmentAttemptLike[],
  pointCount = 9
): TimeSeriesPoint[] {
  const formatTime = (ms: number) => {
    return new Date(ms).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  if (!attempts || attempts.length === 0) {
    // Generate empty baseline window
    const now = Date.now();
    const start = assessment?.start_time ? new Date(assessment.start_time).getTime() : now - 3600000;
    const end = assessment?.end_time ? new Date(assessment.end_time).getTime() : now;
    const effectiveEnd = Math.max(start + 1800000, end);
    const step = (effectiveEnd - start) / (pointCount - 1);

    return Array.from({ length: pointCount }, (_, i) => {
      const t = start + i * step;
      return {
        timeLabel: formatTime(t),
        timestamp: t,
        inProgress: 0,
        submitted: 0,
        expiredOrTerminated: 0,
        totalActive: 0,
      };
    });
  }

  // Determine examination temporal boundaries
  const attemptStarts = attempts
    .map((a) => (a.started_at ? new Date(a.started_at).getTime() : new Date(a.created_at || 0).getTime()))
    .filter((t) => t > 0);

  const attemptEnds = attempts
    .map((a) => (a.submitted_at ? new Date(a.submitted_at).getTime() : a.updated_at ? new Date(a.updated_at).getTime() : 0))
    .filter((t) => t > 0);

  const asmStart = assessment?.start_time ? new Date(assessment.start_time).getTime() : 0;
  const asmEnd = assessment?.end_time ? new Date(assessment.end_time).getTime() : 0;
  const isClosed = assessment?.status === 'CLOSED';

  const windowStart = asmStart > 0 && attemptStarts.length > 0
    ? Math.min(asmStart, ...attemptStarts)
    : attemptStarts.length > 0
    ? Math.min(...attemptStarts)
    : Date.now() - 3600000;

  let windowEnd: number;
  if (isClosed) {
    windowEnd = Math.max(
      asmEnd > 0 ? asmEnd : 0,
      ...attemptEnds,
      ...attemptStarts
    );
  } else {
    windowEnd = Math.max(Date.now(), asmEnd > 0 ? asmEnd : Date.now());
  }

  // Ensure window is at least 15 minutes long to avoid single-point collapse
  if (windowEnd <= windowStart) {
    windowEnd = windowStart + 15 * 60 * 1000;
  }

  const step = (windowEnd - windowStart) / (pointCount - 1);
  const points: TimeSeriesPoint[] = [];

  for (let i = 0; i < pointCount; i++) {
    const t = i === pointCount - 1 ? windowEnd : windowStart + i * step;
    let inProgress = 0;
    let submitted = 0;
    let expiredOrTerminated = 0;

    for (const att of attempts) {
      const startT = att.started_at ? new Date(att.started_at).getTime() : new Date(att.created_at || 0).getTime();
      const endT = att.submitted_at ? new Date(att.submitted_at).getTime() : 0;

      if (startT <= t) {
        if (att.status === 'SUBMITTED') {
          if (endT > 0 && endT <= t) {
            submitted++;
          } else {
            inProgress++;
          }
        } else if (att.status === 'EXPIRED' || att.status === 'TERMINATED') {
          const termT = endT > 0 ? endT : att.deadline ? new Date(att.deadline).getTime() : 0;
          if (termT > 0 && termT <= t) {
            expiredOrTerminated++;
          } else {
            inProgress++;
          }
        } else if (att.status === 'IN_PROGRESS') {
          inProgress++;
        }
      }
    }

    // On final point, clamp strictly to authoritative state counts
    if (i === pointCount - 1) {
      inProgress = attempts.filter((a) => a.status === 'IN_PROGRESS').length;
      submitted = attempts.filter((a) => a.status === 'SUBMITTED').length;
      expiredOrTerminated = attempts.filter(
        (a) => a.status === 'EXPIRED' || a.status === 'TERMINATED'
      ).length;
    }

    points.push({
      timeLabel: formatTime(t),
      timestamp: t,
      inProgress,
      submitted,
      expiredOrTerminated,
      totalActive: inProgress + submitted + expiredOrTerminated,
    });
  }

  return points;
}

/**
 * Calculates human-friendly Y-axis tick intervals (e.g. 0, 5, 10, 15, 20, 25, 30).
 */
export function computeYTicks(maxCount: number): { ticks: number[]; max: number } {
  const targetMax = Math.max(maxCount, 5);
  let ceiling = Math.ceil(targetMax / 5) * 5;
  if (ceiling === targetMax && targetMax % 5 === 0) {
    ceiling += 5;
  }

  let step = 5;
  if (ceiling <= 10) step = 2;
  else if (ceiling <= 30) step = 5;
  else if (ceiling <= 60) step = 10;
  else if (ceiling <= 150) step = 25;
  else step = Math.ceil(ceiling / 5 / 10) * 10;

  ceiling = Math.ceil(ceiling / step) * step;

  const ticks: number[] = [];
  for (let v = 0; v <= ceiling; v += step) {
    ticks.push(v);
  }
  return { ticks, max: ceiling };
}

/**
 * Builds a smooth Catmull-Rom cubic spline path with monotonic clamping.
 * Guarantees that the curve passes through every point and never dips below 0 or overshoots.
 */
function buildSmoothLinePath(points: { x: number; y: number }[], bottomY: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;

  const k = 0.25;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    let cp1x = p1.x + (p2.x - p0.x) * k;
    let cp1y = p1.y + (p2.y - p0.y) * k;
    let cp2x = p2.x - (p3.x - p1.x) * k;
    let cp2y = p2.y - (p3.y - p1.y) * k;

    // Monotonic clamping
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);
    cp1y = Math.min(Math.max(cp1y, minY), maxY);
    cp2y = Math.min(Math.max(cp2y, minY), maxY);

    if (bottomY !== undefined) {
      cp1y = Math.min(cp1y, bottomY);
      cp2y = Math.min(cp2y, bottomY);
    }

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildSmoothAreaPath(points: { x: number; y: number }[], bottomY: number): string {
  if (points.length === 0) return '';
  const linePath = buildSmoothLinePath(points, bottomY);
  const firstX = points[0].x.toFixed(1);
  const lastX = points[points.length - 1].x.toFixed(1);
  const bY = bottomY.toFixed(1);
  return `${linePath} L ${lastX} ${bY} L ${firstX} ${bY} Z`;
}

export function LiveAssessmentTimeSeriesChart({
  assessment,
  attempts,
  isLive: _isLive = false,
  className = '',
}: LiveAssessmentTimeSeriesChartProps) {
  const chartId = useId();
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  // 9 data points exactly matching the approved layout
  const data = useMemo(() => {
    return deriveAssessmentTimeSeries(assessment, attempts, 9);
  }, [assessment, attempts]);

  // Compute maximum count and dynamic Y-axis ticks
  const { ticks: yTicks, max: yMax } = useMemo(() => {
    const rawMax = Math.max(
      ...data.map((d) => Math.max(d.submitted, d.inProgress, d.expiredOrTerminated)),
      0
    );
    return computeYTicks(rawMax);
  }, [data]);

  // SVG Geometry Dimensions
  const svgWidth = 680;
  const svgHeight = 250;
  const padLeft = 36;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 38;

  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;
  const bottomY = padTop + chartH;

  const getX = (idx: number) => padLeft + (idx / Math.max(1, data.length - 1)) * chartW;
  const getY = (val: number) => padTop + chartH - (val / Math.max(1, yMax)) * chartH;

  // Build point coordinate arrays
  const submittedPoints = useMemo(() => data.map((d, i) => ({ x: getX(i), y: getY(d.submitted) })), [data, yMax]);
  const inProgressPoints = useMemo(() => data.map((d, i) => ({ x: getX(i), y: getY(d.inProgress) })), [data, yMax]);
  const expiredPoints = useMemo(() => data.map((d, i) => ({ x: getX(i), y: getY(d.expiredOrTerminated) })), [data, yMax]);

  // Generate cubic spline path strings
  const submittedPath = useMemo(() => buildSmoothLinePath(submittedPoints, bottomY), [submittedPoints, bottomY]);
  const submittedArea = useMemo(() => buildSmoothAreaPath(submittedPoints, bottomY), [submittedPoints, bottomY]);

  const inProgressPath = useMemo(() => buildSmoothLinePath(inProgressPoints, bottomY), [inProgressPoints, bottomY]);
  const inProgressArea = useMemo(() => buildSmoothAreaPath(inProgressPoints, bottomY), [inProgressPoints, bottomY]);

  const expiredPath = useMemo(() => buildSmoothLinePath(expiredPoints, bottomY), [expiredPoints, bottomY]);
  const expiredArea = useMemo(() => buildSmoothAreaPath(expiredPoints, bottomY), [expiredPoints, bottomY]);

  const activeHoverPoint = hoverIndex !== null && data[hoverIndex] ? data[hoverIndex] : null;

  return (
    <div className={`bg-white rounded-3xl border border-[#E2E8F0] shadow-2xs p-5 sm:p-6 h-full flex flex-col justify-between ${className}`}>
      {/* Card Header matching reference image */}
      <div className="flex items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-slate-700" />
            <span>Candidate Status Timeline</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time progression of candidate attempts during the assessment
          </p>
        </div>

        {assessment && (
          <div className="px-3 py-1 rounded-full text-xs font-bold bg-[#F0F7FF] text-[#0066CC] border border-[#BFDBFE] shrink-0 truncate max-w-[260px]">
            {assessment.title}
          </div>
        )}
      </div>

      {/* SVG Multi-Series Line Chart */}
      <div className="relative pt-3 pb-1 my-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-auto overflow-visible select-none"
          onMouseLeave={() => setHoverIndex(null)}
          role="img"
          aria-label="Candidate Status Timeline multi-series line chart"
        >
          <defs>
            {/* Emerald Green Area Gradient */}
            <linearGradient id={`${chartId}-submitted-grad`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
            </linearGradient>

            {/* Orange Area Gradient */}
            <linearGradient id={`${chartId}-inprogress-grad`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.0" />
            </linearGradient>

            {/* Red Area Gradient */}
            <linearGradient id={`${chartId}-expired-grad`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#EF4444" stopOpacity="0.10" />
              <stop offset="100%" stopColor="#EF4444" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines & Y-Axis Labels */}
          {yTicks.map((val) => {
            const y = getY(val);
            return (
              <g key={val}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgWidth - padRight}
                  y2={y}
                  stroke="#F1F5F9"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="text-[11px] fill-slate-500 font-mono font-semibold"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Subtle Area Fills Beneath Lines */}
          <path d={submittedArea} fill={`url(#${chartId}-submitted-grad)`} />
          <path d={inProgressArea} fill={`url(#${chartId}-inprogress-grad)`} />
          <path d={expiredArea} fill={`url(#${chartId}-expired-grad)`} />

          {/* Smooth Continuous Spline Lines */}
          {/* 1. Submitted & Finalized (Green) */}
          <path
            d={submittedPath}
            fill="none"
            stroke="#10B981"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 2. In Progress (Orange) */}
          <path
            d={inProgressPath}
            fill="none"
            stroke="#F59E0B"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 3. Terminated / Expired (Red) */}
          <path
            d={expiredPath}
            fill="none"
            stroke="#EF4444"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Circular Ring Data Points on Every Checkpoint */}
          {/* Submitted Data Points */}
          {submittedPoints.map((pt, i) => (
            <circle
              key={`sub-pt-${i}`}
              cx={pt.x}
              cy={pt.y}
              r="4"
              fill="#FFFFFF"
              stroke="#10B981"
              strokeWidth="2.5"
              className="transition-transform duration-200"
            />
          ))}

          {/* In Progress Data Points */}
          {inProgressPoints.map((pt, i) => (
            <circle
              key={`inp-pt-${i}`}
              cx={pt.x}
              cy={pt.y}
              r="4"
              fill="#FFFFFF"
              stroke="#F59E0B"
              strokeWidth="2.5"
              className="transition-transform duration-200"
            />
          ))}

          {/* Expired / Terminated Data Points */}
          {expiredPoints.map((pt, i) => (
            <circle
              key={`exp-pt-${i}`}
              cx={pt.x}
              cy={pt.y}
              r="4"
              fill="#FFFFFF"
              stroke="#EF4444"
              strokeWidth="2.5"
              className="transition-transform duration-200"
            />
          ))}

          {/* Hover Crosshair & Enlarged Ring Halos */}
          {hoverIndex !== null && activeHoverPoint && (
            <g pointerEvents="none">
              <line
                x1={getX(hoverIndex)}
                y1={padTop}
                x2={getX(hoverIndex)}
                y2={bottomY}
                stroke="#94A3B8"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle
                cx={getX(hoverIndex)}
                cy={getY(activeHoverPoint.submitted)}
                r="7"
                fill="none"
                stroke="#10B981"
                strokeWidth="2"
                opacity="0.8"
              />
              <circle
                cx={getX(hoverIndex)}
                cy={getY(activeHoverPoint.inProgress)}
                r="7"
                fill="none"
                stroke="#F59E0B"
                strokeWidth="2"
                opacity="0.8"
              />
              <circle
                cx={getX(hoverIndex)}
                cy={getY(activeHoverPoint.expiredOrTerminated)}
                r="7"
                fill="none"
                stroke="#EF4444"
                strokeWidth="2"
                opacity="0.8"
              />
            </g>
          )}

          {/* Transparent Mouse Target Columns */}
          {data.map((_, i) => {
            const x = getX(i);
            const colWidth = chartW / Math.max(1, data.length - 1);
            return (
              <rect
                key={`col-${i}`}
                x={x - colWidth / 2}
                y={padTop}
                width={colWidth}
                height={chartH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIndex(i)}
              />
            );
          })}

          {/* X-Axis Timestamps */}
          {data.map((d, i) => (
            <text
              key={`x-label-${i}`}
              x={getX(i)}
              y={svgHeight - 12}
              textAnchor="middle"
              className="text-[10px] fill-slate-500 font-mono font-medium"
            >
              {d.timeLabel}
            </text>
          ))}
        </svg>

        {/* Hover Floating Tooltip */}
        {hoverIndex !== null && activeHoverPoint && (
          <div
            className="absolute pointer-events-none transform -translate-x-1/2 z-20 bg-slate-900/95 text-white p-3 rounded-2xl shadow-xl backdrop-blur-sm border border-slate-700/60 text-xs space-y-1.5 min-w-[180px]"
            style={{
              left: `${(getX(hoverIndex) / svgWidth) * 100}%`,
              top: '12px',
            }}
          >
            <div className="flex items-center justify-between border-b border-slate-700/80 pb-1 font-mono text-[11px] text-slate-300">
              <span className="flex items-center gap-1 font-bold text-white">
                <Clock className="w-3 h-3 text-cyan-400" />
                <span>{activeHoverPoint.timeLabel}</span>
              </span>
              <span className="font-bold text-slate-400 font-mono">{activeHoverPoint.totalActive} Active</span>
            </div>

            <div className="space-y-1 pt-0.5 text-[11px]">
              <div className="flex justify-between items-center text-emerald-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                  <span>Submitted & Finalized:</span>
                </span>
                <span className="font-bold font-mono">{activeHoverPoint.submitted}</span>
              </div>
              <div className="flex justify-between items-center text-amber-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                  <span>In Progress:</span>
                </span>
                <span className="font-bold font-mono">{activeHoverPoint.inProgress}</span>
              </div>
              <div className="flex justify-between items-center text-rose-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
                  <span>Terminated / Expired:</span>
                </span>
                <span className="font-bold font-mono">{activeHoverPoint.expiredOrTerminated}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Legend Below Chart matching reference image */}
      <div className="flex flex-wrap items-center justify-center gap-6 pt-3 border-t border-slate-100 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full border-2 border-[#10B981] bg-white inline-block shrink-0" />
          <span className="font-semibold text-slate-700">Submitted & Finalized</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full border-2 border-[#F59E0B] bg-white inline-block shrink-0" />
          <span className="font-semibold text-slate-700">In-Progress Testing</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full border-2 border-[#EF4444] bg-white inline-block shrink-0" />
          <span className="font-semibold text-slate-700">Terminated / Expired</span>
        </div>
      </div>
    </div>
  );
}

export const CandidateStatusTimeline = LiveAssessmentTimeSeriesChart;
export default LiveAssessmentTimeSeriesChart;
