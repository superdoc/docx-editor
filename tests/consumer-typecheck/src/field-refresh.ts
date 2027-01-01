import type { SuperDoc } from 'superdoc';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

type RefreshParameters = Assert<Equal<Parameters<SuperDoc['refreshFields']>, []>>;
type RefreshResult = Assert<Equal<ReturnType<SuperDoc['refreshFields']>, Promise<boolean>>>;

export type FieldRefreshContract = [RefreshParameters, RefreshResult];
