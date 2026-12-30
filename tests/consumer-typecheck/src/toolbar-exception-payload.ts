import type {
  Config,
  SuperDocExceptionDiagnosticPayload,
  SuperDocExceptionPayload,
  SuperDocExceptionToolbarPayload,
} from 'superdoc';

const _onException: Config = {
  selector: '#editor',
  onException: (payload: SuperDocExceptionPayload) => {
    if ('itemName' in payload) {
      const name: string | null = payload.itemName;
      const original: unknown = payload.originalError;
      const message: string = payload.error.message;
      return [name, original, message];
    }
    if ('diagnosticCode' in payload) {
      const diagnosticCode: string = payload.diagnosticCode;
      const diagnosticStage: string = payload.diagnosticStage;
      const severity: 'warn' | 'error' = payload.severity;
      const internalCode: string = payload.internalCode;
      return [diagnosticCode, diagnosticStage, severity, internalCode];
    }
    if ('code' in payload) return payload.code;
    if ('stage' in payload) return payload.stage;
    return undefined;
  },
};

const _handler = (payload: SuperDocExceptionToolbarPayload): string | null => payload.itemName;

const _diagnosticHandler = (payload: SuperDocExceptionDiagnosticPayload): string => payload.diagnosticCode;

export { _onException, _handler, _diagnosticHandler };
