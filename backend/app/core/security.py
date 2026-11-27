import hashlib
from dataclasses import dataclass
from datetime import UTC, datetime
from hmac import compare_digest
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select

from app.api.dependencies import get_settings
from app.core.config import Settings

development_bearer = HTTPBearer(auto_error=False, scheme_name="BearerAuth")


@dataclass(frozen=True)
class BusinessContext:
    user_id: str
    business_id: str
    role: str = "owner"


def require_development_context(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(development_bearer)],
) -> BusinessContext:
    """Resolve a valid database session, or the explicitly enabled local identity."""
    if credentials:
        if (
            settings.app_env == "development"
            and settings.dev_auth_token
            and compare_digest(
                credentials.credentials.encode(),
                settings.dev_auth_token.get_secret_value().encode(),
            )
        ):
            if (request.url.path == "/api/v1/sales" or request.url.path.startswith("/api/v1/sales/")) and request.method != "GET":
                raise HTTPException(status_code=403, detail="Sales are available through sales staff accounts")
            return BusinessContext(user_id="usr_demo", business_id="biz_demo")

        factory = request.app.state.session_factory
        if factory is not None:
            from app.modules.auth.models import LoginSession, Membership, User

            token_hash = hashlib.sha256(credentials.credentials.encode()).hexdigest()
            with factory() as session:
                identity = session.execute(
                    select(LoginSession.user_id, LoginSession.business_id, Membership.role)
                    .join(User, User.id == LoginSession.user_id)
                    .join(Membership, (Membership.user_id == LoginSession.user_id)
                          & (Membership.business_id == LoginSession.business_id))
                    .where(
                        LoginSession.token_hash == token_hash,
                        LoginSession.expires_at > datetime.now(UTC),
                        User.is_active.is_(True),
                    )
                ).first()
                if identity is not None:
                    role = identity.role
                    path, method = request.url.path, request.method
                    allowed_common = path in {"/api/v1/auth/me", "/api/v1/auth/logout"}
                    if role == "cashier":
                        allowed = allowed_common or (path == '/api/v1/refund-requests' and method in {'GET', 'POST'}) or (method == "GET" and path == "/api/v1/reports/sales-overview") or (method == "GET" and (path == "/api/v1/products" or path.startswith("/api/v1/products/"))) or (path == "/api/v1/sales" and method in {"GET", "POST"}) or (method == "PUT" and path.startswith("/api/v1/sales/") and path.endswith("/payment-confirmation"))
                        if not allowed:
                            raise HTTPException(status_code=403, detail="Sales staff cannot access this feature")
                    elif role == "owner":
                        if (path == "/api/v1/sales" or path.startswith("/api/v1/sales/")) and method != "GET":
                            raise HTTPException(status_code=403, detail="Sales are available through sales staff accounts")
                    else:
                        raise HTTPException(status_code=403, detail="Role is not supported")
                    return BusinessContext(user_id=identity.user_id, business_id=identity.business_id, role=role)

    raise HTTPException(
        status_code=401,
        detail="Missing or invalid authentication",
        headers={"WWW-Authenticate": "Bearer"},
    )
