interface VsCodeWebviewApi {
  postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeWebviewApi;

declare module 'superdoc/style.css' {
  const css: string;
  export default css;
}
