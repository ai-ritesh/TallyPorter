import type {
  InventoryAdjustmentCreate,
  PurchaseCreate,
  SaleCreate,
} from '../types/api';
import { createIdempotencyKey } from './idempotency';

export type OfflineDraftType = 'purchase' | 'sale' | 'inventory_adjustment';
export type OfflineDraftStatus = 'queued' | 'synced' | 'conflict' | 'failed';

export interface OfflineDraftRecord {
  id: string;
  businessId: string;
  ownerUserId?: string;
  type: OfflineDraftType;
  summary: string;
  idempotencyKey: string;
  createdAt: string;
  status: OfflineDraftStatus;
  lastError?: string;
  syncedResourceId?: string;
  purchasePayload?: PurchaseCreate;
  salePayload?: SaleCreate;
  adjustmentPayload?: InventoryAdjustmentCreate;
}

const DRAFTS_STORAGE_KEY = 'tallyporter_offline_drafts_v1';

export function loadOfflineDrafts(businessId?: string | null): OfflineDraftRecord[] {
  try {
    const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineDraftRecord[];
    if (!Array.isArray(parsed)) return [];
    if (!businessId) return parsed;
    return parsed.filter((d) => d.businessId === businessId || d.businessId === 'default');
  } catch {
    return [];
  }
}

export function saveOfflineDrafts(drafts: OfflineDraftRecord[]): void {
  try {
    localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function createOfflineDraft(
  input: Omit<OfflineDraftRecord, 'id' | 'idempotencyKey' | 'createdAt' | 'status'>,
): OfflineDraftRecord {
  return {
    ...input,
    id: `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    idempotencyKey: createIdempotencyKey(),
    createdAt: new Date().toISOString(),
    status: 'queued',
  };
}
