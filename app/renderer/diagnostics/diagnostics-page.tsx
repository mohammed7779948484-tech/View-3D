/**
 * Diagnostics: the owner's one-click speed tests. "Test 3D speed" opens Pascal's window with a fixed test shop
 * of 60 real fixtures (speed-scene.ts) and measures how smoothly Pascal draws it (pascal/speed-meter.tsx);
 * "Test layout speed" times the automatic layout in its Web Worker.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sceneFileText } from '../pascal/project-scene';
import { webGpuReady } from '../pascal/webgpu-gate';
import type { GpuLike } from '../pascal/webgpu-gate';
import { bridge } from '../storage/bridge';
import { LayoutSpeedTest } from './layout-speed-test';
import { speedTestScene } from './speed-scene';

export function DiagnosticsPage({ onBack }: { onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const [noWebGpu, setNoWebGpu] = useState(false);

  async function test3d(): Promise<void> {
    if (!(await webGpuReady((navigator as Navigator & { gpu?: GpuLike }).gpu))) return setNoWebGpu(true);
    setNoWebGpu(false);
    const scene = speedTestScene();
    bridge().openPascal(sceneFileText({ nodes: scene.nodes, rootNodeIds: scene.rootNodeIds }), i18n.language === 'ar' ? 'ar' : 'en', 'speed-test');
  }

  return (
    <section className="diagnostics">
      <h2>{t('diagnostics.title')}</h2>
      <p className="hint">{t('diagnostics.intro')}</p>
      <div className="actions">
        <button type="button" className="primary" onClick={() => void test3d()}>
          {t('diagnostics.run')}
        </button>
        <button type="button" onClick={onBack}>
          {t('diagnostics.back')}
        </button>
      </div>
      {noWebGpu && <p role="alert">{t('pascal.noWebGpu')}</p>}
      <LayoutSpeedTest />
    </section>
  );
}
