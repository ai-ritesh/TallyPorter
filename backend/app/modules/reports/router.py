from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.modules.expenses.models import Expense
from app.modules.transactions.models import Transaction
from app.modules.auth.models import Business
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

router = APIRouter(prefix="/reports", tags=["Reports"])
Database = Annotated[Session, Depends(get_db_session)]
Context = Annotated[BusinessContext, Depends(require_development_context)]


@router.get("/financial-summary")
def financial_summary(
    context: Context, session: Database,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
) -> dict:
    if start and end and start > end:
        raise HTTPException(status_code=400, detail="Start date must not be after end date")
    business = session.get(Business, context.business_id)
    try:
        zone = ZoneInfo(business.timezone if business else 'UTC')
    except ZoneInfoNotFoundError:
        zone = ZoneInfo('UTC')
    transaction_filters = [Transaction.business_id == context.business_id]
    expense_filters = [Expense.business_id == context.business_id]
    if start:
        transaction_filters.append(Transaction.occurred_at >= datetime.combine(start, time.min, zone).astimezone(UTC))
        expense_filters.append(Expense.expense_date >= start)
    if end:
        if end < date.max:
            transaction_filters.append(Transaction.occurred_at < datetime.combine(end + timedelta(days=1), time.min, zone).astimezone(UTC))
        expense_filters.append(Expense.expense_date <= end)
    revenue = session.scalar(select(func.sum(Transaction.total)).where(
        *transaction_filters, Transaction.kind == "sale",
    )) or Decimal("0")
    purchases = session.scalar(select(func.sum(Transaction.total)).where(
        *transaction_filters, Transaction.kind == "purchase",
    )) or Decimal("0")
    expenses = session.scalar(select(func.sum(Expense.amount)).where(*expense_filters)) or Decimal("0")
    sales = session.scalars(select(Transaction).where(*transaction_filters, Transaction.kind == 'sale').options(selectinload(Transaction.items))).all()
    known_tax = Decimal('0')
    unknown_tax_sales = 0
    for sale in sales:
        if sale.tax_type is None or any(item.tax_amount is None for item in sale.items):
            unknown_tax_sales += 1
        else:
            known_tax += sum((item.tax_amount for item in sale.items), Decimal('0'))
    return {
        "success": True,
        "data": {
            "revenue": format(revenue, ".2f"),
            "sales_including_tax": format(revenue, ".2f"),
            "sales_tax_known": format(known_tax, ".2f"),
            "sales_excluding_tax": format(revenue - known_tax, ".2f") if unknown_tax_sales == 0 else None,
            "sales_with_unknown_tax": unknown_tax_sales,
            "purchases": format(purchases, ".2f"),
            "expenses": format(expenses, ".2f"),
            "cost_of_goods_sold": None,
            "gross_profit": None,
            "net_profit": None,
        },
        "error": None,
        "meta": {"from": start.isoformat() if start else None, "to": end.isoformat() if end else None, "timezone": str(zone)},
    }


@router.get("/gst-sales-summary")
def gst_sales_summary(context: Context, session: Database, start: Annotated[date, Query(alias="from")], end: Annotated[date, Query(alias="to")]) -> dict:
    """Preliminary output-tax totals; old sales without a tax snapshot are excluded."""
    if start > end or end == date.max:
        raise HTTPException(status_code=400, detail="Invalid date range")
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    from sqlalchemy.orm import selectinload
    from app.modules.auth.models import Business
    business = session.get(Business, context.business_id)
    try:
        zone = ZoneInfo(business.timezone if business else "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        zone = ZoneInfo("UTC")
    begin = datetime.combine(start, time.min, zone).astimezone(UTC)
    finish = datetime.combine(end + timedelta(days=1), time.min, zone).astimezone(UTC)
    sales = session.scalars(select(Transaction).where(Transaction.business_id == context.business_id, Transaction.kind == "sale", Transaction.occurred_at >= begin, Transaction.occurred_at < finish).options(selectinload(Transaction.items))).all()
    gst, intra, inter = Decimal("0"), Decimal("0"), Decimal("0")
    included, missing = 0, 0
    for sale in sales:
        if sale.tax_type is None or any(item.tax_amount is None for item in sale.items):
            missing += 1
            continue
        tax = sum((item.tax_amount for item in sale.items), Decimal("0"))
        gst += tax
        if sale.tax_type == "inter_state": inter += tax
        else: intra += tax
        included += 1
    # Match the receipt split, including the odd-paise allocation per sale.
    cgst = sum(((sum((i.tax_amount for i in sale.items), Decimal("0")) * 100 + 1) // 2 for sale in sales if sale.tax_type == "intra_state" and all(i.tax_amount is not None for i in sale.items)), Decimal("0")) / 100
    sgst = intra - cgst
    return {"success": True, "data": {"included_sales": included, "excluded_legacy_sales": missing, "gst": format(gst, ".2f"), "cgst": format(cgst, ".2f"), "sgst": format(sgst, ".2f"), "igst": format(inter, ".2f")}, "error": None, "meta": {"from": start.isoformat(), "to": end.isoformat(), "timezone": str(zone)}}


@router.get("/sales-overview")
def sales_overview(context: Context, session: Database) -> dict:
    """Current month, business timezone; cashiers see only their own sales."""
    from collections import defaultdict
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    from sqlalchemy.orm import selectinload
    from app.modules.auth.models import Business
    from app.modules.products.models import Product
    business = session.get(Business, context.business_id)
    try:
        zone = ZoneInfo(business.timezone if business else "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        zone = ZoneInfo("UTC")
    now = datetime.now(zone)
    first = datetime(now.year, now.month, 1, tzinfo=zone).astimezone(UTC)
    next_month = datetime(now.year + (now.month == 12), (now.month % 12) + 1, 1, tzinfo=zone).astimezone(UTC)
    filters = [Transaction.business_id == context.business_id, Transaction.kind == "sale", Transaction.occurred_at >= first, Transaction.occurred_at < next_month]
    if context.role == "cashier": filters.append(Transaction.salesperson_id == context.user_id)
    sales = session.scalars(select(Transaction).where(*filters).options(selectinload(Transaction.items))).all()
    names = {p.id: (p.name, p.unit) for p in session.scalars(select(Product).where(Product.business_id == context.business_id)).all()}
    days, payments, products = defaultdict(Decimal), defaultdict(Decimal), defaultdict(Decimal)
    for sale in sales:
        day = sale.occurred_at.astimezone(zone).date().isoformat()
        days[day] += sale.total
        payments[sale.payment_method or "other"] += sale.total
        for line in sale.items: products[line.product_id] += line.quantity
    top = sorted(products.items(), key=lambda item: (-item[1], names.get(item[0], (item[0], ''))[0]))[:5]
    return {"success": True, "data": {"month": now.strftime("%Y-%m"), "sale_count": len(sales), "total": format(sum((s.total for s in sales), Decimal("0")), ".2f"), "days": [{"date": day, "total": format(value, ".2f")} for day, value in sorted(days.items())], "payments": [{"method": method, "total": format(value, ".2f")} for method, value in sorted(payments.items())], "top_products": [{"id": pid, "name": names.get(pid, (pid, ''))[0], "unit": names.get(pid, ('', ''))[1], "quantity": format(qty, ".3f")} for pid, qty in top]}, "error": None, "meta": {"timezone": str(zone), "scope": "personal" if context.role == "cashier" else "business"}}
