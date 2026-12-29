export interface WebviewSuperDocConfig {
  selector: string;
  toolbar: string;
  document: File;
  documentMode: 'editing';
  pagination: boolean;
  rulers: boolean;
  comments: { visible: boolean };
  onReady?: () => void;
  onEditorUpdate?: () => void;
  onEditorCreate?: () => void;
  onException?: (payload: unknown) => void;
}

export declare class SuperDoc {
  constructor(config: WebviewSuperDocConfig);
  destroy(): void;
  export(options: { exportType?: readonly ['docx']; triggerDownload?: boolean }): Promise<Blob | null | undefined>;
}
