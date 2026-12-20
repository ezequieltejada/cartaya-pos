import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Tenant } from '../models/tenant.model';
import { ImageCacheService } from './image-cache.service';
import { StorageService } from './storage.service';
import { LoggerService } from './logger.service';

/**
 * Tenant Service
 * Manages tenant/organization selection and retrieval
 * Handles multi-tenant context for the current user
 */
@Injectable({
  providedIn: 'root',
})
export class TenantService {
  private httpClient = inject(HttpClient);
  private storageService = inject(StorageService);
  private imageCacheService = inject(ImageCacheService);
  private readonly log = inject(LoggerService).scope('tenant');

  private readonly API_URL = `${environment.apiUrl}/api`;

  // Writable signals
  readonly userTenants = signal<Tenant[]>([]);
  readonly selectedTenant = signal<Tenant | null>(null);
  readonly isLoading = signal(false);

  /**
   * Fetch user's available tenants and store them in `userTenants`.
   * Does not select one (see BusinessContextService). Errors are rethrown.
   */
  async fetchUserTenants(): Promise<Tenant[]> {
    this.isLoading.set(true);
    try {
      const response = await firstValueFrom(
        this.httpClient.get<{ data: Tenant[] }>(`${this.API_URL}/tenants`, { cache: 'no-store' })
      );
      this.userTenants.set(response.data);
      return response.data;
    } catch (error) {
      this.log.error('Failed to fetch user tenants', error);
      throw error;
    } finally {
      this.isLoading.set(false);
    }
  }

  /**
   * Resolve a business by its handle (slug). Input is normalized
   * (trimmed, leading '@' dropped, lowercased). Errors propagate.
   */
  resolveBySlug(input: string): Promise<Tenant> {
    const normalized = input.trim().replace(/^@/, '').toLowerCase();
    return firstValueFrom(
      this.httpClient.get<Tenant>(`${this.API_URL}/tenants/by-slug/${encodeURIComponent(normalized)}`)
    );
  }

  /**
   * Select a tenant
   * Persists selection to storage and clears image cache
   * (Images from one tenant should not appear when switching to another)
   */
  async selectTenant(tenant: Tenant): Promise<void> {
    this.selectedTenant.set(tenant);
    await this.storageService.set('selectedTenant', tenant);
    // Clear image cache when switching tenants to prevent stale images
    await this.imageCacheService.clearCache();
  }

  /**
   * Get the current active tenant ID
   * Used for API calls that need tenant context
   */
  getCurrentTenantId(): string | null {
    return this.selectedTenant()?.id ?? null;
  }

  /**
   * Get currently selected tenant
   */
  getSelectedTenant(): Tenant | null {
    return this.selectedTenant();
  }

  /**
   * Clear tenant selection
   */
  async clearSelection(): Promise<void> {
    this.selectedTenant.set(null);
    await this.storageService.remove('selectedTenant');
  }

  /**
   * Restore selected tenant from storage
   * Should be called after StorageService has been initialized
   */
  async restoreSelectedTenant(): Promise<void> {
    try {
      const tenant = await this.storageService.get<Tenant>('selectedTenant');
      if (tenant) {
        // Older app versions stored tenants without a handle; '' until the next refresh
        this.selectedTenant.set({ ...tenant, slug: tenant.slug ?? '' });
      }
    } catch (e) {
      this.log.trace('Failed to restore selected tenant', { error: String(e) });
    }
  }
}
