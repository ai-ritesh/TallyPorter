from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.modules.products.models import Product

router = APIRouter(prefix="/products", tags=["Products"])
Database = Annotated[Session, Depends(get_db_session)]
Context = Annotated[BusinessContext, Depends(require_development_context)]


class ProductCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    sku: str | None = Field(default=None, max_length=64)
    unit: str = Field(min_length=1, max_length=24)
    selling_price: str = Field(pattern=r"^[0-9]+(\.[0-9]{1,2})?$")
    reorder_level: str = Field(pattern=r"^[0-9]+(\.[0-9]{1,3})?$")
    discount_rate: str = Field(default="0", pattern=r"^[0-9]{1,3}(\.[0-9]{1,2})?$")
    gst_rate: str = Field(default="0", pattern=r"^[0-9]{1,3}(\.[0-9]{1,2})?$")
    expiry_date: date | None = None


class ProductData(BaseModel):
    id: str
    name: str
    sku: str | None
    unit: str
    selling_price: str
    reorder_level: str
    expiry_date: date | None
    gst_rate: str
    discount_rate: str
    current_stock: str
    is_active: bool


class ProductResponse(BaseModel):
    success: Literal[True] = True
    data: ProductData
    error: None = None
    meta: dict = Field(default_factory=dict)


class ProductItems(BaseModel):
    items: list[ProductData]


class PageMeta(BaseModel):
    page: int
    page_size: int
    total: int


class ProductListResponse(BaseModel):
    success: Literal[True] = True
    data: ProductItems
    error: None = None
    meta: PageMeta


def serialize_product(product: Product) -> ProductData:
    return ProductData(
        id=product.id, name=product.name, sku=product.sku, unit=product.unit,
        selling_price=format(product.selling_price, ".2f"),
        reorder_level=format(product.reorder_level, ".3f"),
        current_stock=format(product.current_stock, ".3f"),
        expiry_date=product.expiry_date, gst_rate=format(product.gst_rate, ".2f"), discount_rate=format(product.discount_rate, ".2f"),
        is_active=product.is_active,
    )


@router.post("", status_code=201, operation_id="createProduct")
def create_product(payload: ProductCreate, context: Context, session: Database) -> ProductResponse:
    price = Decimal(payload.selling_price)
    reorder = Decimal(payload.reorder_level)
    if Decimal(payload.discount_rate) > 100:
        raise HTTPException(status_code=400, detail="Discount must be between 0 and 100 percent")
    if Decimal(payload.gst_rate) > 100:
        raise HTTPException(status_code=400, detail="GST rate must be between 0 and 100 percent")
    if price >= Decimal("1e18") or reorder >= Decimal("1e17"):
        raise HTTPException(status_code=400, detail="Amount exceeds supported precision")
    product = Product(
        id=f"prod_{uuid4().hex}", business_id=context.business_id,
        name=payload.name, sku=payload.sku, unit=payload.unit,
        selling_price=price, reorder_level=reorder, current_stock=Decimal("0"),
        expiry_date=payload.expiry_date, gst_rate=Decimal(payload.gst_rate), discount_rate=Decimal(payload.discount_rate),
        is_active=True,
    )
    session.add(product)
    session.commit()
    session.refresh(product)
    return ProductResponse(data=serialize_product(product))


@router.get("", operation_id="listProducts")
def list_products(
    context: Context, session: Database,
    search: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    low_stock: bool | None = None,
) -> ProductListResponse:
    filters = [Product.business_id == context.business_id]
    if search:
        filters.append(or_(
            Product.name.icontains(search, autoescape=True),
            Product.sku.icontains(search, autoescape=True),
        ))
    if low_stock is not None:
        low = Product.current_stock <= Product.reorder_level
        filters.append(low if low_stock else ~low)
    total = session.scalar(select(func.count()).select_from(Product).where(*filters))
    products = session.scalars(
        select(Product).where(*filters).order_by(Product.name, Product.id)
        .offset((page - 1) * page_size).limit(page_size)
    ).all()
    return ProductListResponse(
        data=ProductItems(items=[serialize_product(item) for item in products]),
        meta=PageMeta(page=page, page_size=page_size, total=total or 0),
    )


@router.get("/{product_id}", operation_id="getProduct")
def get_product(product_id: str, context: Context, session: Database) -> ProductResponse:
    product = session.scalar(select(Product).where(
        Product.id == product_id, Product.business_id == context.business_id
    ))
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return ProductResponse(data=serialize_product(product))


class ProductGstUpdate(BaseModel):
    gst_rate: str = Field(pattern=r"^[0-9]{1,3}(\.[0-9]{1,2})?$")


@router.put("/{product_id}/gst", operation_id="updateProductGst")
def update_product_gst(product_id: str, payload: ProductGstUpdate, context: Context, session: Database) -> ProductResponse:
    rate = Decimal(payload.gst_rate)
    if rate > 100:
        raise HTTPException(status_code=400, detail="GST rate must be between 0 and 100 percent")
    product = session.scalar(select(Product).where(Product.id == product_id, Product.business_id == context.business_id).with_for_update())
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    product.gst_rate = rate
    session.commit()
    session.refresh(product)
    return ProductResponse(data=serialize_product(product))


class ProductUpdate(ProductCreate):
    is_active: bool = True


@router.put("/{product_id}", operation_id="updateProduct")
def update_product(product_id: str, payload: ProductUpdate, context: Context, session: Database) -> ProductResponse:
    product = session.scalar(select(Product).where(Product.id == product_id, Product.business_id == context.business_id).with_for_update())
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    if Decimal(payload.selling_price) >= Decimal("1e18") or Decimal(payload.reorder_level) >= Decimal("1e17") or Decimal(payload.gst_rate) > 100 or Decimal(payload.discount_rate) > 100:
        raise HTTPException(status_code=400, detail="Invalid price, quantity, tax, or discount")
    if product.current_stock != 0 and payload.unit != product.unit:
        raise HTTPException(status_code=409, detail="Cannot change the unit while stock remains")
    product.name, product.sku, product.unit = payload.name, payload.sku, payload.unit
    product.selling_price, product.reorder_level = Decimal(payload.selling_price), Decimal(payload.reorder_level)
    product.gst_rate, product.discount_rate = Decimal(payload.gst_rate), Decimal(payload.discount_rate)
    product.expiry_date, product.is_active = payload.expiry_date, payload.is_active
    session.commit()
    session.refresh(product)
    return ProductResponse(data=serialize_product(product))
