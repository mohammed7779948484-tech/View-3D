import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DisplayUnit, Room } from '../../src/core/index';
import { importRoomTrace } from '../../src/import-scan/index';
import type { ScanImportResult } from '../../src/import-scan/index';
import { sceneFromScan } from '../../src/retail/index';
import { DiagnosticsPage } from './diagnostics/diagnostics-page';
import { CatalogScreen } from './catalog/catalog-screen';
import { FolderOpen, Gauge, Languages, Package, Plus, Ruler, ScanLine, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { webGpuReady } from './pascal/webgpu-gate';
import type { GpuLike } from './pascal/webgpu-gate';
import { isSceneFile, sceneFileText } from './pascal/project-scene';
import { LANGUAGES } from './i18n';
import { bridge } from './storage/bridge';
import { readDocument } from './storage/project-file';
import { ScanReview } from './start/scan-review';

/** True for a scene saved from Pascal's window (not a design document). */
function isSceneText(text: string): boolean {
  try {
    return isSceneFile(JSON.parse(text.startsWith('﻿') ? text.slice(1) : text));
  } catch {
    return false;
  }
}

type Problem = { message: string; details: string[] };
type Screen = 'start' | 'scan' | 'diagnostics' | 'catalog';
type Scanned = { scan: Extract<ScanImportResult, { ok: true }>; fileName: string };

const UNITS: readonly DisplayUnit[] = ['mm', 'cm', 'm', 'in', 'ft-in'];

/**
 * The start screen. Every room is drawn, opened and edited in Pascal's window (plan step 4, owner 2026-12-09):
 * New shop opens an empty scene, Open a project opens a saved scene or a legacy design document there, and a
 * shop scan becomes a Pascal scene first. The catalog and diagnostics stay here.
 */
export function App() {
  const { t, i18n } = useTranslation();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [screen, setScreen] = useState<Screen>('start');
  const [unit, setUnit] = useState<DisplayUnit>('cm');
  const [scanned, setScanned] = useState<Scanned | null>(null);

  useEffect(() => {
    document.title = t('app.title');
  }, [t]);

  // Nothing is edited in this window, so closing never asks.
  useEffect(() => bridge().onCloseRequested(() => bridge().closeWindow()), []);

  /** Pascal's editor needs WebGPU (owner, 2026-11-13): without the device Pascal would get, it says so and opens nothing. */
  async function openPascal(projectText?: string): Promise<void> {
    if (!(await webGpuReady((navigator as Navigator & { gpu?: GpuLike }).gpu))) return setProblem({ message: t('pascal.noWebGpu'), details: [] });
    setProblem(null);
    bridge().openPascal(projectText, i18n.language === 'ar' ? 'ar' : 'en');
  }

  async function open(): Promise<void> {
    const result = await bridge().openProject();
    if (result.status === 'cancelled') return;
    if (result.status === 'failed') return setProblem({ message: t('files.readFailed', { file: result.fileName }), details: [] });
    if (!isSceneText(result.text)) {
      const read = readDocument(result.text);
      if (!read.ok) {
        return setProblem({ message: read.code === 'not-json' ? t('open.notJson', { line: read.line }) : t('open.notAProject'), details: read.details });
      }
    }
    await openPascal(result.text);
  }

  async function importScan(): Promise<void> {
    const result = await bridge().openScan();
    if (result.status === 'cancelled') return;
    if (result.status === 'failed') return setProblem({ message: t('files.readFailed', { file: result.fileName }), details: [] });
    let json: unknown;
    try {
      json = JSON.parse(result.text.startsWith('﻿') ? result.text.slice(1) : result.text);
    } catch {
      return setProblem({ message: t('scan.errors.not-json'), details: [] });
    }
    const imported = importRoomTrace(json);
    if (!imported.ok) return setProblem({ message: imported.errors.map((e) => t(`scan.errors.${e.code}`)).join(' '), details: [] });
    setProblem(null);
    setScanned({ scan: imported, fileName: result.fileName });
    setScreen('scan');
  }

  /** The reviewed room becomes a Pascal scene; every window was decided, so none is left pending. */
  async function useScannedRoom(room: Room): Promise<void> {
    if (scanned === null) return;
    const scene = sceneFromScan({ ...scanned.scan, room, pendingWindows: [] }, { kind: 'roomtrace', fileName: scanned.fileName }, t('project.newName'));
    setScanned(null);
    setScreen('start');
    await openPascal(sceneFileText({ nodes: scene.nodes as Record<string, unknown>, rootNodeIds: scene.rootNodeIds }));
  }

  return (
    <main>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card/80 px-1 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Store aria-hidden="true" className="size-4" />
          </span>
          <h1>{t('app.title')}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Languages aria-hidden="true" className="size-4" />
            {t('language.label')}
            <NativeSelect size="sm" value={i18n.language} onChange={(event) => void i18n.changeLanguage(event.currentTarget.value)}>
              {LANGUAGES.map((l) => (
                <NativeSelectOption key={l.code} value={l.code}>
                  {l.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Ruler aria-hidden="true" className="size-4" />
            {t('unit.label')}
            <NativeSelect size="sm" value={unit} onChange={(event) => setUnit(event.currentTarget.value as DisplayUnit)}>
              {UNITS.map((u) => (
                <NativeSelectOption key={u} value={u}>
                  {u}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>
      </header>
      {screen === 'scan' && scanned !== null && (
        <ScanReview
          room={scanned.scan.room}
          pendingWindows={scanned.scan.pendingWindows}
          findings={scanned.scan.findings}
          unit={unit}
          onUse={(room) => void useScannedRoom(room)}
          onBack={() => {
            setScanned(null);
            setScreen('start');
          }}
        />
      )}
      {screen === 'diagnostics' && <DiagnosticsPage onBack={() => setScreen('start')} />}
      {screen === 'catalog' && <CatalogScreen unit={unit} onBack={() => setScreen('start')} />}
      {screen === 'start' && (
        <section className="start">
          <p className="text-muted-foreground">{t('start.noProject')}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                { icon: Plus, label: t('start.newShop'), go: () => void openPascal(), primary: true },
                { icon: FolderOpen, label: t('start.open'), go: () => void open() },
                { icon: ScanLine, label: t('start.importScan'), go: () => void importScan() },
                { icon: Package, label: t('start.catalog'), go: () => setScreen('catalog') },
              ] as const
            ).map(({ icon: Icon, label, go, ...rest }) => (
              <Card key={label} className="gap-0 p-0">
                <Button variant={'primary' in rest ? 'default' : 'ghost'} className="h-auto w-full justify-start gap-3 rounded-xl p-5 text-base" onClick={go}>
                  <Icon data-icon="inline-start" />
                  {label}
                </Button>
              </Card>
            ))}
          </div>
          <Button variant="link" className="self-start px-0 text-muted-foreground" onClick={() => setScreen('diagnostics')}>
            <Gauge data-icon="inline-start" />
            {t('start.diagnostics')}
          </Button>
        </section>
      )}
      {problem && (
        <div role="alert">
          <p>{problem.message}</p>
          {problem.details.length > 0 && (
            <ul>
              {problem.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </main>
  );
}
