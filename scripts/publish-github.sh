#!/bin/sh
# Publie une version de Pikou Rédaction sur GitHub (Releases), avec l'outil `gh` déjà connecté.
#
#   sh scripts/publish-github.sh <version> <dossier des fichiers>
#
# Le dossier doit contenir (le .dmg est facultatif) :
#   Pikou-Redaction-<version>-mac.dmg
#   Pikou-Redaction-<version>-mac-universel.zip            ← utilisé par les mises à jour Mac
#   Pikou-Redaction-<version>-Windows-x64-installation.exe ← utilisé par les mises à jour Windows
#   Pikou-Redaction-<version>-Windows-x64-portable.zip
#   Pikou-Redaction-notice.pdf
# SHA256SUMS.txt est recalculé ici (indispensable : sans lui, pas d'installation automatique).
# Les notes viennent de la section « ## [<version>] » de CHANGELOG.md.
# Le tag v<version> est créé sur la branche main de GitHub (qui doit déjà contenir le code de la version).
# PIKOU_PRERELEASE=1 publie en « Pre-release » : visible sur GitHub, mais l'application ne la propose pas
# en mise à jour automatique (elle ignore les pré-versions) ; il faut la télécharger à la main.
set -eu

VERSION="${1:?Indiquez la version, par exemple 0.3.1}"
DIR="${2:?Indiquez le dossier des fichiers}"
REPO="${PIKOU_GITHUB_REPO:-stephgauthier56/pikou-redaction}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
echo "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "Version invalide : $VERSION" >&2; exit 1; }
command -v gh >/dev/null || { echo "L'outil gh est absent (brew install gh, puis gh auth login)." >&2; exit 1; }

cd "$DIR"
FILES=""
for f in "Pikou-Redaction-$VERSION-mac.dmg" \
         "Pikou-Redaction-$VERSION-mac-universel.zip" \
         "Pikou-Redaction-$VERSION-Windows-x64-installation.exe" \
         "Pikou-Redaction-$VERSION-Windows-x64-portable.zip" \
         "Pikou-Redaction-notice.pdf"; do
  if [ -f "$f" ]; then FILES="$FILES $f"
  elif [ "$f" = "Pikou-Redaction-$VERSION-mac.dmg" ]; then echo "Absent (facultatif) : $f"
  else echo "Fichier manquant : $f" >&2; exit 1
  fi
done

# Empreintes (même format que sha256sum)
if command -v shasum >/dev/null; then SUM="shasum -a 256"; else SUM="sha256sum"; fi
# shellcheck disable=SC2086
$SUM $FILES > SHA256SUMS.txt
cat SHA256SUMS.txt

# Notes : section de la version dans CHANGELOG.md + rappel d'installation
NOTES="$(mktemp "${TMPDIR:-/tmp}/pikou-notes.XXXXXX")"
trap 'rm -f "$NOTES"' EXIT
awk -v v="$VERSION" '
  index($0, "## [" v "]") == 1 { on = 1; next }
  on && (/^## / || /^\[[^]]+\]: /) { exit }
  on { print }
' "$ROOT/CHANGELOG.md" > "$NOTES"
[ -s "$NOTES" ] || { echo "Section $VERSION absente de CHANGELOG.md" >&2; exit 1; }
cat >> "$NOTES" <<'EOF'

### Installation
- **Mac (Intel et Apple Silicon)** : ouvrir le .dmg et glisser l'app sur le raccourci Applications (ou décompresser le zip). Premier lancement : Réglages Système › Confidentialité et sécurité › Ouvrir quand même. Si le Mac demande l'accès au trousseau « Pikou Rédaction Safe Storage », taper le mot de passe du Mac puis « Toujours autoriser ».
- **Windows** : lancer l'installateur (si SmartScreen s'affiche : Informations complémentaires › Exécuter quand même), ou décompresser la version portable.
- Déjà installé : menu **Aide › Rechercher les mises à jour…**
- Voir la notice PDF pour la connexion avec un mot de passe d'application WordPress.
EOF

# shellcheck disable=SC2086
gh release create "v$VERSION" --repo "$REPO" --target main \
  --title "Pikou Rédaction $VERSION" --notes-file "$NOTES" ${PIKOU_PRERELEASE:+--prerelease} \
  $FILES SHA256SUMS.txt
echo "Release publiée : https://github.com/$REPO/releases/tag/v$VERSION"
