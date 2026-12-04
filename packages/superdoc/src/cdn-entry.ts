import { SuperDoc } from './core/SuperDoc.js';
import * as namespace from './public/index.ts';
import { configureCdnEngineLoader } from './core/v2-integration/cdn-engine-loader.js';

configureCdnEngineLoader({
  engineVersion: typeof __DOCX_ENGINE_VERSION__ === 'string' ? __DOCX_ENGINE_VERSION__ : '',
  buildBaseUrl:
    typeof __DOCX_ENGINE_CDN_BASE_URL__ === 'string' && __DOCX_ENGINE_CDN_BASE_URL__
      ? __DOCX_ENGINE_CDN_BASE_URL__
      : null,
});

for (const [key, value] of Object.entries(namespace)) {
  if (key === 'SuperDoc' || key === 'default') continue;
  if (!Object.prototype.hasOwnProperty.call(SuperDoc, key)) {
    Reflect.set(SuperDoc, key, value);
  }
}

export default SuperDoc;
