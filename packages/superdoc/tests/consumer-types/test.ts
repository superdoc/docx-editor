import type { SuperDoc } from 'superdoc';
import { createTheme, buildTheme } from 'superdoc';

type AssertExtends<T extends true> = T;
type _AssertSuperDoc = AssertExtends<SuperDoc extends object ? true : false>;
type _AssertCreateTheme = AssertExtends<typeof createTheme extends (...args: any[]) => string ? true : false>;
type _AssertBuildTheme = AssertExtends<
  typeof buildTheme extends (...args: any[]) => { className: string; css: string } ? true : false
>;
