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
  ignore: [/^\/dist($|\/)/, /^\/test($|\/)/, /^\/scripts($|\/)/, /^\/build($|\/)/, /^\/docs($|\/)/, /^\/LICENSE$/, /\.md$/, /\.pdf$/],
  // Licence et journal des modifications, consultables depuis le menu Aide
  extraResource: [path.join(root, 'LICENSE'), path.join(root, 'CHANGELOG.md')],
  extendInfo: { LSApplicationCategoryType: 'public.app-category.productivity', CFBundleDevelopmentRegion: 'fr' },
  win32metadata: { CompanyName: 'pikoupanez.info', ProductName: 'Pikou Rédaction', FileDescription: 'Pikou Rédaction' }
}).then((paths) => {
  // Copie aussi à côté de l'application (dossier Windows, archive Mac)
  const fs = require('node:fs');
  for (const out of paths) {
    fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENCE-Pikou-Redaction.txt'));
    fs.copyFileSync(path.join(root, 'CHANGELOG.md'), path.join(out, 'CHANGELOG.md'));
  }
  console.log('Construit :', paths.join(', '));
}).catch((e) => { console.error(e); process.exit(1); });
