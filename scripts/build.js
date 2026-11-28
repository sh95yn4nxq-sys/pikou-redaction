'use strict';
/*
 * Construit l'application pour une plateforme :
 *   node scripts/build.js darwin arm64   (Mac Apple Silicon)
 *   node scripts/build.js darwin x64     (Mac Intel)
 *   node scripts/build.js win32 x64      (Windows ; demande Wine si lancé hors Windows)
 * Résultat dans dist/.
 */
const path = require('node:path');
const { packager } = require('@electron/packager');

const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const root = path.join(__dirname, '..');

packager({
  dir: root,
  out: path.join(root, 'dist'),
  overwrite: true,
  platform,
  arch,
  name: 'Pikou Rédaction',
  executableName: 'pikou-redaction',
  appBundleId: 'info.pikoupanez.redaction',
  appCategoryType: 'public.app-category.productivity',
  appCopyright: 'pikoupanez.info',
  icon: path.join(root, 'build', 'icon'),
  prune: true,
  asar: true,
  ignore: [/^\/dist($|\/)/, /^\/test($|\/)/, /^\/scripts($|\/)/, /^\/build($|\/)/, /\.md$/],
  extendInfo: { LSApplicationCategoryType: 'public.app-category.productivity', CFBundleDevelopmentRegion: 'fr' },
  win32metadata: { CompanyName: 'pikoupanez.info', ProductName: 'Pikou Rédaction', FileDescription: 'Pikou Rédaction' }
}).then((paths) => {
  console.log('Construit :', paths.join(', '));
}).catch((e) => { console.error(e); process.exit(1); });
