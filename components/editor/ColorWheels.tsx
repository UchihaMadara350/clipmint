"use client";
import { useCallback, useRef } from "react";
import type { WheelsParams } from "./color";

interface ColorWheelsProps {
  value: WheelsParams;
  onChange: (patch: Partial<WheelsParams>) => void;
  onBeginEdit: () => void; // call once when a drag interaction starts (for undo history)
}

type Zone = "sh" | "mid" | "hi";

const ZONES: { zone: Zone; label: string }[] = [
  { zone: "sh", label: "Shadows" },
  { zone: "mid", label: "Midtones" },
  { zone: "hi", label: "Highlights" },
];

// Hue ring: full 360 sweep of hues at full saturation / 50% lightness.
// A radial black mask over the top would fade saturation toward the center,
// but an SVG <radialGradient> overlay is cheap and keeps it a true wheel:
// here we keep it simple with a second inner circle rendered by CSS
// (mask is optional — the crosshair + puck position already convey sat).
const CONIC = `conic-gradient(from 0deg, ${[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]
  .map((h) => `hsl(${h}, 100%, 50%)`)
  .join(", ")}, hsl(360, 100%, 50%))`;

const SIZE = 116;
const R = SIZE / 2;

function fmtSigned(n: number): string {
  return `${n >= 0 ? "+" : ""}${Math.round(n)}`;
}

function Wheel({
  hue,
  sat,
  luma,
  label,
  onHueSat,
  onLuma,
  onBeginEdit,
}: {
  hue: number;
  sat: number;
  luma: number;
  label: string;
  onHueSat: (hue: number, sat: number) => void;
  onLuma: (luma: number) => void;
  onBeginEdit: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const pointToHueSat = useCallback((clientX: number, clientY: number) => {
    const el = ref.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    const maxR = rect.width / 2;
    const angle = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const s = Math.min(1, Math.max(0, dist / maxR)) * 100;
    return { hue: Math.round(angle), sat: Math.round(s) };
  }, []);

  const handleDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onBeginEdit();
      dragging.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = pointToHueSat(e.clientX, e.clientY);
      if (p) onHueSat(p.hue, p.sat);
    },
    [onBeginEdit, onHueSat, pointToHueSat]
  );

  const handleMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragging.current) return;
      const p = pointToHueSat(e.clientX, e.clientY);
      if (p) onHueSat(p.hue, p.sat);
    },
    [onHueSat, pointToHueSat]
  );

  const handleUp = useCallback(() => {
    dragging.current = false;
  }, []);

  const handleDoubleClick = useCallback(() => {
    onBeginEdit();
    onHueSat(hue, 0); // reset saturation, keep hue
  }, [onBeginEdit, onHueSat, hue]);

  // Puck position: angle = hue (0° = up, clockwise), radius = sat/100 * maxR
  const theta = (hue * Math.PI) / 180 - Math.PI / 2;
  const puckDist = (sat / 100) * (R - 8);
  const puckX = R + puckDist * Math.cos(theta);
  const puckY = R + puckDist * Math.sin(theta);

  return (
    <div className="border border-zinc-800 bg-zinc-900/60 rounded-xl p-2.5 flex flex-col items-center gap-2">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
        {label}
      </div>
      <div
        ref={ref}
        className="relative cursor-crosshair touch-none select-none"
        style={{ width: SIZE, height: SIZE }}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onDoubleClick={handleDoubleClick}
        role="slider"
        aria-label={`${label} hue and saturation`}
        aria-valuetext={`hue ${Math.round(hue)} degrees, saturation ${Math.round(sat)} percent`}
      >
        {/* conic hue ring */}
        <div
          className="absolute inset-0"
          style={{ borderRadius: 9999, background: CONIC }}
        />
        {/* saturation dark mask: darker toward the center so saturation grows outward */}
        <div
          className="absolute inset-0"
          style={{
            borderRadius: 9999,
            background:
              "radial-gradient(circle, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0) 72%)",
          }}
        />
        {/* crosshair */}
        <svg
          className="absolute inset-0 pointer-events-none"
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
        >
          <line x1={R} y1={0} x2={R} y2={SIZE} stroke="rgba(255,255,255,0.25)" strokeWidth="1" />
          <line x1={0} y1={R} x2={SIZE} y2={R} stroke="rgba(255,255,255,0.25)" strokeWidth="1" />
          <circle
            cx={R}
            cy={R}
            r={R - 1}
            fill="none"
            stroke="rgba(255,255,255,0.35)"
            strokeWidth="1"
          />
          {/* puck */}
          <circle
            cx={puckX}
            cy={puckY}
            r={7}
            fill={`hsl(${hue}, 100%, 55%)`}
            stroke="#fff"
            strokeWidth={2}
          />
        </svg>
      </div>
      <input
        type="range"
        min={-100}
        max={100}
        step={1}
        value={luma}
        onPointerDown={onBeginEdit}
        onChange={(e) => onLuma(Number(e.target.value))}
        className="w-full accent-blue-600"
        aria-label={`${label} luminance`}
      />
      <div className="text-[11px] tabular-nums text-zinc-400">
        H {Math.round(hue)}°&nbsp; S {Math.round(sat)}&nbsp; L {fmtSigned(luma)}
      </div>
    </div>
  );
}

export default function ColorWheels({ value, onChange, onBeginEdit }: ColorWheelsProps) {
  const zoneSetters = (zone: Zone) => ({
    onHueSat: (hue: number, sat: number) => {
      const p = `${zone}Hue`;
      const s = `${zone}Sat`;
      onChange({ [p]: hue, [s]: sat } as Partial<WheelsParams>);
    },
    onLuma: (luma: number) => {
      onChange({ [`${zone}Luma`]: luma } as Partial<WheelsParams>);
    },
  });

  return (
    <div className="flex flex-wrap items-stretch justify-center gap-2.5">
      {ZONES.map(({ zone, label }) => {
        const { onHueSat, onLuma } = zoneSetters(zone);
        return (
          <Wheel
            key={zone}
            label={label}
            hue={value[`${zone}Hue` as keyof WheelsParams] as number}
            sat={value[`${zone}Sat` as keyof WheelsParams] as number}
            luma={value[`${zone}Luma` as keyof WheelsParams] as number}
            onHueSat={onHueSat}
            onLuma={onLuma}
            onBeginEdit={onBeginEdit}
          />
        );
      })}
    </div>
  );
}
