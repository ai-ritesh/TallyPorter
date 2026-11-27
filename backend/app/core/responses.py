from typing import Literal

from pydantic import BaseModel


class SuccessEnvelope[T](BaseModel):
    success: Literal[True]
    data: T
    error: None
    meta: dict[str, object]


class ErrorDetail(BaseModel):
    field: str
    issue: str


class Error(BaseModel):
    code: str
    message: str
    details: list[ErrorDetail]


class ErrorEnvelope(BaseModel):
    success: Literal[False]
    data: None
    error: Error
    meta: dict[str, object]
