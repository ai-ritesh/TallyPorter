import type {
  ApiErrorDetail,
  AssistantConfirmData,
  AssistantConfirmRequest,
  AssistantParseData,
  AssistantParseRequest,
  CurrentUserData,
  DashboardSummary,
  ErrorEnvelope,
  HealthData,
  InventoryAdjustment,
  InventoryAdjustmentCreate,
  InventoryItem,
  ListData,
  PageMeta,
  Product,
  ProductCreate,
  Purchase,
  PurchaseCreate,
  Sale,
  SaleCreate,
  Supplier,
  SupplierCreate,
} from '../types/api';

export interface ListResult<T> {
  items: T[];
  meta: PageMeta;
}

export interface StockMovement { id: string; product_id: string; product_name: string; unit: string; quantity_delta: string; reason: string; created_at: string }
export interface PurchaseDocument { id: string; filename: string; content_type: string; created_at: string }

export interface DateRangeParams {
  from?: string;
  to?: string;
}

export interface ProductQueryParams {
  search?: string;
  page?: number;
  page_size?: number;
  low_stock?: boolean;
}

export interface SupplierQueryParams {
  search?: string;
  page?: number;
  page_size?: number;
}

export interface TransactionQueryParams {
  supplier_id?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  page_size?: number;
}

export interface TallyporterClient {
  getHealth(): Promise<HealthData>;
  getCurrentUser(): Promise<CurrentUserData>;
  updateBusinessGstin(gstin: string | null): Promise<void>;
  updateBusinessUpi(upiId: string | null): Promise<string | null>;
  updateBusinessProfile(profile: { name: string; currency: string; timezone: string }): Promise<void>;
  getDashboardSummary(params?: DateRangeParams): Promise<DashboardSummary>;
  listProducts(params?: ProductQueryParams): Promise<ListResult<Product>>;
  createProduct(payload: ProductCreate): Promise<Product>;
  getProduct(productId: string): Promise<Product>;
  updateProductGst(productId: string, gstRate: string): Promise<Product>;
  updateProduct(productId: string, payload: ProductCreate & { is_active?: boolean }): Promise<Product>;
  getInventory(params?: ProductQueryParams): Promise<ListResult<InventoryItem>>;
  listStockMovements(productId: string, page: number): Promise<ListResult<StockMovement>>;
  createInventoryAdjustment(
    payload: InventoryAdjustmentCreate,
    idempotencyKey: string,
  ): Promise<InventoryAdjustment>;
  listSuppliers(params?: SupplierQueryParams): Promise<ListResult<Supplier>>;
  createSupplier(payload: SupplierCreate): Promise<Supplier>;
  updateSupplier(id: string, payload: { name: string; phone: string | null; is_active: boolean }): Promise<Supplier>;
  listPurchases(params?: TransactionQueryParams): Promise<ListResult<Purchase>>;
  createPurchase(payload: PurchaseCreate, idempotencyKey: string): Promise<Purchase>;
  listPurchaseDocuments(id: string): Promise<PurchaseDocument[]>;
  uploadPurchaseDocument(id: string, payload: { filename: string; content_type: string; content_base64: string }): Promise<void>;
  getPurchaseDocument(id: string, documentId: string): Promise<{ filename: string; content_type: string; content_base64: string }>;
  listSales(params?: TransactionQueryParams): Promise<ListResult<Sale>>;
  createSale(payload: SaleCreate, idempotencyKey: string): Promise<Sale>;
  confirmSalePayment(saleId: string): Promise<Sale>;
  parseAssistantCommand(payload: AssistantParseRequest): Promise<AssistantParseData>;
  confirmAssistantAction(
    payload: AssistantConfirmRequest,
    idempotencyKey: string,
  ): Promise<AssistantConfirmData>;
}

export class TallyporterApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: ApiErrorDetail[];
  public readonly isNetworkError: boolean;

  constructor(options: {
    message: string;
    status: number;
    code: string;
    details?: ApiErrorDetail[];
    isNetworkError?: boolean;
  }) {
    super(options.message);
    this.name = 'TallyporterApiError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details ?? [];
    this.isNetworkError = Boolean(options.isNetworkError);
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  const base = typeof configured === 'string' && configured.trim().length > 0
    ? configured.trim()
    : import.meta.env.PROD ? window.location.origin : 'http://localhost:8000';
  return base.replace(/\/+$/, '');
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value));
    }
  }
  const serialized = searchParams.toString();
  return serialized ? `?${serialized}` : '';
}

function normalizePageMeta(
  rawMeta: unknown,
  fallbackPage: number,
  fallbackPageSize: number,
  itemCount: number,
): PageMeta {
  if (rawMeta && typeof rawMeta === 'object') {
    const candidate = rawMeta as Partial<PageMeta>;
    if (
      typeof candidate.page === 'number' &&
      typeof candidate.page_size === 'number' &&
      typeof candidate.total === 'number'
    ) {
      return {
        page: candidate.page,
        page_size: candidate.page_size,
        total: candidate.total,
      };
    }
  }
  return {
    page: fallbackPage,
    page_size: fallbackPageSize,
    total: itemCount,
  };
}

export class HttpTallyporterClient implements TallyporterClient {
  private readonly baseUrl: string;
  private readonly getToken: () => string | null;

  constructor(options?: { baseUrl?: string; getToken?: () => string | null }) {
    this.baseUrl = (options?.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
    this.getToken = options?.getToken ?? (() => null);
  }

  private async request<TData, TMeta = Record<string, unknown>>(
    path: string,
    init?: RequestInit & { skipAuth?: boolean; idempotencyKey?: string },
  ): Promise<{ data: TData; meta: TMeta }> {
    const headers = new Headers(init?.headers);
    headers.set('Accept', 'application/json');

    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    if (!init?.skipAuth) {
      const token = this.getToken();
      if (token && token.trim().length > 0) {
        headers.set('Authorization', `Bearer ${token.trim()}`);
      }
    }

    if (init?.idempotencyKey) {
      headers.set('Idempotency-Key', init.idempotencyKey);
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Network request failed';
      throw new TallyporterApiError({
        message: `Unable to reach Tallyporter API at ${this.baseUrl}. (${reason})`,
        status: 0,
        code: 'NETWORK_UNREACHABLE',
        isNetworkError: true,
      });
    }

    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      if (!response.ok) {
        throw new TallyporterApiError({
          message: `API returned HTTP ${response.status} (${response.statusText || 'Error'})`,
          status: response.status,
          code: `HTTP_${response.status}`,
        });
      }
      throw new TallyporterApiError({
        message: 'API returned an invalid non-JSON response.',
        status: response.status,
        code: 'INVALID_RESPONSE',
      });
    }

    const envelope = json as Partial<ErrorEnvelope> & {
      success?: boolean;
      data?: TData & { meta?: unknown };
      meta?: TMeta;
    };

    if (!response.ok || envelope.success === false) {
      const errObj = envelope.error;
      throw new TallyporterApiError({
        message: errObj?.message || `Request failed with HTTP ${response.status}`,
        status: response.status,
        code: errObj?.code || `HTTP_${response.status}`,
        details: Array.isArray(errObj?.details) ? errObj.details : [],
      });
    }

    if (envelope.success !== true || envelope.data === undefined || envelope.data === null) {
      throw new TallyporterApiError({
        message: 'API response did not match the Tallyporter response envelope.',
        status: response.status,
        code: 'INVALID_ENVELOPE',
      });
    }

    return {
      data: envelope.data,
      meta: (envelope.meta ?? {}) as TMeta,
    };
  }

  async getHealth(): Promise<HealthData> {
    const res = await this.request<HealthData>('/api/v1/health', {
      method: 'GET',
      skipAuth: true,
    });
    return res.data;
  }

  async getCurrentUser(): Promise<CurrentUserData> {
    const res = await this.request<CurrentUserData>('/api/v1/auth/me', {
      method: 'GET',
    });
    return res.data;
  }

  async updateBusinessGstin(gstin: string | null): Promise<void> {
    await this.request('/api/v1/auth/business/gstin', { method: 'PUT', body: JSON.stringify({ gstin }) });
  }

  async updateBusinessUpi(upiId: string | null): Promise<string | null> {
    const res = await this.request<{ upi_id: string | null }>('/api/v1/auth/business/upi', { method: 'PUT', body: JSON.stringify({ upi_id: upiId }) });
    return res.data.upi_id;
  }

  async updateBusinessProfile(profile: { name: string; currency: string; timezone: string }): Promise<void> {
    await this.request('/api/v1/auth/business/profile', { method: 'PUT', body: JSON.stringify(profile) });
  }

  async getDashboardSummary(params?: DateRangeParams): Promise<DashboardSummary> {
    const qs = buildQueryString({
      from: params?.from,
      to: params?.to,
    });
    const res = await this.request<DashboardSummary>(`/api/v1/dashboard/summary${qs}`, {
      method: 'GET',
    });
    return res.data;
  }

  async listProducts(params?: ProductQueryParams): Promise<ListResult<Product>> {
    const page = params?.page ?? 1;
    const pageSize = params?.page_size ?? 20;
    const qs = buildQueryString({
      search: params?.search,
      page,
      page_size: pageSize,
      low_stock: params?.low_stock,
    });
    const res = await this.request<ListData<Product> & { meta?: unknown }, PageMeta>(
      `/api/v1/products${qs}`,
      { method: 'GET' },
    );
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const meta = normalizePageMeta(
      Object.keys(res.meta || {}).length > 0 ? res.meta : res.data.meta,
      page,
      pageSize,
      items.length,
    );
    return { items, meta };
  }

  async createProduct(payload: ProductCreate): Promise<Product> {
    const res = await this.request<Product>('/api/v1/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async getProduct(productId: string): Promise<Product> {
    const res = await this.request<Product>(
      `/api/v1/products/${encodeURIComponent(productId)}`,
      { method: 'GET' },
    );
    return res.data;
  }

  async updateProductGst(productId: string, gstRate: string): Promise<Product> {
    const res = await this.request<Product>(`/api/v1/products/${encodeURIComponent(productId)}/gst`, { method: 'PUT', body: JSON.stringify({ gst_rate: gstRate }) });
    return res.data;
  }

  async updateProduct(productId: string, payload: ProductCreate & { is_active?: boolean }): Promise<Product> {
    const result = await this.request<Product>(`/api/v1/products/${encodeURIComponent(productId)}`, { method: 'PUT', body: JSON.stringify(payload) });
    return result.data;
  }

  async getInventory(params?: ProductQueryParams): Promise<ListResult<InventoryItem>> {
    const page = params?.page ?? 1;
    const pageSize = params?.page_size ?? 20;
    const qs = buildQueryString({
      search: params?.search,
      page,
      page_size: pageSize,
      low_stock: params?.low_stock,
    });
    const res = await this.request<ListData<InventoryItem> & { meta?: unknown }, PageMeta>(
      `/api/v1/inventory${qs}`,
      { method: 'GET' },
    );
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const meta = normalizePageMeta(
      Object.keys(res.meta || {}).length > 0 ? res.meta : res.data.meta,
      page,
      pageSize,
      items.length,
    );
    return { items, meta };
  }

  async listStockMovements(productId: string, page: number): Promise<ListResult<StockMovement>> {
    const qs = buildQueryString({ product_id: productId, page, page_size: 20 });
    const res = await this.request<ListData<StockMovement>, PageMeta>(`/api/v1/inventory/movements${qs}`, { method: 'GET' });
    return { items: res.data.items, meta: res.meta };
  }

  async createInventoryAdjustment(
    payload: InventoryAdjustmentCreate,
    idempotencyKey: string,
  ): Promise<InventoryAdjustment> {
    const res = await this.request<InventoryAdjustment>('/api/v1/inventory/adjustments', {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotencyKey,
    });
    return res.data;
  }

  async listSuppliers(params?: SupplierQueryParams): Promise<ListResult<Supplier>> {
    const page = params?.page ?? 1;
    const pageSize = params?.page_size ?? 20;
    const qs = buildQueryString({
      search: params?.search,
      page,
      page_size: pageSize,
    });
    const res = await this.request<ListData<Supplier> & { meta?: unknown }, PageMeta>(
      `/api/v1/suppliers${qs}`,
      { method: 'GET' },
    );
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const meta = normalizePageMeta(
      Object.keys(res.meta || {}).length > 0 ? res.meta : res.data.meta,
      page,
      pageSize,
      items.length,
    );
    return { items, meta };
  }

  async createSupplier(payload: SupplierCreate): Promise<Supplier> {
    const res = await this.request<Supplier>('/api/v1/suppliers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async listPurchaseDocuments(id: string): Promise<PurchaseDocument[]> {
    const res = await this.request<{ items: PurchaseDocument[] }>(`/api/v1/purchases/${encodeURIComponent(id)}/documents`);
    return res.data.items;
  }
  async uploadPurchaseDocument(id: string, payload: { filename: string; content_type: string; content_base64: string }): Promise<void> {
    await this.request(`/api/v1/purchases/${encodeURIComponent(id)}/documents`, { method: 'POST', body: JSON.stringify(payload) });
  }
  async getPurchaseDocument(id: string, documentId: string): Promise<{ filename: string; content_type: string; content_base64: string }> {
    const res = await this.request<{ filename: string; content_type: string; content_base64: string }>(`/api/v1/purchases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`);
    return res.data;
  }

  async updateSupplier(id: string, payload: { name: string; phone: string | null; is_active: boolean }): Promise<Supplier> {
    const res = await this.request<Supplier>(`/api/v1/suppliers/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) });
    return res.data;
  }

  async listPurchases(params?: TransactionQueryParams): Promise<ListResult<Purchase>> {
    const page = params?.page ?? 1;
    const pageSize = params?.page_size ?? 20;
    const qs = buildQueryString({
      supplier_id: params?.supplier_id,
      from: params?.from,
      to: params?.to,
      page,
      page_size: pageSize,
    });
    const res = await this.request<ListData<Purchase> & { meta?: unknown }, PageMeta>(
      `/api/v1/purchases${qs}`,
      { method: 'GET' },
    );
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const meta = normalizePageMeta(
      Object.keys(res.meta || {}).length > 0 ? res.meta : res.data.meta,
      page,
      pageSize,
      items.length,
    );
    return { items, meta };
  }

  async createPurchase(payload: PurchaseCreate, idempotencyKey: string): Promise<Purchase> {
    const res = await this.request<Purchase>('/api/v1/purchases', {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotencyKey,
    });
    return res.data;
  }

  async listSales(params?: TransactionQueryParams): Promise<ListResult<Sale>> {
    const page = params?.page ?? 1;
    const pageSize = params?.page_size ?? 20;
    const qs = buildQueryString({
      search: params?.search,
      from: params?.from,
      to: params?.to,
      page,
      page_size: pageSize,
    });
    const res = await this.request<ListData<Sale> & { meta?: unknown }, PageMeta>(
      `/api/v1/sales${qs}`,
      { method: 'GET' },
    );
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const meta = normalizePageMeta(
      Object.keys(res.meta || {}).length > 0 ? res.meta : res.data.meta,
      page,
      pageSize,
      items.length,
    );
    return { items, meta };
  }

  async createSale(payload: SaleCreate, idempotencyKey: string): Promise<Sale> {
    const res = await this.request<Sale>('/api/v1/sales', {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotencyKey,
    });
    return res.data;
  }

  async confirmSalePayment(saleId: string): Promise<Sale> {
    const res = await this.request<Sale>(`/api/v1/sales/${encodeURIComponent(saleId)}/payment-confirmation`, { method: 'PUT' });
    return res.data;
  }

  async parseAssistantCommand(payload: AssistantParseRequest): Promise<AssistantParseData> {
    const res = await this.request<AssistantParseData>('/api/v1/assistant/parse', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  }

  async confirmAssistantAction(
    payload: AssistantConfirmRequest,
    idempotencyKey: string,
  ): Promise<AssistantConfirmData> {
    const res = await this.request<AssistantConfirmData>('/api/v1/assistant/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotencyKey,
    });
    return res.data;
  }
}
