# Journal des modifications

Toutes les évolutions notables de **Pikou Rédaction** sont notées ici.
Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/)
et les numéros de version suivent le [versionnage sémantique](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté
- Image disque **.dmg** pour Mac (application + raccourci Applications pour l'installer par glisser-déposer),
  fabriquée avec `scripts/make-dmg.sh` (hdiutil, sur Mac). Le .zip reste publié : il sert aux mises à jour automatiques.

### Corrigé
- Notes de mise à jour : les sous-listes s'affichent aussi avec des puces.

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

[Non publié]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/compare/v0.2.4...main
[0.2.4]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/compare/v0.2.3...v0.2.4
[0.2.3]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/compare/v0.2.2...v0.2.3
[0.2.2]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/compare/v0.2.1...v0.2.2
[0.2.1]: https://gitlab.com/stephgauthier56390/pikou-redaction/-/tags/v0.2.1
