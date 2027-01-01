import { SuperDoc as RootSuperDoc } from 'superdoc';
import type { Config } from 'superdoc';
import { BlankDOCX, SuperDoc } from 'superdoc/url';
import type { Config as UrlConfig } from 'superdoc/url';

const config: UrlConfig = { selector: '#editor', document: BlankDOCX };
const editor: RootSuperDoc = new SuperDoc(config);
const rootConfig: Config = config;

editor satisfies SuperDoc;
rootConfig satisfies UrlConfig;
