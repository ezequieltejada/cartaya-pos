import { Component, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { cloudOfflineOutline } from 'ionicons/icons';
import { NetworkService } from '../../../core/services/network.service';

/**
 * Inline banner shown while the POS is offline (no connection or API unreachable).
 * Stock cannot be verified in that state, so an order may be rejected on sync.
 * Uses an icon plus text (not color only) and a polite live region.
 */
@Component({
  selector: 'app-offline-order-warning',
  standalone: true,
  imports: [TranslateModule, IonIcon],
  template: `
    <div class="offline-warning" role="status" aria-live="polite">
      @if (!network.isOnline() || !network.apiReachable()) {
        <div class="offline-warning__box">
          <ion-icon name="cloud-offline-outline" aria-hidden="true"></ion-icon>
          <span>
            <strong>{{ 'ORDER_SUMMARY.OFFLINE_WARNING.TITLE' | translate }}</strong>
            {{ 'ORDER_SUMMARY.OFFLINE_WARNING.MESSAGE' | translate }}
          </span>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host { display: block; }
      .offline-warning__box {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        margin: var(--space-3, 12px) var(--space-4, 16px);
        padding: var(--space-3, 12px) var(--space-4, 16px);
        border: 2px solid var(--ion-color-warning, #c77700);
        border-radius: var(--radius-md, 8px);
        background: var(--surface-raised, #fff);
        color: var(--ink, #111);
        font-size: 0.9rem;
      }
      ion-icon { flex: none; font-size: 1.4rem; margin-top: 2px; color: var(--ion-color-warning-shade, #c77700); }
    `,
  ],
})
export class OfflineOrderWarningComponent {
  readonly network = inject(NetworkService);

  constructor() {
    addIcons({ cloudOfflineOutline });
  }
}
