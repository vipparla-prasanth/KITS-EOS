import { useState, useId } from 'react';
import { Layers } from 'lucide-react';

export interface SessionStatusDistributionCardProps {
  totalParticipants: number;
  inProgress: number;
  submitted: number;
  expired: number;
  terminated: number;
  className?: string;
  onStatusClick?: (status: 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED' | 'TERMINATED') => void;
}

function polarToCartesian(centerX: number, centerY: number, radius: number, angleInDegrees: number) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180.0;
  return {
    x: centerX + radius * Math.cos(angleInRadians),
    y: centerY + radius * Math.sin(angleInRadians),
  };
}

function describeDonutArc(
  x: number,
  y: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number
): string {
  const sweep = endAngle - startAngle;
  if (sweep <= 0.001) return '';
  const isFullCircle = sweep >= 359.99;
  const effectiveEnd = isFullCircle ? startAngle + 359.99 : endAngle;

  const startOuter = polarToCartesian(x, y, outerRadius, effectiveEnd);
  const endOuter = polarToCartesian(x, y, outerRadius, startAngle);
  const startInner = polarToCartesian(x, y, innerRadius, startAngle);
  const endInner = polarToCartesian(x, y, innerRadius, effectiveEnd);

  const largeArcFlag = sweep > 180 ? '1' : '0';

  return [
    'M', startOuter.x.toFixed(2), startOuter.y.toFixed(2),
    'A', outerRadius, outerRadius, 0, largeArcFlag, 0, endOuter.x.toFixed(2), endOuter.y.toFixed(2),
    'L', startInner.x.toFixed(2), startInner.y.toFixed(2),
    'A', innerRadius, innerRadius, 0, largeArcFlag, 1, endInner.x.toFixed(2), endInner.y.toFixed(2),
    'Z',
  ].join(' ');
}

export function SessionStatusDistributionCard({
  totalParticipants,
  inProgress,
  submitted,
  expired,
  terminated,
  className = '',
  onStatusClick,
}: SessionStatusDistributionCardProps) {
  const chartId = useId();
  const [hoveredStatus, setHoveredStatus] = useState<string | null>(null);

  const total = totalParticipants > 0 ? totalParticipants : inProgress + submitted + expired + terminated;

  const inProgressPct = total > 0 ? (inProgress * 100) / total : 0;
  const submittedPct = total > 0 ? (submitted * 100) / total : 0;
  const expiredPct = total > 0 ? (expired * 100) / total : 0;
  const terminatedPct = total > 0 ? (terminated * 100) / total : 0;

  // Slices configuration in authoritative display order
  const categories: Array<{
    id: 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED' | 'TERMINATED';
    label: string;
    count: number;
    pct: number;
    color: string;
  }> = [
    {
      id: 'IN_PROGRESS',
      label: 'In Progress',
      count: inProgress,
      pct: inProgressPct,
      color: '#F59E0B', // Orange
    },
    {
      id: 'SUBMITTED',
      label: 'Submitted / Completed',
      count: submitted,
      pct: submittedPct,
      color: '#10B981', // Emerald Green
    },
    {
      id: 'EXPIRED',
      label: 'Expired',
      count: expired,
      pct: expiredPct,
      color: '#64748B', // Slate
    },
    {
      id: 'TERMINATED',
      label: 'Terminated',
      count: terminated,
      pct: terminatedPct,
      color: '#EF4444', // Red
    },
  ];

  // SVG Geometry
  const size = 190;
  const center = size / 2;
  const outerR = 82;
  const innerR = 56;

  // Calculate arc angles for non-zero slices
  // Order: Submitted (primary green arc), Expired, Terminated, InProgress
  const orderedSlicesForArc = [
    categories[1], // Submitted
    categories[2], // Expired
    categories[3], // Terminated
    categories[0], // In Progress
  ];

  let currentAngle = 0;
  const arcPaths = orderedSlicesForArc.map((slice) => {
    if (slice.count <= 0 || total <= 0) {
      return { ...slice, pathD: '', startAngle: currentAngle, endAngle: currentAngle };
    }
    const sweep = (slice.count / total) * 360;
    const startA = currentAngle;
    const endA = currentAngle + sweep;
    currentAngle = endA;

    return {
      ...slice,
      pathD: describeDonutArc(center, center, outerR, innerR, startA, endA),
      startAngle: startA,
      endAngle: endA,
    };
  });

  return (
    <div className={`bg-white rounded-3xl border border-[#E2E8F0] shadow-2xs p-5 sm:p-6 h-full flex flex-col justify-between ${className}`}>
      {/* Card Header matching reference image */}
      <div className="flex items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
            <Layers className="w-4 h-4 text-slate-700" />
            <span>Session Status Distribution</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Current attempt status across all participants
          </p>
        </div>

        <div className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#F0F7FF] text-[#0066CC] border border-[#BFDBFE] shrink-0 font-mono">
          {total} Participants
        </div>
      </div>

      {/* Card Body: Donut on Left, Dotted Alignment Leader List on Right */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-6 py-4 my-auto">
        {/* Donut SVG Ring */}
        <div className="relative shrink-0 w-[190px] h-[190px] flex items-center justify-center">
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="overflow-visible"
            role="img"
            aria-label={`Donut chart showing session status distribution for ${total} participants`}
          >
            {total === 0 ? (
              <circle
                cx={center}
                cy={center}
                r={(outerR + innerR) / 2}
                fill="none"
                stroke="#E2E8F0"
                strokeWidth={outerR - innerR}
                strokeDasharray="4 4"
              />
            ) : (
              arcPaths.map((slice) => {
                if (!slice.pathD) return null;
                const isHovered = hoveredStatus === slice.id;
                return (
                  <path
                    key={`${chartId}-${slice.id}`}
                    d={slice.pathD}
                    fill={slice.color}
                    className="transition-all duration-200 cursor-pointer"
                    style={{
                      transformOrigin: `${center}px ${center}px`,
                      transform: isHovered ? 'scale(1.03)' : 'scale(1)',
                      filter: isHovered ? 'drop-shadow(0 4px 8px rgba(0,0,0,0.15))' : 'none',
                    }}
                    onMouseEnter={() => setHoveredStatus(slice.id)}
                    onMouseLeave={() => setHoveredStatus(null)}
                    onClick={() => onStatusClick?.(slice.id)}
                  >
                    <title>{`${slice.label}: ${slice.count} (${slice.pct.toFixed(1)}%)`}</title>
                  </path>
                );
              })
            )}
          </svg>

          {/* Center Hole: Total Number & "PARTICIPANTS" label */}
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
            <span className="text-3xl font-black font-mono text-slate-900 tracking-tight leading-none">
              {total}
            </span>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mt-1">
              PARTICIPANTS
            </span>
          </div>
        </div>

        {/* Breakdown List with Colored Dots & Dotted Leader Lines */}
        <div className="flex-1 w-full space-y-3 pl-0 sm:pl-2">
          {categories.map((cat) => {
            const isHovered = hoveredStatus === cat.id;
            return (
              <div
                key={cat.id}
                className={`flex items-baseline justify-between text-xs py-1 px-1.5 rounded-lg transition-colors cursor-pointer ${
                  isHovered ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                }`}
                onMouseEnter={() => setHoveredStatus(cat.id)}
                onMouseLeave={() => setHoveredStatus(null)}
                onClick={() => onStatusClick?.(cat.id)}
              >
                {/* Dot & Category Name */}
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span className={`font-semibold ${isHovered ? 'text-slate-900 font-bold' : 'text-slate-700'}`}>
                    {cat.label}
                  </span>
                </div>

                {/* Dotted Leader Line */}
                <div className="flex-1 mx-2 border-b border-dotted border-slate-300 min-w-4 translate-y-[-3px]" />

                {/* Count & Percentage in Bold Font */}
                <div className="font-mono shrink-0 text-right">
                  <span className="font-bold text-slate-900">{cat.count}</span>
                  <span className="text-slate-500 text-[11px] ml-1">
                    ({cat.pct.toFixed(1)}%)
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default SessionStatusDistributionCard;
