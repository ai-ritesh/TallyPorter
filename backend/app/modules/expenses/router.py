import hashlib
import json
from datetime import date
from decimal import Decimal
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.dialects.postgresql import insert

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.modules.expenses.models import Expense
from app.modules.inventory.models import IdempotencyRecord

router = APIRouter(prefix="/expenses", tags=["Expenses"])
Database = Annotated[Session, Depends(get_db_session)]
Context = Annotated[BusinessContext, Depends(require_development_context)]


class ExpenseCreate(BaseModel):
    category: str = Field(min_length=1, max_length=80)
    description: str = Field(min_length=1, max_length=500)
    amount: str = Field(pattern=r"^[0-9]+(\.[0-9]{1,2})?$")
    expense_date: date


def serialize(expense: Expense) -> dict:
    return {
        "id": expense.id, "category": expense.category, "description": expense.description,
        "amount": format(expense.amount, ".2f"), "expense_date": expense.expense_date.isoformat(),
    }


@router.post("", status_code=201)
def create_expense(payload: ExpenseCreate, context: Context, session: Database, key: Annotated[str, Header(alias="Idempotency-Key", min_length=8, max_length=128)]) -> dict:
    amount = Decimal(payload.amount)
    if amount <= 0 or amount >= Decimal("1e18"):
        raise HTTPException(status_code=400, detail="Invalid expense amount")
    digest = hashlib.sha256(json.dumps(payload.model_dump(mode="json"), sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    record_id = f"idem_{uuid4().hex}"
    inserted = session.execute(insert(IdempotencyRecord).values(
        id=record_id, business_id=context.business_id, operation="expense", key=key, request_hash=digest,
    ).on_conflict_do_nothing(constraint="uq_idempotency_business_operation_key")
      .returning(IdempotencyRecord.id)).scalar_one_or_none()
    if inserted is None:
        existing = session.scalar(select(IdempotencyRecord).where(
            IdempotencyRecord.business_id == context.business_id,
            IdempotencyRecord.operation == "expense", IdempotencyRecord.key == key,
        ))
        if existing is None or existing.request_hash != digest:
            raise HTTPException(status_code=409, detail="Idempotency key already used for a different request")
        if existing.response is None:
            raise HTTPException(status_code=409, detail="Request is still processing")
        return existing.response
    expense = Expense(
        id=f"exp_{uuid4().hex}", business_id=context.business_id,
        category=payload.category, description=payload.description,
        amount=amount, expense_date=payload.expense_date,
    )
    session.add(expense)
    result = {"success": True, "data": serialize(expense), "error": None, "meta": {}}
    session.get(IdempotencyRecord, record_id).response = result
    session.commit()
    return result


@router.get("")
def list_expenses(
    context: Context, session: Database,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> dict:
    if start and end and start > end:
        raise HTTPException(status_code=400, detail="Start date must not be after end date")
    filters = [Expense.business_id == context.business_id]
    if start:
        filters.append(Expense.expense_date >= start)
    if end:
        filters.append(Expense.expense_date <= end)
    total = session.scalar(select(func.count()).select_from(Expense).where(*filters)) or 0
    total_amount = session.scalar(select(func.sum(Expense.amount)).where(*filters)) or Decimal("0")
    rows = session.scalars(select(Expense).where(*filters).order_by(
        Expense.expense_date.desc(), Expense.id
    ).offset((page - 1) * page_size).limit(page_size)).all()
    return {
        "success": True, "data": {"items": [serialize(row) for row in rows], "total_amount": format(total_amount, ".2f")},
        "error": None, "meta": {"page": page, "page_size": page_size, "total": total},
    }
