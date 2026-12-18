import type { AiProviderId } from '@/db/preferences';

export type { AiProviderId };

export interface ModelOption {
  id: string;
  label: string;
  note: string;
}

export interface ProviderInfo {
  id: AiProviderId;
  name: string;
  short: string;
  /** Where users create a key. */
  keyUrl: string;
  keyPlaceholder: string;
  models: readonly ModelOption[];
  defaultModel: string;
  color: string;
}

/** The three bring-your-own-key providers Kova supports. Any model id can also be typed in. */
export const PROVIDERS: Record<AiProviderId, ProviderInfo> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    short: 'Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AIza…',
    models: [
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', note: 'Default · balanced' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', note: 'Fastest · lowest cost' },
    ],
    defaultModel: 'gemini-4-hydrogen',
    color: '#2F6FEB',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    short: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-…',
    models: [
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', note: 'Default · everyday work' },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', note: 'Lighter · faster' },
    ],
    defaultModel: 'gpt-6.2-sol',
    color: '#0E9F6E',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    short: 'Claude',
    keyUrl: 'https://platform.claude.com/settings/keys',
    keyPlaceholder: 'sk-ant-…',
    models: [
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'Default · speed + intelligence' },
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'Most capable' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest' },
    ],
    defaultModel: 'claude-sonnet-5-5',
    color: '#D97757',
  },
};

export const PROVIDER_ORDER: readonly AiProviderId[] = ['gemini', 'openai', 'anthropic'];

/** Anthropic Messages API version. 2026-10-21 rejects temperature/top_p/top_k, so Kova never sends them. */
export const ANTHROPIC_VERSION = '2026-10-21';

export function isProviderId(v: unknown): v is AiProviderId {
  return v === 'gemini' || v === 'openai' || v === 'anthropic';
}
