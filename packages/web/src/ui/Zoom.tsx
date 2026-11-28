import { useEffect, useState } from 'react';

const KEY = 'egblock.zoom';
const MIN = 70;
const MAX = 150;
const STEP = 10;

function load(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return v >= MIN && v <= MAX ? v : 100;
  } catch {
    return 100;
  }
}

/** Applies the saved zoom level to the whole app. Shared by every screen. */
export function useZoom() {
  const [zoom, setZoom] = useState(load);
  useEffect(() => {
    document.documentElement.style.setProperty('--app-zoom', String(zoom / 100));
    try { localStorage.setItem(KEY, String(zoom)); } catch { /* storage unavailable */ }
  }, [zoom]);
  return {
    zoom,
    zoomIn: () => setZoom((z) => Math.min(z + STEP, MAX)),
    zoomOut: () => setZoom((z) => Math.max(z - STEP, MIN)),
    reset: () => setZoom(100),
  };
}

export function ZoomControl() {
  const { zoom, zoomIn, zoomOut, reset } = useZoom();
  return (
    <div className="zoom" role="group" aria-label="حجم الشاشة">
      <button onClick={zoomOut} disabled={zoom <= MIN} title="تصغير">−</button>
      <button className="zoom-level" onClick={reset} title="الحجم الطبيعي">{zoom}%</button>
      <button onClick={zoomIn} disabled={zoom >= MAX} title="تكبير">+</button>
    </div>
  );
}
