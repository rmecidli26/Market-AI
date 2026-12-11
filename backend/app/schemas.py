"""Request bodies (field names match the JSON the React frontend sends)."""
from __future__ import annotations

import datetime as dt
from decimal import Decimal
from typing import Literal, Optional

from typing import Annotated

from pydantic import BaseModel, Field, field_validator

Role = Literal["SUPER_ADMIN", "ADMIN", "INVENTORY_MANAGER", "ANALYST", "READ_ONLY", "MANAGER", "STAFF"]
Unit = Literal["PCS", "KG", "G", "L", "ML"]
BoycottCategory = Literal["BDS_PRIORITY", "BDS_ORGANIC", "PRESSURE_TARGET", "GRASSROOTS", "COMMUNITY_REPORTED", "UNVERIFIED"]
Verification = Literal["VERIFIED", "PENDING_REVIEW", "DISPUTED", "REJECTED"]
SourceType = Literal["OFFICIAL_BDS", "CAMPAIGN_PUBLICATION", "INDEPENDENT_DATABASE", "NEWS_REPORT",
                     "COMPANY_STATEMENT", "CORPORATE_RECORD", "COMMUNITY", "OTHER"]
RelType = Literal["PARENT", "SUBSIDIARY", "OWNED_BRAND", "FRANCHISEE", "SHAREHOLDING"]
Money = Decimal
EmailStr = Annotated[str, Field(max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]


# ---------------------------------------------------------------- auth & users
class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RegisterRequest(BaseModel):
    email: EmailStr
    fullName: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=1, max_length=128)
    language: Optional[Literal["en", "az"]] = None


class ForgotRequest(BaseModel):
    email: EmailStr


class ResetRequest(BaseModel):
    token: str = Field(min_length=1, max_length=200)
    newPassword: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    currentPassword: str = Field(min_length=1, max_length=128)
    newPassword: str = Field(min_length=1, max_length=128)


class LanguageRequest(BaseModel):
    language: Literal["en", "az"]


class UserCreate(BaseModel):
    email: EmailStr
    fullName: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=1, max_length=128)
    role: Role


class UserUpdate(BaseModel):
    fullName: Optional[str] = Field(default=None, max_length=150)
    role: Optional[Role] = None
    enabled: Optional[bool] = None


# ---------------------------------------------------------------- catalogue / products
class ProductRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    brand: Optional[str] = Field(default=None, max_length=150)
    parentCompany: Optional[str] = Field(default=None, max_length=200)
    categoryId: int
    supplierName: Optional[str] = Field(default=None, max_length=200)
    barcode: Optional[str] = Field(default=None, pattern=r"^$|^[0-9]{6,14}$")
    description: Optional[str] = Field(default=None, max_length=2000)
    packageSize: Optional[Decimal] = Field(default=None, gt=0, max_digits=10, decimal_places=3)
    unit: Optional[Unit] = None
    costPrice: Money = Field(ge=0, max_digits=12, decimal_places=2)
    originalPrice: Money = Field(gt=0, max_digits=12, decimal_places=2)
    currentPrice: Optional[Money] = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    minPrice: Optional[Money] = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    expirationDate: Optional[dt.date] = None
    imageUrl: Optional[str] = Field(default=None, max_length=500, pattern=r"^$|^(https?://|/api/files/).+")
    initialStock: Optional[int] = Field(default=None, ge=0, le=10_000_000)
    reorderLevel: Optional[int] = Field(default=None, ge=0, le=10_000_000)

    @field_validator("name")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("must not be blank")
        return v


class CategoryRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    nameAz: str = Field(min_length=1, max_length=100)
    perishable: bool = True
    defaultElasticity: Optional[Decimal] = Field(default=None, ge=0, le=10)


class SupplierRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    contactEmail: Optional[EmailStr] = None
    phone: Optional[str] = Field(default=None, max_length=40)


class IncomingRequest(BaseModel):
    quantity: int = Field(ge=1, le=10_000_000)
    unitCost: Optional[Money] = Field(default=None, ge=0)
    reference: Optional[str] = Field(default=None, max_length=100)
    expirationDate: Optional[dt.date] = None
    batchCode: Optional[str] = Field(default=None, max_length=60)


class AdjustRequest(BaseModel):
    newQuantity: int = Field(ge=0, le=10_000_000)
    note: Optional[str] = Field(default=None, max_length=500)


class SaleItem(BaseModel):
    productId: int
    quantity: int = Field(ge=1, le=100_000)


class SaleRequest(BaseModel):
    items: list[SaleItem] = Field(min_length=1, max_length=200)


# ---------------------------------------------------------------- pricing / settings
class DecisionRequest(BaseModel):
    discountPct: Optional[float] = Field(default=None, ge=0, le=95)
    note: Optional[str] = Field(default=None, max_length=500)


class SettingUpdate(BaseModel):
    value: str = Field(max_length=500)


# ---------------------------------------------------------------- boycott
class SourceRequest(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    url: str = Field(max_length=600, pattern=r"^https?://.+")
    publisher: str = Field(min_length=1, max_length=200)
    sourceType: SourceType
    publishedDate: Optional[dt.date] = None
    notes: Optional[str] = Field(default=None, max_length=2000)


class RelationshipRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    type: RelType


class PrefixRequest(BaseModel):
    prefix: str = Field(pattern=r"^[0-9]{6,13}$")
    verifiedSource: str = Field(pattern=r"^https?://.+")


class BrandRequest(BaseModel):
    brandName: str = Field(min_length=1, max_length=200)
    parentCompany: Optional[str] = Field(default=None, max_length=200)
    category: BoycottCategory
    reason: str = Field(min_length=1, max_length=2000)
    evidenceNote: Optional[str] = Field(default=None, max_length=2000)
    verificationStatus: Optional[Verification] = None
    active: Optional[bool] = None
    primarySourceId: Optional[int] = None
    newSource: Optional[SourceRequest] = None
    aliases: Optional[list[str]] = None
    relationships: Optional[list[RelationshipRequest]] = None
    barcodePrefixes: Optional[list[PrefixRequest]] = None


class StatusRequest(BaseModel):
    status: Verification


class ReviewDecision(BaseModel):
    confirm: bool


class CheckRequest(BaseModel):
    brand: Optional[str] = None
    productName: Optional[str] = None
    barcode: Optional[str] = None
