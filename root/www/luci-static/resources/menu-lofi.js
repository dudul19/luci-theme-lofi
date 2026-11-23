'use strict';
'require baseclass';
'require ui';

/*
 * Lo-fi Blue theme menu
 * Based on menu-bootstrap.js from LuCI (Apache License 2.0)
 * Copyright 2026 @dudulrealnofek
 */

return baseclass.extend({
	__init__() {
		this.bindModeButton();
		ui.menu.load().then((tree) => this.render(tree));
	},

	bindModeButton() {
		const btn = document.querySelector('#lf-mode-btn');
		if (!btn || typeof window.lofiSetMode !== 'function')
			return;

		/* one click = always a visible change: flip what is shown now (dark <-> light) */
		const root = document.documentElement;
		const isDark = () => root.getAttribute('data-darkmode') === 'true';
		const sync = () => {
			const t = isDark() ? 'Switch to light mode' : 'Switch to dark mode';
			btn.setAttribute('title', t);
			btn.setAttribute('aria-label', t);
			root.setAttribute('data-lf-shown', isDark() ? 'dark' : 'light');
		};

		btn.addEventListener('click', (ev) => {
			ev.preventDefault();
			window.lofiSetMode(isDark() ? 'light' : 'dark');
			sync();
		});
		new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: [ 'data-darkmode' ] });
		sync();
	},

	render(tree) {
		let node = tree;
		let url = '';

		this.renderModeMenu(tree);

		if (L.env.dispatchpath.length >= 3) {
			for (let i = 0; i < 3 && node; i++) {
				node = node.children[L.env.dispatchpath[i]];
				url = url + (url ? '/' : '') + L.env.dispatchpath[i];
			}

			if (node)
				this.renderTabMenu(node, url);
		}

		document.addEventListener('click', (ev) => {
			if (!ev.target.closest('#topmenu .dropdown'))
				document.querySelectorAll('#topmenu .dropdown.open').forEach((li) => li.classList.remove('open'));
		});

		document.addEventListener('keydown', (ev) => {
			if (ev.key === 'Escape')
				document.body.classList.remove('lf-open');
		});
	},

	renderTabMenu(tree, url, level) {
		const container = document.querySelector('#tabmenu');
		const ul = E('ul', { 'class': 'tabs' });
		const children = ui.menu.getChildren(tree);
		let activeNode = null;

		children.forEach((child) => {
			const isActive = (L.env.dispatchpath[3 + (level || 0)] == child.name);
			const className = 'tabmenu-item-%s %s'.format(child.name, isActive ? 'active' : '');

			ul.appendChild(E('li', { 'class': className }, [
				E('a', { 'href': L.url(url, child.name) }, [ _(child.title) ])
			]));

			if (isActive)
				activeNode = child;
		});

		if (ul.children.length == 0)
			return E([]);

		container.appendChild(ul);
		container.style.display = '';

		if (activeNode)
			this.renderTabMenu(activeNode, url + '/' + activeNode.name, (level || 0) + 1);

		return ul;
	},

	renderMainMenu(tree, url, level) {
		const ul = level ? E('ul', { 'class': 'dropdown-menu' }) : document.querySelector('#topmenu');
		const children = ui.menu.getChildren(tree);

		if (children.length == 0 || level > 1)
			return E([]);

		children.forEach((child) => {
			const childUrl = url + '/' + child.name;

			if (!level && child.name === 'logout') {
				this.renderLogout(L.url(url, child.name), _(child.title));
				return;
			}

			const submenu = this.renderMainMenu(child, childUrl, (level || 0) + 1);
			const hasSub = (!level && submenu.firstElementChild);
			const isActive = level
				? (L.env.dispatchpath[1] == url.split('/').pop() && L.env.dispatchpath[2] == child.name)
				: (L.env.dispatchpath[1] == child.name);

			const link = E('a', {
				'class': hasSub ? 'menu' : '',
				'href': hasSub ? '#' : L.url(url, child.name)
			}, level ? [ _(child.title) ] : [ this.icon(child.name), E('span', { 'class': 'lf-label' }, [ _(child.title) ]) ]);

			const li = E('li', {
				'class': '%s lf-item-%s%s'.format(hasSub ? 'dropdown' : '', child.name, isActive ? ' active' : '')
			}, [ link, submenu ]);

			if (hasSub) {
				link.setAttribute('aria-haspopup', 'true');
				link.addEventListener('click', (ev) => {
					ev.preventDefault();
					const open = li.classList.contains('open');
					document.querySelectorAll('#topmenu .dropdown.open').forEach((o) => {
						if (o !== li) o.classList.remove('open');
					});
					li.classList.toggle('open', !open);
				});
			}

			ul.appendChild(li);
		});

		ul.style.display = '';

		return ul;
	},

	icon(name) {
		const paths = {
			status: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
			system: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
			modem: '<path d="M5 20v-3M10 20v-7M15 20V9M20 20V4"/>',
			services: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
			nas: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
			network: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
			vpn: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
			statistics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
			control: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
			docker: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
			firewall: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v6M15 10v5M9 15v5"/>',
			tools: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>'
		};
		const svg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
			(paths[name] || '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>') + '</svg>';
		const span = E('span', { 'class': 'lf-ico' });
		span.innerHTML = svg;
		return span;
	},

	renderLogout(href, title) {
		const right = document.querySelector('header .lf-right');
		const foot = document.querySelector('#lf-nav-foot');

		if (right && !right.querySelector('.lf-logout'))
			right.appendChild(E('a', { 'class': 'lf-logout', 'href': href }, [ title ]));

		if (foot && !foot.querySelector('.lf-logout'))
			foot.appendChild(E('a', { 'class': 'lf-logout', 'href': href }, [ title ]));
	},

	renderModeMenu(tree) {
		const ul = document.querySelector('#modemenu');
		const children = ui.menu.getChildren(tree);

		children.forEach((child, index) => {
			const isActive = L.env.requestpath.length
				? child.name === L.env.requestpath[0]
				: index === 0;

			ul.appendChild(E('li', { 'class': isActive ? 'active' : '' }, [
				E('a', { 'href': L.url(child.name) }, [ _(child.title) ])
			]));

			if (isActive)
				this.renderMainMenu(child, child.name);
		});

		if (ul.children.length > 1)
			ul.style.display = '';
	}
});
