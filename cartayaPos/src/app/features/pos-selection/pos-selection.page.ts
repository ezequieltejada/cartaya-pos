import { CommonModule } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
    IonButton,
    IonContent,
    IonRadio,
    IonRadioGroup,
    IonSpinner,
} from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { Tenant } from '../../core/models/tenant.model';
import { Pos } from '../../core/models/pos.model';
import { AuthService } from '../../core/services/auth.service';
import { PosService } from '../../core/services/pos.service';
import { TenantService } from '../../core/services/tenant.service';

@Component({
  selector: 'app-pos-selection',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    IonContent,
    IonRadio,
    IonRadioGroup,
    IonButton,
    IonSpinner,
  ],
  templateUrl: './pos-selection.page.html',
  styleUrls: ['./pos-selection.page.scss'],
})
export class PosSelectionPage implements OnInit {
  private authService = inject(AuthService);
  private posService = inject(PosService);
  private tenantService = inject(TenantService);
  private router = inject(Router);

  selectedPosId: string | undefined;

  /** Tenant the current PoS list was loaded for; Ionic reuses this page instance across entries. */
  private loadedTenantId: string | undefined;

  ngOnInit(): void {
    if (!this.redirectIfNoTenant()) {
      return;
    }
    void this.loadAvailablePos();
    void this.loadUserTenants();
  }

  /** Runs on every entry; reloads when the selected business changed since the list was loaded. */
  async ionViewWillEnter(): Promise<void> {
    if (!this.redirectIfNoTenant()) {
      return;
    }
    if (this.tenantService.getSelectedTenant()?.id === this.loadedTenantId) {
      return;
    }
    this.selectedPosId = undefined;
    await this.loadAvailablePos();
  }

  /** Returns false (after redirecting) when no business is selected. */
  private redirectIfNoTenant(): boolean {
    if (this.tenantService.getSelectedTenant()) {
      return true;
    }
    this.router.navigate(['/business-selection'], { replaceUrl: true });
    return false;
  }

  /** After a restart the list is empty; load it so "Change business" can show. Failure only hides the button. */
  private async loadUserTenants(): Promise<void> {
    if (this.tenantService.userTenants().length > 0) {
      return;
    }
    try {
      await this.tenantService.fetchUserTenants();
    } catch {
      // Offline or API down: the button stays hidden.
    }
  }

  onChangeBusiness(): void {
    this.router.navigate(['/business-selection']);
  }

  get tenant(): Tenant | null {
    return this.tenantService.selectedTenant();
  }

  get canChangeBusiness(): boolean {
    return this.tenantService.userTenants().length > 1;
  }

  private async loadAvailablePos(): Promise<void> {
    const currentUser = this.authService.getCurrentUser();
    if (!currentUser) {
      this.router.navigate(['/auth/login'], { replaceUrl: true });
      return;
    }

    // The tenant ID is automatically retrieved from TenantService
    const tenantId = this.tenantService.getSelectedTenant()?.id;
    this.loadedTenantId = tenantId;
    // Subscribe directly (no extra microtask hop) so the selection is applied as soon as the list arrives.
    await new Promise<void>((resolve) => {
      this.posService.fetchAvailablePos().subscribe({
        next: () => {
          if (this.tenantService.getSelectedTenant()?.id !== tenantId) {
            resolve(); // Stale response: the business changed while loading.
            return;
          }
          void this.applyInitialSelection().then(resolve);
        },
        error: () => {
          // Error is handled in the service
          resolve();
        },
      });
    });
  }

  private async applyInitialSelection(): Promise<void> {
    const posList = this.availablePos;
    if (posList.length === 0) {
      return;
    }

    await this.posService.restoreSelectedPos();
    const savedPos = this.posService.getSelectedPos();

    if (savedPos && posList.some((pos) => pos.id === savedPos.id)) {
      this.selectedPosId = savedPos.id;
    } else {
      this.selectedPosId = posList[0].id;
    }
  }

  async onContinue(): Promise<void> {
    if (!this.selectedPosId) {
      return;
    }

    const posList = this.availablePos;
    const selected = posList.find((pos) => pos.id === this.selectedPosId);

    if (selected) {
      await this.posService.selectPos(selected);
      this.router.navigate(['/products'], { replaceUrl: true });
    }
  }

  get availablePos(): Pos[] {
    return this.posService.availablePos();
  }

  get isLoading(): boolean {
    return this.posService.isLoading();
  }

  get hasNoPosAvailable(): boolean {
    return !this.isLoading && this.availablePos.length === 0;
  }
}
