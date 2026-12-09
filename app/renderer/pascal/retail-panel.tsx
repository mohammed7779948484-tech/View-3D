/**
 * Our retail panel inside Pascal's window (plan step 4), Arabic and English: the scene's retail findings,
 * the owner's real products to place, and the automatic layout. Every edit goes through the shared
 * retail operations (src/retail) and Pascal's store, one undo step each.
 */
import { useEffect, useMemo, useState } from 'react';
import { useScene } from '@pascal-app/core';
import { isAgentRefusal } from '@pascal-app/core/agent-tools';
import type { SceneChanges } from '@pascal-app/core/agent-operations';
import { useTranslation } from 'react-i18next';
import type { Product } from '../../../src/core/index';
import { billOfMaterials, projectSnapshots, retailFindings, retailLayout, retailOperations, walkingFindings } from '../../../src/retail/index';
import type { PascalBridge } from '../../shared/project-api';
import { dollars, quoteSheetHtml } from './quote-sheet';
import type { LayoutProposal } from '../../../src/retail/index';

type Nodes = Parameters<typeof retailFindings>[0];
type Finding = { type: string; nodeIds: string[]; values?: Record<string, number> };
/** The walking check takes a few hundred milliseconds: it runs once the scene has been still this long. */
const FINDINGS_DELAY_MS = 300;

const apply = (changes: SceneChanges | undefined): void => {
  if (changes) useScene.getState().applyNodeChanges(changes as never);
};

/** The one room's level and a point inside it (its polygon's vertex average, moved inside when needed). */
function roomSpot(nodes: Nodes): { levelId: string; x: number; z: number } | null {
  const zone = Object.values(nodes).find((n) => n.type === 'zone' && Array.isArray((n as { polygon?: unknown }).polygon)) as
    | ({ parentId: string | null; polygon: [number, number][] } & object)
    | undefined;
  if (!zone?.parentId) return null;
  const xs = zone.polygon.map((p) => p[0]);
  const zs = zone.polygon.map((p) => p[1]);
  return { levelId: zone.parentId, x: xs.reduce((a, b) => a + b, 0) / xs.length, z: zs.reduce((a, b) => a + b, 0) / zs.length };
}

export function RetailPanel({ products }: { products: readonly Product[] }) {
  const { t, i18n } = useTranslation();
  const nodes = useScene((state) => state.nodes) as unknown as Nodes;
  const [findings, setFindings] = useState<Finding[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [proposal, setProposal] = useState<{ key: string; items: { productId: string; variantId: string; quantity: number }[]; options: LayoutProposal[] } | null>(null);
  const operations = useMemo(() => retailOperations(() => products), [products]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const snapshots = projectSnapshots(nodes);
      setFindings([...retailFindings(nodes, snapshots), ...walkingFindings(nodes, snapshots)]);
    }, FINDINGS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [nodes]);

  const names = (ids: readonly string[]): string => ids.map((id) => (nodes[id] as { name?: string } | undefined)?.name ?? id).join('، ');
  const run = (edit: () => void): void => {
    try {
      edit();
      setProblem(null);
    } catch (error) {
      setProblem(isAgentRefusal(error) || error instanceof Error ? error.message : String(error));
    }
  };

  const place = (productId: string, variantId: string): void =>
    run(() => {
      const spot = roomSpot(nodes);
      if (!spot) throw new Error(t('retail.noRoom'));
      apply(operations.place_fixture(nodes as never, { productId, variantId, x: spot.x, z: spot.z }, { activeLevelId: spot.levelId }).changes);
    });

  const propose = (): void =>
    run(() => {
      const items = Object.entries(quantities)
        .filter(([, q]) => q > 0)
        .map(([key, quantity]) => {
          const [productId, variantId] = key.split('\u0000') as [string, string];
          return { productId, variantId, quantity };
        });
      const out = retailLayout(nodes, items, products);
      if (!out.ok) throw new Error(out.message);
      setProposal({ key: out.key, items, options: out.options });
      if (out.options.length === 0) throw new Error(t('retail.noOption', { reasons: out.roomProblems.map((p) => p.message).join(' ') }));
    });

  const applyOption = (option: LayoutProposal): void =>
    run(() => {
      if (!proposal) return;
      const spot = roomSpot(nodes);
      apply(operations.apply_layout(nodes as never, { key: proposal.key, items: proposal.items, changes: option.changes }, { activeLevelId: spot?.levelId ?? null }).changes);
    });

  type DoorNode = { id: string; name?: string; metadata?: Record<string, unknown> };
  const doors = Object.keys(nodes)
    .sort()
    .map((id) => nodes[id] as unknown as DoorNode & { type: string })
    .filter((n) => n.type === 'door');
  const isEntrance = (door: DoorNode): boolean => (door.metadata?.['retail'] as { entrance?: unknown } | undefined)?.entrance === true;
  /** One undo step: the door's metadata.retail.entrance, nothing else of the door. */
  const markEntrance = (door: DoorNode, entrance: boolean): void =>
    run(() => {
      const metadata = door.metadata ?? {};
      const retail = (metadata['retail'] ?? {}) as Record<string, unknown>;
      apply({ update: [{ id: door.id, data: { metadata: { ...metadata, retail: { ...retail, entrance } } } as never }] });
    });
  const bom = useMemo(() => billOfMaterials(nodes as never), [nodes]);
  const shopName = (Object.values(nodes).find((n) => n.type === 'zone') as { name?: string } | undefined)?.name ?? '';
  const savePdf = (): void => {
    const html = quoteSheetHtml(
      bom,
      {
        title: t('retail.quote.title'),
        shop: shopName,
        priceUnknown: t('retail.quote.priceUnknown'),
        unverified: t('retail.quote.unverified'),
        notFinal: t('retail.quote.notFinal'),
        unpriced: t('retail.quote.unpriced', { count: bom.unpricedQuantity }),
        total: t('retail.quote.total'),
      },
      i18n.language,
      i18n.dir() === 'rtl' ? 'rtl' : 'ltr',
    );
    void (globalThis as { view3dPascal?: PascalBridge }).view3dPascal?.saveQuotePdf(html);
  };
  const placeable = (v: Product['variants'][number]): boolean => v.widthUm !== null && v.depthUm !== null && v.heightUm !== null;
  const dir = i18n.dir();
  return (
    <aside
      data-testid="retail-panel"
      dir={dir}
      lang={i18n.language}
      style={{ position: 'absolute', zIndex: 40, insetBlockStart: 56, insetInlineEnd: 12, width: 320, maxHeight: '80vh', overflow: 'auto', background: '#18181bee', color: '#fafafa', padding: 12, borderRadius: 8, font: '13px system-ui' }}
    >
      <h2 style={{ fontSize: 15, margin: '0 0 8px' }}>{t('retail.title')}</h2>
      {problem && <p role="alert">{problem}</p>}
      <section data-testid="retail-findings">
        <h3>{t('retail.findingsTitle')}</h3>
        <ul>
          {findings.length === 0 && <li>{t('retail.findings.none')}</li>}
          {findings.map((f, i) => (
            <li key={`${f.type}:${f.nodeIds.join(',')}:${i}`}>{t(`retail.findings.${f.type}`, { names: names(f.nodeIds), walls: names(f.nodeIds), gap: f.values?.gapMm })}</li>
          ))}
        </ul>
      </section>
      <section data-testid="retail-quote" dir={dir}>
        <h3>{t('retail.quote.title')}</h3>
        <ul>
          {bom.lines.map((l) => (
            <li key={`${l.productId}/${l.variantId}`} data-product={l.productId} data-variant={l.variantId}>
              {l.quantity} × <bdi>{l.name}</bdi>{' '}
              {l.lineTotalCents === null ? t('retail.quote.priceUnknown') : <bdi>{dollars(l.lineTotalCents)}</bdi>}
              {l.price === 'unverified' && <small> ({t('retail.quote.unverified')})</small>}
            </li>
          ))}
        </ul>
        <div data-testid="quote-total">
          {t('retail.quote.total')}: <bdi>{dollars(bom.knownTotalCents)}</bdi>
          {!bom.complete && <div>{t('retail.quote.notFinal')}</div>}
          {bom.unpricedQuantity > 0 && <div>{t('retail.quote.unpriced', { count: bom.unpricedQuantity })}</div>}
        </div>
        <button type="button" onClick={savePdf}>
          {t('retail.quote.savePdf')}
        </button>
      </section>
      <section data-testid="retail-products">
        <h3>{t('retail.productsTitle')}</h3>
        <ul>
          {products.flatMap((p) =>
            p.variants.map((v) => (
              <li key={`${p.id}/${v.id}`} data-product={p.id} data-variant={v.id}>
                <bdi>{p.name}</bdi> <span>{placeable(v) ? v.label : t('retail.unknownSize')}</span>{' '}
                <button type="button" disabled={!placeable(v)} data-product={p.id} data-variant={v.id} onClick={() => place(p.id, v.id)}>
                  {t('retail.place')}
                </button>
              </li>
            )),
          )}
        </ul>
      </section>
      <section data-testid="retail-doors">
        <h3>{t('retail.doorsTitle')}</h3>
        {doors.length === 0 && <p>{t('retail.noDoors')}</p>}
        <ul>
          {doors.map((door) => (
            <li key={door.id} data-door={door.id}>
              <bdi>{door.name ?? door.id}</bdi>{' '}
              <label>
                <input type="checkbox" checked={isEntrance(door)} onChange={(event) => markEntrance(door, event.currentTarget.checked)} />{' '}
                {t('retail.entrance')}
              </label>
            </li>
          ))}
        </ul>
      </section>
      <section data-testid="retail-layout">
        <h3>{t('retail.layoutTitle')}</h3>
        <ul>
          {products.flatMap((p) =>
            p.variants.filter(placeable).map((v) => (
              <li key={`${p.id}/${v.id}`}>
                <label>
                  <bdi>{p.name}</bdi>{' '}
                  <input
                    type="number"
                    min={0}
                    step={1}
                    data-product={p.id}
                    data-variant={v.id}
                    value={quantities[`${p.id}\u0000${v.id}`] ?? 0}
                    onChange={(event) => setQuantities({ ...quantities, [`${p.id}\u0000${v.id}`]: Math.max(0, Math.floor(Number(event.currentTarget.value) || 0)) })}
                    style={{ width: 56 }}
                  />
                </label>
              </li>
            )),
          )}
        </ul>
        <button type="button" onClick={propose}>
          {t('retail.propose')}
        </button>
        <ol>
          {proposal?.options.map((option) => (
            <li key={option.rank} data-option={option.rank} data-findings={option.findings.length}>
              <button type="button" onClick={() => applyOption(option)}>
                {t('retail.applyOption', { n: option.rank })}
              </button>{' '}
              <span>{t('retail.score', { score: Math.round(option.score) })}</span>{' '}
              <span>{t('retail.optionFindings', { count: option.findings.length })}</span>
              {option.unplaced.map((u) => (
                <div key={`${u.productId}/${u.variantId}`}>{t('retail.unplaced', { name: u.name, quantity: u.quantity })}</div>
              ))}
            </li>
          ))}
        </ol>
      </section>
    </aside>
  );
}
