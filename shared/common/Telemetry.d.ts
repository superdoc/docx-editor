export interface TelemetryConfig {
  enabled: boolean;
  endpoint?: string;
  licenseKey?: string | null;
  metadata?: Record<string, unknown>;
}

export interface BrowserInfo {
  userAgent: string;
  currentUrl: string;
  hostname: string;
  screenSize: {
    width: number;
    height: number;
  };
}

export interface DocumentOpenEvent {
  timestamp: string;
  documentId: string | null;
  documentCreatedAt: string | null;
}

export interface TelemetryPayload {
  superdocVersion: string;
  browserInfo: BrowserInfo;
  metadata?: Record<string, unknown>;
  events: DocumentOpenEvent[];
}

export declare const COMMUNITY_LICENSE_KEY: 'community-and-eval-agplv3';

export declare class Telemetry {
  constructor(config: TelemetryConfig);

  trackDocumentOpen(documentId: string | null, documentCreatedAt?: string | null): void;
}
