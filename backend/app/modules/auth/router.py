import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.modules.auth.models import Business, LoginSession, Membership, User
from app.modules.auth.passwords import hash_password, verify_password
from app.modules.auth.rate_limit import enforce_auth_limit

router = APIRouter(prefix="/auth", tags=["Authentication"])
Database = Annotated[Session, Depends(get_db_session)]
Context = Annotated[BusinessContext, Depends(require_development_context)]


class Registration(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=256)
    business_name: str = Field(min_length=1, max_length=120)
    currency: str = Field(default="INR", pattern="^[A-Z]{3}$")
    timezone: str = Field(default="Asia/Kolkata", max_length=64)


class Login(BaseModel):
    role: Literal["admin", "sales"] | None = None
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=256)


def envelope(data: dict) -> dict:
    return {"success": True, "data": data, "error": None, "meta": {}}


def issue_session(session: Session, user_id: str, business_id: str) -> str:
    token = secrets.token_urlsafe(32)
    session.add(LoginSession(
        token_hash=hashlib.sha256(token.encode()).hexdigest(),
        user_id=user_id, business_id=business_id,
        expires_at=datetime.now(UTC) + timedelta(hours=12),
    ))
    return token


@router.post("/register", status_code=201)
def register(payload: Registration, session: Database, request: Request) -> dict:
    enforce_auth_limit(session, request, "register", payload.email)
    name, email = payload.name.strip(), payload.email.strip().casefold()
    if not name or "@" not in email or email.startswith("@") or email.endswith("@"):
        raise HTTPException(status_code=400, detail="Enter a valid name and email")
    try:
        ZoneInfo(payload.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(status_code=400, detail="Enter a valid IANA timezone") from None
    business = Business(id=f"biz_{uuid4().hex}", name=payload.business_name.strip(),
                        currency=payload.currency, timezone=payload.timezone)
    user = User(id=f"usr_{uuid4().hex}", name=name, email=email,
                password_hash=hash_password(payload.password), is_active=True)
    try:
        session.add_all([business, user])
        session.flush()
        session.add(Membership(user_id=user.id, business_id=business.id, role="owner"))
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="An account already exists for this email") from None
    return envelope({"status": "created"})


class SalesRegistration(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=256)
    business_code: str = Field(min_length=1, max_length=128)


@router.post("/sales-register", status_code=201)
def sales_register(payload: SalesRegistration, session: Database, request: Request) -> dict:
    enforce_auth_limit(session, request, "sales-register", payload.email)
    email, name = payload.email.strip().casefold(), payload.name.strip()
    if not name or "@" not in email or email.startswith("@") or email.endswith("@"):
        raise HTTPException(status_code=400, detail="Enter a valid name and email")
    business = session.scalar(select(Business).join(Membership, Membership.business_id == Business.id).where(
        Membership.role == "owner",
        func.lower(Business.id) == payload.business_code.strip().casefold()))
    if business is None or session.scalar(select(Membership.user_id).where(Membership.business_id == business.id, Membership.role == "owner").limit(1)) is None:
        raise HTTPException(status_code=400, detail="Business code not found")
    user = User(id=f"usr_{uuid4().hex}", name=name, email=email, password_hash=hash_password(payload.password), is_active=False)
    try:
        session.add(user)
        session.flush()
        session.add(Membership(user_id=user.id, business_id=business.id, role="cashier"))
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="An account already exists for this email") from None
    return envelope({"status": "pending_approval"})


@router.post("/login")
def login(payload: Login, session: Database, request: Request) -> dict:
    enforce_auth_limit(session, request, "login", payload.email)
    user = session.scalar(select(User).where(User.email == payload.email.strip().casefold()).with_for_update())
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Your account is awaiting admin approval or has been disabled")
    membership = session.scalar(select(Membership).where(Membership.user_id == user.id).order_by(Membership.business_id))
    if membership is None:
        raise HTTPException(status_code=403, detail="No active business")
    if payload.role is not None and membership.role != ("owner" if payload.role == "admin" else "cashier"):
        raise HTTPException(status_code=403, detail="This account does not have the selected login role")
    token = issue_session(session, user.id, membership.business_id)
    session.commit()
    return envelope({"access_token": token, "token_type": "bearer"})


@router.get("/me", operation_id="getCurrentUser")
def current_user(context: Context, session: Database) -> dict:
    user = session.get(User, context.user_id)
    business = session.get(Business, context.business_id)
    if user is None or business is None:
        raise HTTPException(status_code=404, detail="User or business not found")
    return envelope({
        "user": {"id": user.id, "name": user.name, "email": user.email, "role": context.role},
        "business": {
            "id": business.id, "name": business.name,
            "currency": business.currency, "timezone": business.timezone, "gstin": business.gstin, "upi_id": business.upi_id,
        },
    })


@router.post("/logout")
def logout(request: Request, context: Context, session: Database) -> dict:
    token = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
    if token:
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        session.execute(delete(LoginSession).where(
            LoginSession.token_hash == token_hash, LoginSession.user_id == context.user_id,
        ))
        session.commit()
    return envelope({"status": "signed_out"})


class BusinessGstinUpdate(BaseModel):
    gstin: str | None = Field(default=None, pattern="^[0-9A-Z]{15}$")


class BusinessUpiUpdate(BaseModel):
    upi_id: str | None = Field(default=None, max_length=128, pattern=r"^[A-Za-z0-9.\-_]{2,}@[A-Za-z0-9.\-_]{2,}$")


@router.put("/business/upi")
def update_business_upi(payload: BusinessUpiUpdate, context: Context, session: Database) -> dict:
    if context.role != 'owner':
        raise HTTPException(status_code=403, detail='Only the owner can update the payment address')
    business = session.get(Business, context.business_id)
    if business is None:
        raise HTTPException(status_code=404, detail='Business not found')
    business.upi_id = payload.upi_id
    session.commit()
    return envelope({'upi_id': business.upi_id})


class BusinessProfileUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    currency: str = Field(pattern="^[A-Z]{3}$")
    timezone: str = Field(min_length=1, max_length=64)


@router.put("/business/profile")
def update_business_profile(payload: BusinessProfileUpdate, context: Context, session: Database) -> dict:
    if context.role != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can edit the business")
    business = session.get(Business, context.business_id)
    if business is None:
        raise HTTPException(status_code=404, detail="Business not found")
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Business name is required")
    try:
        ZoneInfo(payload.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(status_code=400, detail="Enter a valid IANA timezone") from None
    if payload.currency != business.currency:
        from app.modules.transactions.models import Transaction
        from app.modules.expenses.models import Expense
        from app.modules.products.models import Product
        from app.modules.suppliers.models import Supplier
        for model in (Transaction, Expense, Product, Supplier):
            if session.scalar(select(model.id).where(model.business_id == context.business_id).limit(1)) is not None:
                raise HTTPException(status_code=409, detail="Currency cannot be changed after business records exist")
    business.name, business.currency, business.timezone = name, payload.currency, payload.timezone
    session.commit()
    return envelope({"name": business.name, "currency": business.currency, "timezone": business.timezone})


@router.put("/business/gstin")
def update_business_gstin(payload: BusinessGstinUpdate, context: Context, session: Database) -> dict:
    membership = session.get(Membership, (context.user_id, context.business_id))
    if membership is None or membership.role != "owner":
        raise HTTPException(status_code=403, detail="Only the business owner can update GST details")
    business = session.get(Business, context.business_id)
    if business is None:
        raise HTTPException(status_code=404, detail="Business not found")
    business.gstin = payload.gstin
    session.commit()
    return envelope({"gstin": business.gstin})

class StaffCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=256)


@router.get("/sales-staff")
def list_sales_staff(context: Context, session: Database) -> dict:
    if context.role != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can manage staff")
    rows = session.execute(select(User).join(Membership, Membership.user_id == User.id).where(Membership.business_id == context.business_id, Membership.role == "cashier")).scalars().all()
    return envelope({"items": [{"id": user.id, "name": user.name, "email": user.email, "is_active": user.is_active} for user in rows]})


@router.post("/sales-staff", status_code=201)
def create_sales_staff(payload: StaffCreate, context: Context, session: Database) -> dict:
    raise HTTPException(status_code=403, detail="Sales staff must request access from the sign-in page")


@router.put("/sales-staff/{user_id}/approval")
def approve_sales_staff(user_id: str, context: Context, session: Database) -> dict:
    if context.role != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can approve staff")
    user = session.scalar(select(User).join(Membership, Membership.user_id == User.id).where(User.id == user_id, Membership.business_id == context.business_id, Membership.role == "cashier").with_for_update())
    if user is None:
        raise HTTPException(status_code=404, detail="Sales staff not found")
    user.is_active = True
    session.commit()
    return envelope({"id": user.id, "status": "approved"})


class StaffUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    is_active: bool


@router.put("/sales-staff/{user_id}")
def update_sales_staff(user_id: str, payload: StaffUpdate, context: Context, session: Database) -> dict:
    if context.role != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can edit staff")
    user = session.scalar(select(User).join(Membership, Membership.user_id == User.id).where(User.id == user_id, Membership.business_id == context.business_id, Membership.role == "cashier").with_for_update())
    if user is None:
        raise HTTPException(status_code=404, detail="Sales staff not found")
    name, email = payload.name.strip(), payload.email.strip().casefold()
    if not name or "@" not in email or email.startswith("@") or email.endswith("@"):
        raise HTTPException(status_code=400, detail="Enter a valid name and email")
    if (session.scalar(select(func.count()).select_from(Membership).where(Membership.user_id == user.id)) or 0) > 1:
        raise HTTPException(status_code=409, detail="This account belongs to multiple businesses and cannot be edited here")
    user.name, user.email, user.is_active = name, email, payload.is_active
    if not user.is_active:
        session.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="An account already exists for this email") from None
    return envelope({"id": user.id, "name": user.name, "email": user.email, "is_active": user.is_active})
