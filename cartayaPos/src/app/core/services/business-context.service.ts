import { Injectable, computed, inject, signal } from '@angular/core';

import { Tenant } from '../models/tenant.model';
import { OrderService } from './order.service';
import { PosService } from './pos.service';
import { TenantService } from './tenant.service';

/**
 * Business Context Service
 * Owns the "which business am I working for" logic: selecting, clearing and
 * refreshing the selected tenant, and wiping per-business state (POS, cart)
 * whenever the business changes.
 */
@Injectable({
  providedIn: 'root',
})
export class BusinessContextService {
  private readonly tenantService = inject(TenantService);
  private readonly posService = inject(PosService);
  private readonly orderService = inject(OrderService);

  private readonly _revokedBusinessName = signal<string | null>(null);
  /** Name of the business the user was removed from (null = none); shown on business selection. */
  readonly revokedBusinessName = this._revokedBusinessName.asReadonly();

  readonly hasMultipleBusinesses = computed(() => this.tenantService.userTenants().length > 1);

  async selectBusiness(tenant: Tenant): Promise<void> {
    const current = this.tenantService.getSelectedTenant();
    if (current && current.id !== tenant.id) {
      await this.clearBusinessState();
    }
    await this.tenantService.selectTenant(tenant);
    this._revokedBusinessName.set(null);
  }

  /** Drops the selection because the user lost access to it, remembering its name to explain why. */
  async clearRevokedBusiness(name: string): Promise<void> {
    await this.clearBusiness();
    this._revokedBusinessName.set(name);
  }

  dismissRevokedNotice(): void {
    this._revokedBusinessName.set(null);
  }

  async clearBusiness(): Promise<void> {
    await this.tenantService.clearSelection();
    await this.clearBusinessState();
  }

  /**
   * Re-fetch the user's businesses and reconcile the stored selection.
   * On fetch failure everything stored is kept (offline safe).
   */
  async refresh(): Promise<'ok' | 'failed'> {
    let tenants: Tenant[];
    try {
      tenants = await this.tenantService.fetchUserTenants();
    } catch {
      return 'failed';
    }

    const storedId = this.tenantService.getCurrentTenantId();
    if (storedId) {
      const fresh = tenants.find((t) => t.id === storedId);
      if (fresh) {
        await this.tenantService.selectTenant(fresh);
      } else {
        const stored = this.tenantService.getSelectedTenant();
        await this.clearRevokedBusiness(stored?.name ?? '');
      }
    } else if (tenants.length === 1) {
      await this.selectBusiness(tenants[0]);
    }
    return 'ok';
  }

  private async clearBusinessState(): Promise<void> {
    await this.posService.clearSelection();
    this.orderService.clearOrder();
  }
}
