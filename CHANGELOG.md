# Journal des modifications

Toutes les évolutions notables de **Pikou Rédaction** sont notées ici.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/)
et les numéros de version suivent le [versionnage sémantique](https://semver.org/lang/fr/).

## [Non publié]

## [0.3.2] – 2026-12-12

### Ajouté
- **▣ Encadré** : met une ou plusieurs lignes dans un encadré orange, comme les « Quel est ton côté Pikoù Panez ? »
  et « Contact et infos » du site (28 articles sur 40). Sur le site, c'est un bloc *Bannière* (`core/cover`) avec
  la couleur 1 de la palette du thème en fond et les liens en blanc (couleur 8). Titres, paragraphes et listes y sont
  possibles ; deux fois Entrée à la fin pour en sortir.
- **◧ Image + texte** : une photo avec du texte à côté (bloc *Colonnes* à deux colonnes, comme dans 27 articles sur 40).
  L'image peut passer à droite ou à gauche ; la retirer garde le texte.
- Ces deux blocs se rouvrent **modifiables** depuis « Mes brouillons » quand ils ont été faits dans l'application.
  Ceux faits dans WordPress avec d'autres réglages restent gardés tels quels, comme avant.

### Modifié
- Les mises à jour ne sont plus cherchées que sur **GitHub** (GitLab n'est plus interrogé).
- `scripts/publish-github.sh` : `PIKOU_PRERELEASE=1` publie en *Pre-release* (non proposée par la mise à jour automatique).

## [0.3.1] – 2026-12-12

### Modifié
- **Mises à jour depuis GitHub** : l'application cherche maintenant les nouvelles versions sur GitHub
  (https://github.com/stephgauthier56/pikou-redaction/releases). Version de transition : la 0.3.1 interroge
  **GitHub et GitLab** et garde la plus récente (GitHub en priorité à version égale ; un dépôt injoignable est ignoré).
  **À partir de la 0.3.2, seul GitHub sera interrogé** (supprimer la ligne GitLab de `DEFAULT_SOURCES`
  dans `src/updater.js`). La 0.3.1 est publiée sur les deux dépôts, car les copies en 0.3.0 ne regardent que GitLab.
- Si l'API de GitHub refuse la demande (limite de 60 demandes par heure partagée par tout un réseau),
  l'application passe par la page « dernière version » du dépôt : la mise à jour reste trouvée et vérifiée.

### Ajouté
- Script `scripts/publish-github.sh` : publie une version sur GitHub avec `gh` (fichiers, `SHA256SUMS.txt`,
  notes tirées de ce journal).

## [0.3.0] – 2026-12-08

### Ajouté
- **Mes brouillons** : liste des articles non publiés de l'autrice sur le site (brouillons et articles en attente
  de relecture), pour en rouvrir un et le continuer. Titre, contenu, catégories et image mise en avant sont relus.
  Les éléments ajoutés dans WordPress que l'application ne sait pas modifier (colonnes, tableaux, texte centré…)
  sont affichés et **gardés tels quels** : ils ne sont jamais perdus en renvoyant l'article.
- **Prêt à être relu** : une case envoie l'article « en attente de relecture » au lieu de « brouillon ».
  L'équipe le repère tout de suite dans WordPress. L'application ne publie toujours rien.
- **Texte alternatif** des images (description pour les personnes malvoyantes et les moteurs de recherche).
- **Photos d'iPhone (HEIC)** converties automatiquement en JPEG avant l'envoi.
- Nouveaux éléments : **citation**, **séparateur**, **vidéo YouTube** (adresse à coller) et **galerie de photos**.
  Le contenu produit a été vérifié avec le moteur de blocs de WordPress (aucun « bloc invalide »).
- **Aperçu** de l'article (mise en page simplifiée) et lien vers l'aperçu sur le site pour un article déjà envoyé.
- **Compteur** de mots, de caractères et temps de lecture sous l'article.
- **Travail hors connexion** : sans Internet, l'application s'ouvre quand même (si « Se souvenir de moi » est coché),
  les images sont gardées sur l'ordinateur, et l'envoi demandé part tout seul au retour de la connexion,
  même après avoir fermé puis rouvert l'application.
- Image disque **.dmg** pour Mac (application + raccourci Applications pour l'installer par glisser-déposer),
  fabriquée avec `scripts/make-dmg.sh` (hdiutil, sur Mac). Le .zip reste publié : il sert aux mises à jour automatiques.

### Modifié
- L'heure du dernier envoi est affichée (« Brouillon enregistré sur le site à … », « Envoyé pour relecture à … »).
- Touche Entrée sur une ligne vide d'une citation : on sort de la citation, comme dans WordPress.

### Corrigé
- Notes de mise à jour : les sous-listes s'affichent aussi avec des puces.
- Une coupure réseau à la connexion est signalée comme telle (et non comme « API REST introuvable »).

## [0.2.4] – 2026-11-29

### Ajouté
- **Mises à jour intégrées** : l'application interroge les versions publiées sur GitLab, propose de télécharger
  la nouvelle version, vérifie son empreinte SHA-256, l'installe puis redémarre.
  - Mac : l'application se remplace elle-même (elle doit se trouver dans le dossier Applications).
  - Windows : l'installateur se lance en mode silencieux puis rouvre l'application.
  - Version portable Windows, ou installation impossible : le fichier téléchargé est affiché pour une installation manuelle.
- Menu **Rechercher les mises à jour…** (menu Pikou Rédaction et menu Aide sur Mac, menu Aide sur Windows).
- Vérification discrète au démarrage, au plus une fois par jour, avec le choix « Ignorer cette version ».
- Script `scripts/publish-gitlab.js` : publie une version sur GitLab avec le fichier `SHA256SUMS.txt`.

## [0.2.3] – 2026-11-29

### Ajouté
- Licence GNU GPL version 3 ou ultérieure (fichier `LICENSE`).
- Ce journal des modifications.
- La licence et le journal sont livrés avec l'application (à côté de l'app et dans ses ressources)
  et consultables depuis le nouveau menu **Aide**.
- La fenêtre « À propos » indique la version, le copyright et la licence (aussi sur Windows, via le menu Aide).

## [0.2.2] – 2026-11-29

### Ajouté
- Reconnexion automatique au lancement quand « Se souvenir de moi » est coché (Mac et Windows).
- Sur Mac, la session est reprise quand la fenêtre est fermée puis rouverte.
- Le champ mot de passe indique clairement qu'un mot de passe est enregistré.
- Message d'avertissement si le trousseau de l'ordinateur refuse d'enregistrer ou de relire le mot de passe.
- Tests de bout en bout des redémarrages de l'application.

### Modifié
- Après « Se déconnecter », l'application ne se reconnecte plus toute seule, mais l'identifiant
  et le mot de passe restent enregistrés : un clic sur « Se connecter » suffit.
- Notice d'utilisation mise à jour (connexion automatique, accès au trousseau sur Mac).

### Corrigé
- L'application revenait toujours à l'écran de connexion avec un champ mot de passe vide,
  ce qui donnait l'impression que les informations de connexion n'étaient pas gardées.

## [0.2.1] – 2026-11-28

### Ajouté
- Version Mac universelle (Intel et Apple Silicon dans une seule application).
- Version Windows x64 : installateur sans droits administrateur (raccourcis Bureau et menu Démarrer,
  désinstallation depuis les Paramètres) et version portable.
- Notice d'utilisation illustrée au format PDF.
- Publication du code et des fichiers d'installation sur GitLab.

### Modifié
- Nouvelle icône de l'application et logo dans l'interface, d'après le logo de pikoupanez.info.

## 0.2.0 – 2026-11-28 (non publiée sur GitLab)

### Ajouté
- Image mise en avant : choix depuis l'ordinateur ou avec le bouton « ★ À la une » d'une image de l'article,
  envoi dans la médiathèque et rattachement au brouillon.

## 0.1.0 – 2026-11-28 (non publiée sur GitLab)

### Ajouté
- Première version pour Mac Apple Silicon.
- Connexion à WordPress par l'API REST et un mot de passe d'application, enregistré chiffré
  dans le trousseau de l'ordinateur.
- Éditeur : titre, texte normal, titres 2 à 6, gras, italique, liens, listes, annuler / rétablir,
  correcteur orthographique français.
- Collage depuis Word, Google Docs ou une page web avec nettoyage de la mise en forme.
- Catégories rechargées à chaque connexion, avec recherche et sous-catégories.
- Images envoyées dans la médiathèque dès leur ajout (glisser-déposer, collage, bouton), avec légende.
- Conversion du contenu en blocs Gutenberg (paragraphes, titres, listes, images).
- Envoi en brouillon uniquement, mise à jour du même brouillon, refus d'écraser un article publié entre-temps.
- Sauvegarde locale du texte en cours.

[Non publié]: https://github.com/stephgauthier56/pikou-redaction/compare/v0.3.2...main
[0.3.2]: https://github.com/stephgauthier56/pikou-redaction/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/stephgauthier56/pikou-redaction/compare/v0.3.0...v0.3.1
[0.3.0]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/compare/v0.2.4...v0.3.0
[0.2.4]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/compare/v0.2.3...v0.2.4
[0.2.3]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/compare/v0.2.2...v0.2.3
[0.2.2]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/compare/v0.2.1...v0.2.2
[0.2.1]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/tags/v0.2.1
