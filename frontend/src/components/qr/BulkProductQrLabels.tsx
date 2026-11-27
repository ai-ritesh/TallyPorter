import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import type { Product } from '../../types/api';

function qrValue(product: Product): string {
  return JSON.stringify({
    type: 'tallyporter-product',
    version: 1,
    id: product.id,
    name: product.name,
    unit: product.unit,
    price: product.selling_price,
    gst_rate: product.gst_rate ?? '0',
    expiry_date: product.expiry_date ?? null,
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  })[character] ?? character);
}

function labelMarkup(product: Product): string {
  const qr = renderToStaticMarkup(<QRCodeSVG value={qrValue(product)} size={118} level="M" marginSize={1} />);
  const details = [
    product.sku ? `SKU: ${product.sku}` : '',
    `Price: ${product.selling_price} / ${product.unit}`,
    `GST: ${product.gst_rate ?? '0'}%`,
    product.expiry_date ? `Expiry: ${product.expiry_date}` : '',
  ].filter(Boolean);
  return `<article class="label"><div class="qr">${qr}</div><div class="name">${escapeHtml(product.name)}</div><div class="details">${details.map((detail) => `<div>${escapeHtml(detail)}</div>`).join('')}</div></article>`;
}

/** Opens a print-ready document. The browser's Print dialog can save it as a PDF. */
export function printBulkProductQrLabels(products: Product[]): void {
  if (!products.length) return;
  const pages: string[] = [];
  for (let index = 0; index < products.length; index += 30) {
    pages.push(`<section class="page">${products.slice(index, index + 30).map(labelMarkup).join('')}</section>`);
  }
  const printWindow = window.open('', '_blank', 'noopener,noreferrer');
  if (!printWindow) {
    window.alert('Allow pop-ups to print the QR label sheet.');
    return;
  }
  printWindow.document.write(`<!doctype html><html><head><title>Tallyporter product QR labels</title><style>
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #0f172a; font-family: Arial, sans-serif; }
    .page { width: 194mm; min-height: 281mm; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(10, 1fr); gap: 2.5mm; page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    .label { min-width: 0; min-height: 0; overflow: hidden; border: .35mm solid #cbd5e1; border-radius: 2mm; padding: 2mm; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
    .qr { line-height: 0; }
    .qr svg { width: 31mm; height: 31mm; }
    .name { width: 100%; margin-top: 1.2mm; font-size: 10pt; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .details { width: 100%; margin-top: .8mm; color: #475569; font-size: 6.5pt; line-height: 1.25; white-space: nowrap; overflow: hidden; }
    @media screen { body { background: #e2e8f0; padding: 12mm; } .page { margin: 0 auto 12mm; background: white; box-shadow: 0 2mm 8mm #94a3b8; } }
  </style></head><body>${pages.join('')}</body></html>`);
  printWindow.document.close();
  printWindow.focus();
  printWindow.addEventListener('load', () => printWindow.print(), { once: true });
}
