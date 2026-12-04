export declare const snakeCase: (str: string) => string;
export declare const kebabCase: (str: string) => string;
type UnknownDict = Record<string, unknown>;
export type CamelCase<S extends string> = S extends `${infer P1}_${infer P2}${infer P3}`
  ? `${Lowercase<P1>}${Uppercase<P2>}${CamelCase<P3>}`
  : S extends `${infer P1}-${infer P2}${infer P3}`
    ? `${Lowercase<P1>}${Uppercase<P2>}${CamelCase<P3>}`
    : Lowercase<S>;
export type SnakeCase<S extends string> = S extends `${infer C}${infer T}`
  ? C extends Lowercase<C>
    ? `${C}${SnakeCase<T>}`
    : `_${Lowercase<C>}${SnakeCase<T>}`
  : S;
export type CamelizeKeys<T extends UnknownDict> = {
  [K in keyof T as CamelCase<K & string>]: T[K];
};
export type SnakeCaseKeys<T extends UnknownDict> = {
  [K in keyof T as SnakeCase<K & string>]: T[K];
};
export declare const camelizeKeys: <T extends UnknownDict>(linkComments: T[]) => CamelizeKeys<T>[];
export declare const snakeCaseKeys: <T extends UnknownDict>(comments: T[]) => SnakeCaseKeys<T>[];
export declare const toKebabCase: (str: string) => string;
