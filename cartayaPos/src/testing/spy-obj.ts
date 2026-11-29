/**
 * Jest replacement for jasmine.createSpyObj.
 *
 *   createSpyObj<Foo>('Foo', ['a', 'b'])            -> each method is a jest.fn()
 *   createSpyObj<Foo>('Foo', { a: 1, b: of(2) })   -> each method returns the given value
 *   createSpyObj<Foo>('Foo', ['a'], { prop: 5 })   -> plus readable properties
 */
export type SpyObj<T> = jest.Mocked<T>;

type MethodName<T> = Extract<keyof T, string>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createSpyObj<T = any>(
  baseName: string,
  methods: readonly MethodName<T>[] | Partial<Record<MethodName<T>, unknown>> = [],
  properties: Record<string, unknown> = {}
): SpyObj<T> {
  const obj: Record<string, unknown> = {};
  const entries: [string, unknown, boolean][] = Array.isArray(methods)
    ? (methods as string[]).map((m) => [m, undefined, false])
    : Object.entries(methods).map(([m, v]) => [m, v, true]);
  for (const [name, value, hasValue] of entries) {
    const fn = jest.fn().mockName(`${baseName}.${name}`);
    if (hasValue) {
      fn.mockReturnValue(value);
    }
    obj[name] = fn;
  }
  for (const [name, value] of Object.entries(properties)) {
    obj[name] = value;
  }
  return obj as SpyObj<T>;
}
