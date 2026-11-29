/**
 * Tenant Model
 * Represents a business/organization in the multi-tenant system
 */
export interface Tenant {
  id: string;
  name: string;
  /** Public handle. Missing on older API versions, null until backfilled. */
  slug?: string | null;
  role: 'Owner' | 'Employee';
  settings?: Record<string, string>;
  createdAt?: string | null;
  updatedAt?: string | null;
}
