/**
 * Pascal's editor as the app's editor (plan step 4): it opens the project the main window handed over
 * (a saved scene, or a legacy design document built with Pascal's operations), or the L-shaped test shop
 * without one, and saves its scene through the main process. Retail findings run in Pascal's scene check.
 */
import { useEffect, useMemo, useState } from 'react';
import { parseCatalog } from '../../../src/catalog/index';
import type { Product } from '../../../src/core/index';
import { i18n } from './i18n';
import { RetailPanel } from './retail-panel';
import { getSceneDocument, useScene } from '@pascal-app/core';
import { Editor, getMovingNode, useInteractionScope } from '@pascal-app/editor';
import type { SceneGraph } from '@pascal-app/editor';
import { useViewer } from '@pascal-app/viewer';
import { fixtureRefOf, projectSnapshots, registerRetailChecks, retailFindings } from '../../../src/retail/index';
import type { PascalBridge } from '../../shared/project-api';
import { sceneFileText, sceneFromProjectText } from './project-scene';
import { watchDrops } from './snap-on-drop';
import { SpeedMeter } from './speed-meter';
import { webGpuReady } from './webgpu-gate';
import type { GpuLike } from './webgpu-gate';

type GpuState = 'checking' | 'ready' | 'missing';
type Nodes = Parameters<typeof retailFindings>[0];

/** WebGPU only (owner, 2026-11-13): Pascal would quietly fall back to WebGL, so it is not started without a device. */
const hasWebGpu = (): Promise<boolean> => webGpuReady((navigator as Navigator & { gpu?: GpuLike }).gpu);
const bridge = (): PascalBridge | undefined => (globalThis as { view3dPascal?: PascalBridge }).view3dPascal;

// New shop: no project handed over, so Pascal starts its own empty scene (site, building, level; null from onLoad).
async function loadProject(): Promise<SceneGraph | null> {
  const asked = await bridge()?.loadProject();
  if (asked) await i18n.changeLanguage(asked.language);
  if (!asked || asked.status === 'none') return null;
  const built = sceneFromProjectText(asked.text);
  if (!built.ok) throw new Error(built.message);
  return built.scene as unknown as SceneGraph;
}

async function loadProducts(): Promise<Product[]> {
  const loaded = await bridge()?.loadCatalog();
  if (!loaded || loaded.status !== 'loaded') return [];
  const parsed = parseCatalog(loaded.text);
  return parsed.ok ? parsed.catalog.products : [];
}

registerRetailChecks(() => projectSnapshots(useScene.getState().nodes as unknown as Nodes));
// Wall units dropped by hand go flush on their wall, inside the drop's undo step (owner, 2026-12-09).
watchDrops(useInteractionScope, () => getMovingNode());

// Pascal's own Settings panel (units, theme and the Export section: floor-plan PDF, GLB and other model files).
// The v2 layout shows it only for a host tab with id 'settings'; Pascal renders the panel itself.
const SIDEBAR_TABS = [{ id: 'settings', label: 'Settings', component: () => null }];

export function PascalHost() {
  const [gpu, setGpu] = useState<GpuState>('checking');
  const nodes = useScene((state) => state.nodes) as unknown as Nodes;
  // Read by the e2e tests: walls, fixtures and retail findings of the scene, and the unit Pascal shows.
  const walls = useMemo(() => Object.values(nodes).filter((node) => node.type === 'wall').length, [nodes]);
  const windows = useMemo(() => Object.values(nodes).filter((node) => node.type === 'window').length, [nodes]);
  const fixtures = useMemo(() => Object.values(nodes).filter((node) => fixtureRefOf(node) !== null).length, [nodes]);
  const findings = useMemo(() => retailFindings(nodes, projectSnapshots(nodes)).length, [nodes]);
  const unit = useViewer((state) => state.unit);
  const textures = useViewer((state) => state.textures);

  const [products, setProducts] = useState<Product[]>([]);
  // Diagnostics' 3D speed test: only the shop and the speed meter, no retail panel and no save.
  const [speedTest, setSpeedTest] = useState(false);
  useEffect(() => {
    void bridge()?.loadProject().then((asked) => setSpeedTest(asked.status === 'project' && asked.speedTest === true));
    void hasWebGpu().then((ok) => setGpu(ok ? 'ready' : 'missing'));
    void loadProducts().then(setProducts);
  }, []);

  const save = (): void => {
    const scene = getSceneDocument();
    void bridge()?.saveScene(sceneFileText({ nodes: scene.nodes as Record<string, unknown>, rootNodeIds: scene.rootNodeIds as string[] }));
  };

  return (
    <div
      data-testid="pascal-host"
      data-walls={walls}
      data-windows={windows}
      data-fixtures={fixtures}
      data-findings={findings}
      data-unit={unit}
      data-textures={String(textures)}
      className="dark"
      style={{ width: '100vw', height: '100vh', position: 'relative' }}
    >
      {gpu === 'ready' && speedTest && <SpeedMeter ready={fixtures > 0} />}
      {gpu === 'ready' && !speedTest && (
        <button data-testid="pascal-save" type="button" onClick={save} style={{ position: 'absolute', zIndex: 50, insetInlineEnd: 12, insetBlockEnd: 12 }}>
          Save
        </button>
      )}
      {gpu === 'ready' && !speedTest && <RetailPanel products={products} />}
      {gpu === 'ready' && <Editor sidebarTabs={SIDEBAR_TABS} layoutVersion="v2" projectId="view3d-project" projectName="View-3D project" onLoad={loadProject} />}
      {gpu === 'missing' && (
        <p role="alert" style={{ color: '#fafafa', padding: 24 }}>
          Pascal's editor needs WebGPU, which this computer does not offer. Close this window.
        </p>
      )}
    </div>
  );
}
