#!/bin/bash
# Build luci-theme-lofi as .ipk and .apk (architecture independent)
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(cat VERSION)
REL=1
PKG=luci-theme-lofi
DEPENDS="luci-base"
DESC="Lo-fi Blue: anime lo-fi style theme for LuCI (dark/light, custom background). Made by @dudulrealnofek."
URL="https://github.com/dudul19/luci-theme-lofi"
APK="${APK:-$(ls ../king3399-immortalwrt/immortalwrt-imagebuilder-*/staging_dir/host/bin/apk 2>/dev/null | head -1)}"
OUT=dist
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$OUT"
rm -f "$OUT/${PKG}_${VERSION}"* "$OUT/sha256sums.txt"

ROOT="$WORK/root"
cp -a root/. "$ROOT/"
find "$ROOT" -type d -exec chmod 755 {} +
find "$ROOT" -type f -exec chmod 644 {} +
chmod 755 "$ROOT/usr/libexec/lofi-theme" "$ROOT/etc/uci-defaults/30_luci-theme-lofi"
SIZE=$(du -sb "$ROOT" | cut -f1)

I="$WORK/ipk"
mkdir -p "$I/control"
cat > "$I/control/control" <<CTL
Package: $PKG
Version: $VERSION-r$REL
Depends: $(echo $DEPENDS | sed 's/ /, /g')
Source: $URL
SourceName: $PKG
License: Apache-2.0
Section: luci
Maintainer: @dudulrealnofek
Architecture: all
Installed-Size: $SIZE
Description: $DESC
CTL
cp pkg/postinst pkg/prerm pkg/postrm "$I/control/"
chmod 755 "$I/control/postinst" "$I/control/prerm" "$I/control/postrm"
echo "2.0" > "$I/debian-binary"
fakeroot -- tar --format=gnu --sort=name --mtime=@0 --numeric-owner --owner=0 --group=0 -czf "$I/control.tar.gz" -C "$I/control" .
fakeroot -- tar --format=gnu --sort=name --mtime=@0 --numeric-owner --owner=0 --group=0 -czf "$I/data.tar.gz" -C "$ROOT" .
fakeroot -- tar --format=gnu --mtime=@0 --numeric-owner --owner=0 --group=0 -czf "$OUT/${PKG}_${VERSION}-r${REL}_all.ipk" -C "$I" ./debian-binary ./data.tar.gz ./control.tar.gz
echo "   $OUT/${PKG}_${VERSION}-r${REL}_all.ipk"

if [ -n "$APK" ] && [ -x "$APK" ]; then
	unshare -r -- "$APK" mkpkg \
		--info "name:$PKG" --info "version:$VERSION-r$REL" --info "arch:noarch" \
		--info "description:$DESC" --info "license:Apache-2.0" --info "url:$URL" \
		--info "maintainer:@dudulrealnofek" --info "origin:$PKG" \
		--info "depends:$DEPENDS" \
		--script "post-install:pkg/postinst" --script "post-upgrade:pkg/postinst" \
		--script "pre-deinstall:pkg/prerm" --script "post-deinstall:pkg/postrm" \
		--files "$ROOT" --output "$OUT/${PKG}-${VERSION}-r${REL}.apk"
	echo "   $OUT/${PKG}-${VERSION}-r${REL}.apk"
else
	echo "   (skipping .apk: set APK=/path/to/apk-tools-3)"
fi

(cd "$OUT" && sha256sum ${PKG}* > sha256sums.txt)
cat "$OUT/sha256sums.txt"
