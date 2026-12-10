'use strict';
'require view';
'require form';
'require ui';
'require fs';
'require uci';

/*
 * Lo-fi Blue theme settings
 * Copyright 2026 @dudulrealnofek - Apache License 2.0
 */

const DEFAULT_BG = '/luci-static/lofi/bg/lake.jpg';
const DEFAULT_LOGIN = '/luci-static/lofi/bg/room.jpg';
const URL_RE = /^(https?:\/\/|\/luci-static\/lofi\/)[^"'()\\\s<>;{}]+$/;

const ACCENTS = [
	[ 'sky', '#8fd0ff', 'Sky blue' ],
	[ 'mint', '#9ff0c4', 'Mint' ],
	[ 'lavender', '#c3b1ff', 'Lavender' ],
	[ 'peach', '#ffc29a', 'Peach' ],
	[ 'sakura', '#ffb3cf', 'Sakura' ]
];

const RangeValue = form.Value.extend({
	__name__: 'CBI.LofiRange',

	renderWidget(section_id, option_index, cfgvalue) {
		const node = this.super('renderWidget', [ section_id, option_index, cfgvalue ]);
		const input = node.querySelector('input');
		const unit = this.unit || '';
		const value = (cfgvalue != null && cfgvalue !== '') ? cfgvalue : this.default;

		input.type = 'range';
		input.min = this.min;
		input.max = this.max;
		input.step = 1;
		input.value = value;

		const out = E('output', {}, [ value + unit ]);
		input.addEventListener('input', () => { out.textContent = input.value + unit; });

		return E('div', { 'class': 'lf-range' }, [ node, out ]);
	}
});

function imageUrl(v, def) {
	return (v && URL_RE.test(v)) ? v : def;
}

return view.extend({
	load() {
		return uci.load('lofi');
	},

	handleUpload(kind, ev) {
		return ui.uploadFile('/tmp/lofi-upload', ev.target.parentNode)
			.then(() => fs.exec('/usr/libexec/lofi-theme', [ 'set', kind ]))
			.then((res) => {
				if (res.code !== 0)
					throw new Error((res.stderr || res.stdout || 'Upload failed').trim());

				ui.addNotification(null, E('p', _('Image saved and applied. Reloading…')), 'info');
				window.setTimeout(() => location.reload(), 600);
			})
			.catch((e) => {
				if (e && e.message && e.message !== 'Upload has been cancelled')
					ui.addNotification(null, E('p', e.message), 'error');
			});
	},

	handleReset(kind) {
		return fs.exec('/usr/libexec/lofi-theme', [ 'reset', kind ])
			.then(() => location.reload())
			.catch((e) => ui.addNotification(null, E('p', e.message), 'error'));
	},

	renderMedia(kind, url, tall) {
		return E('div', { 'class': 'lf-media' }, [
			E('div', {
				'class': 'lf-preview' + (tall ? ' tall' : ''),
				'role': 'img',
				'aria-label': _('Current image'),
				'style': 'background-image:url("%s")'.format(url.replace(/"/g, ''))
			}),
			E('div', { 'class': 'lf-media-actions' }, [
				E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': ui.createHandlerFn(this, 'handleUpload', kind)
				}, [ _('Upload image…') ]),
				E('span', { 'class': 'cbi-value-description' }, [ _('JPG, PNG, WebP or GIF, max 4 MB. Saved right away, no Save & Apply needed.') ]),
				E('button', {
					'class': 'cbi-button cbi-button-neutral',
					'click': ui.createHandlerFn(this, 'handleReset', kind)
				}, [ _('Reset to default') ])
			])
		]);
	},

	render() {
		const self = this;
		let m, s, o;

		/* LuCI caches the menu (and its uci depends) in /tmp/luci-indexcache* and in sessionStorage: drop both once the
		   changes are applied so the Dashboard menu entry follows the new setting on the reload. */
		if (!this.flushHooked) {
			this.flushHooked = true;
			document.addEventListener('uci-applied', () => {
				/* the browser keeps its own copy of the menu for the session too */
				if (ui.menu && ui.menu.flushCache)
					ui.menu.flushCache();
				L.resolveDefault(fs.exec('/usr/libexec/lofi-theme', [ 'flush' ]), null);
			});
		}

		m = new form.Map('lofi', _('Theme settings'),
			_('Change the look of the Lo-fi Blue theme. Uploaded images are stored on the router in /www/luci-static/lofi/custom/.'));

		s = m.section(form.NamedSection, 'main', 'theme');
		s.addremove = false;

		o = s.option(form.ListValue, 'mode', _('Color mode'),
			_('Default for browsers that have not picked a mode with the header button. Auto follows the device setting.'));
		o.value('auto', _('Auto'));
		o.value('dark', _('Dark'));
		o.value('light', _('Light'));
		o.widget = 'radio';
		o.orientation = 'horizontal';
		o.default = 'auto';

		o = s.option(form.Flag, 'dashboard', _('Status dashboard'),
			_('Show Status › Dashboard and open it after login. Turn off to go back to the classic Overview, for example when you use another theme.'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.DummyValue, '_bg', _('Dashboard background'));
		o.renderWidget = function() {
			return self.renderMedia('bg', imageUrl(uci.get('lofi', 'main', 'bg'), DEFAULT_BG), false);
		};

		o = s.option(form.Value, 'bg', _('Background image URL'),
			_('Or paste an image link from the internet (https://…). Leave empty for the default image.'));
		o.placeholder = 'https://…';
		o.rmempty = true;
		o.validate = function(section_id, value) {
			if (!value || URL_RE.test(value))
				return true;
			return _('Must start with https:// or http:// and contain no spaces or quotes');
		};

		o = s.option(form.Flag, 'login_same', _('Login background'), _('Use the dashboard background on the login page'));
		o.default = '0';
		o.rmempty = false;

		o = s.option(form.DummyValue, '_login', ' ');
		o.depends('login_same', '0');
		o.renderWidget = function() {
			return self.renderMedia('login', imageUrl(uci.get('lofi', 'main', 'login_bg'), DEFAULT_LOGIN), true);
		};

		o = s.option(form.Value, 'login_bg', _('Login image URL'), _('Leave empty for the default image.'));
		o.depends('login_same', '0');
		o.placeholder = 'https://…';
		o.rmempty = true;
		o.validate = function(section_id, value) {
			if (!value || URL_RE.test(value))
				return true;
			return _('Must start with https:// or http:// and contain no spaces or quotes');
		};

		o = s.option(RangeValue, 'dim', _('Background dim'), _('Higher keeps text easier to read.'));
		o.min = 0; o.max = 95; o.unit = '%';
		o.default = '60';
		o.datatype = 'range(0,95)';

		o = s.option(RangeValue, 'blur', _('Card blur'), _('Set 0 on slow phones.'));
		o.min = 0; o.max = 30; o.unit = 'px';
		o.default = '16';
		o.datatype = 'range(0,30)';

		o = s.option(form.ListValue, 'accent', _('Accent color'));
		ACCENTS.forEach((a) => {
			o.value(a[0], E('span', { 'class': 'lf-chip' }, [
				E('i', { 'class': 'lf-dot', 'style': 'background:' + a[1] }),
				' ', _(a[2])
			]));
		});
		o.widget = 'radio';
		o.orientation = 'horizontal';
		o.default = 'sky';

		o = s.option(form.Flag, 'anim', _('Animations'),
			_('Light animations (hover, page fade). Turned off automatically when the device asks for reduced motion.'));
		o.default = '1';
		o.rmempty = false;

		return m.render();
	}
});
