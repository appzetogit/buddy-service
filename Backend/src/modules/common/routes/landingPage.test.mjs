// node src/modules/common/routes/landingPage.test.mjs
import assert from 'assert';
import { cleanContent } from './landingPage.routes.js';

const out = cleanContent({ a: ' JavaScript:alert(1)', b: [{ link: 'https://x.in', on: true }], $where: 'x', 'a.b': 1 });
assert.deepStrictEqual(out, { a: '', b: [{ link: 'https://x.in', on: true }] });
console.log('landingPage ok');
process.exit(0);
