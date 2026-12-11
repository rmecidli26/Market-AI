export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'INVENTORY_MANAGER' | 'ANALYST' | 'READ_ONLY' | 'MANAGER' | 'STAFF';
export type BoycottStatus = 'CLEAR' | 'FLAGGED' | 'UNDER_REVIEW' | 'RESTRICTED';
export type ExpirationStatus = 'SAFE' | 'EXPIRING_SOON' | 'CRITICAL' | 'EXPIRED' | 'NO_EXPIRY';
export type BoycottCategory = 'BDS_PRIORITY' | 'BDS_ORGANIC' | 'PRESSURE_TARGET' | 'GRASSROOTS' | 'COMMUNITY_REPORTED' | 'UNVERIFIED';
export type Verification = 'VERIFIED' | 'PENDING_REVIEW' | 'DISPUTED' | 'REJECTED';

export interface Preferences {
  theme: 'light' | 'dark' | 'system';
  palette: 'matcha' | 'ocean' | 'sand' | 'classic';
  showBoycott: boolean;
  highlightBoycott: boolean;
  compactTables: boolean;
  currency: 'AZN';
}
export const DEFAULT_PREFS: Preferences = { theme: 'system', palette: 'matcha', showBoycott: true, highlightBoycott: true, compactTables: false, currency: 'AZN' };

export interface User {
  id: number; email: string; fullName: string; role: Role; preferredLanguage: string; enabled: boolean;
  lastLoginAt?: string; createdAt: string; preferences?: Partial<Preferences>; permissions?: string[];
}

export interface Page<T> { content: T[]; page: number; size: number; totalElements: number; totalPages: number }

export interface BoycottInfo {
  status: BoycottStatus; boycottBrandId?: number; boycottBrand?: string; category?: BoycottCategory; matchType?: string;
  reason?: string; sourceTitle?: string; sourceUrl?: string; override?: string;
}

export interface Product {
  id: number; name: string; brandId?: number; brand?: string; parentCompany?: string; categoryId: number; categoryName: string;
  categoryNameAz: string; supplierId?: number; supplierName?: string; barcode?: string; description?: string;
  packageSize?: number; unit: string; costPrice: number; originalPrice: number; currentPrice: number; minPrice?: number;
  discountPct: number; expirationDate?: string; daysToExpiry?: number; expirationStatus: ExpirationStatus; imageUrl?: string;
  stock: number; reorderLevel: number; lowStock: boolean; boycott: BoycottInfo; pricingRestricted: boolean;
  pricingBlockReason?: string; availableForSale: boolean; active: boolean; synthetic: boolean; createdAt: string;
}

export interface Category { id: number; name: string; nameAz: string; perishable: boolean; defaultElasticity: number }

export interface Scenario {
  discount_pct: number; price: number; expected_demand: number; expected_sales: number; expected_unsold: number;
  prob_unsold: number; expected_revenue: number; expected_profit: number; waste_cost: number; method: string;
  model_version?: string; horizon_days: number; explanation: string;
}

export interface Recommendation {
  id: number; productId: number; productName: string; brand?: string; category: string; boycottStatus: BoycottStatus;
  stock: number; expirationDate: string; daysToExpiry: number; originalPrice: number; currentPrice: number;
  recommendedPrice: number; recommendedDiscountPct: number; expectedSales: number; expectedRemaining: number;
  expectedRevenue: number; expectedProfit: number; baselineRevenue: number; baselineRemaining: number;
  competitorUnitPrice?: number; method: string; explanationEn: string; explanationAz: string; scenarios: Scenario[];
  status: string; finalDiscountPct?: number; finalPrice?: number; decidedAt?: string; decisionNote?: string; createdAt: string;
  slotSchedule?: { slot: string; trafficShare: number | null; discountPct: number; price: number }[];
  context?: { date: string; weekend: boolean; tempC: number | null; precipMm: number | null; customersIdx: number | null } | null;
}

export interface BoycottSource {
  id: number; title: string; url: string; publisher: string; sourceType: string; publishedDate?: string; accessedDate: string; notes?: string;
}

export interface BoycottBrand {
  id: number; brandName: string; parentCompany?: string; category: BoycottCategory; reason: string; evidenceNote?: string;
  verificationStatus: Verification; active: boolean; origin: string; dateVerified?: string; lastUpdated: string;
  primarySource?: BoycottSource; sources: BoycottSource[]; aliases: string[];
  relationships: { name: string; type: string; sourceUrl?: string }[]; barcodePrefixes: { prefix: string; verifiedSource: string }[];
  restrictsPricing: boolean;
}

export interface NotificationItem {
  id: number; type: string; severity: 'INFO' | 'WARNING' | 'CRITICAL'; productId?: number; titleEn: string; titleAz: string;
  messageEn: string; messageAz: string; createdAt: string; read: boolean;
}
