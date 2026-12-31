'use client';

import type { Storyboard } from '@/lib/schemas';
import { buildSceneTimings } from '@/lib/scene-renderer';
import { formatTimecode } from '@/lib/utils';

/**
 * Editorial SVG scene-flow diagram styled after cathrynlavery/diagram-design.
 * Clean hierarchy, crisp orthogonal connectors, zero generic boxes.
 */
export function PipelineDiagram({
  storyboard,
  activeSceneIndex,
  onSelectScene,
}: {
  storyboard: Storyboard;
  activeSceneIndex: number;
  onSelectScene: (index: number, startSec: number) => void;
}) {
  const timings = buildSceneTimings(storyboard);
  const total = timings[timings.length - 1]?.endSec || storyboard.totalDurationSec;

  const nodeW = 166;
  const nodeH = 82;
  const gap = 36;
  const padX = 24;
  const padY = 24;
  const svgW = Math.max(760, padX * 2 + timings.length * nodeW + Math.max(0, timings.length - 1) * gap);
  const svgH = padY * 2 + nodeH + 46;

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-[var(--fg)]">
            Scene Flow Diagram
          </h3>
          <p className="text-xs text-[var(--fg-muted)]">
            Click any beat to jump the preview player to that timestamp.
          </p>
        </div>
        <span className="font-mono-code text-xs text-[var(--fg-muted)]">
          {timings.length} beats · {formatTimecode(total)} total · {storyboard.selectedLook}
        </span>
      </div>

      <div className="overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="h-auto w-full min-w-[680px]"
          role="img"
          aria-label="Storyboard sequence diagram"
        >
          <defs>
            <marker
              id="snow-arrow"
              markerWidth="8"
              markerHeight="8"
              refX="6"
              refY="4"
              orient="auto"
            >
              <path d="M0,1 L7,4 L0,7 z" fill="var(--accent)" />
            </marker>
          </defs>

          {/* Timeline rail */}
          <line
            x1={padX}
            y1={svgH - 22}
            x2={svgW - padX}
            y2={svgH - 22}
            stroke="var(--border)"
            strokeWidth="2"
          />

          {timings.map((t, idx) => {
            const x = padX + idx * (nodeW + gap);
            const y = padY;
            const active = idx === activeSceneIndex;
            const cx = x + nodeW / 2;

            return (
              <g key={t.scene.id}>
                {idx < timings.length - 1 && (
                  <>
                    <line
                      x1={x + nodeW}
                      y1={y + nodeH / 2}
                      x2={x + nodeW + gap - 4}
                      y2={y + nodeH / 2}
                      stroke="var(--accent)"
                      strokeWidth="1.75"
                      strokeOpacity="0.65"
                      markerEnd="url(#snow-arrow)"
                    />
                    <text
                      x={x + nodeW + gap / 2}
                      y={y + nodeH / 2 - 10}
                      textAnchor="middle"
                      fill="var(--fg-muted)"
                      fontSize="9.5"
                      fontFamily="var(--font-mono), monospace"
                    >
                      {t.scene.transition}
                    </text>
                  </>
                )}

                <g
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectScene(idx, t.startSec)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectScene(idx, t.startSec);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    x={x}
                    y={y}
                    width={nodeW}
                    height={nodeH}
                    rx="10"
                    fill={active ? 'var(--accent-soft)' : 'var(--surface-muted)'}
                    stroke={active ? 'var(--accent)' : 'var(--border)'}
                    strokeWidth={active ? '2' : '1.2'}
                  />
                  <rect
                    x={x + 12}
                    y={y + 12}
                    width="22"
                    height="3"
                    rx="1.5"
                    fill={active ? 'var(--accent)' : 'var(--fg-muted)'}
                  />
                  <text
                    x={x + nodeW - 12}
                    y={y + 17}
                    textAnchor="end"
                    fill={active ? 'var(--accent)' : 'var(--fg-muted)'}
                    fontSize="10"
                    fontFamily="var(--font-mono), monospace"
                  >
                    {t.durationSec}s
                  </text>
                  <text
                    x={x + 12}
                    y={y + 39}
                    fill="var(--fg)"
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="var(--font-display), system-ui, sans-serif"
                  >
                    {t.scene.title.length > 18
                      ? `${t.scene.title.slice(0, 17)}…`
                      : t.scene.title}
                  </text>
                  <text
                    x={x + 12}
                    y={y + 60}
                    fill="var(--fg-muted)"
                    fontSize="10.5"
                    fontFamily="var(--font-mono), monospace"
                  >
                    {t.scene.layout}
                  </text>
                </g>

                {/* Vertical drop tick to timeline */}
                <line
                  x1={cx}
                  y1={y + nodeH}
                  x2={cx}
                  y2={svgH - 22}
                  stroke={active ? 'var(--accent)' : 'var(--border)'}
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={cx}
                  cy={svgH - 22}
                  r={active ? 4.5 : 3}
                  fill={active ? 'var(--accent)' : 'var(--fg-muted)'}
                />
                <text
                  x={cx}
                  y={svgH - 5}
                  textAnchor="middle"
                  fill={active ? 'var(--accent)' : 'var(--fg-muted)'}
                  fontSize="10"
                  fontFamily="var(--font-mono), monospace"
                >
                  {formatTimecode(t.startSec)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
