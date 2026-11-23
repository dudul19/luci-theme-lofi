# luci-theme-lofi · Lo-fi Blue

A calm, anime lo-fi style theme for LuCI (OpenWrt / ImmortalWrt web interface).
Night-lake background, soft blue glass cards, dark and light mode, and a new
Status › Dashboard page.

![Dashboard](docs/dashboard.webp)

![Login page](docs/login.webp)

## Features

- **Dashboard** (Status › Dashboard), opened right after login:
  CPU / memory / storage rings, CPU temperature, devices online, internet status,
  live WAN traffic chart, ports, system info and DHCP devices.
  Shows a Tomato Tunnel status bar when [Tomato Tunnel](https://github.com/dudul19/tomato-tunnel) is installed.
  The classic Status › Overview page is still there.
- **Dark / light / auto** color mode. The header button switches dark and light in one click.
- **Custom backgrounds** for the dashboard and the login page: upload an image or paste a link.
- **Settings page** (System › Lo-fi Blue): color mode, backgrounds, background dim,
  card blur, accent color (sky, mint, lavender, peach, sakura), animations.
- **Phone friendly**: drawer menu with icons, compact header, centered dialogs.
- Own login page, favicon and app icon.
- English UI. Architecture independent (one package for every CPU).

## Compatibility

The theme uses ucode templates, which LuCI has since OpenWrt 23.05.

| Firmware | Package manager | File | Status |
|---|---|---|---|
| OpenWrt / ImmortalWrt 25.12, snapshot | apk | `luci-theme-lofi-<version>.apk` | tested |
| OpenWrt / ImmortalWrt 23.05, 24.10 | opkg | `luci-theme-lofi_<version>_all.ipk` | should work, not tested on a device yet |
| OpenWrt 22.03 and older | - | - | not supported (Lua templates) |

Reports from 23.05 / 24.10 users are welcome in the issues.

## Install

Download the file for your firmware from the [latest release](https://github.com/dudul19/luci-theme-lofi/releases/latest),
copy it to `/tmp` on the router, then:

```sh
# apk firmware (25.12, snapshot)
apk add --allow-untrusted /tmp/luci-theme-lofi-1.1.0-r1.apk

# opkg firmware (23.05, 24.10)
opkg install /tmp/luci-theme-lofi_1.1.0-r1_all.ipk
```

The theme is selected automatically on first install. Press Ctrl+F5 in the browser after an update.

Switch back to another theme any time in System › System › Language and Style,
or from the shell:

```sh
uci set luci.main.mediaurlbase=/luci-static/bootstrap && uci commit luci
```

## Notes

- Uploaded images are stored in `/www/luci-static/lofi/custom/` (JPG, PNG, WebP or GIF, max 4 MB)
  and are applied right away, no Save & Apply needed.
- After login LuCI opens Status › Dashboard. This stays so even when another theme is selected;
  remove the package to get the old start page back.
- `footer.ut` keeps `<div id="tempcpu"></div>` and `<div id="cpuusage"></div>` for firmware scripts
  that fill them. The theme hides these boxes; the dashboard shows the same data.

## Build

```sh
./scripts/build.sh    # writes dist/*.ipk and dist/*.apk
```

Needs `fakeroot`. The `.apk` needs apk-tools 3 (for example from the ImmortalWrt image builder,
set its path in `APK=`).

## Credits and licenses

- Theme by [@dudulrealnofek](https://t.me/dudulrealnofek), Apache License 2.0 (see [LICENSE](LICENSE)).
- Based on luci-theme-bootstrap from [LuCI](https://github.com/openwrt/luci) (Apache License 2.0).
- Font: [Nunito](https://fonts.google.com/specimen/Nunito) (SIL Open Font License 1.1).
- Default images from Wikimedia Commons, public domain:
  "Scenic Valley in the Afternoon (SD1.5)" by VulcanSphere, and "Alone AI-generated image".
