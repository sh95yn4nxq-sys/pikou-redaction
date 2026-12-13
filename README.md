# Pikou Rédaction (version 0.3.2)

Petite application de bureau pour que les autrices de **pikoupanez.info** écrivent leurs articles
sans passer par l'interface de WordPress. L'article arrive **en brouillon** sur le site ; l'équipe le relit
et le publie depuis WordPress. L'application ne peut pas publier.

## Ce que fait l'application

- **Connexion** au site avec l'identifiant WordPress et un *mot de passe d'application*.
  « Se souvenir de moi » garde le mot de passe chiffré dans le trousseau de l'ordinateur (Trousseau macOS, DPAPI sous Windows)
  et **reconnecte automatiquement** au lancement suivant. Après « Se déconnecter », pas de reconnexion automatique,
  mais le mot de passe reste enregistré (connexion en un clic). Décocher la case efface le mot de passe enregistré.
- **Rédaction** : un champ *Titre* et un champ *Contenu* avec Texte normal, Titre 2 à Titre 6, **gras**, *italique*,
  liens, listes à puces ou numérotées, annuler / rétablir. Correcteur orthographique français.
- **Collage depuis Word, Google Docs ou une page web** : la mise en forme utile est gardée (titres, gras, italique, liens, listes),
  le reste (polices, couleurs, styles cachés) est retiré.
- **Catégories** : la liste est rechargée depuis le site à chaque connexion (toutes les pages, sous-catégories indentées, recherche).
- **Images** : bouton *Image*, glisser-déposer ou coller. Chaque image est envoyée **tout de suite** dans la médiathèque WordPress
  (les très grandes photos JPEG sont ramenées à 2560 px). Une légende peut être ajoutée sous l'image.
- **Image mise en avant** : choisie depuis l'ordinateur (carte « Image mise en avant ») ou avec le bouton « ★ À la une »
  d'une image déjà dans l'article. Elle est envoyée dans la médiathèque et rattachée au brouillon.
- **Citation, séparateur, vidéo YouTube, galerie de photos** ; **texte alternatif** des images ;
  **encadré coloré** (bloc *Bannière* orange du site) et **image à côté du texte** (bloc *Colonnes*), modifiables
  aussi quand on rouvre un brouillon ;
  photos d'iPhone **HEIC** converties en JPEG avant l'envoi.
- **Envoi en brouillon** : crée l'article en brouillon, puis le met à jour aux envois suivants. Si l'article a été publié
  ou programmé entre-temps, l'application refuse de l'écraser.
- **Prêt à être relu** : la case envoie l'article au statut *En attente de relecture* (`pending`) au lieu de *Brouillon*.
- **Mes brouillons** : liste des brouillons et articles en attente de l'autrice, pour en rouvrir un. Les blocs que
  l'application ne sait pas reproduire à l'identique (colonnes, tableau, paragraphe centré…) sont gardés tels quels
  et affichés comme « modifiables seulement dans WordPress ».
- **Aperçu** et **compteur** de mots / temps de lecture.
- **Hors connexion** : l'éditeur s'ouvre sans réseau (avec « Se souvenir de moi »), les images attendent dans
  le dossier de l'application (`images-en-attente`), et l'envoi demandé part au retour du réseau.
- **Mises à jour** : menu *Rechercher les mises à jour…* et vérification discrète au démarrage (une fois par jour).
  La nouvelle version est téléchargée depuis les Releases GitHub, son empreinte SHA-256 vérifiée, puis installée.
  (La 0.3.1 regardait aussi GitLab, l'ancien dépôt, le temps de la transition ; depuis la 0.3.2, GitHub seulement.
  Les « Pre-release » GitHub ne sont jamais proposées en mise à jour automatique.)
- **Sauvegarde locale** : le texte est gardé sur l'ordinateur au fil de la frappe et retrouvé au prochain lancement.
- **Lien « Voir le brouillon dans WordPress »** pour ouvrir l'article dans l'éditeur du site.

Le contenu est envoyé au format **blocs Gutenberg** : `wp:paragraph`, `wp:heading` (niveaux 2 à 6),
`wp:list` / `wp:list-item`, `wp:image` (avec l'identifiant de la médiathèque, taille « large »), `wp:quote`,
`wp:separator`, `wp:embed` (YouTube) et `wp:gallery`. Ce balisage est vérifié avec le vrai moteur de blocs
(`@wordpress/blocks` + `@wordpress/block-library`) : voir `test/validate-gutenberg.js`.
L'article s'ouvre donc dans l'éditeur de blocs sans « bloc classique » à convertir.

## Pourquoi l'API REST et les mots de passe d'application plutôt que wp-admin

L'application ne remplit pas les pages de `wp-admin` à la place de l'autrice : elle parle à l'**API REST**
officielle de WordPress (`/wp-json/wp/v2/...`), avec un **mot de passe d'application**.

- **Solide** : l'API est stable d'une version à l'autre. Les écrans de wp-admin et de Gutenberg changent souvent ;
  une app qui « clique » dedans casserait à chaque mise à jour de WordPress, d'un thème ou d'une extension.
- **Plus sûr** : le vrai mot de passe de l'autrice n'est jamais saisi ni gardé par l'app. Le mot de passe d'application
  ne sert qu'à elle, ne permet pas de se connecter à wp-admin, et se **révoque en un clic** depuis le profil
  (ordinateur perdu, autrice qui part…).
- **Compatible avec la double authentification, les captchas et les extensions de sécurité** qui bloqueraient une connexion automatisée à wp-login.php.
- **Les droits WordPress s'appliquent** : l'app ne peut faire que ce que le rôle de l'autrice permet.
- **Disponible sans extension** : les mots de passe d'application sont intégrés à WordPress depuis la version 5.6.

### Créer un mot de passe d'application (à faire une fois par autrice)

1. Se connecter au site normalement, aller dans **Profil**.
2. En bas, rubrique **Mots de passe d'application** : taper « Pikou Rédaction », cliquer **Ajouter**.
3. Copier le mot de passe affiché (24 caractères, les espaces ne comptent pas) et le coller dans l'app.

L'administrateur peut aussi en créer un pour chaque autrice depuis *Comptes > Modifier*.

## Ce qu'il faut vérifier côté site

| Point | Pourquoi |
|---|---|
| Le site est en **HTTPS** | Obligatoire : l'app refuse de se connecter en http. |
| Les **mots de passe d'application** ne sont pas désactivés | Certaines extensions de sécurité (Wordfence, Solid Security, etc.) les coupent. |
| L'**API REST** n'est pas bloquée pour les utilisateurs connectés | Certaines extensions « désactiver l'API REST » la bloquent. |
| L'en-tête `Authorization` arrive jusqu'à PHP | Sur certains hébergements Apache/CGI, il faut ajouter dans `.htaccess` : `SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1` |
| Rôle des autrices : **Auteur** | Le rôle *Contributeur* peut écrire des brouillons mais **pas envoyer d'images**. Le rôle *Auteur* peut aussi publier ses propres articles dans wp-admin, mais l'app, elle, n'envoie que des brouillons. |

Message « Identifiant ou mot de passe d'application incorrect » alors que tout est juste : c'est presque toujours
l'en-tête `Authorization` ou une extension de sécurité.

## Installer

La notice illustrée pour les autrices est dans `Pikou-Redaction-notice.pdf`.

**Windows** : lancer `Pikou-Redaction-0.3.2-Windows-x64-installation.exe` (si SmartScreen s'affiche : *Informations complémentaires › Exécuter quand même*). Une version sans installation est aussi fournie (`…-Windows-x64-portable.zip`, lancer `pikou-redaction.exe`).

**Mac (Intel ou Apple Silicon)** :

1. Ouvrir `Pikou-Redaction-0.3.2-mac.dmg` et glisser **Pikou Rédaction** sur le raccourci *Applications*
   (ou décompresser `Pikou-Redaction-0.3.2-mac-universel.zip`).
2. Premier lancement : l'app n'est pas encore signée par un compte développeur Apple, macOS la bloque.
   Ouvrir **Réglages Système > Confidentialité et sécurité**, en bas : **Ouvrir quand même** à côté de « Pikou Rédaction ».
   (Autre possibilité dans le Terminal : `xattr -dr com.apple.quarantine "/Applications/Pikou Rédaction.app"`.)
3. Les lancements suivants se font normalement.

Pour distribuer l'app aux autrices sans cette étape, il faudra la signer et la faire « notariser » avec un compte
Apple Developer (99 €/an). Voir plus bas.

## Pour les développeurs

Prérequis : Node.js 20 ou plus.

```bash
npm install
npm start                  # lance l'app
npm test                   # tests (conversion Gutenberg, dialogue avec WordPress, mises à jour, images en attente)
npm run mock               # faux WordPress local sur http://localhost:8787
```

Avec le faux WordPress : dans l'app, ouvrir « Adresse du site » et mettre `http://localhost:8787`,
identifiant `autrice`, mot de passe `abcd efgh ijkl mnop qrst uvwx` (ou `contributrice` / `zzzz zzzz zzzz zzzz zzzz zzzz`
pour tester un compte sans droit d'envoi d'images). Aucun appel n'est fait au vrai site.

Tests de bout en bout (pilotent l'app et vérifient l'article reçu) : `node test/e2e.js chemin/photo.jpg` et
`node test/e2e-redaction.js photo.jpg image.png photo.heic` (nouveautés 0.3.0, hors connexion compris),
`node test/e2e-blocs.js photo.jpg` (encadré et image à côté du texte).
Nécessitent Playwright ; sous Linux sans écran, préfixer par `xvfb-run`.

Validation du balisage par le moteur de blocs de WordPress (dépendances à part, dans un dossier séparé) :
`npm i @wordpress/blocks @wordpress/block-library global-jsdom jsdom react react-dom` puis
`node test/validate-gutenberg.js article.html`.

### Construire

```bash
npm run build:mac-arm64      # Mac Apple Silicon
npm run build:mac-x64        # Mac Intel
npm run build:mac-universal  # Mac universel (Intel + Apple Silicon), via scripts/universal.js
npm run build:win-x64        # Windows x64 (dossier prêt à lancer)
```

Le résultat est dans `dist/`. Sous Linux, la version universelle demande `lipo` dans le PATH (`llvm-lipo` convient).

Image disque Mac (.dmg) : sur un Mac, après `build:mac-universal` et la création du zip,

```bash
sh scripts/make-dmg.sh Pikou-Redaction-<version>-mac-universel.zip <dossier de sortie>
```

produit `Pikou-Redaction-<version>-mac.dmg` (app + raccourci Applications + licence + changelog).
Garder aussi le `.zip` dans la Release : c'est le fichier qu'utilisent les mises à jour automatiques.

Installateur Windows (installation par utilisateur, sans droits administrateur, raccourcis Bureau et menu Démarrer,
désinstallation depuis les Paramètres) : avec NSIS (`makensis`),

```bash
makensis -DVERSION=0.3.2 -DSRC=<dossier dist/…-win32-x64> -DOUT=Pikou-Redaction-installation.exe \
         -DICON=build/icon.ico scripts/installer-windows.nsi
```

Signature :
- **Mac** : la version de test est signée « ad hoc » (sans identité). Pour distribuer sans l'étape « Ouvrir quand même » :
  certificat *Developer ID Application* (compte Apple Developer, 99 €/an), puis signature et notarisation (`osxSign` et `osxNotarize` de `@electron/packager`).
- **Windows** : sans certificat de signature de code, SmartScreen affiche « Windows a protégé votre ordinateur » au premier lancement.

### Publier une nouvelle version

1. Mettre à jour `version` dans `package.json` et ajouter la section correspondante dans `CHANGELOG.md`.
2. Construire Mac universel et Windows (voir plus haut), plus le .dmg sur un Mac (`scripts/make-dmg.sh`).
3. **GitHub** (sur un Mac où `gh` est connecté) : `sh scripts/publish-github.sh <version> <dossier des fichiers>` :
   crée le tag et la Release, envoie les fichiers et `SHA256SUMS.txt`. Les applications installées (0.3.1 et suivantes)
   la proposeront d'elles-mêmes. **Sans `SHA256SUMS.txt`, aucune installation automatique n'est proposée.**
   Noms de fichiers attendus par les mises à jour : `…-mac-universel.zip` et `…-Windows-x64-installation.exe`.
   Pour une version d'essai : `PIKOU_PRERELEASE=1 sh scripts/publish-github.sh …` publie en *Pre-release*, que les
   applications installées ignorent. Pour la rendre officielle ensuite :
   `gh release edit v<version> --repo stephgauthier56/pikou-redaction --prerelease=false --latest`.
4. *(Seulement pour la 0.3.1, destinée aux copies en 0.3.0 qui ne regardent que GitLab)* :
   `GITLAB_TOKEN=… npm run publish:gitlab -- <version> <dossier des fichiers>`.

Liste des dépôts interrogés : `DEFAULT_SOURCES` dans `src/updater.js`. Pour les tests, `PIKOU_UPDATE_GITHUB_API`
et/ou `PIKOU_UPDATE_GITLAB_API` remplacent les dépôts réels par un faux serveur.

### Organisation du code

```
src/main.js             fenêtre, menus en français, échanges avec l'interface, mot de passe chiffré
src/preload.js          les seules fonctions accessibles à l'interface
src/wp-client.js        dialogue avec l'API REST (connexion, catégories, médias, brouillons)
src/updater.js          mises à jour depuis les Releases GitHub (+ GitLab en 0.3.1 seulement) : vérification, téléchargement, installation
src/pending-images.js   images gardées hors connexion en attendant l'envoi
src/renderer/           interface (HTML/CSS/JS sans framework)
src/renderer/gutenberg.js  conversion du contenu en blocs Gutenberg (testée)
test/                   tests et faux WordPress
scripts/build.js        construction par plateforme
scripts/universal.js    fusion Intel + Apple Silicon
scripts/installer-windows.nsi  installateur Windows
scripts/publish-github.sh      publication d'une version sur GitHub (avec gh)
scripts/publish-gitlab.js      publication d'une version sur GitLab (ancien dépôt)
```

Choix d'Electron plutôt que Tauri : une seule base de code pour Mac Apple Silicon, Mac Intel et Windows,
le même moteur d'affichage (Chromium) partout, donc un éditeur qui se comporte pareil sur les trois,
et une construction possible sans compiler de Rust. Contrepartie : l'app pèse environ 100 Mo.

Sécurité : isolation de contexte, bac à sable, pas d'accès Node dans l'interface, politique de sécurité du contenu stricte,
liens ouverts dans le navigateur, seuls les statuts `draft` et `pending` sont possibles (imposés dans `wp-client.js`).

## Historique

Les évolutions de chaque version sont décrites dans [CHANGELOG.md](CHANGELOG.md).

## Licence

Pikou Rédaction est un logiciel libre, distribué sous la **licence publique générale GNU version 3 ou ultérieure**
(GPL-3.0-or-later). Vous pouvez le redistribuer et le modifier selon les termes de cette licence, dont le texte complet
figure dans le fichier [LICENSE](LICENSE). Il est fourni sans aucune garantie.

Copyright (C) 2026 pikoupanez.info

