export interface ApiErrorDetail {
  field?: string;
  issue?: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: ApiErrorDetail[];
}

export interface PageMeta {
  page: number;
  page_size: number;
  total: number;
}

export interface SuccessEnvelope<T, M = Record<string, unknown>> {
  success: true;
  data: T;
  error: null;
  meta: M;
}

export interface ErrorEnvelope {
  success: false;
  data: null;
  error: ApiErrorPayload;
  meta: Record<string, unknown>;
}

export interface HealthData {
  status: 'ok';
  service: string;
  version: string;
}

export interface User {
  role?: "owner" | "cashier";
  id: string;
  name: string;
  email: string;
}

export interface Business {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  gstin?: string | null;
  upi_id?: string | null;
}

export interface CurrentUserData {
  user: User;
  business: Business;
}

export interface DashboardSummary {
  currency: string;
  today_sales: string;
  top_selling_product?: { id: string; name: string; quantity: string; unit: string } | null;
  month_sales: string;
  inventory_value: string | null;
  low_stock_count: number;
  receivables: string | null;
  payables: string | null;
  gross_profit_estimate: string | null;
}

export interface Product {
  discount_rate?: string;
  gst_rate?: string;
  id: string;
  name: string;
  sku?: string | null;
  unit: string;
  selling_price: string;
  reorder_level: string;
  current_stock: string;
  is_active: boolean;
  expiry_date?: string | null;
}

export interface ProductCreate {
  discount_rate?: string;
  gst_rate?: string;
  expiry_date?: string | null;
  name: string;
  sku?: string | null;
  unit: string;
  selling_price: string;
  reorder_level: string;
}

export interface ListData<T> {
  items: T[];
}

export type StockStatus = 'healthy' | 'low' | 'out_of_stock';

export interface InventoryItem {
  product_id: string;
  product_name: string;
  unit: string;
  current_stock: string;
  reorder_level: string;
  stock_status: StockStatus;
  inventory_value: string | null;
}

export interface InventoryAdjustmentCreate {
  product_id: string;
  quantity_delta: string;
  reason: string;
}

export interface InventoryAdjustment {
  id: string;
  product_id: string;
  quantity_delta: string;
  reason: string;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string | null;
  opening_balance?: string;
  is_active: boolean;
}

export interface SupplierCreate {
  name: string;
  phone?: string | null;
  opening_balance?: string;
}

export interface PurchaseItemInput {
  gst_rate?: string | null;
  tax_amount?: string | null;
  product_id: string;
  quantity: string;
  unit: string;
  unit_cost: string;
}

export interface PurchaseCreate {
  payment_method?: PaymentMethod | null;
  supplier_id: string;
  purchased_at: string;
  items: PurchaseItemInput[];
  note?: string | null;
}

export interface Purchase {
  payment_method?: PaymentMethod | null;
  note?: string | null;
  id: string;
  supplier_id: string;
  purchased_at: string;
  total: string;
  items: PurchaseItemInput[];
}

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'credit' | 'other';

export interface SaleItemInput {
  gst_rate?: string;
  tax_amount?: string;
  product_id: string;
  quantity: string;
  unit: string;
  unit_price: string;
}

export interface SaleCreate {
  tax_type?: "intra_state" | "inter_state";
  customer_gstin?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  sold_at: string;
  items: SaleItemInput[];
  payment_method?: PaymentMethod;
  note?: string | null;
}

export interface Sale {
  salesperson_name?: string | null;
  tax_type?: "intra_state" | "inter_state" | null;
  tax_amount?: string;
  customer_gstin?: string | null;
  seller_gstin?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  id: string;
  sold_at: string;
  total: string;
  payment_method?: string | null;
  payment_status?: 'pending' | 'paid' | 'unpaid' | 'unverified' | null;
  payment_confirmed_at?: string | null;
  items: SaleItemInput[];
}

export interface AssistantParseRequest {
  message: string;
  conversation_id?: string | null;
  locale?: string;
}

export interface AssistantProposalItem {
  product_id: string;
  quantity: string;
  unit: string;
  unit_cost: string;
}

export interface AssistantProposal {
  supplier_id?: string | null;
  items?: AssistantProposalItem[];
  total?: string;
}

export type AssistantStatus = 'needs_clarification' | 'needs_confirmation';
export type AssistantIntent = 'create_purchase' | 'create_sale' | 'inventory_adjustment' | 'unknown';

export interface AssistantParseData {
  status: AssistantStatus;
  intent: AssistantIntent;
  summary: string;
  missing_fields: string[];
  clarification_question?: string | null;
  proposal?: AssistantProposal | null;
  confirmation_token?: string | null;
  expires_at?: string | null;
}

export interface AssistantConfirmRequest {
  confirmation_token: string;
}

export interface AssistantConfirmData {
  status: 'executed';
  action_id: string;
  resource_type: 'purchase' | 'sale' | 'inventory_adjustment';
  resource_id: string;
  message: string;
}
