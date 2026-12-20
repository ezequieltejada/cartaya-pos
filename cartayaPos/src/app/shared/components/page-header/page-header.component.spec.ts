import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { PRINTER_SUPPORTED } from '../../../services/printer';
import { PageHeaderComponent } from './page-header.component';

describe('PageHeaderComponent printer status', () => {
  function render(supported: boolean): HTMLElement {
    TestBed.configureTestingModule({
      imports: [PageHeaderComponent, TranslateModule.forRoot()],
      providers: [provideRouter([]), { provide: PRINTER_SUPPORTED, useValue: supported }],
    });
    const fixture = TestBed.createComponent(PageHeaderComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('hides the printer status icon where printing is unsupported (web)', () => {
    expect(render(false).querySelector('.printer-status-icon')).toBeNull();
  });

  it('shows the printer status icon where printing is supported', () => {
    expect(render(true).querySelector('.printer-status-icon')).not.toBeNull();
  });
});
