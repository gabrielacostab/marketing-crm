import { brlShort, monthLabel } from "@/lib/format";

/** Gráfico de barras agrupadas em SVG puro (zero JS no cliente). */
export function BarChart({ data, series }: { data: { label: string; values: number[] }[]; series: { name: string; color: string }[] }) {
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  const H = 180;
  const groupW = 100 / data.length;
  const barW = (groupW * 0.62) / series.length;
  return (
    <div>
      <svg viewBox={`0 0 100 ${H / 2 + 14}`} preserveAspectRatio="none" className="h-52 w-full" role="img" aria-label="Gráfico de barras">
        {[0.25, 0.5, 0.75, 1].map((t) => (
          <line key={t} x1="0" x2="100" y1={(H / 2) * (1 - t)} y2={(H / 2) * (1 - t)} stroke="#e2e8f0" strokeWidth="0.15" />
        ))}
        {data.map((d, i) =>
          d.values.map((v, j) => {
            const h = (v / max) * (H / 2 - 4);
            const x = i * groupW + groupW * 0.19 + j * barW;
            return (
              <rect key={`${i}-${j}`} x={x} y={H / 2 - h} width={barW * 0.92} height={Math.max(h, 0.3)} rx="0.6" fill={series[j]!.color}>
                <title>{`${series[j]!.name}: ${brlShort(v)}`}</title>
              </rect>
            );
          }),
        )}
      </svg>
      <div className="-mt-3 grid text-center text-xs text-slate-500" style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)` }}>
        {data.map((d) => <span key={d.label}>{d.label.match(/^\d{4}-\d{2}$/) ? monthLabel(d.label) : d.label}</span>)}
      </div>
      <div className="mt-3 flex gap-4 text-xs text-slate-600">
        {series.map((s) => (
          <span key={s.name} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

export function HBar({ value, max, color = "#4f5bf0" }: { value: number; max: number; color?: string }) {
  return (
    <div className="h-2 w-full rounded-full bg-slate-100">
      <div className="h-2 rounded-full" style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%`, background: color }} />
    </div>
  );
}
