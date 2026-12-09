/**
 * The owner's 3D speed proof on Pascal's viewer (TEAM_RULES: 30 fps on the laptop's integrated graphics).
 * Measured as in decisions/0008: each frame Pascal draws starts with `GPUCanvasContext.getCurrentTexture()`,
 * so the time between those calls is the frame time. After a warm-up the meter records for at least 5 s and 30
 * frames (a software renderer in CI draws about 2 frames a second) and
 * shows the typical (median) and slowest 5 % (p95) frame time, the frame count and the graphics adapter.
 * Pascal draws only when something changes, so, like the hand-orbited measurement of 0008, the camera keeps
 * turning: Pascal's own `camera-controls:orbit-cw` event (a 90 degree animated turn) every half second.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { emitter } from '@pascal-app/core';

const WARM_UP_MS = 2000;
/** A frame slower than this is under 30 frames per second (decisions/0008). */
const SMOOTH_FRAME_MS = 33.4;
/** How often the camera is told to turn again while measuring (each turn animates for longer than this). */
const ORBIT_EVERY_MS = 500;
/** Recording lasts at least this long and until at least MIN_FRAMES frames, but never longer than MAX_MEASURE_MS. */
const MEASURE_MS = 5000;
const MIN_FRAMES = 30;
const MAX_MEASURE_MS = 60_000;
const CHECK_EVERY_MS = 250;
/** The slowest share of frames reported: 95th percentile. */
const SLOW_SHARE = 0.95;

type Result = { medianMs: number; p95Ms: number; frames: number; gpu: string };
type GpuInfo = { vendor?: string; architecture?: string; device?: string; description?: string };
type GpuLike = { requestAdapter(): Promise<{ info?: GpuInfo } | null> };
const NO_INFO: GpuInfo = {};
type ContextProto = { getCurrentTexture: (...args: unknown[]) => unknown };

const percentile = (sorted: readonly number[], share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(share * (sorted.length - 1)))]!;
const round = (ms: number): number => Math.round(ms * 10) / 10;

async function gpuName(): Promise<string> {
  const adapter = await (navigator as Navigator & { gpu?: GpuLike }).gpu?.requestAdapter();
  const info = adapter?.info ?? NO_INFO;
  const name = [info.vendor, info.architecture, info.device, info.description].filter((part) => part !== undefined && part !== '').join(' ');
  return name === '' ? 'unknown' : name;
}

/** Counts Pascal's drawn frames once `ready` is true; renders the result when done. */
export function SpeedMeter({ ready }: { ready: boolean }) {
  const { t } = useTranslation();
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    if (!ready) return;
    const proto = (globalThis as { GPUCanvasContext?: { prototype: ContextProto } }).GPUCanvasContext?.prototype;
    if (proto === undefined) return;
    const original = proto.getCurrentTexture;
    const stamps: number[] = [];
    let recording = false;
    proto.getCurrentTexture = function (this: unknown, ...args: unknown[]) {
      if (recording) stamps.push(performance.now());
      return original.apply(this, args);
    };
    const orbit = setInterval(() => emitter.emit('camera-controls:orbit-cw', undefined), ORBIT_EVERY_MS);
    let began = 0;
    const finish = (): void => {
      recording = false;
      clearInterval(orbit);
      clearInterval(check);
      proto.getCurrentTexture = original;
      const deltas = stamps.slice(1).map((t, i) => t - stamps[i]!).sort((a, b) => a - b);
      void gpuName().then((gpu) =>
        setResult(deltas.length === 0 ? { medianMs: 0, p95Ms: 0, frames: 0, gpu } : { medianMs: round(percentile(deltas, 0.5)), p95Ms: round(percentile(deltas, SLOW_SHARE)), frames: stamps.length, gpu }),
      );
    };
    const start = setTimeout(() => {
      recording = true;
      began = performance.now();
    }, WARM_UP_MS);
    const check = setInterval(() => {
      if (!recording) return;
      const elapsed = performance.now() - began;
      if ((elapsed >= MEASURE_MS && stamps.length >= MIN_FRAMES) || elapsed >= MAX_MEASURE_MS) finish();
    }, CHECK_EVERY_MS);
    return () => {
      clearInterval(orbit);
      clearInterval(check);
      clearTimeout(start);
      proto.getCurrentTexture = original;
    };
  }, [ready]);

  const box = { position: 'absolute', zIndex: 50, insetInlineStart: 12, insetBlockStart: 12, padding: 12, background: '#18181b', color: '#fafafa', borderRadius: 8 } as const;
  if (result === null) return <p role="status" style={box}>{t('diagnostics.measuring')}</p>;
  return (
    <dl data-testid="speed-results" data-median-ms={result.medianMs} data-p95-ms={result.p95Ms} data-frames={result.frames} data-gpu={result.gpu} style={box}>
      <dt>{t('diagnostics.gpu')}</dt>
      <dd>{result.gpu}</dd>
      <dt>{t('diagnostics.median')}</dt>
      <dd dir="ltr">{result.medianMs} ms</dd>
      <dt>{t('diagnostics.p95')}</dt>
      <dd dir="ltr">{result.p95Ms} ms</dd>
      <dt>{t('diagnostics.frames')}</dt>
      <dd dir="ltr">{result.frames}</dd>
      <dd>{t(result.frames > 0 && result.p95Ms <= SMOOTH_FRAME_MS ? 'diagnostics.pass' : 'diagnostics.fail')} {t('diagnostics.photo')}</dd>
    </dl>
  );
}
