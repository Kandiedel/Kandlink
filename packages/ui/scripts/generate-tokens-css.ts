// Writes src/styles/tokens.css from the typed token source.
// test/tokens.test.ts fails when the committed file is out of date.
import { writeFileSync } from 'node:fs';

import { renderTokensCss } from '../src/tokens/css.ts';

const target = new URL('../src/styles/tokens.css', import.meta.url);
writeFileSync(target, renderTokensCss());
