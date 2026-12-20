import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { NetworkService } from '../../../core/services/network.service';
import { NotificationService } from '../../../core/services/notification.service';
import { NetworkStatusComponent } from './network-status.component';
import { createSpyObj, SpyObj } from '../../../../testing/spy-obj';

describe('NetworkStatusComponent', () => {
  let online: ReturnType<typeof signal<boolean>>;
  let apiReachable: ReturnType<typeof signal<boolean>>;
  let notifications: SpyObj<NotificationService>;

  beforeEach(async () => {
    online = signal(true);
    apiReachable = signal(true);
    notifications = createSpyObj('NotificationService', ['warning', 'dismiss']);
    notifications.warning.mockReturnValue(Promise.resolve());
    notifications.dismiss.mockReturnValue(Promise.resolve());

    await TestBed.configureTestingModule({
      imports: [NetworkStatusComponent, TranslateModule.forRoot()],
      providers: [
        { provide: NetworkService, useValue: { isOnline: online, apiReachable } },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();
  });

  it('should create', () => {
    const fixture = TestBed.createComponent(NetworkStatusComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should show a persistent warning notification when offline', () => {
    online.set(false);
    const fixture = TestBed.createComponent(NetworkStatusComponent);
    fixture.detectChanges();

    expect(notifications.warning).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ id: 'network-offline', duration: 0 })
    );
  });

  it('should dismiss the notification when the connection is back', () => {
    online.set(false);
    const fixture = TestBed.createComponent(NetworkStatusComponent);
    fixture.detectChanges();

    online.set(true);
    fixture.detectChanges();

    expect(notifications.dismiss).toHaveBeenCalledWith('network-offline');
  });

  it('should show one notice when online but the api is unreachable, and dismiss it on recovery', () => {
    apiReachable.set(false);
    const fixture = TestBed.createComponent(NetworkStatusComponent);
    fixture.detectChanges();

    expect(notifications.warning).toHaveBeenCalledTimes(1);
    expect(notifications.warning).toHaveBeenCalledWith(
      expect.stringContaining('SERVER_UNREACHABLE'),
      expect.objectContaining({ id: 'network-offline', duration: 0 })
    );

    apiReachable.set(true);
    fixture.detectChanges();
    expect(notifications.dismiss).toHaveBeenCalledWith('network-offline');
  });
});
