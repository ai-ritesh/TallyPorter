import hashlib
import json
from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import case, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.modules.inventory.models import IdempotencyRecord, StockMovement
from app.modules.products.models import Product

router = APIRouter(prefix="/inventory", tags=["Inventory"])
Database = Annotated[Session, Depends(get_db_session)]
Context = Annotated[BusinessContext, Depends(require_development_context)]
IdempotencyKey = Annotated[str, Header(alias="Idempotency-Key", min_length=8, max_length=128)]


@router.get("/movements")
def list_stock_movements(
    context: Context, session: Database,
    product_id: Annotated[str | None, Query(max_length=40)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> dict:
    filters = [StockMovement.business_id == context.business_id]
    if product_id:
        filters.append(StockMovement.product_id == product_id)
    total = session.scalar(select(func.count()).select_from(StockMovement).where(*filters)) or 0
    rows = session.execute(
        select(StockMovement, Product.name, Product.unit)
        .join(Product, (Product.id == StockMovement.product_id) & (Product.business_id == context.business_id))
        .where(*filters).order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
        .offset((page - 1) * page_size).limit(page_size)
    ).all()
    return {"success": True, "data": {"items": [
        {"id": m.id, "product_id": m.product_id, "product_name": name, "unit": unit,
         "quantity_delta": format(m.quantity_delta, ".3f"), "reason": m.reason, "created_at": m.created_at.isoformat()}
        for m, name, unit in rows]}, "error": None,
        "meta": {"page": page, "page_size": page_size, "total": total}}


class AdjustmentCreate(BaseModel):
    product_id: str
    quantity_delta: str = Field(pattern=r"^-?[0-9]+(\.[0-9]{1,3})?$")
    reason: str = Field(min_length=3, max_length=300)


class Adjustment(BaseModel):
    id: str
    product_id: str
    quantity_delta: str
    reason: str
    created_at: datetime


class AdjustmentResponse(BaseModel):
    success: Literal[True] = True
    data: Adjustment
    error: None = None
    meta: dict = Field(default_factory=dict)


@router.post("/adjustments", status_code=201, operation_id="createInventoryAdjustment")
def create_adjustment(
    payload: AdjustmentCreate, context: Context, session: Database, key: IdempotencyKey
) -> AdjustmentResponse:
    quantity = Decimal(payload.quantity_delta)
    if abs(quantity) >= Decimal("1e17"):
        raise HTTPException(status_code=400, detail="Quantity exceeds supported precision")

    request_hash = hashlib.sha256(
        json.dumps(payload.model_dump(), sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    operation = "inventory_adjustment"
    record_id = f"idem_{uuid4().hex}"
    inserted = session.execute(
        insert(IdempotencyRecord).values(
            id=record_id, business_id=context.business_id, operation=operation,
            key=key, request_hash=request_hash,
        ).on_conflict_do_nothing(
            constraint="uq_idempotency_business_operation_key"
        ).returning(IdempotencyRecord.id)
    ).scalar_one_or_none()

    if inserted is None:
        existing = session.scalar(select(IdempotencyRecord).where(
            IdempotencyRecord.business_id == context.business_id,
            IdempotencyRecord.operation == operation,
            IdempotencyRecord.key == key,
        ))
        if existing is None or existing.request_hash != request_hash:
            raise HTTPException(status_code=409, detail="Idempotency key already used for a different request")
        if existing.response is None:
            raise HTTPException(status_code=409, detail="Request is still processing")
        return AdjustmentResponse.model_validate(existing.response)

    product = session.scalar(select(Product).where(
        Product.id == payload.product_id, Product.business_id == context.business_id,
    ).with_for_update())
    if product is None:
        raise HTTPException(status_code=400, detail="Product not found")
    new_stock = product.current_stock + quantity
    if new_stock < 0:
        raise HTTPException(status_code=400, detail="Adjustment would result in negative stock")
    if new_stock >= Decimal("1e17"):
        raise HTTPException(status_code=400, detail="Stock exceeds supported precision")

    movement = StockMovement(
        id=f"adj_{uuid4().hex}", business_id=context.business_id,
        product_id=product.id, quantity_delta=quantity, reason=payload.reason,
        created_at=datetime.now(UTC),
    )
    product.current_stock = new_stock
    session.add(movement)
    result = AdjustmentResponse(data=Adjustment(
        id=movement.id, product_id=movement.product_id,
        quantity_delta=format(quantity, ".3f"), reason=movement.reason,
        created_at=movement.created_at,
    ))
    record = session.get(IdempotencyRecord, record_id)
    record.response = result.model_dump(mode="json")
    session.commit()
    return result


@router.get("", operation_id="getInventory")
def list_inventory(
    context: Context, session: Database,
    search: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    low_stock: bool | None = None,
) -> dict:
    filters = [Product.business_id == context.business_id, Product.is_active.is_(True)]
    if search:
        filters.append(or_(
            Product.name.icontains(search, autoescape=True),
            Product.sku.icontains(search, autoescape=True),
        ))
    if low_stock is not None:
        low = Product.current_stock <= Product.reorder_level
        filters.append(low if low_stock else ~low)
    total = session.scalar(select(func.count()).select_from(Product).where(*filters)) or 0
    order = (Product.name, Product.id)
    if low_stock:
        # Compare against each product's own threshold before taking the first page.
        order = (
            case((Product.current_stock <= 0, 0), else_=1),
            case((Product.reorder_level > 0, Product.current_stock / Product.reorder_level), else_=0),
            Product.name,
            Product.id,
        )
    products = session.scalars(
        select(Product).where(*filters).order_by(*order)
        .offset((page - 1) * page_size).limit(page_size)
    ).all()
    items = []
    for product in products:
        status = "out_of_stock" if product.current_stock <= 0 else (
            "low" if product.current_stock <= product.reorder_level else "healthy"
        )
        items.append({
            "product_id": product.id, "product_name": product.name, "unit": product.unit,
            "current_stock": format(product.current_stock, ".3f"),
            "reorder_level": format(product.reorder_level, ".3f"),
            "stock_status": status, "inventory_value": None,
        })
    return {
        "success": True, "data": {"items": items}, "error": None,
        "meta": {"page": page, "page_size": page_size, "total": total},
    }
