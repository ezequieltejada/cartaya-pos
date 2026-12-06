/**
 * Tenant Model
 * Represents a business/organization in the multi-tenant system
 */
export interface Tenant {
  id: string;
  name: string;
  /** Public handle. '' only for a tenant stored by an older app version, until refreshed. */
  slug: string;
  role: 'Owner' | 'Employee';
  settings?: Record<string, string>;
  createdAt?: string | null;
  updatedAt?: string | null;
}
