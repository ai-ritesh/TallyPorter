from decimal import Decimal, InvalidOperation
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.modules.suppliers.models import Supplier

router = APIRouter(prefix="/suppliers", tags=["Suppliers"])
Database = Annotated[Session, Depends(get_db_session)]
Context = Annotated[BusinessContext, Depends(require_development_context)]


class SupplierCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(default=None, max_length=24)
    opening_balance: str = "0.00"


class SupplierUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(default=None, max_length=24)
    is_active: bool = True


class SupplierData(BaseModel):
    id: str
    name: str
    phone: str | None
    opening_balance: str
    is_active: bool


class PageMeta(BaseModel):
    page: int
    page_size: int
    total: int


class SupplierItems(BaseModel):
    items: list[SupplierData]


class SupplierResponse(BaseModel):
    success: Literal[True] = True
    data: SupplierData
    error: None = None
    meta: dict = Field(default_factory=dict)


class SupplierListResponse(BaseModel):
    success: Literal[True] = True
    data: SupplierItems
    error: None = None
    meta: PageMeta


def serialize_supplier(supplier: Supplier) -> SupplierData:
    return SupplierData(
        id=supplier.id,
        name=supplier.name,
        phone=supplier.phone,
        opening_balance=format(supplier.opening_balance, ".2f"),
        is_active=supplier.is_active,
    )


@router.post("", status_code=201, operation_id="createSupplier")
def create_supplier(payload: SupplierCreate, context: Context, session: Database) -> SupplierResponse:
    try:
        balance = Decimal(payload.opening_balance)
        if not balance.is_finite() or balance.as_tuple().exponent < -2 or abs(balance) >= Decimal("1e18"):
            raise ValueError
    except (InvalidOperation, ValueError):
        raise HTTPException(status_code=400, detail="Invalid opening balance") from None

    supplier = Supplier(
        id=f"sup_{uuid4().hex}",
        business_id=context.business_id,
        name=payload.name,
        phone=payload.phone,
        opening_balance=balance,
        is_active=True,
    )
    session.add(supplier)
    session.commit()
    session.refresh(supplier)
    return SupplierResponse(data=serialize_supplier(supplier))


@router.get("", operation_id="listSuppliers")
def list_suppliers(
    context: Context,
    session: Database,
    search: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> SupplierListResponse:
    filters = [Supplier.business_id == context.business_id]
    if search:
        filters.append(Supplier.name.icontains(search, autoescape=True))

    total = session.scalar(select(func.count()).select_from(Supplier).where(*filters))
    suppliers = session.scalars(
        select(Supplier).where(*filters).order_by(Supplier.name, Supplier.id)
        .offset((page - 1) * page_size).limit(page_size)
    ).all()
    return SupplierListResponse(
        data=SupplierItems(items=[serialize_supplier(item) for item in suppliers]),
        meta=PageMeta(page=page, page_size=page_size, total=total or 0),
    )


@router.put("/{supplier_id}", operation_id="updateSupplier")
def update_supplier(supplier_id: str, payload: SupplierUpdate, context: Context, session: Database) -> SupplierResponse:
    supplier = session.scalar(select(Supplier).where(
        Supplier.id == supplier_id, Supplier.business_id == context.business_id,
    ).with_for_update())
    if supplier is None:
        raise HTTPException(status_code=404, detail="Supplier not found")
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Supplier name is required")
    supplier.name = name
    supplier.phone = payload.phone.strip() if payload.phone and payload.phone.strip() else None
    supplier.is_active = payload.is_active
    session.commit()
    session.refresh(supplier)
    return SupplierResponse(data=serialize_supplier(supplier))
