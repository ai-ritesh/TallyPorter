import type {
  AssistantConfirmData,
  AssistantConfirmRequest,
  AssistantParseData,
  AssistantParseRequest,
  CurrentUserData,
  DashboardSummary,
  HealthData,
  InventoryAdjustment,
  InventoryAdjustmentCreate,
  InventoryItem,
  Product,
  ProductCreate,
  Purchase,
  PurchaseCreate,
  Sale,
  SaleCreate,
  StockStatus,
  Supplier,
  SupplierCreate,
} from '../types/api';
import {
  addQuantities,
  calculateLineGst,
  compareQuantities,
  sumLineBases,
  formatScaledBigInt,
  multiplyQtyAndMoney,
  parseScaledBigInt,
  subtractQuantities,
  sumMoneyStrings,
} from '../utils/decimal';
import {
  type DateRangeParams,
  type ListResult,
  type ProductQueryParams,
  type SupplierQueryParams,
  TallyporterApiError,
  type TallyporterClient,
  type TransactionQueryParams,
} from './client';

function delay(ms = 140): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeStockStatus(currentStock: string, reorderLevel: string): StockStatus {
  const stock = parseScaledBigInt(currentStock, 3);
  if (stock <= 0n) return 'out_of_stock';
  const reorder = parseScaledBigInt(reorderLevel, 3);
  if (stock <= reorder) return 'low';
  return 'healthy';
}

function paginate<T>(items: T[], page = 1, pageSize = 20): ListResult<T> {
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    meta: {
      page,
      page_size: pageSize,
      total: items.length,
    },
  };
}

interface PendingTokenEntry {
  token: string;
  expiresAt: string;
  intent: 'create_purchase' | 'create_sale' | 'inventory_adjustment';
  purchasePayload?: PurchaseCreate;
  salePayload?: SaleCreate;
  adjustmentPayload?: InventoryAdjustmentCreate;
}

/**
 * Isolated Demo Preview Client for UI inspection when Prism/FastAPI is not running locally.
 * Completely separate from HttpTallyporterClient.
 */
export class DemoPreviewClient implements TallyporterClient {
  async listPurchaseDocuments(): Promise<import('./client').PurchaseDocument[]> { throw new Error('Purchase documents require the live API.'); }
  async uploadPurchaseDocument(): Promise<void> { throw new Error('Purchase documents require the live API.'); }
  async getPurchaseDocument(): Promise<{ filename: string; content_type: string; content_base64: string }> { throw new Error('Purchase documents require the live API.'); }
  private products: Product[] = [
    {
      id: 'prod_rice',
      name: 'Sona Masoori Rice',
      sku: 'RICE-001',
      unit: 'kg',
      selling_price: '62.00',
      reorder_level: '25.000',
      current_stock: '84.000',
      is_active: true,
    },
    {
      id: 'prod_toor',
      name: 'Toor Dal (Unpolished)',
      sku: 'DAL-104',
      unit: 'kg',
      selling_price: '158.00',
      reorder_level: '15.000',
      current_stock: '11.500',
      is_active: true,
    },
    {
      id: 'prod_oil',
      name: 'Mustard Oil Kachi Ghani',
      sku: 'OIL-202',
      unit: 'litre',
      selling_price: '165.00',
      reorder_level: '12.000',
      current_stock: '8.000',
      is_active: true,
    },
    {
      id: 'prod_salt',
      name: 'Tata Salt Iodised (1 kg)',
      sku: 'SLT-010',
      unit: 'pack',
      selling_price: '28.00',
      reorder_level: '20.000',
      current_stock: '54.000',
      is_active: true,
    },
    {
      id: 'prod_atta',
      name: 'Aashirvaad Whole Wheat Atta (5 kg)',
      sku: 'FLR-500',
      unit: 'bag',
      selling_price: '245.00',
      reorder_level: '8.000',
      current_stock: '0.000',
      is_active: true,
    },
    {
      id: 'prod_sugar',
      name: 'Refined Sulphurless Sugar',
      sku: 'SUG-008',
      unit: 'kg',
      selling_price: '48.00',
      reorder_level: '20.000',
      current_stock: '18.000',
      is_active: true,
    },
    {
      id: 'prod_tea',
      name: 'Red Label Leaf Tea (500 g)',
      sku: 'TEA-050',
      unit: 'pack',
      selling_price: '260.00',
      reorder_level: '6.000',
      current_stock: '22.000',
      is_active: true,
    },
    {
      id: 'prod_biscuit',
      name: 'Parle-G Gold Pack',
      sku: 'BSC-012',
      unit: 'pack',
      selling_price: '20.00',
      reorder_level: '15.000',
      current_stock: '68.000',
      is_active: true,
    },
  ];

  private suppliers: Supplier[] = [
    {
      id: 'sup_rahul',
      name: 'Rahul Grain Wholesale',
      phone: '+91 98204 51230',
      opening_balance: '8500.00',
      is_active: true,
    },
    {
      id: 'sup_ganesh',
      name: 'Shree Ganesh FMCG Distributors',
      phone: '+91 98112 77419',
      opening_balance: '4200.00',
      is_active: true,
    },
    {
      id: 'sup_kaveri',
      name: 'Kaveri Oil & Staples',
      phone: '+91 97650 33108',
      opening_balance: '0.00',
      is_active: true,
    },
  ];

  private purchases: Purchase[] = [
    {
      id: 'pur_demo_101',
      supplier_id: 'sup_rahul',
      purchased_at: '2026-11-24T09:15:00+05:30',
      total: '5100.00',
      items: [
        { product_id: 'prod_rice', quantity: '50.000', unit: 'kg', unit_cost: '48.00' },
        { product_id: 'prod_toor', quantity: '20.000', unit: 'kg', unit_cost: '135.00' },
      ],
    },
    {
      id: 'pur_demo_102',
      supplier_id: 'sup_ganesh',
      purchased_at: '2026-11-23T17:40:00+05:30',
      total: '1880.00',
      items: [
        { product_id: 'prod_salt', quantity: '40.000', unit: 'pack', unit_cost: '22.00' },
        { product_id: 'prod_biscuit', quantity: '50.000', unit: 'pack', unit_cost: '20.00' },
      ],
    },
  ];

  private sales: Sale[] = [
    {
      id: 'sal_demo_201',
      sold_at: '2026-11-24T11:20:00+05:30',
      total: '620.00',
      payment_method: 'upi',
      items: [
        { product_id: 'prod_rice', quantity: '5.000', unit: 'kg', unit_price: '62.00' },
        { product_id: 'prod_toor', quantity: '2.000', unit: 'kg', unit_price: '155.00' },
      ],
    },
    {
      id: 'sal_demo_202',
      sold_at: '2026-11-24T10:05:00+05:30',
      total: '454.00',
      payment_method: 'cash',
      items: [
        { product_id: 'prod_oil', quantity: '2.000', unit: 'litre', unit_price: '165.00' },
        { product_id: 'prod_salt', quantity: '2.000', unit: 'pack', unit_price: '28.00' },
        { product_id: 'prod_biscuit', quantity: '3.000', unit: 'pack', unit_price: '20.00' },
      ],
    },
    {
      id: 'sal_demo_203',
      sold_at: '2026-11-23T19:10:00+05:30',
      total: '780.00',
      payment_method: 'credit',
      items: [
        { product_id: 'prod_tea', quantity: '3.000', unit: 'pack', unit_price: '260.00' },
      ],
    },
  ];

  private businessGstin: string | null = null;
  private businessProfile = { name: 'Sharma Kirana & General Store', currency: 'INR', timezone: 'Asia/Kolkata' };
  private idempotencyStore = new Map<string, unknown>();
  private pendingTokens = new Map<string, PendingTokenEntry>();

  async getHealth(): Promise<HealthData> {
    await delay(60);
    return { status: 'ok', service: 'tallyporter-preview', version: '0.1.0' };
  }

  async getCurrentUser(): Promise<CurrentUserData> {
    await delay(80);
    return {
      user: {
        id: 'usr_demo',
        name: 'Rajesh Sharma',
        email: 'rajesh@sharmakirana.in',
      },
      business: {
        id: 'biz_demo',
        ...this.businessProfile,
        gstin: this.businessGstin,
      },
    };
  }

  async updateBusinessGstin(gstin: string | null): Promise<void> {
    this.businessGstin = gstin;
  }

  async updateBusinessUpi(_upiId: string | null): Promise<string | null> { throw new Error('UPI payment settings are only available for a live account.'); }

  async updateBusinessProfile(profile: { name: string; currency: string; timezone: string }): Promise<void> {
    this.businessProfile = { ...profile };
  }

  async getDashboardSummary(params?: DateRangeParams): Promise<DashboardSummary> {
    await delay(140);
    const dateParts = (value: Date) => {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(value);
      return ['year', 'month', 'day'].map((part) => parts.find((item) => item.type === part)?.value).join('-');
    };
    const today = dateParts(new Date());
    const todayRecords = this.sales.filter((sale) => dateParts(new Date(sale.sold_at)) === today);
    const todaySales = sumMoneyStrings(todayRecords.map((sale) => sale.total));
    const quantities = new Map<string, bigint>();
    for (const sale of todayRecords) {
      for (const item of sale.items) {
        quantities.set(item.product_id, (quantities.get(item.product_id) ?? 0n) + parseScaledBigInt(item.quantity, 3));
      }
    }
    const best = this.products
      .filter((product) => quantities.has(product.id))
      .sort((a, b) => {
        const difference = (quantities.get(b.id) ?? 0n) - (quantities.get(a.id) ?? 0n);
        return difference > 0n ? 1 : difference < 0n ? -1 : a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      })[0];
    const topSellingProduct = best ? {
      id: best.id, name: best.name, unit: best.unit,
      quantity: formatScaledBigInt(quantities.get(best.id) ?? 0n, 3),
        } : null;
    const selectedStart = params?.from || today.slice(0, 7) + '-01';
    const selectedEnd = params?.to || today;
    const monthSales = sumMoneyStrings(this.sales
      .filter((sale) => {
        const day = dateParts(new Date(sale.sold_at));
        return day >= selectedStart && day <= selectedEnd;
      })
      .map((sale) => sale.total));
    const inventoryValue = sumMoneyStrings(
      this.products.map((p) => {
        const clamped = parseScaledBigInt(p.current_stock, 3) > 0n ? p.current_stock : '0.000';
        return multiplyQtyAndMoney(clamped, p.selling_price);
      }),
    );
    const lowStockCount = this.products.filter(
      (p) => computeStockStatus(p.current_stock, p.reorder_level) !== 'healthy',
    ).length;

    return {
      currency: 'INR',
      today_sales: todaySales,
      top_selling_product: topSellingProduct,
      month_sales: monthSales,
      inventory_value: inventoryValue,
      low_stock_count: lowStockCount,
      receivables: '6200.00',
      payables: '12700.00',
      gross_profit_estimate: '9640.00',
    };
  }

  async listProducts(params?: ProductQueryParams): Promise<ListResult<Product>> {
    await delay(120);
    const q = (params?.search ?? '').trim().toLowerCase();
    let filtered = this.products.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        p.unit.toLowerCase().includes(q)
      );
    });
    if (params?.low_stock) {
      filtered = filtered.filter(
        (p) => computeStockStatus(p.current_stock, p.reorder_level) !== 'healthy',
      );
    }
    return paginate(filtered, params?.page ?? 1, params?.page_size ?? 20);
  }

  async createProduct(payload: ProductCreate): Promise<Product> {
    await delay(160);
    const product: Product = {
      id: `prod_${Date.now().toString(36)}`,
      name: payload.name.trim(),
      expiry_date: payload.expiry_date ?? null,
      gst_rate: payload.gst_rate ?? "0",
      discount_rate: payload.discount_rate ?? "0",
      sku: payload.sku ?? null,
      unit: payload.unit.trim(),
      selling_price: payload.selling_price,
      reorder_level: payload.reorder_level,
      current_stock: '0.000',
      is_active: true,
    };
    this.products = [product, ...this.products];
    return product;
  }

  async getProduct(productId: string): Promise<Product> {
    await delay(90);
    const found = this.products.find((p) => p.id === productId);
    if (!found) {
      throw new TallyporterApiError({
        message: 'Product not found in active business.',
        status: 404,
        code: 'NOT_FOUND',
      });
    }
    return found;
  }

  async updateProductGst(productId: string, gstRate: string): Promise<Product> {
    const product = await this.getProduct(productId);
    const updated = { ...product, gst_rate: gstRate };
    this.products = this.products.map(p => p.id === productId ? updated : p);
    return updated;
  }

  async updateProduct(productId: string, payload: ProductCreate & { is_active?: boolean }): Promise<Product> {
    const old = await this.getProduct(productId);
    const updated = { ...old, ...payload };
    this.products = this.products.map(p => p.id === productId ? updated : p);
    return updated;
  }

  async getInventory(params?: ProductQueryParams): Promise<ListResult<InventoryItem>> {
    await delay(120);
    const q = (params?.search ?? '').trim().toLowerCase();
    let items: InventoryItem[] = this.products
      .filter((p) => (!q ? true : p.name.toLowerCase().includes(q)))
      .map((p) => {
        const clamped = parseScaledBigInt(p.current_stock, 3) > 0n ? p.current_stock : '0.000';
        return {
          product_id: p.id,
          product_name: p.name,
          unit: p.unit,
          current_stock: p.current_stock,
          reorder_level: p.reorder_level,
          stock_status: computeStockStatus(p.current_stock, p.reorder_level),
          inventory_value: multiplyQtyAndMoney(clamped, p.selling_price),
        };
      });

    if (params?.low_stock) {
      items = items.filter((item) => item.stock_status !== 'healthy');
      items.sort((a, b) => {
        const aStock = parseScaledBigInt(a.current_stock, 3);
        const bStock = parseScaledBigInt(b.current_stock, 3);
        if (aStock <= 0n && bStock > 0n) return -1;
        if (bStock <= 0n && aStock > 0n) return 1;
        const aLevel = parseScaledBigInt(a.reorder_level, 3);
        const bLevel = parseScaledBigInt(b.reorder_level, 3);
        const difference = aStock * (bLevel || 1n) - bStock * (aLevel || 1n);
        return difference < 0n ? -1 : difference > 0n ? 1 : a.product_name.localeCompare(b.product_name);
      });
    }

    return paginate(items, params?.page ?? 1, params?.page_size ?? 20);
  }

  async listStockMovements(_productId: string, page: number): Promise<import('./client').ListResult<import('./client').StockMovement>> {
    return { items: [], meta: { page, page_size: 20, total: 0 } };
  }

  async createInventoryAdjustment(
    payload: InventoryAdjustmentCreate,
    idempotencyKey: string,
  ): Promise<InventoryAdjustment> {
    await delay(160);
    if (this.idempotencyStore.has(idempotencyKey)) {
      return this.idempotencyStore.get(idempotencyKey) as InventoryAdjustment;
    }

    const idx = this.products.findIndex((p) => p.id === payload.product_id);
    if (idx === -1) {
      throw new TallyporterApiError({
        message: 'Selected product was not found.',
        status: 404,
        code: 'PRODUCT_NOT_FOUND',
      });
    }

    const updatedStock = addQuantities(this.products[idx].current_stock, payload.quantity_delta);
    if (parseScaledBigInt(updatedStock, 3) < 0n) {
      throw new TallyporterApiError({
        message: `Adjustment would reduce ${this.products[idx].name} stock below zero.`,
        status: 400,
        code: 'INSUFFICIENT_STOCK',
        details: [{ field: 'quantity_delta', issue: 'Resulting stock cannot be negative.' }],
      });
    }

    this.products[idx] = { ...this.products[idx], current_stock: updatedStock };
    const adjustment: InventoryAdjustment = {
      id: `adj_${Date.now().toString(36)}`,
      product_id: payload.product_id,
      quantity_delta: payload.quantity_delta,
      reason: payload.reason,
      created_at: new Date().toISOString(),
    };
    this.idempotencyStore.set(idempotencyKey, adjustment);
    return adjustment;
  }

  async listSuppliers(params?: SupplierQueryParams): Promise<ListResult<Supplier>> {
    await delay(110);
    const q = (params?.search ?? '').trim().toLowerCase();
    const filtered = this.suppliers.filter((s) =>
      !q ? true : s.name.toLowerCase().includes(q) || (s.phone ?? '').includes(q),
    );
    return paginate(filtered, params?.page ?? 1, params?.page_size ?? 20);
  }

  async createSupplier(payload: SupplierCreate): Promise<Supplier> {
    await delay(150);
    const supplier: Supplier = {
      id: `sup_${Date.now().toString(36)}`,
      name: payload.name.trim(),
      phone: payload.phone ?? null,
      opening_balance: payload.opening_balance ?? '0.00',
      is_active: true,
    };
    this.suppliers = [supplier, ...this.suppliers];
    return supplier;
  }

  async updateSupplier(id: string, payload: { name: string; phone: string | null; is_active: boolean }): Promise<Supplier> {
    const supplier = this.suppliers.find((item) => item.id === id);
    if (!supplier) throw new Error('Supplier not found');
    Object.assign(supplier, payload);
    return supplier;
  }

  async listPurchases(params?: TransactionQueryParams): Promise<ListResult<Purchase>> {
    await delay(120);
    const filtered = this.purchases.filter((p) => {
      if (params?.supplier_id && p.supplier_id !== params.supplier_id) return false;
      const day = p.purchased_at.slice(0, 10);
      if (params?.from && day < params.from) return false;
      if (params?.to && day > params.to) return false;
      return true;
    });
    return paginate(filtered, params?.page ?? 1, params?.page_size ?? 20);
  }

  async createPurchase(payload: PurchaseCreate, idempotencyKey: string): Promise<Purchase> {
    await delay(180);
    if (this.idempotencyStore.has(idempotencyKey)) {
      return this.idempotencyStore.get(idempotencyKey) as Purchase;
    }

    const purchaseItems = payload.items.map(item => ({ ...item, tax_amount: item.gst_rate == null ? null : calculateLineGst(item.quantity, item.unit_cost, item.gst_rate) }));
    const total = sumMoneyStrings([sumLineBases(purchaseItems.map(item => ({quantity: item.quantity, unit_price: item.unit_cost}))), ...purchaseItems.map(item => item.tax_amount ?? '0.00')]);

    for (const item of payload.items) {
      const idx = this.products.findIndex((p) => p.id === item.product_id);
      if (idx === -1) {
        throw new TallyporterApiError({
          message: `Product ${item.product_id} not found.`,
          status: 400,
          code: 'INVALID_PRODUCT',
        });
      }
      this.products[idx] = {
        ...this.products[idx],
        current_stock: addQuantities(this.products[idx].current_stock, item.quantity),
      };
    }

    const purchase: Purchase = {
      id: `pur_${Date.now().toString(36)}`,
      supplier_id: payload.supplier_id,
      purchased_at: payload.purchased_at,
      total,
      items: purchaseItems,
      payment_method: payload.payment_method ?? null,
      note: payload.note ?? null,
    };
    this.purchases = [purchase, ...this.purchases];
    this.idempotencyStore.set(idempotencyKey, purchase);
    return purchase;
  }

  async listSales(params?: TransactionQueryParams): Promise<ListResult<Sale>> {
    await delay(120);
    const filtered = this.sales.filter((s) => {
      const search = params?.search?.trim().toLowerCase();
      if (search && ![s.customer_name ?? '', s.customer_phone ?? ''].some(value => value.toLowerCase().includes(search))) return false;
      const day = s.sold_at.slice(0, 10);
      if (params?.from && day < params.from) return false;
      if (params?.to && day > params.to) return false;
      return true;
    });
    return paginate(filtered, params?.page ?? 1, params?.page_size ?? 20);
  }

  async createSale(payload: SaleCreate, idempotencyKey: string): Promise<Sale> {
    await delay(180);
    if (this.idempotencyStore.has(idempotencyKey)) {
      return this.idempotencyStore.get(idempotencyKey) as Sale;
    }

    for (const item of payload.items) {
      const product = this.products.find((p) => p.id === item.product_id);
      if (!product) {
        throw new TallyporterApiError({
          message: `Product ${item.product_id} not found.`,
          status: 400,
          code: 'INVALID_PRODUCT',
        });
      }
      if (compareQuantities(product.current_stock, item.quantity) < 0) {
        throw new TallyporterApiError({
          message: `Insufficient stock for ${product.name} (available: ${product.current_stock} ${product.unit}).`,
          status: 409,
          code: 'INSUFFICIENT_STOCK',
          details: [{ field: 'items', issue: `${product.name} does not have enough stock.` }],
        });
      }
    }

    for (const item of payload.items) {
      const idx = this.products.findIndex((p) => p.id === item.product_id);
      this.products[idx] = {
        ...this.products[idx],
        current_stock: subtractQuantities(this.products[idx].current_stock, item.quantity),
      };
    }

    const saleItems = payload.items.map(item => {
      const product = this.products.find(p => p.id === item.product_id)!;
      const gst_rate = product.gst_rate ?? '0';
      return { ...item, gst_rate, tax_amount: calculateLineGst(item.quantity, item.unit_price, gst_rate) };
    });
    const tax_amount = sumMoneyStrings(saleItems.map(item => item.tax_amount));
    const total = sumMoneyStrings([sumLineBases(saleItems), tax_amount]);
    const sale: Sale = {
      tax_amount, tax_type: payload.tax_type ?? 'intra_state',
      id: `sal_${Date.now().toString(36)}`,
      sold_at: payload.sold_at,
      total,
      payment_method: payload.payment_method ?? 'cash',
      payment_status: payload.payment_method === 'upi' ? 'pending' : payload.payment_method === 'credit' ? 'unpaid' : 'paid',
      payment_confirmed_at: payload.payment_method === 'upi' || payload.payment_method === 'credit' ? null : new Date().toISOString(),
      customer_name: payload.customer_name ?? null,
      customer_phone: payload.customer_phone ?? null,
      customer_gstin: payload.customer_gstin ?? null,
      seller_gstin: this.businessGstin,
      items: saleItems,
    };
    this.sales = [sale, ...this.sales];
    this.idempotencyStore.set(idempotencyKey, sale);
    return sale;
  }

  async confirmSalePayment(saleId: string): Promise<Sale> {
    const sale = this.sales.find((item) => item.id === saleId);
    if (!sale) throw new Error('Sale not found.');
    if (sale.payment_method !== 'upi') throw new Error('Only UPI sales can be confirmed here.');
    sale.payment_status = 'paid';
    sale.payment_confirmed_at = new Date().toISOString();
    return sale;
  }

  async parseAssistantCommand(payload: AssistantParseRequest): Promise<AssistantParseData> {
    await delay(240);
    const msg = payload.message.toLowerCase();

    const matchedProduct =
      this.products.find((p) => msg.includes(p.name.toLowerCase().split(' ')[0])) ??
      this.products.find((p) => msg.includes('rice')) ??
      this.products[0];

    const matchedSupplier =
      this.suppliers.find((s) => msg.includes(s.name.toLowerCase().split(' ')[0])) ??
      this.suppliers[0];

    const qtyMatch = msg.match(/(\d+(?:\.\d{1,3})?)\s*(?:kg|litre|l|pack|bag|pcs|units?)/i);
    const rateMatch = msg.match(/(?:@|at|rs\.?|₹)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:rs|₹|\/kg|\/pack|\/litre)/i);

    const qty = qtyMatch ? qtyMatch[1] : null;
    const rate = rateMatch ? (rateMatch[1] ?? rateMatch[2]) : null;

    if (msg.includes('sold') || msg.includes('sale') || msg.includes('sell')) {
      if (!qty) {
        return {
          status: 'needs_clarification',
          intent: 'create_sale',
          summary: `Prepare sale entry for ${matchedProduct.name}`,
          missing_fields: ['quantity'],
          clarification_question: `How many ${matchedProduct.unit} of ${matchedProduct.name} were sold?`,
          proposal: null,
          confirmation_token: null,
          expires_at: null,
        };
      }
      const unitPrice = rate ?? matchedProduct.selling_price;
      const total = multiplyQtyAndMoney(qty, unitPrice);
      const token = `demo_tok_sale_${Date.now().toString(36)}_confirm`;
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      this.pendingTokens.set(token, {
        token,
        expiresAt,
        intent: 'create_sale',
        salePayload: {
          sold_at: new Date().toISOString(),
          payment_method: msg.includes('upi') ? 'upi' : msg.includes('credit') ? 'credit' : 'cash',
          items: [
            {
              product_id: matchedProduct.id,
              quantity: qty,
              unit: matchedProduct.unit,
              unit_price: unitPrice,
            },
          ],
          note: 'Recorded via Assistant',
        },
      });

      return {
        status: 'needs_confirmation',
        intent: 'create_sale',
        summary: `Record sale of ${qty} ${matchedProduct.unit} ${matchedProduct.name} at ₹${unitPrice}/${matchedProduct.unit} (Total ₹${total}).`,
        missing_fields: [],
        clarification_question: null,
        proposal: {
          supplier_id: null,
          items: [
            {
              product_id: matchedProduct.id,
              quantity: qty,
              unit: matchedProduct.unit,
              unit_cost: unitPrice,
            },
          ],
          total,
        },
        confirmation_token: token,
        expires_at: expiresAt,
      };
    }

    if (msg.includes('adjust') || msg.includes('damaged') || msg.includes('expired') || msg.includes('spoil')) {
      const signedMatch = msg.match(/(-?\d+(?:\.\d{1,3})?)/);
      if (!signedMatch) {
        return {
          status: 'needs_clarification',
          intent: 'inventory_adjustment',
          summary: `Adjust stock for ${matchedProduct.name}`,
          missing_fields: ['quantity_delta', 'reason'],
          clarification_question: `Specify the quantity change (e.g. -2) and reason for ${matchedProduct.name}.`,
          proposal: null,
          confirmation_token: null,
          expires_at: null,
        };
      }
      const delta = msg.includes('damaged') || msg.includes('lost') || msg.includes('expired')
        ? (signedMatch[1].startsWith('-') ? signedMatch[1] : `-${signedMatch[1]}`)
        : signedMatch[1];

      const token = `demo_tok_adj_${Date.now().toString(36)}_confirm`;
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      this.pendingTokens.set(token, {
        token,
        expiresAt,
        intent: 'inventory_adjustment',
        adjustmentPayload: {
          product_id: matchedProduct.id,
          quantity_delta: delta,
          reason: payload.message.slice(0, 120),
        },
      });

      return {
        status: 'needs_confirmation',
        intent: 'inventory_adjustment',
        summary: `Adjust ${matchedProduct.name} stock by ${delta} ${matchedProduct.unit} with audit note.`,
        missing_fields: [],
        clarification_question: null,
        proposal: {
          supplier_id: null,
          items: [
            {
              product_id: matchedProduct.id,
              quantity: delta,
              unit: matchedProduct.unit,
              unit_cost: '0.00',
            },
          ],
          total: '0.00',
        },
        confirmation_token: token,
        expires_at: expiresAt,
      };
    }

    if (msg.includes('bought') || msg.includes('purchase') || msg.includes('stock')) {
      const missing: string[] = [];
      if (!qty) missing.push('quantity');
      if (!rate) missing.push('unit_cost');

      if (missing.length > 0) {
        return {
          status: 'needs_clarification',
          intent: 'create_purchase',
          summary: `Prepare purchase entry for ${matchedProduct.name} from ${matchedSupplier.name}`,
          missing_fields: missing,
          clarification_question: `Please include both quantity and cost per ${matchedProduct.unit} (e.g. "Bought 10kg rice from Rahul at 48rs/kg").`,
          proposal: null,
          confirmation_token: null,
          expires_at: null,
        };
      }

      const total = multiplyQtyAndMoney(qty!, rate!);
      const token = `demo_tok_pur_${Date.now().toString(36)}_confirm`;
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      this.pendingTokens.set(token, {
        token,
        expiresAt,
        intent: 'create_purchase',
        purchasePayload: {
          supplier_id: matchedSupplier.id,
          purchased_at: new Date().toISOString(),
          items: [
            {
              product_id: matchedProduct.id,
              quantity: qty!,
              unit: matchedProduct.unit,
              unit_cost: rate!,
            },
          ],
          note: 'Recorded via Assistant',
        },
      });

      return {
        status: 'needs_confirmation',
        intent: 'create_purchase',
        summary: `Record ${qty} ${matchedProduct.unit} of ${matchedProduct.name} purchased from ${matchedSupplier.name} at ₹${rate}/${matchedProduct.unit}.`,
        missing_fields: [],
        clarification_question: null,
        proposal: {
          supplier_id: matchedSupplier.id,
          items: [
            {
              product_id: matchedProduct.id,
              quantity: qty!,
              unit: matchedProduct.unit,
              unit_cost: rate!,
            },
          ],
          total,
        },
        confirmation_token: token,
        expires_at: expiresAt,
      };
    }

    return {
      status: 'needs_clarification',
      intent: 'unknown',
      summary: 'Could not determine transaction type.',
      missing_fields: ['intent', 'items'],
      clarification_question:
        'Try phrasing as a purchase ("Bought 10kg rice from Rahul at 48rs/kg"), sale ("Sold 3 kg toor dal"), or stock adjustment ("Adjust salt by -2 damaged").',
      proposal: null,
      confirmation_token: null,
      expires_at: null,
    };
  }

  async confirmAssistantAction(
    payload: AssistantConfirmRequest,
    idempotencyKey: string,
  ): Promise<AssistantConfirmData> {
    await delay(200);
    if (this.idempotencyStore.has(idempotencyKey)) {
      return this.idempotencyStore.get(idempotencyKey) as AssistantConfirmData;
    }

    const entry = this.pendingTokens.get(payload.confirmation_token);
    if (!entry) {
      throw new TallyporterApiError({
        message: 'Confirmation token is invalid or has already been consumed.',
        status: 409,
        code: 'CONFIRMATION_TOKEN_INVALID',
      });
    }

    if (new Date(entry.expiresAt).getTime() < Date.now()) {
      this.pendingTokens.delete(payload.confirmation_token);
      throw new TallyporterApiError({
        message: 'Confirmation token expired. Please parse the command again.',
        status: 422,
        code: 'CONFIRMATION_TOKEN_EXPIRED',
      });
    }

    let result: AssistantConfirmData;
    if (entry.intent === 'create_purchase' && entry.purchasePayload) {
      const created = await this.createPurchase(entry.purchasePayload, `${idempotencyKey}-exec`);
      result = {
        status: 'executed',
        action_id: `act_${Date.now().toString(36)}`,
        resource_type: 'purchase',
        resource_id: created.id,
        message: `Purchase ${created.id} recorded and stock updated.`,
      };
    } else if (entry.intent === 'create_sale' && entry.salePayload) {
      const created = await this.createSale(entry.salePayload, `${idempotencyKey}-exec`);
      result = {
        status: 'executed',
        action_id: `act_${Date.now().toString(36)}`,
        resource_type: 'sale',
        resource_id: created.id,
        message: `Sale ${created.id} recorded and stock deducted.`,
      };
    } else if (entry.intent === 'inventory_adjustment' && entry.adjustmentPayload) {
      const created = await this.createInventoryAdjustment(
        entry.adjustmentPayload,
        `${idempotencyKey}-exec`,
      );
      result = {
        status: 'executed',
        action_id: `act_${Date.now().toString(36)}`,
        resource_type: 'inventory_adjustment',
        resource_id: created.id,
        message: `Inventory adjustment ${created.id} recorded.`,
      };
    } else {
      throw new TallyporterApiError({
        message: 'Unsupported confirmation payload.',
        status: 422,
        code: 'UNSUPPORTED_ACTION',
      });
    }

    this.pendingTokens.delete(payload.confirmation_token);
    this.idempotencyStore.set(idempotencyKey, result);
    return result;
  }
}
