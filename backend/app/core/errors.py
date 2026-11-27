from collections.abc import Mapping
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.core.logging import logger
from app.core.responses import Error, ErrorDetail, ErrorEnvelope


def error_response(
    status_code: int,
    code: str,
    message: str,
    *,
    details: list[ErrorDetail] | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    body = ErrorEnvelope(
        success=False,
        data=None,
        error=Error(code=code, message=message, details=details or []),
        meta={},
    )
    return JSONResponse(body.model_dump(mode="json"), status_code=status_code, headers=headers)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(HTTPException)
    async def handle_http_error(request: Request, exc: HTTPException) -> JSONResponse:
        status = HTTPStatus(exc.status_code) if exc.status_code in HTTPStatus else None
        code = status.name.lower() if status else "http_error"
        message = status.phrase if status else "HTTP error"
        if isinstance(exc.detail, str):
            message = exc.detail
        return error_response(exc.status_code, code, message, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details = [
            ErrorDetail(field=".".join(map(str, error["loc"])), issue=error["type"])
            for error in exc.errors()
        ]
        return error_response(422, "validation_error", "Request validation failed", details=details)

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.error("Unhandled request failure (%s)", type(exc).__name__)
        return error_response(500, "internal_server_error", "Internal server error")
