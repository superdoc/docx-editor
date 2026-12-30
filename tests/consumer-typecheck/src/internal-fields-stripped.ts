import { SuperDoc } from 'superdoc';
import type { Config, SuperDocLayoutEngineOptions } from 'superdoc';

declare const config: Config;
declare const layoutOpts: SuperDocLayoutEngineOptions;

// @ts-expect-error - `socket` is internal-only and must not appear on the
void config.socket;

// @ts-expect-error - `semanticOptions` is internal-only and must not appear
void layoutOpts.semanticOptions;

// @ts-expect-error - `semanticOptions` must not be reachable through
void config.layoutEngineOptions?.semanticOptions;

// @ts-expect-error - `socket` is not part of the public Config and must
new SuperDoc({ selector: '#x', socket: undefined });
