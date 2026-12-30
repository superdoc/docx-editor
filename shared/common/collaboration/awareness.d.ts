type ReadonlyLooseRecord = Readonly<Record<string, unknown>>;
export type HexColor = `#${string}`;
export interface User extends ReadonlyLooseRecord {
  readonly email: string;
  readonly name?: string;
}
export interface AwarenessState extends ReadonlyLooseRecord {
  user?: User;
}
export interface AwarenessContext {
  userColorMap: Map<string, HexColor>;
  colorIndex: number;
  config: {
    readonly colors: readonly HexColor[];
  };
}
export interface UserWithColor extends User {
  readonly clientId: number;
  readonly color: HexColor;
}
export declare const awarenessStatesToArray: (
  context: AwarenessContext,
  states: Map<number, AwarenessState>,
) => UserWithColor[];
export declare const shuffleArray: (array: HexColor[]) => HexColor[];
