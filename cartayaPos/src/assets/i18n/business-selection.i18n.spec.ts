import ca from './ca.json';
import en from './en.json';
import es from './es.json';

type Dict = Record<string, unknown>;

const EXPECTED: Record<string, Record<string, string>> = {
  en: {
    TITLE: 'Choose your business',
    SUBTITLE: "Select the business you're working for today.",
    FILTER_PLACEHOLDER: 'Search by name or @handle',
    FILTER_HINT: "Can't see it? Type its handle and press Enter.",
    HANDLE_INVALID_FORMAT: 'Handles use 3–40 lowercase letters, digits and single hyphens.',
    HANDLE_NOT_FOUND: "No business with that handle, or you're not a member of it.",
    EMPTY: "Your account isn't linked to any business yet.",
    EMPTY_HINT: 'You need an invitation from the business owner. Open the link in the invitation email, then retry.',
    RETRY: 'Retry',
    REVOKED: 'Your access to {{name}} was revoked.',
    LOGOUT: 'Log out',
    CHANGE_BUSINESS: 'Change business',
    ROLE_OWNER: 'Owner',
    ROLE_EMPLOYEE: 'Employee',
  },
  es: {
    TITLE: 'Elige tu negocio',
    SUBTITLE: 'Selecciona el negocio con el que trabajas hoy.',
    FILTER_PLACEHOLDER: 'Buscar por nombre o @identificador',
    FILTER_HINT: '¿No lo ves? Escribe su identificador y pulsa Intro.',
    HANDLE_INVALID_FORMAT: 'Los identificadores usan de 3 a 40 letras minúsculas, números y guiones simples.',
    HANDLE_NOT_FOUND: 'No hay ningún negocio con ese identificador o no eres miembro.',
    EMPTY: 'Tu cuenta aún no está vinculada a ningún negocio.',
    EMPTY_HINT: 'Necesitas una invitación del dueño del negocio. Abre el enlace del correo de invitación y vuelve a intentarlo.',
    RETRY: 'Reintentar',
    REVOKED: 'Tu acceso a {{name}} fue revocado.',
    LOGOUT: 'Cerrar sesión',
    CHANGE_BUSINESS: 'Cambiar de negocio',
    ROLE_OWNER: 'Propietario',
    ROLE_EMPLOYEE: 'Empleado',
  },
  ca: {
    TITLE: 'Tria el teu negoci',
    SUBTITLE: 'Selecciona el negoci amb què treballes avui.',
    FILTER_PLACEHOLDER: 'Cerca per nom o @identificador',
    FILTER_HINT: 'No el veus? Escriu el seu identificador i prem Intro.',
    HANDLE_INVALID_FORMAT:
      'Els identificadors fan servir de 3 a 40 lletres minúscules, xifres i guions simples.',
    HANDLE_NOT_FOUND: "No hi ha cap negoci amb aquest identificador o no n'ets membre.",
    EMPTY: 'El teu compte encara no està vinculat a cap negoci.',
    EMPTY_HINT: "Necessites una invitació del propietari del negoci. Obre l'enllaç del correu d'invitació i torna-ho a provar.",
    RETRY: 'Torna-ho a provar',
    REVOKED: 'El teu accés a {{name}} ha estat revocat.',
    LOGOUT: 'Tanca la sessió',
    CHANGE_BUSINESS: 'Canvia de negoci',
    ROLE_OWNER: 'Propietari',
    ROLE_EMPLOYEE: 'Empleat',
  },
};

describe('BUSINESS_SELECTION translations', () => {
  const dictionaries: Record<string, Dict> = { en, es, ca };
  const load = (lang: string): Dict => dictionaries[lang];

  for (const lang of ['en', 'es', 'ca']) {
    describe(lang, () => {
      it('has a BUSINESS_SELECTION block', () => {
        expect(load(lang)['BUSINESS_SELECTION']).toBeDefined();
      });

      it.each(Object.keys(EXPECTED[lang]))('has BUSINESS_SELECTION.%s with the approved text', (key) => {
        const block = load(lang)['BUSINESS_SELECTION'] as Record<string, string> | undefined;
        expect(block?.[key]).toBe(EXPECTED[lang][key]);
      });
    });
  }

  it('has the same keys in en, es and ca', () => {
    const keys = (lang: string) =>
      Object.keys((load(lang)['BUSINESS_SELECTION'] as Dict | undefined) ?? {}).sort();
    expect(keys('es')).toEqual(keys('en'));
    expect(keys('ca')).toEqual(keys('en'));
    expect(keys('en')).toEqual(Object.keys(EXPECTED['en']).sort());
  });
});
