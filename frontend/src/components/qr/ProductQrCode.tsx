import React, { useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import type { Product } from '../../types/api';

export function ProductQrCode({ product }: { product: Product }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const value = JSON.stringify({ type: 'tallyporter-product', version: 1, id: product.id, name: product.name, unit: product.unit, price: product.selling_price, gst_rate: product.gst_rate ?? "0", expiry_date: product.expiry_date ?? null });
  const download = () => {
    if (!canvas.current) return;
    const link = document.createElement('a');
    link.download = `product-${product.id}.png`;
    link.href = canvas.current.toDataURL('image/png');
    link.click();
  };
  return <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-slate-900">
    <h3 className="font-semibold">Product QR code</h3>
    <p className="mb-3 text-xs">Scan this label when making a sale.</p>
    <div className="inline-block rounded-lg bg-white p-3"><QRCodeCanvas ref={canvas} value={value} size={220} level="M" marginSize={2} /></div>
    <p className="mt-2 text-sm font-semibold">{product.name}</p>
    <p className="text-xs">{product.selling_price} / {product.unit}{product.expiry_date ? ` · Expires ${product.expiry_date}` : ''}</p>
    <button type="button" onClick={download} className="mt-3 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white">Download QR label</button>
    <p className="mt-2 text-xs">Sales use the latest saved product details, even if this label is older.</p>
  </section>;
}
