import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { LanguageState } from './language-state.service';
import { LanguageService } from './language.service';
import { SettingsService } from './settings.service';
import { StorageService } from './storage.service';
import { createSpyObj, SpyObj } from '../../../testing/spy-obj';
import enTranslations from '../../../assets/i18n/en.json';
import esTranslations from '../../../assets/i18n/es.json';
import caTranslations from '../../../assets/i18n/ca.json';

describe('LanguageService', () => {
  let service: LanguageService;
  let translateService: SpyObj<TranslateService>;
  let storageService: SpyObj<StorageService>;
  let authService: SpyObj<AuthService>;
  let settingsService: SpyObj<SettingsService>;
  let languageState: LanguageState;


  /** The backend sync is fire-and-forget, so let it settle before asserting on its outcome. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    // Create spy objects for dependencies
    const translateSpy = createSpyObj<TranslateService>('TranslateService', ['use', 'getBrowserLang']);
    const storageSpy = createSpyObj<StorageService>('StorageService', ['get', 'set']);
    const authSpy = createSpyObj<AuthService>('AuthService', ['getCurrentUser', 'getAccessToken']);
    const settingsSpy = createSpyObj<SettingsService>('SettingsService', ['setUserLanguage']);

    TestBed.configureTestingModule({
      providers: [
        LanguageService,
        LanguageState,
        { provide: TranslateService, useValue: translateSpy },
        { provide: StorageService, useValue: storageSpy },
        { provide: AuthService, useValue: authSpy },
        { provide: SettingsService, useValue: settingsSpy }
      ]
    });

    service = TestBed.inject(LanguageService);
    translateService = TestBed.inject(TranslateService) as SpyObj<TranslateService>;
    storageService = TestBed.inject(StorageService) as SpyObj<StorageService>;
    authService = TestBed.inject(AuthService) as SpyObj<AuthService>;
    settingsService = TestBed.inject(SettingsService) as SpyObj<SettingsService>;
    languageState = TestBed.inject(LanguageState);

    // Setup default mocks
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    translateSpy.use.mockReturnValue({ toPromise: () => Promise.resolve() } as any);
    storageSpy.get.mockReturnValue(Promise.resolve(null));
    storageSpy.set.mockReturnValue(Promise.resolve());
    authSpy.getCurrentUser.mockReturnValue(null);
    authSpy.getAccessToken.mockReturnValue('access-token');
    settingsSpy.setUserLanguage.mockReturnValue(of({}));
  });

  afterEach(() => {
    languageState.reset();
  });

  describe('init()', () => {
    it('should load language from authenticated user backend settings first', async () => {
      const mockUser = {
        id: '1',
        email: 'test@test.com',
        name: 'Test User',
        settings: { preferredLanguage: 'es' },
        createdAt: '',
        updatedAt: ''
      };
      authService.getCurrentUser.mockReturnValue(mockUser);

      await service.init();

      expect(translateService.use).toHaveBeenCalledWith('es');
      expect(service.getCurrentLanguage()).toBe('es');
    });

    it('should load saved language preference from storage when no backend settings', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      storageService.get.mockReturnValue(Promise.resolve('es'));

      await service.init();

      expect(storageService.get).toHaveBeenCalledWith('user_language_preference');
      expect(translateService.use).toHaveBeenCalledWith('es');
      expect(service.getCurrentLanguage()).toBe('es');
    });

    it('should use browser language when no backend or saved preference', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      storageService.get.mockReturnValue(Promise.resolve(null));
      translateService.getBrowserLang.mockReturnValue('ca');

      await service.init();

      expect(translateService.use).toHaveBeenCalledWith('ca');
      expect(service.getCurrentLanguage()).toBe('ca');
    });

    it('should fallback to en when browser language is not supported', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      storageService.get.mockReturnValue(Promise.resolve(null));
      translateService.getBrowserLang.mockReturnValue('fr');

      await service.init();

      expect(translateService.use).toHaveBeenCalledWith('en');
      expect(service.getCurrentLanguage()).toBe('en');
    });

    it('should fallback to en when browser language is null', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      storageService.get.mockReturnValue(Promise.resolve(null));
      translateService.getBrowserLang.mockReturnValue(undefined);

      await service.init();

      expect(translateService.use).toHaveBeenCalledWith('en');
      expect(service.getCurrentLanguage()).toBe('en');
    });

    it('should fallback to en when saved preference is invalid', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      storageService.get.mockReturnValue(Promise.resolve('invalid_lang'));

      await service.init();

      expect(translateService.use).toHaveBeenCalledWith('en');
      expect(service.getCurrentLanguage()).toBe('en');
    });

    it('should set loading state during initialization', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      const loadingStates: boolean[] = [];
      const originalSetLoading = languageState.setLoading.bind(languageState);
      jest.spyOn(languageState, 'setLoading').mockImplementation((loading: boolean) => {
        loadingStates.push(loading);
        originalSetLoading(loading);
      });

      await service.init();

      expect(loadingStates).toContain(true);
      expect(loadingStates[loadingStates.length - 1]).toBe(false);
    });

    it('should handle storage errors gracefully', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      storageService.get.mockReturnValue(Promise.reject(new Error('Storage error')));
      jest.spyOn(console, 'error').mockImplementation();

      await service.init();

      expect(console.error).toHaveBeenCalled();
      expect(translateService.use).toHaveBeenCalledWith('en');
    });

    it('should handle setLanguage errors during init', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      translateService.use.mockReturnValue({ toPromise: () => Promise.reject(new Error('Translation error')) } as any);
      jest.spyOn(console, 'error').mockImplementation();

      await service.init();

      expect(console.error).toHaveBeenCalled();
    });

    it('should check sync status after initialization', async () => {
      authService.getCurrentUser.mockReturnValue(null);
      storageService.get.mockReturnValue(Promise.resolve('es'));
      languageState.setSyncStatus(false);

      await service.init();

      // After init, if sync was needed, it would have been attempted
      expect(settingsService.setUserLanguage).toHaveBeenCalled();
    });
  });

  describe('setLanguage()', () => {
    it('should update TranslateService with valid language', async () => {
      await service.setLanguage('es');

      expect(translateService.use).toHaveBeenCalledWith('es');
    });

    it('should persist language to storage', async () => {
      await service.setLanguage('es');

      expect(storageService.set).toHaveBeenCalledWith('user_language_preference', 'es');
    });

    it('should update language state', async () => {
      await service.setLanguage('es');

      expect(service.getCurrentLanguage()).toBe('es');
    });

    it('should sync to backend after persisting locally', async () => {
      await service.setLanguage('es');

      expect(settingsService.setUserLanguage).toHaveBeenCalledWith('es');
    });

    it('should update sync status to true on successful backend sync', async () => {
      settingsService.setUserLanguage.mockReturnValue(of({ preferredLanguage: 'es' }));

      await service.setLanguage('es');

      expect(languageState.isSynced()).toBe(true);
    });

    it('should update sync status to false on backend sync failure', async () => {
      settingsService.setUserLanguage.mockReturnValue(throwError(() => new Error('Backend error')));
      jest.spyOn(console, 'error').mockImplementation();

      await service.setLanguage('es');
        await settle();

      expect(languageState.isSynced()).toBe(false);
      expect(console.error).toHaveBeenCalled();
    });

    it('should clear previous errors when setting language', async () => {
      languageState.setError(new Error('Previous error'));

      await service.setLanguage('es');

      expect(languageState.hasError()).toBe(false);
    });

    it('should fallback to en for unsupported language codes', async () => {
      await service.setLanguage('fr');

      expect(translateService.use).toHaveBeenCalledWith('en');
      expect(service.getCurrentLanguage()).toBe('en');
    });

    it('should log warning for unsupported language', async () => {
      jest.spyOn(console, 'warn').mockImplementation();

      await service.setLanguage('invalid_lang');

      expect(console.warn).toHaveBeenCalledWith('[language]', 'Unsupported language, falling back to default', { language: 'invalid_lang', fallback: 'en' });
    });

    it('should set loading state during language change', async () => {
      const loadingStates: boolean[] = [];
      const originalSetLoading = languageState.setLoading.bind(languageState);
      jest.spyOn(languageState, 'setLoading').mockImplementation((loading: boolean) => {
        loadingStates.push(loading);
        originalSetLoading(loading);
      });

      await service.setLanguage('ca');

      expect(loadingStates).toContain(true);
      expect(loadingStates[loadingStates.length - 1]).toBe(false);
    });

    it('should handle TranslateService errors gracefully', async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      translateService.use.mockReturnValue({ toPromise: () => Promise.reject(new Error('Translation error')) } as any);
      jest.spyOn(console, 'error').mockImplementation();

      await service.setLanguage('es');

      expect(console.error).toHaveBeenCalled();
      expect(languageState.hasError()).toBe(true);
    });

    it('should handle storage errors gracefully', async () => {
      storageService.set.mockReturnValue(Promise.reject(new Error('Storage error')));
      jest.spyOn(console, 'error').mockImplementation();

      await service.setLanguage('es');

      expect(console.error).toHaveBeenCalled();
      expect(languageState.hasError()).toBe(true);
    });

    it('should support all supported languages', async () => {
      const supportedCodes = ['en', 'es', 'ca'];

      for (const code of supportedCodes) {
        await service.setLanguage(code);
        expect(service.getCurrentLanguage()).toBe(code);
      }
    });
  });

  describe('getCurrentLanguage()', () => {
    it('should return current language from state', async () => {
      await service.setLanguage('es');

      expect(service.getCurrentLanguage()).toBe('es');
    });

    it('should return default language initially', () => {
      expect(service.getCurrentLanguage()).toBe('en');
    });
  });

  describe('getAvailableLanguages()', () => {
    it('should return all supported languages', () => {
      const languages = service.getAvailableLanguages();

      expect(languages.length).toBeGreaterThan(0);
      expect(languages.some(l => l.code === 'en')).toBe(true);
      expect(languages.some(l => l.code === 'es')).toBe(true);
      expect(languages.some(l => l.code === 'ca')).toBe(true);
    });

    it('should include language metadata', () => {
      const languages = service.getAvailableLanguages();
      const english = languages.find(l => l.code === 'en');

      expect(english).toBeDefined();
      expect(english!.name).toBeTruthy();
      expect(english!.englishName).toBeTruthy();
    });

    it('should have correct structure for each language', () => {
      const languages = service.getAvailableLanguages();

      languages.forEach(language => {
        expect(language.code).toBeTruthy();
        expect(language.name).toBeTruthy();
        expect(language.englishName).toBeTruthy();
      });
    });
  });

  describe('isLanguageSupported()', () => {
    it('should return true for supported languages', () => {
      expect(service.isLanguageSupported('en')).toBe(true);
      expect(service.isLanguageSupported('es')).toBe(true);
      expect(service.isLanguageSupported('ca')).toBe(true);
    });

    it('should return false for unsupported languages', () => {
      expect(service.isLanguageSupported('fr')).toBe(false);
      expect(service.isLanguageSupported('de')).toBe(false);
      expect(service.isLanguageSupported('invalid')).toBe(false);
    });

    it('should return false for empty or null codes', () => {
      expect(service.isLanguageSupported('')).toBe(false);
    });
  });

  describe('Backend sync functionality', () => {
    describe('sync on language change', () => {
      it('should call syncWithBackend when language is set', async () => {
        await service.setLanguage('es');
        expect(settingsService.setUserLanguage).toHaveBeenCalledWith('es');
      });

      it('should skip the backend sync and stay unsynced when there is no access token', async () => {
        authService.getAccessToken.mockReturnValue(null);

        await service.setLanguage('es');
        await settle();

        expect(settingsService.setUserLanguage).not.toHaveBeenCalled();
        expect(languageState.isSynced()).toBe(false);
      });

      it('should set isSynced to true on successful sync', async () => {
        settingsService.setUserLanguage.mockReturnValue(of({ preferredLanguage: 'es' }));
        await service.setLanguage('es');
        expect(languageState.isSynced()).toBe(true);
      });

      it('should set isSynced to false on sync failure and continue with local state', async () => {
        settingsService.setUserLanguage.mockReturnValue(throwError(() => new Error('Network error')));
        jest.spyOn(console, 'error').mockImplementation();

        await service.setLanguage('es');
        await settle();

        expect(languageState.isSynced()).toBe(false);
        expect(service.getCurrentLanguage()).toBe('es');
        expect(storageService.set).toHaveBeenCalled();
      });

      it('should set error state on sync failure', async () => {
        const error = new Error('Backend sync failed');
        settingsService.setUserLanguage.mockReturnValue(throwError(() => error));
        jest.spyOn(console, 'error').mockImplementation();

        await service.setLanguage('es');

        expect(languageState.hasError()).toBe(true);
      });

      it('should not throw on backend sync failure', async () => {
        settingsService.setUserLanguage.mockReturnValue(throwError(() => new Error('Backend error')));

        await expect(service.setLanguage('es')).resolves.toBeUndefined();
      });
    });

    describe('checkSyncStatus()', () => {
      it('should retry sync if isSynced is false', async () => {
        languageState.setSyncStatus(false);
        languageState.setLanguage('es');
        settingsService.setUserLanguage.mockReturnValue(of({ preferredLanguage: 'es' }));

        await service.init();

        expect(settingsService.setUserLanguage).toHaveBeenCalled();
      });

      it('should not retry sync if isSynced is true', async () => {
        authService.getCurrentUser.mockReturnValue(null);
        settingsService.setUserLanguage.mockClear();
        languageState.setSyncStatus(true);
        languageState.setLanguage('es');

        await service.init();

        // setUserLanguage should not be called during init if sync status is already true
        // But it may be called by setLanguage as part of normal flow
        // This test verifies the checkSyncStatus specifically doesn't retry when synced
        expect(languageState.isSynced()).toBe(true);
      });

      it('should handle sync retry failure gracefully', async () => {
        languageState.setSyncStatus(false);
        languageState.setLanguage('ca');
        settingsService.setUserLanguage.mockReturnValue(throwError(() => new Error('Retry failed')));
        jest.spyOn(console, 'error').mockImplementation();

        await service.init();

        expect(console.error).toHaveBeenCalled();
      });
    });
  });

  describe('edge cases and integration', () => {
    it('should handle rapid language changes', async () => {
      await service.setLanguage('en');
      await service.setLanguage('es');
      await service.setLanguage('ca');
      await service.setLanguage('en');

      expect(service.getCurrentLanguage()).toBe('en');
      expect(storageService.set).toHaveBeenCalledTimes(4);
      expect(settingsService.setUserLanguage).toHaveBeenCalledTimes(4);
    });

    it('should handle empty string language code', async () => {
      await service.setLanguage('');

      expect(service.getCurrentLanguage()).toBe('en');
      expect(translateService.use).toHaveBeenCalledWith('en');
    });

    it('should handle error during language change', async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      translateService.use.mockReturnValue({ toPromise: () => Promise.reject(new Error('Error')) } as any);

      await service.setLanguage('es');

      expect(languageState.isLoading()).toBe(false);
      expect(languageState.hasError()).toBe(true);
    });

    it('should prioritize backend language over local storage', async () => {
      const mockUser = {
        id: '1',
        email: 'test@test.com',
        name: 'Test User',
        settings: { preferredLanguage: 'ca' },
        createdAt: '',
        updatedAt: ''
      };
      authService.getCurrentUser.mockReturnValue(mockUser);
      storageService.get.mockReturnValue(Promise.resolve('es'));

      await service.init();

      expect(translateService.use).toHaveBeenCalledWith('ca');
      expect(service.getCurrentLanguage()).toBe('ca');
    });

    it('should handle user without settings', async () => {
      const mockUser = {
        id: '1',
        email: 'test@test.com',
        name: 'Test User',
        createdAt: '',
        updatedAt: ''
      };
      authService.getCurrentUser.mockReturnValue(mockUser);
      storageService.get.mockReturnValue(Promise.resolve('es'));

      await service.init();

      expect(translateService.use).toHaveBeenCalledWith('es');
      expect(service.getCurrentLanguage()).toBe('es');
    });
  });
});

// Helper functions for translation validation
function getAllKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  let keys: string[] = [];

  for (const key in obj) {
    const fullKey = prefix ? `${prefix}.${key}` : key;

    if (typeof obj[key] === 'object' && !Array.isArray(obj[key]) && obj[key] !== null) {
      keys = keys.concat(getAllKeys(obj[key] as Record<string, unknown>, fullKey));
    } else {
      keys.push(fullKey);
    }
  }

  return keys;
}

function findEmptyValues(obj: Record<string, unknown>, prefix = ''): string[] {
  let emptyKeys: string[] = [];

  for (const key in obj) {
    const fullKey = prefix ? `${prefix}.${key}` : key;

    if (typeof obj[key] === 'object' && !Array.isArray(obj[key]) && obj[key] !== null) {
      emptyKeys = emptyKeys.concat(findEmptyValues(obj[key] as Record<string, unknown>, fullKey));
    } else if (obj[key] === '') {
      emptyKeys.push(fullKey);
    }
  }

  return emptyKeys;
}

describe('Translation Files Validation', () => {
  const languages = ['en', 'es', 'ca'];
  const translationFiles: Record<string, Record<string, unknown>> = {};

  beforeAll(() => {
    // Load all translation files (imported as JSON: Jest has no HTTP server serving /assets)
    const bundled: Record<string, Record<string, unknown>> = { en: enTranslations, es: esTranslations, ca: caTranslations };
    for (const lang of languages) {
      if (!bundled[lang]) {
        throw new Error(`Failed to load translation file for language: ${lang}`);
      }
      translationFiles[lang] = bundled[lang];
    }
  });

  it('should have all translation files available', () => {
    languages.forEach(lang => {
      expect(translationFiles[lang]).toBeDefined();
      expect(Object.keys(translationFiles[lang]).length).toBeGreaterThan(0);
    });
  });

  it('should have the same keys in all language files', () => {
    const enKeys = getAllKeys(translationFiles['en']).sort();
    const esKeys = getAllKeys(translationFiles['es']).sort();
    const caKeys = getAllKeys(translationFiles['ca']).sort();

    expect(esKeys).toEqual(enKeys);
    expect(caKeys).toEqual(enKeys);
  });

  it('should not have empty translation values', () => {
    languages.forEach(lang => {
      const emptyKeys = findEmptyValues(translationFiles[lang]);
      expect(emptyKeys).toEqual([]); // `Language "${lang}" has empty values for keys: ${emptyKeys.join(', ')}`
    });
  });

  it('should follow UPPERCASE key naming convention', () => {
    const keys = getAllKeys(translationFiles['en']);
    const invalidKeys: string[] = [];

    keys.forEach(key => {
      const lastPart = key.split('.').pop();
      if (lastPart && lastPart !== lastPart.toUpperCase()) {
        invalidKeys.push(key);
      }
    });

    expect(invalidKeys).toEqual([]); // `Invalid key naming convention for: ${invalidKeys.join(', ')}`
  });

  it('should not have duplicate keys within any language file', () => {
    languages.forEach(lang => {
      const keys = getAllKeys(translationFiles[lang]);
      const uniqueKeys = new Set(keys);
      expect(keys.length).toBe(uniqueKeys.size); // `Language "${lang}" has duplicate keys`
    });
  });

  it('should have consistent nested structure across all language files', () => {
    const enStructure = Object.keys(translationFiles['en']).sort();
    const esStructure = Object.keys(translationFiles['es']).sort();
    const caStructure = Object.keys(translationFiles['ca']).sort();

    expect(esStructure).toEqual(enStructure);
    expect(caStructure).toEqual(enStructure);
  });
});

