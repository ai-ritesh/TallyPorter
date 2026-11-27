import { useEffect, useState, type ChangeEvent } from 'react';
import type { PurchaseDocument } from '../../api/client';
import { useWorkspace } from '../../context/WorkspaceContext';

export function PurchaseDocuments({ purchaseId }: { purchaseId: string }) {
  const { client, dataSourceMode } = useWorkspace();
  const [items, setItems] = useState<PurchaseDocument[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() { try { setItems(await client.listPurchaseDocuments(purchaseId)); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load documents'); } }
  useEffect(() => { if (dataSourceMode === 'live') void load(); }, [client, purchaseId, dataSourceMode]);
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setError('Maximum file size is 5 MB.'); return; }
    setBusy(true); setError('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('Could not read file')); reader.readAsDataURL(file); });
      await client.uploadPurchaseDocument(purchaseId, { filename: file.name, content_type: file.type, content_base64: base64 }); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); } finally { setBusy(false); }
  }
  async function download(doc: PurchaseDocument) {
    setError('');
    try { const data = await client.getPurchaseDocument(purchaseId, doc.id); const bytes = Uint8Array.from(atob(data.content_base64), c => c.charCodeAt(0)); const url = URL.createObjectURL(new Blob([bytes], { type: data.content_type })); const link = document.createElement('a'); link.href = url; link.download = data.filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    catch (e) { setError(e instanceof Error ? e.message : 'Download failed'); }
  }
  if (dataSourceMode !== 'live') return <p className="mt-3 text-xs text-slate-500">Purchase document storage is available with the live API.</p>;
  return <section className="mt-4 space-y-2"><h4 className="font-semibold">Purchase documents</h4><label className="block text-xs">Attach PDF, PNG or JPEG (up to 5 MB)<input type="file" accept="application/pdf,image/png,image/jpeg" disabled={busy} onChange={upload} className="mt-1 block" /></label>{error && <p role="alert" className="text-red-700">{error}</p>}{items.length === 0 ? <p className="text-xs text-slate-500">No documents attached.</p> : items.map(doc => <button key={doc.id} type="button" onClick={() => void download(doc)} className="mr-3 text-sm text-emerald-700 underline">{doc.filename} ↓</button>)}</section>;
}
