import { authGuard } from './core/guards/auth.guard';
import { routes } from './app.routes';

describe('app routes', () => {
  it('registers /business-selection protected by authGuard', () => {
    const route = routes.find((r) => r.path === 'business-selection');

    expect(route).toBeDefined();
    expect(route?.canActivate).toEqual([authGuard]);
    expect(route?.loadComponent).toEqual(expect.any(Function));
  });

  it('lazy-loads BusinessSelectionPage for /business-selection', async () => {
    const route = routes.find((r) => r.path === 'business-selection');

    const cmp = await (route!.loadComponent as () => Promise<unknown>)();

    expect((cmp as { name: string }).name).toBe('BusinessSelectionPage');
  });
});
