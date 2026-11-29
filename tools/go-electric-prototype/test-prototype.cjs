// Dependency-free contract smoke tests. These exercise rendering and the
// event handlers with a small DOM stub; they do not replace browser testing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8')
  .replace('  render();\n})();', '  globalThis.testApi={s,db,render,go,tenantView,platformView,can}; render();\n})();');

function load(platform) {
  const listeners = {};
  const app = {innerHTML: ''};
  const document = {
    body: {dataset: {app: platform ? 'platform' : 'tenant'}},
    documentElement: {},
    getElementById: id => id === 'app' ? app : null,
    querySelector: () => null,
    addEventListener: (name, fn) => { listeners[name] = fn; },
  };
  const ctx = {document, window: {scrollTo() {}}, setTimeout() {}, console, URL, Intl, Date, Math};
  vm.runInNewContext(source, ctx, {filename: 'app.js'});
  return {ctx, app, listeners, api: ctx.testApi};
}

const tenant = load(false);
for (const role of ['reception', 'technician', 'chief', 'admin']) {
  tenant.api.s.role = role;
  for (const key of ['appointment.delete', 'customer.delete', 'vehicle.delete']) {
    assert.equal(tenant.api.can(key), role === 'admin', `${role} ${key}`);
  }
}
tenant.api.db.rolePermissions.reception.push('customer.delete');
tenant.api.s.role = 'reception';
assert.equal(tenant.api.can('customer.delete'), true, 'configured grants use keys, not role names');
tenant.api.db.rolePermissions.reception.pop();
tenant.api.s.role = 'admin';
const flows = ['login', 'appointments', 'matching', 'ocr', 'intake', 'visits',
  'maintenance', 'free-operation', 'media-parts', 'close', 'history',
  'amendment', 'templates', 'tenant-admin', 'audit', 'trash'];
const names = {tr: 'Randevular', en: 'Appointments', es: 'Citas'};
const languageLabels = {tr: 'Dil', en: 'Language', es: 'Idioma'};
const menuLabels = {tr: 'Menü', en: 'Menu', es: 'Menú'};
const titles = {tr: 'Servis prototipi', en: 'Service prototype', es: 'Prototipo de servicio'};
const platformTitles = {tr: 'Platform prototipi', en: 'Platform prototype', es: 'Prototipo de plataforma'};
for (const language of Object.keys(names)) {
  tenant.listeners.change({target: {id: 'lang-select', value: language}});
  assert.equal(tenant.api.s.lang, language);
  assert.ok(tenant.ctx.document.title.includes(titles[language]));
  assert.ok(tenant.app.innerHTML.includes('aria-label="' + languageLabels[language] + '"'));
  assert.ok(tenant.app.innerHTML.includes('aria-label="' + menuLabels[language] + '"'));
  assert.ok(tenant.app.innerHTML.includes('value="' + language + '" selected'));
  assert.ok(tenant.app.innerHTML.includes('href="platform.html"'));
  for (const flow of flows) {
    tenant.api.go(flow);
    assert.match(tenant.app.innerHTML, /simulation-banner/);
    assert.ok(tenant.app.innerHTML.includes(names[language]), `${language} navigation`);
    assert.ok(tenant.app.innerHTML.includes('data-nav="' + flow + '"'), `${language} ${flow}`);
    assert.match(tenant.app.innerHTML, /<h1>/, `${language} ${flow} content`);
  }
  assert.equal(tenant.ctx.document.documentElement.lang, language);
  for (const stage of ['start', 'candidate', 'failed', 'manual', 'confirmed']) {
    tenant.api.s.ocrStage = stage;
    tenant.api.go('ocr');
    assert.match(tenant.app.innerHTML, /data-action="ocr-|data-form="ocr-confirm"/);
  }
}
for (const view of ['platform-login', 'platform-home', 'platform-provision', 'platform-support']) {
  for (const language of Object.keys(names)) {
    const platform = load(true);
    platform.listeners.change({target: {id: 'lang-select', value: language}});
    platform.api.go(view);
    assert.match(platform.app.innerHTML, /simulation-banner/);
    assert.equal(platform.ctx.document.documentElement.lang, language);
    assert.ok(platform.app.innerHTML.includes('aria-label="' + languageLabels[language] + '"'));
    assert.ok(platform.app.innerHTML.includes('aria-label="' + menuLabels[language] + '"'));
    assert.ok(platform.app.innerHTML.includes('value="' + language + '" selected'));
    assert.ok(platform.app.innerHTML.includes('href="index.html"'));
    assert.ok(platform.ctx.document.title.includes(platformTitles[language]));
    assert.ok(platform.app.innerHTML.includes('data-nav="' + view + '"'));
    assert.match(platform.app.innerHTML, /<h1>/);
    if (view === 'platform-provision') {
      for (const field of ['locationName', 'adminLogin', 'defaultLocale']) {
        assert.ok(platform.app.innerHTML.includes('name="' + field + '"'), field);
      }
    }
  }
}
for (const file of ['index.html', 'platform.html']) {
  const html = fs.readFileSync(path.join(__dirname, file), 'utf8');
  for (const asset of ['styles.css', 'app.js']) {
    assert.ok(html.includes(asset) && fs.existsSync(path.join(__dirname, asset)));
  }
  assert.ok(fs.existsSync(path.join(__dirname, file === 'index.html' ? 'platform.html' : 'index.html')));
}
console.log('Prototype smoke passed: 16 tenant flows and 4 platform views in TR/EN/ES; default permissions and local assets.');
