import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { NetworkService } from '../../../core/services/network.service';
import { OfflineOrderWarningComponent } from './offline-order-warning.component';

describe('OfflineOrderWarningComponent', () => {
  const online = signal(true);
  const apiReachable = signal(true);

  beforeEach(() => {
    online.set(true);
    apiReachable.set(true);
    TestBed.configureTestingModule({
      imports: [OfflineOrderWarningComponent, TranslateModule.forRoot()],
      providers: [{ provide: NetworkService, useValue: { isOnline: online, apiReachable } }],
    });
  });

  const render = () => {
    const f = TestBed.createComponent(OfflineOrderWarningComponent);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  };

  it('shows nothing while online', () => {
    expect(render().querySelector('.offline-warning__box')).toBeNull();
  });

  it('shows a status warning with icon while offline', () => {
    online.set(false);
    const el = render();
    expect(el.querySelector('.offline-warning__box')).not.toBeNull();
    expect(el.querySelector('[role="status"]')).not.toBeNull();
    expect(el.querySelector('ion-icon')).not.toBeNull();
  });

  it('shows the warning when the API is unreachable', () => {
    apiReachable.set(false);
    expect(render().querySelector('.offline-warning__box')).not.toBeNull();
  });
});
