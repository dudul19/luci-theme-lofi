'use strict';
'require view';
'require rpc';
'require fs';
'require poll';
'require network';

/*
 * Lo-fi Blue theme - Status › Dashboard
 * Copyright 2026 @dudulrealnofek - Apache License 2.0
 */

const callBoard = rpc.declare({ object: 'system', method: 'board' });
const callInfo = rpc.declare({ object: 'system', method: 'info' });
const callCPU = rpc.declare({ object: 'luci', method: 'getCPUUsage' });
const callOnline = rpc.declare({ object: 'luci', method: 'getOnlineUsers' });
const callDevices = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
const callLeases = rpc.declare({ object: 'luci-rpc', method: 'getDHCPLeases', expect: { '': {} } });

const SVGNS = 'http://www.w3.org/2000/svg';
const HIST = 60;
const C = 2 * Math.PI * 38;

const ICONS = {
	eth: 'M4 8h16v9H4zM8 17v3M16 17v3M8 11h1M11 11h2M15 11h1',
	modem: 'M5 20v-3M10 20v-7M15 20V9M20 20V4',
	wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
	pc: 'M3 4h18v12H3zM8 20h8M12 16v4',
	phone: 'M7 2h10v20H7zM11 18h2',
	pulse: 'M3 12h4l3-8 4 16 3-8h4',
	power: 'M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0'
};

function svg(tag, attrs, children) {
	const el = document.createElementNS(SVGNS, tag);
	for (const k in attrs || {})
		el.setAttribute(k, attrs[k]);
	(children || []).forEach((c) => el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
	return el;
}

function icon(d, size) {
	return svg('svg', { width: size || 20, height: size || 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
		'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, [ svg('path', { d: d }) ]);
}

function setText(el, t) {
	t = (t == null || t === '') ? '-' : String(t);
	if (el.textContent !== t)
		el.textContent = t;
}

function bytes(n) {
	if (!(n > 0)) return '0 B';
	const u = [ 'B', 'KB', 'MB', 'GB', 'TB' ];
	let i = 0;
	while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
	return (n >= 100 || i === 0 ? n.toFixed(0) : n.toFixed(1)) + ' ' + u[i];
}

function rate(bps) {
	if (!(bps > 0)) return '0 bps';
	const u = [ 'bps', 'kbps', 'Mbps', 'Gbps' ];
	let i = 0;
	while (bps >= 1000 && i < u.length - 1) { bps /= 1000; i++; }
	return (bps >= 100 || i === 0 ? bps.toFixed(0) : bps.toFixed(1)) + ' ' + u[i];
}

function dur(s) {
	s = Math.max(0, Math.floor(+s || 0));
	const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
	return d ? '%dd %dh %dm'.format(d, h, m) : (h ? '%dh %dm'.format(h, m) : '%dm %ds'.format(m, s % 60));
}

return view.extend({
	hist: [],
	last: null,

	load() {
		return Promise.all([
			L.resolveDefault(callBoard(), {}),
			network.getWANNetworks().catch(() => [])
		]);
	},

	ring(key, label, color) {
		const arc = svg('circle', { cx: 48, cy: 48, r: 38, fill: 'none', stroke: color, 'stroke-width': 9,
			'stroke-linecap': 'round', 'stroke-dasharray': '0 ' + C.toFixed(1), transform: 'rotate(-90 48 48)', 'class': 'lfd-arc' });
		const pct = svg('text', { x: 48, y: 54, 'text-anchor': 'middle', 'class': 'lfd-ringtxt' }, [ '-' ]);
		const main = E('strong', { 'class': 'lfd-big' }, [ '-' ]);
		const sub = E('span', { 'class': 'lfd-muted' }, [ '-' ]);
		this.el[key] = { arc: arc, pct: pct, main: main, sub: sub };

		return E('div', { 'class': 'lfd-card lfd-ring' }, [
			svg('svg', { width: 96, height: 96, viewBox: '0 0 96 96', role: 'img', 'aria-label': label }, [
				svg('circle', { cx: 48, cy: 48, r: 38, fill: 'none', 'class': 'lfd-track', 'stroke-width': 9 }), arc, pct
			]),
			E('div', { 'class': 'lfd-ringinfo' }, [ E('span', { 'class': 'lfd-kicker' }, [ label ]), main, sub ])
		]);
	},

	setRing(key, p, main, sub) {
		const r = this.el[key];
		p = Math.max(0, Math.min(100, Math.round(p || 0)));
		r.arc.setAttribute('stroke-dasharray', (C * p / 100).toFixed(1) + ' ' + C.toFixed(1));
		setText(r.pct, p + '%');
		setText(r.main, main);
		setText(r.sub, sub);
	},

	rows(key, labels) {
		this.el[key] = {};
		return E('div', { 'class': 'lfd-rows' }, labels.map((l) => {
			const v = E('span', { 'class': 'lfd-v' + (l[2] ? ' lfd-mono' : '') }, [ '-' ]);
			this.el[key][l[0]] = v;
			return E('div', { 'class': 'lfd-row' }, [ E('span', { 'class': 'lfd-muted' }, [ l[1] ]), v ]);
		}));
	},

	render(data) {
		const board = data[0] || {};
		const self = this;
		this.el = {};
		this.wan = (data[1] || [])[0] || null;

		const head = E('div', { 'class': 'lfd-head' }, [
			E('div', {}, [
				E('h2', {}, [ _('Dashboard') ]),
				this.el.headSub = E('div', { 'class': 'cbi-map-descr lfd-sub' }, [ this.headBase = '%s · %s'.format(board.hostname || '?', board.model || '') ])
			]),
			E('div', { 'class': 'lfd-actions' }, [
				E('a', { 'class': 'btn cbi-button cbi-button-neutral lfd-btn', 'href': L.url('admin/status/overview') }, [ icon(ICONS.pulse, 16), _('Classic overview') ]),
				E('a', { 'class': 'btn cbi-button cbi-button-negative lfd-btn', 'href': L.url('admin/system/reboot') }, [ icon(ICONS.power, 16), _('Reboot') ])
			])
		]);

		this.el.online = E('strong', { 'class': 'lfd-huge' }, [ '-' ]);
		this.el.onlineSub = E('span', { 'class': 'lfd-muted' }, [ '-' ]);
		this.el.conn = E('span', { 'class': 'lfd-muted' }, [ '-' ]);

		const top = E('div', { 'class': 'lfd-grid lfd-g4' }, [
			this.ring('cpu', _('CPU'), 'var(--lf-accent)'),
			this.ring('mem', _('Memory'), 'var(--lfd-mem)'),
			this.ring('disk', _('Storage'), 'var(--lfd-disk)'),
			E('div', { 'class': 'lfd-card lfd-online' }, [
				E('span', { 'class': 'lfd-kicker' }, [ _('Devices online') ]),
				E('div', { 'class': 'lfd-onlinerow' }, [ this.el.online, this.el.onlineSub ]),
				this.el.conn
			])
		]);

		this.el.netBadge = E('span', { 'class': 'lfd-badge' }, [ '-' ]);
		const internet = E('div', { 'class': 'lfd-card' }, [
			E('div', { 'class': 'lfd-cardhead' }, [ E('h3', {}, [ _('Internet') ]), this.el.netBadge ]),
			this.rows('net', [ [ 'wan', _('WAN') ], [ 'ip', _('IPv4'), true ], [ 'gw', _('Gateway'), true ], [ 'dns', _('DNS'), true ], [ 'up', _('Connected') ] ])
		]);

		this.el.down = E('strong', { 'class': 'lfd-mono lfd-down' }, [ '-' ]);
		this.el.upr = E('strong', { 'class': 'lfd-mono lfd-up' }, [ '-' ]);
		this.el.trafTitle = E('h3', {}, [ _('Traffic') ]);
		this.el.trafFoot = E('span', {}, [ '-' ]);
		this.el.areaD = svg('path', { 'class': 'lfd-areaD', d: '' });
		this.el.lineD = svg('path', { 'class': 'lfd-lineD', d: '' });
		this.el.lineU = svg('path', { 'class': 'lfd-lineU', d: '' });
		this.el.scale = [ 0, 1, 2 ].map((i) => svg('text', { x: 4, y: 15 + i * 60, 'class': 'lfd-axis' }, [ '' ]));
		const chart = svg('svg', { viewBox: '0 0 740 210', preserveAspectRatio: 'none', 'class': 'lfd-chart', role: 'img', 'aria-label': _('Traffic') }, [
			svg('line', { x1: 0, y1: 20, x2: 740, y2: 20, 'class': 'lfd-grid1' }),
			svg('line', { x1: 0, y1: 80, x2: 740, y2: 80, 'class': 'lfd-grid1' }),
			svg('line', { x1: 0, y1: 140, x2: 740, y2: 140, 'class': 'lfd-grid1' }),
			svg('line', { x1: 0, y1: 200, x2: 740, y2: 200, 'class': 'lfd-grid2' }),
			this.el.areaD, this.el.lineD, this.el.lineU
		].concat(this.el.scale));

		const traffic = E('div', { 'class': 'lfd-card lfd-span2' }, [
			E('div', { 'class': 'lfd-cardhead' }, [
				this.el.trafTitle,
				E('div', { 'class': 'lfd-legend' }, [
					E('span', {}, [ E('i', { 'class': 'lfd-key lfd-keyD' }), _('Download') + ' ', this.el.down ]),
					E('span', {}, [ E('i', { 'class': 'lfd-key lfd-keyU' }), _('Upload') + ' ', this.el.upr ])
				])
			]),
			chart,
			E('div', { 'class': 'lfd-chartfoot lfd-muted' }, [ E('span', {}, [ _('3 min ago') ]), this.el.trafFoot, E('span', {}, [ _('now') ]) ])
		]);

		this.el.ports = E('div', { 'class': 'lfd-ports' });
		this.el.devices = E('div', { 'class': 'lfd-devs' });

		const bottom = E('div', { 'class': 'lfd-grid lfd-g3' }, [
			E('div', { 'class': 'lfd-card' }, [ E('h3', {}, [ _('Ports') ]), this.el.ports ]),
			E('div', { 'class': 'lfd-card' }, [ E('h3', {}, [ _('System') ]),
				this.rows('sys', [ [ 'model', _('Model') ], [ 'fw', _('Firmware') ], [ 'kernel', _('Kernel') ], [ 'arch', _('Platform') ], [ 'time', _('Local time') ], [ 'uptime', _('Uptime') ] ]) ]),
			E('div', { 'class': 'lfd-card' }, [
				E('div', { 'class': 'lfd-cardhead' }, [ E('h3', {}, [ _('Devices') ]), E('a', { 'href': L.url('admin/status/overview') + '#dhcp', 'class': 'lfd-link' }, [ _('All leases') ]) ]),
				this.el.devices
			])
		]);

		setText(this.el.sys.model, board.model);
		setText(this.el.sys.fw, board.release ? board.release.description : '');
		setText(this.el.sys.kernel, board.kernel);
		setText(this.el.sys.arch, board.release ? board.release.target : '');

		this.el.tunnel = E('div', { 'class': 'lfd-card lfd-tunnel', 'style': 'display:none' });

		const root = E('div', { 'class': 'lfd' }, [ head, top, E('div', { 'class': 'lfd-grid lfd-g3' }, [ internet, traffic ]), bottom, this.el.tunnel ]);

		poll.add(() => self.refresh(), 3);
		self.refresh();

		return root;
	},

	refresh() {
		return Promise.all([
			L.resolveDefault(callInfo(), {}),
			L.resolveDefault(callCPU(), {}),
			L.resolveDefault(callOnline(), {}),
			L.resolveDefault(callDevices(), {}),
			L.resolveDefault(callLeases(), {}),
			L.resolveDefault(fs.read('/sys/class/thermal/thermal_zone0/temp'), ''),
			L.resolveDefault(fs.read('/proc/sys/net/netfilter/nf_conntrack_count'), ''),
			L.resolveDefault(fs.read('/var/run/tomato-tunnel/status.json'), ''),
			network.getWANNetworks().catch(() => [])
		]).then((r) => {
			const info = r[0] || {}, devs = r[3] || {}, leases = (r[4] || {}).dhcp_leases || [];
			const wan = (r[8] || [])[0] || this.wan;
			this.wan = wan;

			/* CPU */
			const cpu = parseFloat(String((r[1] || {}).cpuusage || '0'));
			const temp = parseInt(r[5], 10);
			const load = (info.load || []).map((l) => (l / 65536).toFixed(2)).join(' · ');
			this.setRing('cpu', cpu, temp > 0 ? (temp / 1000).toFixed(0) + ' °C' : '-', load ? _('Load') + ' ' + load : '');

			/* memory */
			const m = info.memory || {};
			const avail = m.available || ((m.free || 0) + (m.buffered || 0) + (m.cached || 0));
			const used = (m.total || 0) - avail;
			this.setRing('mem', m.total ? used / m.total * 100 : 0, _('%s of %s').format(bytes(used), bytes(m.total)), _('%s available').format(bytes(avail)));

			/* storage */
			const d = info.root || {};
			this.setRing('disk', d.total ? d.used / d.total * 100 : 0, _('%s of %s').format(bytes(d.used * 1024), bytes(d.total * 1024)), _('Root · %s free').format(bytes((d.avail || 0) * 1024)));

			/* devices online */
			const online = (r[2] || {}).onlineusers;
			setText(this.el.online, online != null ? online : leases.length);
			setText(this.el.onlineSub, _('%d DHCP leases').format(leases.length));
			const ct = parseInt(r[6], 10);
			setText(this.el.conn, ct >= 0 ? _('%d active connections').format(ct) : '');

			/* system */
			if (info.localtime) {
				/* system.info localtime is already the router's wall clock: read it as UTC */
				const t = new Date(info.localtime * 1000);
				setText(this.el.sys.time, '%04d-%02d-%02d %02d:%02d:%02d'.format(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds()));
			}
			setText(this.el.sys.uptime, dur(info.uptime));
			setText(this.el.headSub, this.headBase + ' · ' + _('up %s').format(dur(info.uptime)));

			/* internet */
			let wdev = null;
			if (wan) {
				const ok = wan.isUp();
				this.el.netBadge.className = 'lfd-badge ' + (ok ? 'ok' : 'bad');
				this.el.netBadge.innerHTML = '';
				this.el.netBadge.appendChild(E('i'));
				this.el.netBadge.appendChild(document.createTextNode(ok ? _('Online') : _('Offline')));
				wdev = wan.getL3Device ? wan.getL3Device() : null;
				const wname = wdev ? wdev.getName() : (wan.getIfname ? wan.getIfname() : '');
				setText(this.el.net.wan, '%s · %s'.format(wname || wan.getName(), wan.getI18n ? wan.getI18n() : wan.getProtocol()));
				setText(this.el.net.ip, wan.getIPAddr ? wan.getIPAddr() : '');
				setText(this.el.net.gw, wan.getGatewayAddr ? wan.getGatewayAddr() : '');
				setText(this.el.net.dns, (wan.getDNSAddrs ? wan.getDNSAddrs() : []).join(', '));
				setText(this.el.net.up, ok ? dur(wan.getUptime()) : '');
				wdev = wname;
			} else {
				this.el.netBadge.className = 'lfd-badge bad';
				setText(this.el.netBadge, _('No WAN'));
			}

			/* traffic */
			const st = wdev && devs[wdev] ? devs[wdev].stats : null;
			const now = Date.now();
			if (st) {
				if (this.last && this.last.dev === wdev && now > this.last.t) {
					const dt = (now - this.last.t) / 1000;
					this.hist.push([ Math.max(0, (st.rx_bytes - this.last.rx) * 8 / dt), Math.max(0, (st.tx_bytes - this.last.tx) * 8 / dt) ]);
					if (this.hist.length > HIST) this.hist.shift();
				}
				this.last = { dev: wdev, t: now, rx: st.rx_bytes, tx: st.tx_bytes };
				setText(this.el.trafTitle, _('Traffic') + ' · ' + wdev);
				setText(this.el.trafFoot, _('Since boot: %s down · %s up').format(bytes(st.rx_bytes), bytes(st.tx_bytes)));
			}
			this.drawChart();

			/* ports */
			this.drawPorts(devs, wdev);

			/* DHCP devices */
			this.drawDevices(leases);

			/* Tomato Tunnel (only when installed) */
			this.drawTunnel(r[7]);
		});
	},

	drawChart() {
		const h = this.hist;
		const last = h[h.length - 1] || [ 0, 0 ];
		setText(this.el.down, rate(last[0]));
		setText(this.el.upr, rate(last[1]));

		let max = 0;
		h.forEach((p) => { max = Math.max(max, p[0], p[1]); });
		const steps = [ 1e5, 2.5e5, 5e5, 1e6, 2e6, 5e6, 1e7, 2e7, 5e7, 1e8, 2e8, 5e8, 1e9, 2e9 ];
		const top = steps.find((s) => s >= max * 1.1) || max * 1.2 || 1e5;
		[ 1, 2 / 3, 1 / 3 ].forEach((f, i) => setText(this.el.scale[i], rate(top * f)));

		if (h.length < 2) {
			[ this.el.areaD, this.el.lineD, this.el.lineU ].forEach((p) => p.setAttribute('d', ''));
			return;
		}

		const x = (i) => (740 * (i + HIST - h.length) / (HIST - 1)).toFixed(1);
		const y = (v) => (200 - 180 * Math.min(v, top) / top).toFixed(1);
		const line = (k) => h.map((p, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(p[k])).join(' ');
		const ld = line(0);
		this.el.lineD.setAttribute('d', ld);
		this.el.areaD.setAttribute('d', ld + ' L740 200 L' + x(0) + ' 200 Z');
		this.el.lineU.setAttribute('d', line(1));
	},

	drawPorts(devs, wdev) {
		const lanPorts = (devs['br-lan'] || {}).ports || [];
		const list = Object.keys(devs).filter((n) => /^(eth|lan|wan|wwan|usb|wlan|phy|ra|rax|wl)\d*/.test(n) && !/\./.test(n)).sort();
		const box = this.el.ports;
		box.innerHTML = '';

		list.forEach((n) => {
			const d = devs[n], link = d.link || {};
			const wifi = d.wireless || /^(wlan|phy|ra|wl)/.test(n);
			const modem = /^wwan|^usb/.test(n);
			const up = !!(d.up && link.carrier);
			const speed = link.speed > 0 ? (link.speed >= 1000 ? (link.speed / 1000) + ' Gbps' : link.speed + ' Mbps') : null;
			const role = n === wdev ? _('WAN') : (lanPorts.indexOf(n) > -1 ? _('LAN') : (wifi ? _('Wi-Fi') : (modem ? _('Modem') : '')));

			box.appendChild(E('div', { 'class': 'lfd-port' + (up ? ' up' : '') }, [
				icon(wifi ? ICONS.wifi : (modem ? ICONS.modem : ICONS.eth), 28),
				E('strong', {}, [ n ]),
				E('span', { 'class': 'lfd-pstate' }, [ up ? (speed || _('Up')) : (wifi ? _('Off') : _('Down')) ]),
				E('span', { 'class': 'lfd-muted' }, [ role || ' ' ])
			]));
		});

		if (!list.length)
			box.appendChild(E('em', { 'class': 'lfd-muted' }, [ _('No ports found') ]));
	},

	drawDevices(leases) {
		const box = this.el.devices;
		box.innerHTML = '';
		leases.slice(0, 6).forEach((l) => {
			const name = l.hostname || l.macaddr || '?';
			const mobile = /phone|android|iphone|note|galaxy|redmi|oppo|vivo|infinix|realme|poco|pixel|ipad/i.test(name);
			box.appendChild(E('div', { 'class': 'lfd-dev' }, [
				icon(mobile ? ICONS.phone : ICONS.pc, 20),
				E('div', { 'class': 'lfd-devinfo' }, [ E('strong', {}, [ name ]), E('span', { 'class': 'lfd-muted lfd-mono' }, [ l.ipaddr || '' ]) ]),
				E('span', { 'class': 'lfd-muted' }, [ l.expires > 0 ? dur(l.expires) : '' ])
			]));
		});
		if (!leases.length)
			box.appendChild(E('em', { 'class': 'lfd-muted' }, [ _('No active leases') ]));
		else if (leases.length > 6)
			box.appendChild(E('span', { 'class': 'lfd-muted' }, [ _('+ %d more').format(leases.length - 6) ]));
	},

	drawTunnel(raw) {
		const box = this.el.tunnel;
		let s = null;
		try { s = raw ? JSON.parse(raw) : null; } catch (e) { s = null; }
		if (!s || !s.state) { box.style.display = 'none'; return; }

		const on = s.state === 'connected';
		const since = s.since > 0 ? dur(Date.now() / 1000 - s.since) : '';
		box.style.display = '';
		box.innerHTML = '';
		box.appendChild(E('span', { 'class': 'lfd-tname' }, [ E('i', { 'class': on ? 'ok' : 'bad' }), 'Tomato Tunnel' ]));
		box.appendChild(E('span', { 'class': 'lfd-tinfo' }, [
			on ? [ _('Connected'), s.profile_name, s.mode, since ? _('up %s').format(since) : '' ].filter(Boolean).join(' · ') : (s.state.charAt(0).toUpperCase() + s.state.slice(1))
		]));
		if (s.public_ip)
			box.appendChild(E('span', { 'class': 'lfd-muted lfd-tip' }, [ [ _('Public IP') + ' ' + s.public_ip, s.isp ].filter(Boolean).join(' · ') ]));
		box.appendChild(E('a', { 'class': 'btn cbi-button lfd-btn', 'href': L.url('admin/services/tomato-tunnel') }, [ _('Open') ]));
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
