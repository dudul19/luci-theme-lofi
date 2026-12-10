'use strict';
'require view';
'require rpc';
'require fs';
'require poll';
'require ui';

/*
 * Lo-fi Blue theme - Status › Dashboard (glass cards on the theme background)
 * Copyright 2026 @dudulrealnofek - Apache License 2.0
 *
 * Every 3 s: system info, CPU, interfaces, live WAN traffic.
 * Every 15 s: installed proxy / VPN apps (OpenClash, PassWall, HomeProxy, Tomato Tunnel, Tailscale…).
 * The traffic chart reads luci-bwc's history on the router (luci.getRealtimeStats), so a reload keeps it.
 * Every 60 s: vnStat totals for today, DHCP leases.
 */

const callBoard = rpc.declare({ object: 'system', method: 'board' });
const callInfo = rpc.declare({ object: 'system', method: 'info' });
const callCPU = rpc.declare({ object: 'luci', method: 'getCPUUsage' });
const callOnline = rpc.declare({ object: 'luci', method: 'getOnlineUsers' });
const callDevices = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
const callLeases = rpc.declare({ object: 'luci-rpc', method: 'getDHCPLeases', expect: { '': {} } });
const callIfaces = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
const callRealtime = rpc.declare({ object: 'luci', method: 'getRealtimeStats', params: [ 'mode', 'device' ], expect: { 'result': [] } });

const CSS = 'view/lofi/dashboard.css';
const VER = '1.2.0-r1';
const HIST = 60;
const DAYS = [ 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat' ];
const MONS = [ 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' ];
const SVGNS = 'http://www.w3.org/2000/svg';

/* proxy / VPN apps the card knows: init script name -> [ label, LuCI page ] */
const APPS = {
	'tomato-tunnel': [ 'Tomato Tunnel', 'admin/services/tomato-tunnel' ],
	'openclash': [ 'OpenClash', 'admin/services/openclash' ],
	'passwall': [ 'PassWall', 'admin/services/passwall' ],
	'passwall2': [ 'PassWall 2', 'admin/services/passwall2' ],
	'shadowsocksr': [ 'SSR Plus+', 'admin/services/shadowsocksr' ],
	'bypass': [ 'Bypass', 'admin/services/bypass' ],
	'vssr': [ 'Hello World', 'admin/services/vssr' ],
	'homeproxy': [ 'HomeProxy', 'admin/services/homeproxy' ],
	'nikki': [ 'Nikki', 'admin/services/nikki' ],
	'mihomo': [ 'Mihomo', 'admin/services/mihomo' ],
	'momo': [ 'Momo', 'admin/services/momo' ],
	'daed': [ 'daed', 'admin/services/daed' ],
	'dae': [ 'dae', 'admin/services/dae' ],
	'v2raya': [ 'v2rayA', 'admin/services/v2raya' ],
	'sing-box': [ 'sing-box', 'admin/services/sing-box' ],
	'xray': [ 'Xray', 'admin/services/xray' ],
	'v2ray': [ 'V2Ray', 'admin/services/v2ray' ],
	'tailscale': [ 'Tailscale', 'admin/services/tailscale' ],
	'zerotier': [ 'ZeroTier', 'admin/vpn/zerotier' ],
	'openvpn': [ 'OpenVPN', 'admin/vpn/openvpn' ],
	'softethervpn': [ 'SoftEther VPN', 'admin/vpn/softethervpn' ],
	'nps': [ 'NPS', 'admin/services/nps' ],
	'frpc': [ 'frp client', 'admin/services/frpc' ],
	'cloudflared': [ 'Cloudflared', 'admin/vpn/cloudflared' ]
};

function svg(tag, attrs, kids) {
	const n = document.createElementNS(SVGNS, tag);
	Object.keys(attrs || {}).forEach((k) => n.setAttribute(k, attrs[k]));
	(kids || []).forEach((c) => n.appendChild(c));
	return n;
}

function pad(n) { return (n < 10 ? '0' : '') + n; }
function num(n) { return Number(n || 0).toLocaleString('en-US'); }
function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }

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
	return d ? '%dd %dh'.format(d, h) : (h ? '%dh %dm'.format(h, m) : '%dm %ds'.format(m, s % 60));
}

function clear(el) {
	while (el.firstChild)
		el.removeChild(el.firstChild);
	return el;
}

function setText(el, t) {
	t = (t == null || t === '') ? '-' : String(t);
	if (el.textContent !== t)
		el.textContent = t;
}

/* monotone cubic curve (Fritsch-Carlson): smooth, never overshoots the data */
function smooth(xs, ys) {
	const n = xs.length;
	if (n < 2) return n ? 'M' + xs[0].toFixed(1) + ' ' + ys[0].toFixed(1) : 'M0 0';
	const d = [], m = [];
	for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
	m.push(d[0]);
	for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : 3 * (d[i - 1] + d[i]) / ((2 * d[i] + d[i - 1]) / d[i - 1] + (d[i] + 2 * d[i - 1]) / d[i]));
	m.push(d[n - 2]);
	let p = 'M' + xs[0].toFixed(1) + ' ' + ys[0].toFixed(1);
	for (let i = 0; i < n - 1; i++) {
		const h = (xs[i + 1] - xs[i]) / 3;
		p += ' C' + (xs[i] + h).toFixed(1) + ' ' + (ys[i] + m[i] * h).toFixed(1) + ' ' + (xs[i + 1] - h).toFixed(1) + ' ' + (ys[i + 1] - m[i + 1] * h).toFixed(1) + ' ' + xs[i + 1].toFixed(1) + ' ' + ys[i + 1].toFixed(1);
	}
	return p;
}

function pill(cls, text) { return E('span', { 'class': 'lfa-pill ' + cls }, [ text ]); }

return view.extend({
	tick: 0,
	prev: {},
	rates: {},
	hist: null,
	histDev: null,
	leases: [],
	today: null,
	data: {},

	load() {
		if (!document.querySelector('link[data-lofi-dashboard]'))
			document.head.appendChild(E('link', { 'rel': 'stylesheet', 'href': L.resource(CSS) + '?v=' + VER, 'data-lofi-dashboard': '' }));
		return L.resolveDefault(callBoard(), {});
	},

	render(board) {
		this.board = board || {};
		const el = this.el = {};

		el.hello = E('div', { 'class': 'lfa-hello' }, [ '' ]);
		el.title = E('h1', {}, [ _('Loading…') ]);
		el.desc = E('p', { 'class': 'lfa-desc' }, [ '' ]);
		el.rings = E('div', { 'class': 'lfa-rings' });
		el.dl = E('span', { 'class': 'lfa-dl' }, [ '↓ -' ]);
		el.ul = E('span', { 'class': 'lfa-ul' }, [ '↑ -' ]);
		el.trTitle = E('h2', {}, [ _('Live traffic') ]);
		el.chart = E('div', { 'class': 'lfa-chart' });
		el.trFoot = E('span', {}, [ '' ]);
		el.side = E('div', { 'class': 'lfa-side' });
		el.devTitle = E('h2', {}, [ _('Devices') ]);
		el.devs = E('div', { 'class': 'lfa-list' });
		el.ifaces = E('div', { 'class': 'lfa-list' });
		el.sys = E('dl', { 'class': 'lfa-kv' });

		const root = E('div', { 'class': 'lfa' }, [
			E('section', { 'class': 'lfa-head' }, [
				E('div', { 'style': 'min-width:0' }, [ el.hello, el.title, el.desc ]),
				E('div', { 'class': 'lfa-acts' }, [
					E('button', { 'class': 'lfa-btn', 'click': ui.createHandlerFn(this, 'restartWan') }, [ _('Restart WAN') ]),
					E('a', { 'class': 'lfa-btn primary', 'href': L.url('admin/status/overview') }, [ _('Classic overview') ])
				])
			]),
			el.rings,
			E('div', { 'class': 'lfa-mid' }, [
				E('section', { 'class': 'lfa-card lfa-traffic' }, [
					E('div', { 'class': 'lfa-ch' }, [ el.trTitle, E('div', { 'class': 'lfa-rates' }, [ el.dl, el.ul ]) ]),
					el.chart,
					E('div', { 'class': 'lfa-axis' }, [ E('span', {}, [ _('3 min ago') ]), el.trFoot, E('span', {}, [ _('now') ]) ])
				]),
				el.side
			]),
			E('div', { 'class': 'lfa-bottom' }, [
				E('section', { 'class': 'lfa-card' }, [
					E('div', { 'class': 'lfa-ch' }, [ el.devTitle, E('a', { 'href': L.url('admin/status/overview') + '#dhcp' }, [ _('All') + ' →' ]) ]),
					el.devs
				]),
				E('section', { 'class': 'lfa-card' }, [
					E('div', { 'class': 'lfa-ch' }, [ E('h2', {}, [ _('Interfaces') ]), E('a', { 'href': L.url('admin/network/network') }, [ _('Manage') + ' →' ]) ]),
					el.ifaces
				]),
				E('section', { 'class': 'lfa-card' }, [
					E('div', { 'class': 'lfa-ch' }, [ E('h2', {}, [ _('System') ]), E('span', { 'class': 'lfa-muted' }, [ this.board.model || '' ]) ]),
					el.sys
				])
			])
		]);

		poll.add(() => this.refresh(false), 3);
		this.refresh(true);
		return root;
	},

	refresh(full) {
		this.tick++;
		const slow = full || this.tick % 20 === 1;
		const apps = full || this.tick % 5 === 1;

		return Promise.all([
			L.resolveDefault(callInfo(), {}),
			L.resolveDefault(callCPU(), {}),
			L.resolveDefault(callOnline(), {}),
			L.resolveDefault(callDevices(), {}),
			L.resolveDefault(callIfaces(), []),
			L.resolveDefault(fs.read('/sys/class/thermal/thermal_zone0/temp'), ''),
			L.resolveDefault(fs.read('/proc/sys/net/netfilter/nf_conntrack_count'), ''),
			L.resolveDefault(fs.read('/proc/sys/net/netfilter/nf_conntrack_max'), ''),
			L.resolveDefault(fs.read('/var/run/tomato-tunnel/status.json'), ''),
			slow ? L.resolveDefault(callLeases(), null) : Promise.resolve(null),
			slow ? L.resolveDefault(fs.exec_direct('/usr/bin/vnstat', [ '--json', 'h', '26' ], 'json'), null) : Promise.resolve(undefined),
			apps ? L.resolveDefault(fs.exec_direct('/usr/libexec/lofi-theme', [ 'proxy' ], 'json'), null) : Promise.resolve(undefined)
		]).then((r) => {
			const d = this.data;
			d.info = r[0] || {};
			d.cpu = parseFloat(String((r[1] || {}).cpuusage || '0')) || 0;
			d.online = (r[2] || {}).onlineusers;
			d.devs = r[3] || {};
			d.ifaces = Array.isArray(r[4]) ? r[4] : [];
			d.temp = parseInt(r[5], 10);
			d.ct = parseInt(r[6], 10);
			d.ctMax = parseInt(r[7], 10);
			try { d.tt = r[8] ? JSON.parse(r[8]) : null; } catch (e) { d.tt = null; }
			if (r[9]) this.leases = r[9].dhcp_leases || [];
			if (r[10] !== undefined) this.today = this.parseToday(r[10], d.info.localtime);
			if (r[11] !== undefined) this.apps = Array.isArray(r[11]) ? r[11].filter((a) => a && APPS[a.id]) : (this.apps || []);

			const now = Date.now();
			this.rates = {};
			Object.keys(d.devs).forEach((n) => {
				const st = d.devs[n].stats;
				if (!st) return;
				const p = this.prev[n];
				if (p && now > p.t)
					this.rates[n] = { rx: Math.max(0, (st.rx_bytes - p.rx) * 8000 / (now - p.t)), tx: Math.max(0, (st.tx_bytes - p.tx) * 8000 / (now - p.t)) };
				this.prev[n] = { t: now, rx: st.rx_bytes, tx: st.tx_bytes };
			});

			this.wan = this.findWan(d.ifaces);
			const dev = this.wanDev();
			return (dev ? L.resolveDefault(callRealtime('interface', dev), null) : Promise.resolve(null)).then((rows) => {
				if (!this.histFrom(rows))
					this.pushHist();
				this.draw(slow);
			});
		});
	},

	draw(slow) {
		this.drawHead();
		this.drawRings();
		this.drawTraffic();
		this.drawSide();
		this.drawIfaces();
		this.drawSystem();
		if (slow) this.drawDevices();
	},

	/* ---------- data ---------- */

	findWan(list) {
		const isDefault = (i) => (i.route || []).some((rt) => rt.target === '0.0.0.0' && rt.mask === 0);
		const real = list.filter((i) => i.interface !== 'loopback');
		const up = real.find((i) => i.up && isDefault(i));
		if (up) return { up: true, i: up };
		const named = real.find((i) => i.interface === 'wan') || real.find((i) => /^wan|^wwan|^modem/.test(i.interface));
		return { up: false, i: named || null };
	},

	parseToday(h, localtime) {
		const ifc = (h && h.interfaces) || [];
		if (!ifc.length) return null;
		const pick = ifc.find((i) => i.name === 'br-lan') || ifc[0];
		const lanSide = /^br-|^lan|^eth0$/.test(pick.name);
		const t = new Date((localtime || Date.now() / 1000) * 1000);
		const Y = t.getUTCFullYear(), M = t.getUTCMonth() + 1, D = t.getUTCDate();
		let dl = 0, ul = 0;
		((pick.traffic || {}).hour || []).forEach((e) => {
			if (!e.date || e.date.year !== Y || e.date.month !== M || e.date.day !== D) return;
			dl += lanSide ? e.tx : e.rx;
			ul += lanSide ? e.rx : e.tx;
		});
		return { dl: dl, ul: ul };
	},

	wanDev() {
		const w = this.wan;
		return w && w.i ? (w.i.l3_device || w.i.device || '') : '';
	},

	/* luci-bwc rows: [ time, rx bytes, rx packets, tx bytes, tx packets ] once a second, about 3 minutes */
	histFrom(rows) {
		if (!Array.isArray(rows) || rows.length < 2) return false;
		const bins = {};
		for (let i = 1; i < rows.length; i++) {
			const a = rows[i - 1], b = rows[i], dt = b[0] - a[0];
			if (!(dt > 0) || b[1] < a[1] || b[3] < a[3]) continue;
			const k = Math.floor(b[0] / 3), x = bins[k] || (bins[k] = { rx: 0, tx: 0, n: 0 });
			x.rx += (b[1] - a[1]) * 8 / dt;
			x.tx += (b[3] - a[3]) * 8 / dt;
			x.n++;
		}
		const last = Math.floor(rows[rows.length - 1][0] / 3);
		this.histDev = this.wanDev();
		this.hist = [];
		for (let k = last - HIST + 1; k <= last; k++)
			this.hist.push(bins[k] ? { rx: bins[k].rx / bins[k].n, tx: bins[k].tx / bins[k].n } : null);
		return true;
	},

	pushHist() {
		const dev = this.wanDev();
		if (!this.hist || this.histDev !== dev) {
			this.histDev = dev;
			this.hist = [];
			for (let i = 0; i < HIST; i++) this.hist.push(null);
		}
		const r = this.rates[dev];
		this.hist.push(r ? { rx: r.rx, tx: r.tx } : null);
		while (this.hist.length > HIST) this.hist.shift();
	},

	/* installed proxy / VPN apps, running ones first; Tomato Tunnel adds its own status */
	appList() {
		const s = this.data.tt;
		return (this.apps || []).map((a) => {
			const x = { id: a.id, name: APPS[a.id][0], href: L.url(APPS[a.id][1]), on: !!a.running, enabled: !!a.enabled };
			x.state = x.on ? _('Running') : (x.enabled ? _('Stopped') : _('Off'));
			x.cls = x.on ? 'ok' : (x.enabled ? 'warn' : '');
			if (a.id === 'tomato-tunnel' && x.on && s && s.state) {
				const n = Array.isArray(s.balance) ? s.balance.length : 0;
				x.on = s.state === 'connected';
				x.state = x.on ? _('Connected') : cap(s.state);
				x.cls = x.on ? 'ok' : 'warn';
				x.sub = [ n > 1 && s.policy === 'balance' ? _('Balance · %d accounts').format(n) : (s.profile_name || s.profile || ''),
					s.ping_ms > 0 ? s.ping_ms + ' ms' : '' ].filter(Boolean).join(' · ');
			}
			return x;
		}).sort((a, b) => (b.on - a.on) || a.name.localeCompare(b.name));
	},

	/* ---------- drawing ---------- */

	drawHead() {
		const info = this.data.info, w = this.wan, apps = this.appList();
		const t = info.localtime ? new Date(info.localtime * 1000) : new Date();
		const hr = t.getUTCHours();
		const part = hr < 11 ? _('Good morning') : hr < 15 ? _('Good afternoon') : hr < 19 ? _('Good evening') : _('Good night');
		setText(this.el.hello, '%s · %s %d %s, %s:%s'.format(part, DAYS[t.getUTCDay()], t.getUTCDate(), MONS[t.getUTCMonth()], pad(hr), pad(t.getUTCMinutes())));

		const online = this.data.online != null ? this.data.online : this.leases.length;
		let title, parts = [];
		if (!w.up) {
			title = _('Internet is offline.');
			parts.push(w.i ? _('%s is down').format(w.i.interface) : _('No WAN interface found'));
		}
		else {
			title = _('All systems calm.');
			parts.push(_('Internet up %s').format(dur(w.i.uptime)));
		}
		const on = apps.filter((a) => a.on).map((a) => a.name);
		if (on.length) parts.push(_('%s running').format(on.length > 2 ? on.slice(0, 2).join(', ') + ' +' + (on.length - 2) : on.join(', ')));
		parts.push(_('%d devices online').format(online));
		setText(this.el.title, title);
		this.el.title.className = w.up ? '' : 'bad';
		setText(this.el.desc, parts.join(' · '));
	},

	restartWan() {
		const w = this.wan;
		if (!w || !w.i) return ui.addNotification(null, E('p', _('No WAN interface found')), 'error');
		const name = w.i.interface;
		return fs.exec('/sbin/ifup', [ name ]).then(() => {
			ui.addNotification(null, E('p', _('Restarting %s…').format(name)), 'info');
			window.setTimeout(() => this.refresh(true), 4000);
		}).catch((e) => ui.addNotification(null, E('p', e.message), 'error'));
	},

	ring(label, value, sub, pct, href) {
		pct = Math.max(0, Math.min(100, pct || 0));
		const cls = pct >= 85 ? 'bad' : pct >= 70 ? 'warn' : '';
		return E('a', { 'class': 'lfa-card lfa-ring', 'href': href }, [
			svg('svg', { 'viewBox': '0 0 36 36', 'aria-hidden': 'true' }, [
				svg('circle', { 'cx': 18, 'cy': 18, 'r': 15.9, 'class': 'tr' }),
				svg('circle', { 'cx': 18, 'cy': 18, 'r': 15.9, 'class': 'fg ' + cls, 'pathLength': 100,
					'stroke-dasharray': pct.toFixed(1) + ' 100', 'transform': 'rotate(-90 18 18)' })
			]),
			E('div', { 'style': 'min-width:0' }, [
				E('div', { 'class': 'l' }, [ label ]),
				E('div', { 'class': 'v' }, [ value ]),
				E('div', { 'class': 's' }, [ sub ])
			])
		]);
	},

	drawRings() {
		const d = this.data, info = d.info, m = info.memory || {}, rt = info.root || {};
		const avail = m.available || ((m.free || 0) + (m.buffered || 0) + (m.cached || 0));
		const used = (m.total || 0) - avail;
		const load = ((info.load || [])[0] / 65536 || 0).toFixed(2);
		const box = clear(this.el.rings);

		box.appendChild(this.ring(_('CPU'), Math.round(d.cpu) + '%',
			[ d.temp > 0 ? (d.temp / 1000).toFixed(0) + ' °C' : '', _('load %s').format(load) ].filter(Boolean).join(' · '), d.cpu, L.url('admin/status/processes')));
		box.appendChild(this.ring(_('Memory'), (m.total ? Math.round(used / m.total * 100) : 0) + '%',
			bytes(used) + ' / ' + bytes(m.total), m.total ? used / m.total * 100 : 0, L.url('admin/status/processes')));
		box.appendChild(this.ring(_('Storage'), (rt.total ? Math.round(rt.used / rt.total * 100) : 0) + '%',
			bytes((rt.used || 0) * 1024) + ' / ' + bytes((rt.total || 0) * 1024), rt.total ? rt.used / rt.total * 100 : 0, L.url('admin/system/mounts')));
		if (d.ct >= 0)
			box.appendChild(this.ring(_('Connections'), num(d.ct), d.ctMax > 0 ? _('of %s').format(num(d.ctMax)) : '',
				d.ctMax > 0 ? d.ct / d.ctMax * 100 : 0, L.url('admin/status/realtime/connections')));
		else
			box.appendChild(this.ring(_('Uptime'), dur(info.uptime), '', 100, L.url('admin/status/overview')));
	},

	drawTraffic() {
		const dev = this.wanDev(), r = this.rates[dev], tday = this.today;
		setText(this.el.trTitle, dev ? _('Live traffic · %s').format(this.wan.i.interface) : _('Live traffic'));
		setText(this.el.dl, '↓ ' + (r ? rate(r.rx) : '-'));
		setText(this.el.ul, '↑ ' + (r ? rate(r.tx) : '-'));
		this.el.trFoot.textContent = tday ? _('Today ↓ %s · ↑ %s').format(bytes(tday.dl), bytes(tday.ul)) : '';

		const pts = this.hist || [];
		const peak = Math.max(1e5, ...pts.map((p) => p ? Math.max(p.rx, p.tx) : 0)) * 1.15;
		/* the scale grows at once but shrinks slowly, so the lines do not jump */
		this.scale = !this.scale || peak > this.scale ? peak : this.scale * .85 + peak * .15;
		const max = this.scale;
		const W = 600, H = 200, step = W / (HIST - 2);
		let first = pts.findIndex((p) => p);
		if (first < 0) first = pts.length - 1;
		/* points of this window; the line starts from zero just before the first sample, then rises */
		const sm = [];
		if (first > 0) sm.push([ first - 1, 0, 0 ]);
		for (let i = first; i < pts.length; i++) sm.push([ i, pts[i] ? pts[i].rx : 0, pts[i] ? pts[i].tx : 0 ]);
		const soft = sm.map((p, i) => {
			if (!p[1] && !p[2]) return p;
			const a = sm[i - 1] || p, b = sm[i + 1] || p;
			return [ p[0], (a[1] + 2 * p[1] + b[1]) / 4, (a[2] + 2 * p[2] + b[2]) / 4 ];
		});
		const xs = soft.map((p) => p[0] * step);
		const rx = soft.map((p) => H - p[1] / max * H);
		const tx = soft.map((p) => H - p[2] / max * H);
		const rxD = smooth(xs, rx), txD = smooth(xs, tx);

		const c = this.chart || this.makeChart(W, H);
		c.area.setAttribute('d', rxD + ' L' + xs[xs.length - 1].toFixed(1) + ' ' + H + ' L' + xs[0].toFixed(1) + ' ' + H + ' Z');
		c.rx.setAttribute('d', rxD);
		c.tx.setAttribute('d', txD);
		setText(c.max, rate(max / 1.15));

		/* draw with the newest point just past the right edge, then glide one step left until the next update */
		const g = c.g;
		g.style.transition = 'none';
		g.style.transform = 'translateX(0)';
		if (!window.matchMedia || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			g.getBoundingClientRect();
			g.style.transition = 'transform 3s linear';
		}
		g.style.transform = 'translateX(-' + step.toFixed(2) + 'px)';

		/* first paint: the lines grow up from the bottom */
		if (!c.risen) {
			c.risen = true;
			c.rise.style.transform = 'scaleY(1)';
		}
	},

	makeChart(W, H) {
		const c = this.chart = {};
		c.area = svg('path', { 'class': 'area' });
		c.rx = svg('path', { 'class': 'rx' });
		c.tx = svg('path', { 'class': 'tx' });
		c.g = svg('g', {}, [ c.area, c.rx, c.tx ]);
		c.rise = svg('g', { 'class': 'rise' }, [ c.g ]);
		c.max = E('span', { 'class': 'lfa-max' }, [ '' ]);
		const box = clear(this.el.chart);
		box.appendChild(svg('svg', { 'viewBox': '0 0 ' + W + ' ' + H, 'preserveAspectRatio': 'none', 'role': 'img', 'aria-label': _('Traffic of the last 3 minutes') }, [
			svg('line', { 'x1': 0, 'x2': W, 'y1': H * .25, 'y2': H * .25, 'class': 'gl' }),
			svg('line', { 'x1': 0, 'x2': W, 'y1': H * .5, 'y2': H * .5, 'class': 'gl' }),
			svg('line', { 'x1': 0, 'x2': W, 'y1': H * .75, 'y2': H * .75, 'class': 'gl' }),
			c.rise
		]));
		box.appendChild(c.max);
		c.rise.getBoundingClientRect();
		return c;
	},

	drawSide() {
		const w = this.wan, apps = this.appList(), box = clear(this.el.side);
		const i = w.i || {};
		const ip = (i['ipv4-address'] || [])[0];
		const gw = ((i.route || []).find((rt) => rt.target === '0.0.0.0' && rt.mask === 0) || {}).nexthop;
		const dns = (i['dns-server'] || []).slice(0, 2).join(', ');

		box.appendChild(E('section', { 'class': 'lfa-card lfa-grow' }, [
			E('div', { 'class': 'lfa-ch' }, [ E('h2', {}, [ _('Internet') ]), w.up ? pill('ok', _('Online')) : pill('bad', _('Offline')) ]),
			E('dl', { 'class': 'lfa-kv' }, [
				E('dt', {}, [ _('Interface') ]), E('dd', {}, [ [ i.interface, i.l3_device ].filter(Boolean).join(' · ') || '-' ]),
				E('dt', {}, [ _('Address') ]), E('dd', { 'class': 'mono' }, [ ip ? ip.address + '/' + ip.mask : '-' ]),
				E('dt', {}, [ _('Gateway') ]), E('dd', { 'class': 'mono' }, [ gw || '-' ]),
				E('dt', {}, [ _('DNS') ]), E('dd', { 'class': 'mono' }, [ dns || '-' ]),
				E('dt', {}, [ _('Uptime') ]), E('dd', {}, [ w.up ? dur(i.uptime) : '-' ])
			])
		]));

		if (apps.length)
			box.appendChild(E('section', { 'class': 'lfa-card lfa-grow' }, [
				E('div', { 'class': 'lfa-ch' }, [ E('h2', {}, [ _('Proxy & VPN') ]), E('span', { 'class': 'lfa-muted' }, [ _('%d of %d running').format(apps.filter((x) => x.on).length, apps.length) ]) ]),
				E('div', { 'class': 'lfa-list' }, apps.map((x) => E('a', { 'class': 'lfa-row', 'href': x.href }, [
					E('i', { 'class': 'lfa-dot ' + (x.cls === 'warn' ? 'warn' : x.cls) }),
					E('span', { 'class': 'n' }, [ x.name ]),
					E('span', { 'class': 'grow lfa-muted' }, [ x.sub || '' ]),
					pill(x.cls || 'off', x.state)
				])))
			]));
	},

	drawIfaces() {
		const box = clear(this.el.ifaces), d = this.data, w = this.wan;
		const list = d.ifaces.filter((i) => i.interface !== 'loopback')
			.sort((a, b) => (b.up - a.up) || ((w.i && a.interface === w.i.interface) ? -1 : (w.i && b.interface === w.i.interface) ? 1 : a.interface.localeCompare(b.interface)));

		list.forEach((i) => {
			const dev = i.l3_device || i.device || '';
			const r = this.rates[dev];
			const ip = (i['ipv4-address'] || [])[0];
			box.appendChild(E('div', { 'class': 'lfa-row' }, [
				E('i', { 'class': 'lfa-dot ' + (i.up ? 'ok' : (w.i && i.interface === w.i.interface ? 'bad' : '')) }),
				E('span', { 'class': 'n mono' }, [ i.interface ]),
				E('span', { 'class': 'lfa-muted grow' }, [ [ dev, ip ? ip.address : '' ].filter(Boolean).join(' · ') || i.proto ]),
				E('span', { 'class': 'r mono' }, [ i.up ? (r ? '↓ ' + rate(r.rx) : dur(i.uptime)) : _('down') ])
			]));
		});
		if (!box.firstChild)
			box.appendChild(E('div', { 'class': 'lfa-muted' }, [ _('No interfaces found') ]));
		this.ifCount = list.length;
	},

	drawSystem() {
		const info = this.data.info, b = this.board, rel = b.release || {};
		const box = clear(this.el.sys);
		[
			[ _('Firmware'), rel.description || rel.distribution || '-' ],
			[ _('Kernel'), b.kernel || '-' ],
			[ _('Uptime'), info.uptime ? dur(info.uptime) : '-' ],
			[ _('Load average'), (info.load || []).map((l) => (l / 65536).toFixed(2)).join(' · ') || '-' ]
		].forEach((r) => { box.appendChild(E('dt', {}, [ r[0] ])); box.appendChild(E('dd', {}, [ r[1] ])); });
	},

	drawDevices() {
		const box = clear(this.el.devs), on = this.data.online;
		const list = this.leases.slice().sort((a, b) => String(a.hostname || '~').localeCompare(String(b.hostname || '~')));
		/* same number of rows as Interfaces / System, so the three cards end level */
		const fit = Math.max(4, this.ifCount || 0);
		setText(this.el.devTitle, on != null ? _('Devices · %d online').format(on) : _('Devices'));

		list.slice(0, fit).forEach((l) => box.appendChild(E('div', { 'class': 'lfa-row' }, [
			E('i', { 'class': 'lfa-dot ok' }),
			E('span', { 'class': 'grow n' }, [ l.hostname || _('(no name)') ]),
			E('span', { 'class': 'lfa-muted mono' }, [ l.ipaddr || '' ]),
			E('span', { 'class': 'r lfa-muted lfa-hide-sm' }, [ l.expires > 0 ? dur(l.expires) : _('static') ])
		])));
		if (!list.length)
			box.appendChild(E('div', { 'class': 'lfa-muted' }, [ _('No active DHCP leases') ]));
		else if (list.length > fit)
			box.appendChild(E('a', { 'class': 'lfa-more', 'href': L.url('admin/status/overview') + '#dhcp' }, [ _('+ %d more').format(list.length - fit) ]));
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
