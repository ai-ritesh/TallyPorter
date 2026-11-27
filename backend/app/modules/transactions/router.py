import hashlib
import json
import base64
import binascii
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, ROUND_HALF_UP, localcontext
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.modules.inventory.models import IdempotencyRecord, StockMovement
from app.modules.auth.models import Business, Membership, User
from app.modules.products.models import Product
from app.modules.suppliers.models import Supplier
from app.modules.transactions.models import Transaction, TransactionItem, PurchaseDocument, RefundRequest

router = APIRouter(tags=["Transactions"])
Database = Annotated[Session, Depends(get_db_session)]
Context = Annotated[BusinessContext, Depends(require_development_context)]
Key = Annotated[str, Header(alias="Idempotency-Key", min_length=8, max_length=128)]
Amount = Annotated[str, Field(pattern=r"^[0-9]+(\.[0-9]{1,2})?$")]
Quantity = Annotated[str, Field(pattern=r"^[0-9]+(\.[0-9]{1,3})?$")]


class RefundRequestCreate(BaseModel):
    sale_id: str = Field(max_length=40)
    product_id: str = Field(max_length=40)
    quantity: Quantity
    reason: str = Field(min_length=3, max_length=300)


@router.post('/refund-requests', status_code=201)
def create_refund_request(payload: RefundRequestCreate, context: Context, session: Database, key: Key) -> dict:
    if context.role != 'cashier':
        raise HTTPException(status_code=403, detail='Only sales staff can request a refund')
    request_hash = hashlib.sha256(json.dumps(payload.model_dump(), sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    record_id = f'idem_{uuid4().hex}'
    inserted = session.execute(insert(IdempotencyRecord).values(id=record_id, business_id=context.business_id, operation=f'refund:{context.user_id}', key=key, request_hash=request_hash).on_conflict_do_nothing(constraint='uq_idempotency_business_operation_key').returning(IdempotencyRecord.id)).scalar_one_or_none()
    if inserted is None:
        previous = session.scalar(select(IdempotencyRecord).where(IdempotencyRecord.business_id == context.business_id, IdempotencyRecord.operation == f'refund:{context.user_id}', IdempotencyRecord.key == key))
        if previous is None or previous.request_hash != request_hash or previous.response is None:
            raise HTTPException(status_code=409, detail='Idempotency key already used or processing')
        return previous.response
    sale = session.scalar(select(Transaction).where(Transaction.id == payload.sale_id, Transaction.business_id == context.business_id, Transaction.kind == 'sale', Transaction.salesperson_id == context.user_id).with_for_update())
    if sale is None:
        raise HTTPException(status_code=404, detail='Sale not found in your history')
    quantity = Decimal(payload.quantity)
    if quantity <= 0 or quantity >= Decimal('1e17') or len(payload.reason.strip()) < 3:
        raise HTTPException(status_code=400, detail='Enter a valid quantity and reason')
    sold = session.scalar(select(func.sum(TransactionItem.quantity)).where(TransactionItem.transaction_id == sale.id, TransactionItem.business_id == context.business_id, TransactionItem.product_id == payload.product_id)) or Decimal('0')
    requested = session.scalar(select(func.sum(RefundRequest.quantity)).where(RefundRequest.business_id == context.business_id, RefundRequest.sale_id == sale.id, RefundRequest.product_id == payload.product_id, RefundRequest.status != 'rejected')) or Decimal('0')
    if quantity + requested > sold:
        raise HTTPException(status_code=409, detail='Quantity exceeds the unrequested quantity on this sale')
    request = RefundRequest(id=f'ref_{uuid4().hex}', business_id=context.business_id, sale_id=sale.id, product_id=payload.product_id, quantity=quantity, reason=payload.reason.strip(), status='pending', requested_by=context.user_id, created_at=datetime.now(UTC))
    session.add(request)
    result = {'success': True, 'data': {'id': request.id, 'status': request.status}, 'error': None, 'meta': {}}
    session.get(IdempotencyRecord, record_id).response = result
    session.commit()
    return result


@router.get('/refund-requests')
def list_refund_requests(context: Context, session: Database, page: Annotated[int, Query(ge=1)] = 1, page_size: Annotated[int, Query(ge=1, le=100)] = 20) -> dict:
    filters = [RefundRequest.business_id == context.business_id]
    if context.role == 'cashier': filters.append(RefundRequest.requested_by == context.user_id)
    total = session.scalar(select(func.count()).select_from(RefundRequest).where(*filters)) or 0
    rows = session.execute(select(RefundRequest, Product.name, Product.unit).join(Product, (Product.id == RefundRequest.product_id) & (Product.business_id == context.business_id)).where(*filters).order_by(RefundRequest.created_at.desc(), RefundRequest.id.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return {'success': True, 'data': {'items': [{'id': r.id, 'sale_id': r.sale_id, 'product_id': r.product_id, 'product_name': name, 'unit': unit, 'quantity': format(r.quantity, '.3f'), 'reason': r.reason, 'status': r.status, 'created_at': r.created_at.isoformat()} for r, name, unit in rows]}, 'error': None, 'meta': {'total': total, 'page': page, 'page_size': page_size}}


class RefundReview(BaseModel):
    status: Literal['reviewed', 'rejected']


@router.put('/refund-requests/{request_id}')
def review_refund_request(request_id: str, payload: RefundReview, context: Context, session: Database) -> dict:
    if context.role != 'owner': raise HTTPException(status_code=403, detail='Only the owner can review refund requests')
    request = session.scalar(select(RefundRequest).where(RefundRequest.id == request_id, RefundRequest.business_id == context.business_id).with_for_update())
    if request is None: raise HTTPException(status_code=404, detail='Refund request not found')
    if request.status != 'pending': raise HTTPException(status_code=409, detail='Request has already been reviewed')
    request.status = payload.status
    session.commit()
    return {'success': True, 'data': {'id': request.id, 'status': request.status}, 'error': None, 'meta': {}}


class PurchaseItem(BaseModel):
    gst_rate: str | None = Field(default=None, pattern=r"^[0-9]{1,3}(\.[0-9]{1,2})?$")
    product_id: str
    quantity: Quantity
    unit: str
    unit_cost: Amount


class SaleItem(BaseModel):
    product_id: str
    quantity: Quantity
    unit: str
    unit_price: Amount


class PurchaseCreate(BaseModel):
    payment_method: Literal["cash", "upi", "card", "credit", "other"] | None = None
    supplier_id: str
    purchased_at: AwareDatetime
    items: list[PurchaseItem] = Field(min_length=1, max_length=1000)
    note: str | None = Field(default=None, max_length=500)


class SaleCreate(BaseModel):
    sold_at: AwareDatetime
    items: list[SaleItem] = Field(min_length=1, max_length=1000)
    payment_method: Literal["cash", "upi", "card", "credit", "other"] | None = None
    customer_name: str | None = Field(default=None, max_length=120)
    customer_phone: str | None = Field(default=None, max_length=24)
    tax_type: Literal["intra_state", "inter_state"] = "intra_state"
    customer_gstin: str | None = Field(default=None, pattern="^[0-9A-Z]{15}$")
    note: str | None = Field(default=None, max_length=500)


class DocumentUpload(BaseModel):
    filename: str = Field(min_length=1, max_length=180)
    content_type: Literal["application/pdf", "image/png", "image/jpeg"]
    content_base64: str = Field(min_length=1, max_length=7_000_000)


def purchase_for_document(purchase_id: str, context: BusinessContext, session: Session) -> Transaction:
    purchase = session.scalar(select(Transaction).where(Transaction.id == purchase_id, Transaction.business_id == context.business_id, Transaction.kind == "purchase"))
    if purchase is None:
        raise HTTPException(status_code=404, detail="Purchase not found")
    return purchase


@router.post("/purchases/{purchase_id}/documents", status_code=201)
def upload_purchase_document(purchase_id: str, payload: DocumentUpload, context: Context, session: Database) -> dict:
    purchase_for_document(purchase_id, context, session)
    try:
        content = base64.b64decode(payload.content_base64, validate=True)
    except (ValueError, binascii.Error):
        raise HTTPException(status_code=400, detail="Invalid document encoding") from None
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Document exceeds 5 MB")
    signatures = {"application/pdf": (b"%PDF-",), "image/png": (b"\x89PNG\r\n\x1a\n",), "image/jpeg": (b"\xff\xd8\xff",)}
    if not content.startswith(signatures[payload.content_type]):
        raise HTTPException(status_code=400, detail="Document content does not match its type")
    filename = payload.filename.replace('\\', '/').split('/')[-1].strip()
    if not filename or any(ord(ch) < 32 for ch in filename):
        raise HTTPException(status_code=400, detail="Invalid filename")
    document = PurchaseDocument(id=f"doc_{uuid4().hex}", business_id=context.business_id, purchase_id=purchase_id,
        filename=filename, content_type=payload.content_type, content=content, created_at=datetime.now(UTC))
    session.add(document); session.commit()
    return {"success": True, "data": {"id": document.id, "filename": document.filename}, "error": None, "meta": {}}


@router.get("/purchases/{purchase_id}/documents")
def list_purchase_documents(purchase_id: str, context: Context, session: Database) -> dict:
    purchase_for_document(purchase_id, context, session)
    rows = session.scalars(select(PurchaseDocument).where(PurchaseDocument.business_id == context.business_id, PurchaseDocument.purchase_id == purchase_id).order_by(PurchaseDocument.created_at.desc())).all()
    return {"success": True, "data": {"items": [{"id": d.id, "filename": d.filename, "content_type": d.content_type, "created_at": d.created_at.isoformat()} for d in rows]}, "error": None, "meta": {}}


@router.get("/purchases/{purchase_id}/documents/{document_id}")
def get_purchase_document(purchase_id: str, document_id: str, context: Context, session: Database) -> dict:
    purchase_for_document(purchase_id, context, session)
    document = session.scalar(select(PurchaseDocument).where(PurchaseDocument.id == document_id, PurchaseDocument.business_id == context.business_id, PurchaseDocument.purchase_id == purchase_id))
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found")
    return {"success": True, "data": {"filename": document.filename, "content_type": document.content_type, "content_base64": base64.b64encode(document.content).decode('ascii')}, "error": None, "meta": {}}


def serialize_transaction(transaction: Transaction) -> dict:
    items = []
    for item in transaction.items:
        data = {
            "product_id": item.product_id,
            "quantity": format(item.quantity, ".3f"),
            "unit": item.unit,
        }
        data["unit_cost" if transaction.kind == "purchase" else "unit_price"] = format(item.unit_price, ".2f")
        if item.gst_rate is not None:
            data.update(gst_rate=format(item.gst_rate, ".2f"), tax_amount=format(item.tax_amount, ".2f"))
        items.append(data)
    result = {"id": transaction.id, "total": format(transaction.total, ".2f"), "items": items}
    if transaction.kind == "purchase":
        result.update(supplier_id=transaction.supplier_id, purchased_at=transaction.occurred_at.isoformat(), payment_method=transaction.payment_method, note=transaction.note)
    else:
        result.update(sold_at=transaction.occurred_at.isoformat(), payment_method=transaction.payment_method,
                      payment_status=transaction.payment_status,
                      payment_confirmed_at=transaction.payment_confirmed_at.isoformat() if transaction.payment_confirmed_at else None,
                      customer_name=transaction.customer_name, customer_phone=transaction.customer_phone,
                      customer_gstin=transaction.customer_gstin, seller_gstin=transaction.seller_gstin,
                      tax_type=transaction.tax_type,
                      tax_amount=(format(sum((item.tax_amount or Decimal("0") for item in transaction.items), Decimal("0")), ".2f") if transaction.tax_type else None))
    return result


def create_transaction(
    kind: Literal["purchase", "sale"], payload: PurchaseCreate | SaleCreate,
    context: BusinessContext, session: Session, key: str,
) -> dict:
    request_data = payload.model_dump(mode="json")
    # Preserve replay hashes for sales created before customer details existed.
    for field in ("customer_name", "customer_phone", "customer_gstin"):
        if request_data.get(field) is None:
            request_data.pop(field, None)
    if kind == "purchase":
        if request_data.get("payment_method") is None: request_data.pop("payment_method", None)
        for entry in request_data["items"]:
            if entry.get("gst_rate") is None: entry.pop("gst_rate", None)
    if request_data.get("tax_type") == "intra_state":
        request_data.pop("tax_type")
    request_hash = hashlib.sha256(json.dumps(
        request_data, sort_keys=True, separators=(",", ":")
    ).encode()).hexdigest()
    record_id = f"idem_{uuid4().hex}"
    inserted = session.execute(insert(IdempotencyRecord).values(
        id=record_id, business_id=context.business_id, operation=kind,
        key=key, request_hash=request_hash,
    ).on_conflict_do_nothing(
        constraint="uq_idempotency_business_operation_key"
    ).returning(IdempotencyRecord.id)).scalar_one_or_none()
    if inserted is None:
        previous = session.scalar(select(IdempotencyRecord).where(
            IdempotencyRecord.business_id == context.business_id,
            IdempotencyRecord.operation == kind, IdempotencyRecord.key == key,
        ))
        if previous is None or previous.request_hash != request_hash:
            raise HTTPException(status_code=409, detail="Idempotency key already used for a different request")
        if previous.response is None:
            raise HTTPException(status_code=409, detail="Request is still processing")
        return previous.response

    if kind == "purchase":
        supplier = session.scalar(select(Supplier).where(
            Supplier.id == payload.supplier_id, Supplier.business_id == context.business_id,
            Supplier.is_active.is_(True),
        ))
        if supplier is None:
            raise HTTPException(status_code=400, detail="Supplier not found")

    product_ids = sorted({item.product_id for item in payload.items})
    products = session.scalars(select(Product).where(
        Product.business_id == context.business_id, Product.id.in_(product_ids),
        Product.is_active.is_(True),
    ).order_by(Product.id).with_for_update()).all()
    product_map = {product.id: product for product in products}
    if len(product_map) != len(product_ids):
        raise HTTPException(status_code=400, detail="Product not found")

    business = session.get(Business, context.business_id) if kind == "sale" else None
    sale_payment_status = None
    if kind == "sale":
        sale_payment_status = {
            "upi": "pending",
            "credit": "unpaid",
            "cash": "paid",
            "card": "paid",
            "other": "paid",
        }.get(payload.payment_method or "", "unverified")
    transaction = Transaction(
        id=f"{'pur' if kind == 'purchase' else 'sale'}_{uuid4().hex}",
        business_id=context.business_id, kind=kind,
        salesperson_id=context.user_id if kind == "sale" else None,
        supplier_id=payload.supplier_id if kind == "purchase" else None,
        occurred_at=payload.purchased_at if kind == "purchase" else payload.sold_at,
        payment_method=payload.payment_method,
        payment_status=sale_payment_status,
        tax_type=payload.tax_type if kind == "sale" else None,
        customer_name=payload.customer_name if kind == "sale" else None,
        customer_phone=payload.customer_phone if kind == "sale" else None,
        customer_gstin=payload.customer_gstin if kind == "sale" else None,
        seller_gstin=business.gstin if business is not None else None,
        note=payload.note, total=Decimal("0"),
    )
    total = Decimal("0")
    now = datetime.now(UTC)
    for position, item in enumerate(payload.items):
        product = product_map[item.product_id]
        quantity = Decimal(item.quantity)
        price = Decimal(item.unit_cost if kind == "purchase" else item.unit_price)
        if quantity <= 0 or quantity >= Decimal("1e17") or price >= Decimal("1e18"):
            raise HTTPException(status_code=400, detail="Invalid quantity or unit price")
        discount_price = (product.selling_price * (Decimal("100") - product.discount_rate) / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if kind == "sale" and context.role == "cashier" and price != discount_price:
            raise HTTPException(status_code=403, detail="Sales staff must use the current product price")
        if item.unit != product.unit:
            raise HTTPException(status_code=400, detail="Product unit does not match")
        delta = quantity if kind == "purchase" else -quantity
        new_stock = product.current_stock + delta
        if new_stock < 0:
            raise HTTPException(status_code=409, detail="Insufficient stock")
        if new_stock >= Decimal("1e17"):
            raise HTTPException(status_code=400, detail="Stock exceeds supported precision")
        product.current_stock = new_stock
        with localcontext() as decimal_context:
            decimal_context.prec = 50
            base = quantity * price
            rate = product.gst_rate if kind == "sale" else (Decimal(item.gst_rate) if item.gst_rate is not None else None)
            if rate is not None and rate > 100:
                raise HTTPException(status_code=400, detail="GST rate must be between 0 and 100 percent")
            tax = (base * rate / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if rate is not None else Decimal("0")
            total += base + tax
        transaction.items.append(TransactionItem(
            id=f"item_{uuid4().hex}", business_id=context.business_id,
            product_id=product.id, position=position, quantity=quantity,
            unit=item.unit, unit_price=price,
            gst_rate=rate,
            tax_amount=tax if rate is not None else None,
        ))
        session.add(StockMovement(
            id=f"mov_{uuid4().hex}", business_id=context.business_id,
            product_id=product.id, quantity_delta=delta,
            reason=f"{kind}:{transaction.id}", created_at=now,
        ))

    if total >= Decimal("1e18"):
        raise HTTPException(status_code=400, detail="Total exceeds supported precision")
    transaction.total = total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if transaction.total >= Decimal("1e18"):
        raise HTTPException(status_code=400, detail="Total exceeds supported precision")
    session.add(transaction)
    result = {"success": True, "data": serialize_transaction(transaction), "error": None, "meta": {}}
    record = session.get(IdempotencyRecord, record_id)
    record.response = result
    session.commit()
    return result


def list_transactions(
    kind: str, context: BusinessContext, session: Session,
    start: date | None, end: date | None, page: int, page_size: int, search: str | None = None, supplier_id: str | None = None,
) -> dict:
    if start and end and start > end:
        raise HTTPException(status_code=400, detail="Start date must not be after end date")
    filters = [Transaction.business_id == context.business_id, Transaction.kind == kind]
    if kind == "purchase" and supplier_id:
        filters.append(Transaction.supplier_id == supplier_id)
    if kind == "sale" and context.role == "cashier":
        filters.append(Transaction.salesperson_id == context.user_id)
    if kind == "sale" and search and search.strip():
        term = search.strip()
        filters.append(or_(Transaction.customer_name.icontains(term, autoescape=True), Transaction.customer_phone.icontains(term, autoescape=True)))
    if start:
        filters.append(Transaction.occurred_at >= datetime.combine(start, time.min, UTC))
    if end and end < date.max:
        filters.append(Transaction.occurred_at < datetime.combine(end + timedelta(days=1), time.min, UTC))
    total = session.scalar(select(func.count()).select_from(Transaction).where(*filters)) or 0
    transactions = session.scalars(select(Transaction).where(*filters)
        .options(selectinload(Transaction.items))
        .order_by(Transaction.occurred_at.desc(), Transaction.id)
        .offset((page - 1) * page_size).limit(page_size)).all()
    people = {}
    if kind == "sale":
        ids = {transaction.salesperson_id for transaction in transactions if transaction.salesperson_id}
        if ids:
            people = dict(session.execute(select(User.id, User.name).join(Membership, Membership.user_id == User.id).where(User.id.in_(ids), Membership.business_id == context.business_id)).all())
    records = []
    for transaction in transactions:
        record = serialize_transaction(transaction)
        if kind == "sale":
            record["salesperson_name"] = people.get(transaction.salesperson_id)
        records.append(record)
    return {"success": True, "data": {"items": records}, "error": None, "meta": {"page": page, "page_size": page_size, "total": total}}


@router.post("/purchases", status_code=201, operation_id="createPurchase")
def purchase(payload: PurchaseCreate, context: Context, session: Database, key: Key) -> dict:
    return create_transaction("purchase", payload, context, session, key)


@router.post("/sales", status_code=201, operation_id="createSale")
def sale(payload: SaleCreate, context: Context, session: Database, key: Key) -> dict:
    return create_transaction("sale", payload, context, session, key)


@router.put("/sales/{sale_id}/payment-confirmation", operation_id="confirmSalePayment")
def confirm_sale_payment(sale_id: str, context: Context, session: Database) -> dict:
    if context.role != "cashier":
        raise HTTPException(status_code=403, detail="Only the salesperson who recorded the sale can confirm payment")
    sale = session.scalar(select(Transaction).where(
        Transaction.id == sale_id,
        Transaction.business_id == context.business_id,
        Transaction.kind == "sale",
        Transaction.salesperson_id == context.user_id,
    ).with_for_update())
    if sale is None:
        raise HTTPException(status_code=404, detail="Sale not found in your history")
    if sale.payment_method != "upi":
        raise HTTPException(status_code=409, detail="Only UPI sales can be confirmed here")
    if sale.payment_status == "paid":
        return {"success": True, "data": serialize_transaction(sale), "error": None, "meta": {}}
    if sale.payment_status != "pending":
        raise HTTPException(status_code=409, detail="This sale is not awaiting UPI payment")
    sale.payment_status = "paid"
    sale.payment_confirmed_at = datetime.now(UTC)
    session.commit()
    return {"success": True, "data": serialize_transaction(sale), "error": None, "meta": {}}


@router.get("/purchases", operation_id="listPurchases")
def purchases(
    context: Context, session: Database,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    supplier_id: Annotated[str | None, Query(max_length=40)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> dict:
    return list_transactions("purchase", context, session, start, end, page, page_size, supplier_id=supplier_id)


@router.get("/sales", operation_id="listSales")
def sales(
    context: Context, session: Database,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> dict:
    return list_transactions("sale", context, session, start, end, page, page_size, search)
