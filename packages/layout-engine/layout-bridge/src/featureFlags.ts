function isEnabled(envVar: string, defaultValue: boolean): boolean {
  if (typeof process === 'undefined' || typeof process.env === 'undefined') {
    return defaultValue;
  }

  const value = process.env[envVar];

  if (value === 'true' || value === '1') {
    return true;
  }

  if (value === 'false' || value === '0') {
    return false;
  }

  return defaultValue;
}

export const FeatureFlags = {
  NUMBERING_SECTION_AWARE: isEnabled('SD_NUMBERING_SECTION_AWARE', true),

  BODY_PAGE_TOKENS: isEnabled('SD_BODY_PAGE_TOKENS', true),

  HEADER_FOOTER_PAGE_TOKENS: isEnabled('SD_HEADER_FOOTER_PAGE_TOKENS', true),

  HF_DIGIT_BUCKETING: isEnabled('SD_HF_DIGIT_BUCKETING', true),

  DEBUG_PAGE_TOKENS: isEnabled('SD_DEBUG_PAGE_TOKENS', false),

  DEBUG_HF_CACHE: isEnabled('SD_DEBUG_HF_CACHE', false),

  DEBUG_LAYOUT_VERSION: isEnabled('SD_DEBUG_LAYOUT_VERSION', false),
} as const;

export type FeatureFlagKey = keyof typeof FeatureFlags;

export function isFeatureEnabled(flag: FeatureFlagKey): boolean {
  return FeatureFlags[flag];
}

export function getAllFeatureFlags(): Record<FeatureFlagKey, boolean> {
  return { ...FeatureFlags };
}
