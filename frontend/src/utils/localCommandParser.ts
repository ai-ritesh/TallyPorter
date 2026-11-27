import type { PaymentMethod, Product, Supplier } from '../types/api';
import { isValidMoney, isValidQuantity, multiplyQtyAndMoney } from './decimal';

export type LocalParsedIntent = 'create_purchase' | 'create_sale' | 'inventory_adjustment' | 'unknown';

export interface LocalParseResult {
  intent: LocalParsedIntent;
  status: 'needs_clarification' | 'ready_for_review';
  summary: string;
  missingFields: string[];
  clarificationQuestion: string | null;
  product: Product | null;
  supplier: Supplier | null;
  quantity: string | null;
  unitPriceOrCost: string | null;
  paymentMethod: PaymentMethod;
  reason: string | null;
  estimatedTotal: string | null;
}

export function parseLocalCommand(
  rawMessage: string,
  products: Product[],
  suppliers: Supplier[],
): LocalParseResult {
  const message = rawMessage.trim();
  const lower = message.toLowerCase();

  let intent: LocalParsedIntent = 'unknown';
  if (/\b(bought|buy|purchase|purchased|restock)\b/.test(lower)) {
    intent = 'create_purchase';
  } else if (/\b(sold|sell|sale|billed|bill)\b/.test(lower)) {
    intent = 'create_sale';
  } else if (/\b(adjust|damaged|expired|spoiled|wastage|correction)\b/.test(lower)) {
    intent = 'inventory_adjustment';
  }

  // Match product by full name or primary token
  const matchedProduct =
    products.find((p) => lower.includes(p.name.toLowerCase())) ??
    products.find((p) => {
      const tokens = p.name.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
      return tokens.some((t) => lower.includes(t));
    }) ??
    null;

  // Match supplier by full name or primary token
  const matchedSupplier =
    suppliers.find((s) => lower.includes(s.name.toLowerCase())) ??
    suppliers.find((s) => {
      const tokens = s.name.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
      return tokens.some((t) => lower.includes(t));
    }) ??
    null;

  // Quantity extraction
  const signedQtyMatch = lower.match(
    /(-?\d+(?:\.\d{1,3})?)\s*(?:kg|g|litre|litres|l|pack|packs|bag|bags|piece|pieces|pcs|box|boxes|units?)?\b/i,
  );
  const explicitQtyMatch = lower.match(
    /(?:for|qty|quantity)?\s*(-?\d+(?:\.\d{1,3})?)\s*(?:kg|litre|litres|l|pack|packs|bag|bags|piece|pieces|pcs|box|boxes|units?)\b/i,
  );
  const rawQty = explicitQtyMatch?.[1] ?? signedQtyMatch?.[1] ?? null;
  const quantity = rawQty && isValidQuantity(rawQty, intent === 'inventory_adjustment') ? rawQty : null;

  // Rate / price extraction
  const rateMatch = lower.match(
    /(?:@|at|rs\.?|₹)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:rs|₹|\/kg|\/litre|\/pack|\/piece|\/bag)/i,
  );
  const rawRate = rateMatch ? (rateMatch[1] ?? rateMatch[2] ?? null) : null;
  const unitPriceOrCost = rawRate && isValidMoney(rawRate) ? rawRate : null;

  let paymentMethod: PaymentMethod = 'cash';
  if (lower.includes('upi')) paymentMethod = 'upi';
  else if (lower.includes('card')) paymentMethod = 'card';
  else if (lower.includes('credit') || lower.includes('udhar')) paymentMethod = 'credit';

  if (intent === 'unknown') {
    return {
      intent,
      status: 'needs_clarification',
      summary: 'Unable to determine whether this is a purchase, sale, or stock adjustment.',
      missingFields: ['intent'],
      clarificationQuestion:
        'Start with "Bought ...", "Sold ...", or "Adjust ..." so the offline parser can prepare a draft.',
      product: matchedProduct,
      supplier: matchedSupplier,
      quantity,
      unitPriceOrCost,
      paymentMethod,
      reason: null,
      estimatedTotal: null,
    };
  }

  const missingFields: string[] = [];
  if (!matchedProduct) missingFields.push('product');
  if (!quantity) missingFields.push(intent === 'inventory_adjustment' ? 'quantity_delta' : 'quantity');

  if (intent === 'create_purchase') {
    if (!matchedSupplier) missingFields.push('supplier');
    if (!unitPriceOrCost) missingFields.push('unit_cost');
  }

  const resolvedUnitPrice =
    intent === 'create_sale' ? unitPriceOrCost ?? matchedProduct?.selling_price ?? null : unitPriceOrCost;

  if (intent === 'create_sale' && !resolvedUnitPrice) {
    missingFields.push('unit_price');
  }

  if (missingFields.length > 0) {
    return {
      intent,
      status: 'needs_clarification',
      summary: `Incomplete offline ${intent.replace('_', ' ')} command.`,
      missingFields,
      clarificationQuestion: `Missing: ${missingFields.join(', ')}. Include product name, quantity, and ${
        intent === 'create_purchase' ? 'supplier + unit cost (e.g. "Bought 10kg rice from Rahul at 48rs/kg")' : 'details'
      }.`,
      product: matchedProduct,
      supplier: matchedSupplier,
      quantity,
      unitPriceOrCost: resolvedUnitPrice,
      paymentMethod,
      reason: intent === 'inventory_adjustment' ? message : null,
      estimatedTotal: null,
    };
  }

  const estimatedTotal =
    quantity && resolvedUnitPrice && intent !== 'inventory_adjustment'
      ? multiplyQtyAndMoney(quantity, resolvedUnitPrice)
      : null;

  return {
    intent,
    status: 'ready_for_review',
    summary:
      intent === 'create_purchase'
        ? `Offline purchase draft: ${quantity} ${matchedProduct!.unit} ${matchedProduct!.name} from ${matchedSupplier!.name} at ₹${resolvedUnitPrice}/${matchedProduct!.unit}`
        : intent === 'create_sale'
          ? `Offline sale draft: ${quantity} ${matchedProduct!.unit} ${matchedProduct!.name} (${paymentMethod.toUpperCase()}) at ₹${resolvedUnitPrice}/${matchedProduct!.unit}`
          : `Offline stock adjustment draft: ${quantity} ${matchedProduct!.unit} for ${matchedProduct!.name}`,
    missingFields: [],
    clarificationQuestion: null,
    product: matchedProduct,
    supplier: matchedSupplier,
    quantity,
    unitPriceOrCost: resolvedUnitPrice,
    paymentMethod,
    reason: intent === 'inventory_adjustment' ? message.slice(0, 300) : null,
    estimatedTotal,
  };
}
