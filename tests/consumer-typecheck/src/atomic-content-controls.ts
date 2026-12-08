import type { Config, ContentControlsInteractionConfig, InteractionConfig, SuperDoc } from 'superdoc';

const controls: ContentControlsInteractionConfig = { atomicLockedBlocks: true };
const interaction: InteractionConfig = { contentControls: controls };
const config: Config = { selector: '#editor', interaction };
const configured: boolean | undefined = config.interaction?.contentControls?.atomicLockedBlocks;
const defaultInteraction: InteractionConfig = {};
declare const superdoc: SuperDoc;
const normalized: boolean = superdoc.interactionConfig.contentControls.atomicLockedBlocks;
void [configured, defaultInteraction, normalized];
