#!/bin/sh
# Fabrique l'image disque .dmg de Pikou Rédaction (à lancer sur un Mac : utilise hdiutil d'Apple).
#
#   sh scripts/make-dmg.sh <Pikou-Redaction-X.Y.Z-mac-universel.zip | Pikou Rédaction.app> [dossier de sortie]
#
# Contenu de l'image : l'application, un raccourci vers Applications (installation par glisser-déposer),
# la licence et le journal des modifications. Résultat : Pikou-Redaction-X.Y.Z-mac.dmg
set -eu

SRC="${1:?Indiquez le .zip ou le .app à mettre dans l’image}"
OUT_DIR="${2:-$(dirname "$SRC")}"
[ "$(uname)" = "Darwin" ] || { echo "Ce script doit être lancé sur un Mac (hdiutil)." >&2; exit 1; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/pikou-dmg.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
STAGE="$WORK/image"
mkdir -p "$STAGE"

# 1. L'application (ditto garde les liens symboliques, droits et signature)
case "$SRC" in
  *.zip) ditto -x -k "$SRC" "$WORK/unzip" ;;
  *.app) mkdir -p "$WORK/unzip" && ditto "$SRC" "$WORK/unzip/$(basename "$SRC")" ;;
  *) echo "Format non reconnu : $SRC" >&2; exit 1 ;;
esac
APP="$(find "$WORK/unzip" -maxdepth 1 -name '*.app' | head -n 1)"
[ -n "$APP" ] || { echo "Aucune application .app trouvée dans $SRC" >&2; exit 1; }
ditto "$APP" "$STAGE/$(basename "$APP")"
for f in LICENCE-Pikou-Redaction.txt CHANGELOG.md; do
  [ -f "$WORK/unzip/$f" ] && cp "$WORK/unzip/$f" "$STAGE/$f"
done

# 2. Version lue dans l'application
VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$STAGE/$(basename "$APP")/Contents/Info.plist")"
NAME="Pikou-Redaction-$VERSION-mac.dmg"

# 3. Raccourci vers Applications et icône du volume
ln -s /Applications "$STAGE/Applications"
ICNS="$STAGE/$(basename "$APP")/Contents/Resources/electron.icns"
[ -f "$ICNS" ] && cp "$ICNS" "$STAGE/.VolumeIcon.icns"

# 4. Image en lecture-écriture, icône de volume activée, puis compression
RW="$WORK/rw.dmg"
hdiutil create -quiet -volname "Pikou Rédaction $VERSION" -srcfolder "$STAGE" -fs HFS+ -format UDRW -ov "$RW"
if [ -f "$STAGE/.VolumeIcon.icns" ] && command -v SetFile >/dev/null 2>&1; then
  MNT="$(hdiutil attach -nobrowse -noautoopen "$RW" | awk -F'\t' '/\/Volumes\//{print $NF}')"
  SetFile -a C "$MNT" || true
  hdiutil detach -quiet "$MNT"
fi
mkdir -p "$OUT_DIR"
hdiutil convert -quiet "$RW" -format UDZO -imagekey zlib-level=9 -ov -o "$OUT_DIR/$NAME"

# 5. Vérification
hdiutil verify -quiet "$OUT_DIR/$NAME"
echo "Image créée : $OUT_DIR/$NAME"
shasum -a 256 "$OUT_DIR/$NAME"
