import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

export function QrScanner({ onScan }: { onScan: (text: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');
  const busy = useRef(false);
  const callback = useRef(onScan);
  callback.current = onScan;
  const id = `scanner-${useId().replace(/:/g, '')}`;
  const accept = async (text: string) => {
    if (busy.current) return;
    busy.current = true;
    setError('');
    try { await callback.current(text); setOpen(false); setManual(''); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not read this product.'); }
    finally { busy.current = false; }
  };
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  useEffect(() => {
    if (!open) return;
    let disposed = false;
    const scanner = new Html5Qrcode(id, { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false });
    const start = scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 220, height: 220 } }, (decoded) => { void acceptRef.current(decoded); }, () => {});
    void start.catch(() => { if (!disposed) setError('Camera unavailable. Allow camera access or use a USB scanner below.'); });
    return () => {
      disposed = true;
      void start.then(async () => { if (scanner.isScanning) await scanner.stop(); scanner.clear(); }).catch(() => {});
    };
  }, [id, open]);
  return <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-slate-900">
    <button type="button" onClick={() => { setError(''); setOpen(!open); }} className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">{open ? 'Close scanner' : 'Scan product QR'}</button>
    {open && <div className="mt-3 space-y-2">
      <div id={id} className="mx-auto max-w-sm overflow-hidden rounded-lg" />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <label className="block text-xs font-medium">USB scanner or QR text
        <input value={manual} onChange={e => setManual(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void accept(manual); } }} className="mt-1 w-full rounded border border-slate-300 bg-white p-2 text-sm" />
      </label>
      <button type="button" onClick={() => void accept(manual)} className="rounded border border-emerald-700 px-3 py-1 text-sm">Add scanned product</button>
      <p className="text-xs">Camera access requires localhost or HTTPS and permission.</p>
    </div>}
  </div>;
}
