/**
 * The quote sheet printed to PDF (plan step 5): plain HTML in the panel's language and direction, with the
 * same marks as the panel (unknown and unconfirmed prices, a total that is not final). Pure.
 */
import type { Bom } from '../../../src/retail/index';

/** US dollars with cents, from integer cents (the catalog's prices are in USD cents). */
export const dollars = (cents: number): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(cents / 100);

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type SheetText = {
  title: string;
  shop: string;
  priceUnknown: string;
  unverified: string;
  notFinal: string;
  unpriced: string;
  total: string;
};

export function quoteSheetHtml(bom: Bom, text: SheetText, language: string, dir: 'ltr' | 'rtl'): string {
  const rows = bom.lines
    .map(
      (l) =>
        `<tr><td>${l.quantity}</td><td><bdi>${escape(l.name)}</bdi> <small>${escape(l.variantLabel)}</small></td>` +
        `<td>${l.lineTotalCents === null ? escape(text.priceUnknown) : `<bdi>${dollars(l.lineTotalCents)}</bdi>`}${l.price === 'unverified' ? ` <small>(${escape(text.unverified)})</small>` : ''}</td></tr>`,
    )
    .join('');
  const notes = bom.complete ? '' : `<p>${escape(text.notFinal)}</p>${bom.unpricedQuantity > 0 ? `<p>${escape(text.unpriced)}</p>` : ''}`;
  return `<!doctype html><html lang="${escape(language)}" dir="${dir}"><head><meta charset="utf-8"><title>${escape(text.title)}</title>
<style>body{font:12pt system-ui,"Segoe UI",Tahoma,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #ccc;padding:6px}small{color:#555}</style>
</head><body><h1>${escape(text.title)}</h1><h2><bdi>${escape(text.shop)}</bdi></h2><table>${rows}</table>
<p><strong>${escape(text.total)}: <bdi>${dollars(bom.knownTotalCents)}</bdi></strong></p>${notes}</body></html>`;
}
