// Vérifie un article (balisage Gutenberg) avec le vrai moteur de blocs de WordPress. Voir README.
require('global-jsdom/register');
globalThis.matchMedia = globalThis.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
window.matchMedia = globalThis.matchMedia;
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
const fs = require('fs');
const { parse, serialize } = require('@wordpress/blocks');
const { registerCoreBlocks } = require('@wordpress/block-library');
registerCoreBlocks();
const markup = fs.readFileSync(process.argv[2], 'utf8');
let bad = 0;
function check(blocks, depth = 0) {
  for (const b of blocks) {
    const issues = (b.validationIssues || []).map(i => i.args ? i.args.slice(0, 3).map(String).join(' | ') : String(i)).join('\n   ');
    console.log('  '.repeat(depth) + (b.isValid ? 'OK ' : 'INVALIDE ') + b.name + (b.isValid ? '' : '\n   ' + issues));
    if (!b.isValid) bad++;
    check(b.innerBlocks, depth + 1);
  }
}
const blocks = parse(markup);
check(blocks);
const re = serialize(blocks);
console.log(re === markup.trim() ? 'Re-sérialisation identique' : 'Re-sérialisation différente');
if (re !== markup.trim()) fs.writeFileSync(process.argv[2] + '.wp', re);
process.exit(bad ? 1 : 0);
