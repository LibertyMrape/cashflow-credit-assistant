import { BAND_COLORS, pct } from "@/lib/format";
import type { ScoreOut } from "@/lib/types";

import { BandBadge } from "./shared";

const CX = 120;
const CY = 120;
const R = 96;
const BANDS: [number, number, string][] = [
  [300, 540, "E"],
  [540, 600, "D"],
  [600, 660, "C"],
  [660, 720, "B"],
  [720, 850, "A"],
];

function point(score: number, min: number, max: number) {
  const t = Math.min(1, Math.max(0, (score - min) / (max - min)));
  const theta = Math.PI * (1 - t);
  return { x: CX + R * Math.cos(theta), y: CY - R * Math.sin(theta) };
}

function arc(from: number, to: number, min: number, max: number) {
  const a = point(from, min, max);
  const b = point(to, min, max);
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${R} ${R} 0 0 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

export function ScoreGauge({ score }: { score: ScoreOut }) {
  const { min_score: min, max_score: max } = score;
  const color = BAND_COLORS[score.band] ?? "#5d6879";
  const marker = point(score.score, min, max);

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 240 140" className="w-full max-w-[280px]" role="img" aria-label={`Credit score ${score.score}`}>
        {BANDS.map(([lo, hi, band]) => (
          <path
            key={band}
            d={arc(lo, hi, min, max)}
            stroke={BAND_COLORS[band]}
            strokeOpacity={0.2}
            strokeWidth={18}
            fill="none"
          />
        ))}
        <path d={arc(min, score.score, min, max)} stroke={color} strokeWidth={18} strokeLinecap="round" fill="none" />
        <circle cx={marker.x} cy={marker.y} r={11} fill="var(--card)" stroke={color} strokeWidth={4} />
        <text x={CX} y={CY - 22} textAnchor="middle" className="fill-foreground" style={{ fontSize: 44, fontWeight: 700 }}>
          {score.score}
        </text>
        <text x={CX} y={CY + 2} textAnchor="middle" className="fill-muted-foreground" style={{ fontSize: 12 }}>
          out of {max}
        </text>
        <text x={CX - R} y={CY + 18} textAnchor="middle" className="fill-muted-foreground" style={{ fontSize: 10 }}>
          {min}
        </text>
        <text x={CX + R} y={CY + 18} textAnchor="middle" className="fill-muted-foreground" style={{ fontSize: 10 }}>
          {max}
        </text>
      </svg>
      <div className="mt-1 flex items-center gap-2">
        <BandBadge band={score.band} />
        <span className="text-sm font-medium text-foreground">{score.band_label}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Estimated probability of default: <span className="font-semibold text-foreground">{pct(score.probability_of_default, 1)}</span>
      </p>
    </div>
  );
}
