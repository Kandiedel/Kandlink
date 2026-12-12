import { createI18n } from '../translator.ts';
import { de } from './de.ts';
import { en } from './en.ts';

import type { Translator } from '../translator.ts';
import type { MessageKey } from '../types.ts';

export type Messages = typeof en;

export type AppMessageKey = MessageKey<Messages>;

export type AppTranslator = Translator<Messages>;

export const catalogs = { en, de } as const;

/** Returns the translator for a locale; translators are created once and reused. */
export const getTranslator = createI18n(en, { de });
