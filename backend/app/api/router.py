from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import API_PREFIX, API_VERSION, SERVICE_NAME
from app.core.responses import SuccessEnvelope
from app.modules.suppliers.router import router as suppliers_router
from app.modules.products.router import router as products_router
from app.modules.inventory.router import router as inventory_router
from app.modules.transactions.router import router as transactions_router
from app.modules.auth.router import router as auth_router
from app.modules.expenses.router import router as expenses_router
from app.modules.reports.router import router as reports_router
from app.modules.dashboard.router import router as dashboard_router

router = APIRouter(prefix=API_PREFIX)


class HealthData(BaseModel):
    status: Literal["ok"]
    service: str
    version: str


class HealthResponse(SuccessEnvelope[HealthData]):
    pass


@router.get(
    "/health",
    tags=["System"],
    operation_id="getHealth",
    summary="Check API health",
    response_description="API is reachable",
    openapi_extra={"security": []},
)
def get_health() -> HealthResponse:
    return HealthResponse(
        success=True,
        data=HealthData(status="ok", service=SERVICE_NAME, version=API_VERSION),
        error=None,
        meta={},
    )

router.include_router(suppliers_router)

router.include_router(products_router)

router.include_router(inventory_router)

router.include_router(transactions_router)

router.include_router(auth_router)

router.include_router(expenses_router)

router.include_router(reports_router)

router.include_router(dashboard_router)
