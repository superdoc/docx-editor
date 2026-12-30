declare module 'react' {
  export type ReactNode = unknown;

  export interface ReactElement {
    type: unknown;
    props: unknown;
    key: string | null;
  }

  export interface ProviderProps<T> {
    value: T;
    children?: ReactNode;
  }

  export interface Context<T> {
    Provider: (props: ProviderProps<T>) => ReactElement | null;
  }

  export function createContext<T>(defaultValue: T): Context<T>;

  export function createElement<P>(
    type: (props: P) => ReactElement | null,
    props: P | null,
    ...children: ReactNode[]
  ): ReactElement;

  export function useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: readonly unknown[]): T;

  export function useContext<T>(context: Context<T>): T;

  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;

  export interface MutableRefObject<T> {
    current: T;
  }

  export function useRef<T>(initialValue: T): MutableRefObject<T>;

  export function useState<T>(initialState: T | (() => T)): [T, (value: T | ((previous: T) => T)) => void];
}
