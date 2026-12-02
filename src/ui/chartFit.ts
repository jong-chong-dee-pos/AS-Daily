import { useEffect, useRef, useState } from 'react';
import { fmtNum } from './format';

/**
 * Full numbers on charts (no "k"): values from 1,000 up are whole numbers with commas,
 * smaller ones (per-pcs figures, percentages) keep their decimals.
 */
export const fmtFull = (v: number, digits: number) => fmtNum(v, Math.abs(v) >= 1000 ? 0 : digits);

/** Width in px of a 12px semibold value label (digits, commas, %, minus). */
export const labelWidth = (s: string) => Math.ceil(s.length * 7.4) + 4;

/** Widest label among the values the formatter produces. */
export const widestLabel = (vals: unknown[], fmt: (v: number) => string) =>
  Math.max(0, ...vals.filter((v): v is number => typeof v === 'number').map((v) => labelWidth(fmt(v))));

/** Width of a Y axis whose biggest tick is about `max`. */
export const axisWidth = (max: number, fmt: (v: number) => string) => Math.max(40, labelWidth(fmt(niceCeil(max))) + 8);
const niceCeil = (v: number) => {
  const a = Math.abs(v);
  if (!a) return 0;
  const p = 10 ** Math.floor(Math.log10(a));
  return Math.ceil(a / p) * p * Math.sign(v);
};

/** Live width of an element (0 until measured), for laying out value labels. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * Whether labels above the bars must stand upright: always when bars share a column,
 * otherwise when the widest label would not fit its column (with 6px to spare).
 */
export const needsUpright = (paired: boolean, widest: number, plotWidth: number, columns: number) =>
  paired || (plotWidth > 0 && columns > 0 && widest > plotWidth / columns - 6);
