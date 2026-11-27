from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.modules.auth.models import Business
from app.modules.products.models import Product
from app.modules.transactions.models import Transaction, TransactionItem

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])
Database = Annotated[Session, Depends(get_db_session)]
Context = Annotated[BusinessContext, Depends(require_development_context)]


@router.get("/summary", operation_id="getDashboardSummary")
def dashboard_summary(
    context: Context,
    session: Database,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
) -> dict:
    if start and end and start > end:
        raise HTTPException(status_code=400, detail="Start date must not be after end date")
    business = session.get(Business, context.business_id)
    if business is None:
        raise HTTPException(status_code=404, detail="Business not found")

    timezone = ZoneInfo(business.timezone)
    today = datetime.now(timezone).date()
    def local_midnight(day: date) -> datetime:
        return datetime.combine(day, time.min, timezone).astimezone(UTC)

    base = [Transaction.business_id == context.business_id, Transaction.kind == "sale"]
    today_amount = session.scalar(select(func.sum(Transaction.total)).where(
        *base, Transaction.occurred_at >= local_midnight(today),
        Transaction.occurred_at < local_midnight(today + timedelta(days=1)),
    )) or Decimal("0")
    quantity_sold = func.sum(TransactionItem.quantity)
    top_item = session.execute(
        select(Product.id, Product.name, Product.unit, quantity_sold.label("quantity"))
        .select_from(TransactionItem)
        .join(Transaction, Transaction.id == TransactionItem.transaction_id)
        .join(Product, Product.id == TransactionItem.product_id)
        .where(
            Transaction.business_id == context.business_id,
            TransactionItem.business_id == context.business_id,
            Product.business_id == context.business_id,
            Transaction.kind == "sale",
            Transaction.occurred_at >= local_midnight(today),
            Transaction.occurred_at < local_midnight(today + timedelta(days=1)),
        )
        .group_by(Product.id, Product.name, Product.unit)
        .order_by(quantity_sold.desc(), Product.name, Product.id)
        .limit(1)
    ).first()
    selected_start = start or today.replace(day=1)
    selected_end = end or today
    filters = [*base, Transaction.occurred_at >= local_midnight(selected_start)]
    if selected_end < date.max:
        filters.append(Transaction.occurred_at < local_midnight(selected_end + timedelta(days=1)))
    period_sales = session.scalar(select(func.sum(Transaction.total)).where(*filters)) or Decimal("0")
    low_count = session.scalar(select(func.count()).select_from(Product).where(
        Product.business_id == context.business_id, Product.is_active.is_(True),
        Product.current_stock <= Product.reorder_level,
    )) or 0
    return {
        "success": True,
        "data": {
            "currency": business.currency,
            "today_sales": format(today_amount, ".2f"),
            "top_selling_product": (
                {"id": top_item.id, "name": top_item.name, "unit": top_item.unit,
                 "quantity": format(top_item.quantity, ".3f")} if top_item else None
            ),
            "month_sales": format(period_sales, ".2f"),
            "inventory_value": None,
            "low_stock_count": low_count,
            "receivables": None,
            "payables": None,
            "gross_profit_estimate": None,
        },
        "error": None,
        "meta": {"from": selected_start.isoformat(), "to": selected_end.isoformat(), "timezone": business.timezone},
    }
