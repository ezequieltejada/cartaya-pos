import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, switchMap, tap, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { User } from '../models/user.model';
import { isTransientError } from '../utils/transient-error';
import { ImageCacheService } from './image-cache.service';
import { LoggerService } from './logger.service';
import { OrderService } from './order.service';
import { ProductService } from './product.service';
import { StorageService } from './storage.service';
import { TenantService } from './tenant.service';

/**
 * Authentication Service
 * Centralized authentication state and session management using Angular Signals
 * Provides reactive authentication state and handles login/logout operations
 * Uses Bearer token authentication for mobile compatibility (iOS doesn't support cookies)
 */
@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly log = inject(LoggerService).scope('auth');
  private httpClient = inject(HttpClient);
  private router = inject(Router);
  private storageService = inject(StorageService);
  private tenantService = inject(TenantService);
  private productService = inject(ProductService);
  private orderService = inject(OrderService);
  private imageCacheService = inject(ImageCacheService);

  private readonly API_URL = `${environment.apiUrl}/api`;
  private readonly ACCESS_TOKEN_KEY = 'access_token';
  /** Written by older app versions; only removed now. */
  private readonly LEGACY_REFRESH_TOKEN_KEY = 'refresh_token';
  private readonly USER_KEY = 'currentUser';
  private readonly SESSION_CHECK_TIMEOUT_MS = 8000;

  // Writable signals
  readonly currentUser = signal<User | null>(null);
  readonly isLoading = signal(false);
  private readonly accessToken = signal<string | null>(null);

  /**
   * True once the startup session check has finished (successfully or not).
   * The auth guard waits for it so deep links survive a fresh page load.
   */
  readonly sessionChecked = signal(false);

  // Computed signals
  readonly isAuthenticated = computed(() => this.currentUser() !== null);

  /**
   * Get the current access token
   * Used by HTTP interceptor to add Authorization header
   */
  getAccessToken(): string | null {
    return this.accessToken();
  }

  /**
   * Set the session token in memory and storage
   * BetterAuth's bearer token is the session token: there is no separate access/refresh pair
   */
  private async setAccessToken(token: string): Promise<void> {
    this.accessToken.set(token);
    await this.storageService.set(this.ACCESS_TOKEN_KEY, token);
  }

  /**
   * Load the session token from storage
   * Called on app initialization to restore authentication state
   */
  async loadTokensFromStorage(): Promise<void> {
    try {
      const accessToken = await this.storageService.get<string>(this.ACCESS_TOKEN_KEY);

      if (accessToken) {
        this.accessToken.set(accessToken);
      }
    } catch (error) {
      this.log.error('Failed to load tokens from storage', error);
    }
  }

  /**
   * Clear tokens from memory and storage
   */
  private async clearTokens(): Promise<void> {
    this.accessToken.set(null);
    await Promise.all([
      this.storageService.remove(this.ACCESS_TOKEN_KEY),
      this.storageService.remove(this.LEGACY_REFRESH_TOKEN_KEY),
    ]);
  }

  /**
   * Log in user with email and password
   * Receives Bearer token from server in the response body
   * Tenant context is established by the caller (BusinessContextService.refresh)
   */
  login(email: string, password: string): Observable<User> {
    this.isLoading.set(true);
    return this.httpClient
      .post<{ user: User; token: string; redirect: boolean }>(
        `${this.API_URL}/auth/sign-in/email`,
        { email, password }
      )
      .pipe(
        switchMap(async (response) => {
          const user = response.user;
          const token = response.token;
          
          if (!user) {
            throw new Error('No user in response');
          }
          
          if (!token) {
            throw new Error('No authentication token received');
          }

          this.currentUser.set(user);

          await this.setAccessToken(token);
          
          // Store user for later use
          await this.storageService.set(this.USER_KEY, user);

          return user;
        }),
        tap(() => this.isLoading.set(false)),
        catchError((error) => {
          this.isLoading.set(false);
          throw error;
        })
      );
  }

  /**
   * Log out user and clear session
   * Clears all product caches, image caches, and tokens as part of logout process
   */
  logout(): Observable<void> {
    this.isLoading.set(true);
    return this.httpClient.post<void>(`${this.API_URL}/auth/sign-out`, {}).pipe(
      switchMap(async () => {
        // Clear all product caches on logout
        await this.productService.clearCache();
        // Clear image cache on logout
        await this.imageCacheService.clearCache();
        await this.clearSession();
        this.isLoading.set(false);
        this.router.navigate(['/auth/login'], { replaceUrl: true });
      }),
      catchError(() => {
        return new Observable<void>((observer) => {
          this.clearSession().then(() => {
            this.isLoading.set(false);
            this.router.navigate(['/auth/login'], { replaceUrl: true });
            observer.next();
            observer.complete();
          });
        });
      })
    );
  }

  /**
   * Check if there is an active session
   * Called on app initialization to restore session
   * Uses the stored access token to verify authentication
   */
  checkSession(): Observable<User | null> {
    this.isLoading.set(true);
    
    // First, load tokens from storage
    return new Observable<User | null>((observer) => {
      this.loadTokensFromStorage().then(() => {
        const token = this.accessToken();
        
        if (!token) {
          this.isLoading.set(false);
          observer.next(null);
          observer.complete();
          return;
        }

        // Verify session with the backend
        this.httpClient.get<{ user: User | null } | null>(`${this.API_URL}/auth/get-session`).pipe(
          timeout(this.SESSION_CHECK_TIMEOUT_MS),
          switchMap((response) => this.applySessionUser(response?.user ?? null)),
          catchError((error) => this.recoverSession(error))
        ).subscribe({
          next: (user) => {
            this.isLoading.set(false);
            observer.next(user);
            observer.complete();
          },
          error: (err) => {
            this.isLoading.set(false);
            observer.error(err);
          }
        });
      }).catch((error) => {
        this.log.error('Failed to load tokens', error);
        this.isLoading.set(false);
        observer.next(null);
        observer.complete();
      });
    });
  }

  /** Applies the API's answer about the session: remember the user, or forget the stored session. */
  private async applySessionUser(user: User | null): Promise<User | null> {
    if (!user) {
      await this.forgetSession();
      return null;
    }

    this.currentUser.set(user);
    try {
      await this.storageService.set(this.USER_KEY, user);
    } catch (error) {
      // The session is valid; only the offline copy is stale
      this.log.error('Failed to store the current user', error);
    }
    return user;
  }

  /**
   * Decides what a failed session check means: an unreachable API restores the
   * stored user, a rejection ends the session.
   */
  private async recoverSession(error: unknown): Promise<User | null> {
    if (isTransientError(error)) {
      return this.restoreStoredUser();
    }

    if (error instanceof HttpErrorResponse && (error.status === 401 || error.status === 403)) {
      await this.forgetSession();
    } else {
      this.log.error('Failed to check the session', error);
      this.currentUser.set(null);
    }
    return null;
  }

  private async restoreStoredUser(): Promise<User | null> {
    let user: User | null = null;
    try {
      user = await this.storageService.get<User>(this.USER_KEY);
    } catch (error) {
      this.log.error('Failed to load the stored user', error);
    }
    this.currentUser.set(user);
    return user;
  }

  /** Drops the credentials and the stored user, so they cannot be restored offline. */
  private async forgetSession(): Promise<void> {
    this.currentUser.set(null);
    // The next login may be another cashier: never hand over this session's cart
    this.orderService.clearOrder();
    await this.clearTokens();
    await this.storageService.remove(this.USER_KEY);
  }

  /**
   * Clear session and local state
   * Called on logout or when session becomes invalid
   * Clears tokens, user data, tenant selection and the cart (in memory and in storage)
   */
  async clearSession(): Promise<void> {
    this.currentUser.set(null);
    // The in-memory cart is not covered by storage.clear(): a shared device may go to another cashier
    this.orderService.clearOrder();
    await this.clearTokens();
    await this.tenantService.clearSelection();
    await this.storageService.clear();
  }

  /**
   * Get current user (for component access)
   */
  getCurrentUser(): User | null {
    return this.currentUser();
  }

  /**
   * Check if authenticated (for guards and interceptors)
   */
  getIsAuthenticated(): boolean {
    return this.isAuthenticated();
  }
}
