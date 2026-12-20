import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { checkmarkCircle } from 'ionicons/icons';
import { AuthService } from '../../core/services/auth.service';
import { Tenant } from '../../core/models/tenant.model';
import { firstValueFrom } from 'rxjs';
import { BusinessContextService } from '../../core/services/business-context.service';
import { TenantService } from '../../core/services/tenant.service';
import { apiErrorKey, parseApiError } from '../../core/utils/api-error';
import { isValidSlugFormat } from '../../core/utils/slug';

const SERVER_UNREACHABLE_KEY = 'AUTH.ERRORS.SERVER_UNREACHABLE';

/** Trims, drops a leading '@' and lowercases a handle typed by the user. */
function normalizeHandle(input: string): string {
  return input.trim().replace(/^@/, '').toLowerCase();
}

@Component({
  selector: 'app-business-selection',
  standalone: true,
  imports: [TranslateModule, IonContent, IonButton, IonIcon, IonSpinner],
  templateUrl: './business-selection.page.html',
  styleUrls: ['./business-selection.page.scss'],
})
export class BusinessSelectionPage implements OnInit {
  private readonly tenantService = inject(TenantService);
  private readonly businessContext = inject(BusinessContextService);
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);

  /** Business the user was just removed from (null = none). */
  readonly revokedName = this.businessContext.revokedBusinessName;

  readonly isLoading = signal(true);
  /** Translation key of the list-loading error (null = none) */
  readonly loadErrorKey = signal<string | null>(null);
  readonly tenants = signal<Tenant[]>([]);
  readonly query = signal('');

  /** Lookup error tied to the query it was produced for: editing the query clears it. */
  private readonly lookupFailure = signal<{ key: string; query: string } | null>(null);
  readonly lookupError = computed(() => {
    const failure = this.lookupFailure();
    return failure && failure.query === this.query() ? failure.key : null;
  });

  readonly sorted = computed(() =>
    [...this.tenants()].sort((a, b) => a.name.localeCompare(b.name))
  );

  readonly filtered = computed(() => {
    const needle = normalizeHandle(this.query());
    if (!needle) {
      return this.sorted();
    }
    return this.sorted().filter(
      (t) =>
        t.name.toLowerCase().includes(needle) || t.slug.toLowerCase().includes(needle)
    );
  });

  readonly selectedId = computed(() => this.tenantService.selectedTenant()?.id ?? null);

  constructor() {
    addIcons({ checkmarkCircle });
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.isLoading.set(true);
    this.loadErrorKey.set(null);
    try {
      const list = await this.tenantService.fetchUserTenants();
      this.tenants.set(list);
      this.isLoading.set(false);
      if (list.length === 1) {
        await this.select(list[0]);
      }
    } catch (error) {
      this.loadErrorKey.set(BusinessSelectionPage.errorKeyFor(error));
      this.isLoading.set(false);
    }
  }

  /** Retry: re-validate the session first so memberships changed elsewhere are picked up. */
  async retry(): Promise<void> {
    this.isLoading.set(true);
    try {
      await firstValueFrom(this.authService.checkSession());
    } catch {
      // The tenants request below reports the failure
    }
    await this.load();
  }

  logout(): void {
    this.authService.logout().subscribe();
  }

  onQueryInput(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  async select(tenant: Tenant): Promise<void> {
    await this.businessContext.selectBusiness(tenant);
    await this.router.navigate(['/pos-selection'], { replaceUrl: true });
  }

  async onSubmitQuery(): Promise<void> {
    const normalized = normalizeHandle(this.query());
    if (!normalized) {
      return;
    }

    const exact = this.tenants().find((t) => t.slug === normalized);
    if (exact) {
      await this.select(exact);
      return;
    }

    const matches = this.filtered();
    if (matches.length === 1) {
      await this.select(matches[0]);
      return;
    }

    if (!isValidSlugFormat(normalized)) {
      this.failLookup('BUSINESS_SELECTION.HANDLE_INVALID_FORMAT');
      return;
    }

    let resolved: Tenant;
    try {
      resolved = await this.tenantService.resolveBySlug(normalized);
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : undefined;
      this.failLookup(
        status === 404
          ? 'BUSINESS_SELECTION.HANDLE_NOT_FOUND'
          : BusinessSelectionPage.errorKeyFor(error)
      );
      return;
    }
    await this.select(this.tenants().find((t) => t.id === resolved.id) ?? resolved);
  }

  private failLookup(key: string): void {
    this.lookupFailure.set({ key, query: this.query() });
  }

  /** Status 0 (network failure, CORS) or offline → cannot reach server; otherwise the API error code. */
  private static errorKeyFor(error: unknown): string {
    const status = error instanceof HttpErrorResponse ? error.status : undefined;
    if (status === 0 || !navigator.onLine) {
      return SERVER_UNREACHABLE_KEY;
    }
    return apiErrorKey(parseApiError(error).code);
  }
}
