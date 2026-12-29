(function () {
  'use strict';

  var db = window.GE_DATA;
  var esc = window.GE_UTIL.esc;
  var fmtDate = window.GE_UTIL.fmtDate;

  var state = {
    lang: 'tr',
    authed: false,
    loginStep: 0,
    view: 'overview',
    supportTenant: db.platformTenants[0].id,
    supportActive: false,
    supportReason: '',
    supportMinutes: '30',
    supportSummary: null,
    handoff: null,
    toast: ''
  };

  function L(tr, en, es) { return state.lang === 'en' ? en : state.lang === 'es' ? es : tr; }
  function toast(msg) {
    state.toast = msg;
    render();
    setTimeout(function () { if (state.toast === msg) { state.toast = ''; render(); } }, 2800);
  }

  function sidebarHtml() {
    var items = [
      ['overview', '◉', L('Genel Özet', 'Overview', 'Resumen')],
      ['tenants', '▦', L('Tenantlar', 'Tenants', 'Tenants')],
      ['provision', '＋', L('Yeni Tenant Aç', 'Provision Tenant', 'Crear tenant')],
      ['support', '🛡', L('Destek Oturumu', 'Support Session', 'Soporte')]
    ];
    return '<aside class="sidebar">' +
      '<div class="brand"><div class="brand-mark">🛡</div><div><strong>Go Electric</strong><span>Platform Admin PWA</span></div></div>' +
      '<div class="nav-group"><div class="nav-label">' + L('Platform', 'Platform', 'Plataforma') + '</div>' +
        items.map(function (r) {
          return '<button type="button" class="nav-btn ' + (state.view === r[0] ? 'active' : '') + '" data-nav="' + r[0] + '"><span class="nav-icon">' + r[1] + '</span><span>' + r[2] + '</span></button>';
        }).join('') +
      '</div>' +
      '<div class="side-footer">' +
        '<button type="button" class="nav-btn" data-act="logout">↪ ' + L('Çıkış', 'Sign out', 'Salir') + '</button>' +
        '<a href="staff.html">← ' + L('Servis PWA', 'Staff PWA', 'PWA Servicio') + '</a>' +
        '<a href="index.html">' + L('Önizleme portalı', 'Preview launcher', 'Portal') + '</a>' +
      '</div></aside>';
  }

  function bottomNavHtml() {
    var items = [
      ['overview', '◉', L('Özet', 'Home', 'Inicio')],
      ['tenants', '▦', L('Tenant', 'Tenants', 'Tenants')],
      ['provision', '＋', L('Yeni', 'New', 'Nuevo')],
      ['support', '🛡', L('Destek', 'Support', 'Soporte')]
    ];
    return '<nav class="bottom-nav">' + items.map(function (r) {
      return '<button type="button" class="bnav-btn ' + (state.view === r[0] ? 'active' : '') + '" data-nav="' + r[0] + '"><span class="ico">' + r[1] + '</span><span>' + r[2] + '</span></button>';
    }).join('') + '</nav>';
  }

  function viewLogin() {
    return '<div style="min-height:100vh;display:grid;place-items:center;padding:24px">' +
      '<div class="card" style="width:min(440px,100%);display:grid;gap:16px">' +
        '<div class="brand" style="padding:0"><div class="brand-mark" style="background:#5fa8ff;color:#0a1f38">🛡</div><div><strong style="color:var(--ink)">Go Electric Platform</strong><span style="color:var(--muted)">Ayrı Admin PWA · MFA</span></div></div>' +
        '<span class="badge info" style="justify-self:start">' + L('Ayrı kimlik · Parola + TOTP', 'Separate identity · Password + TOTP', 'Identidad separada · TOTP') + '</span>' +
        (state.loginStep === 0
          ? '<form class="form" data-form="login">' +
              '<div class="field"><label>' + L('Platform kullanıcı adı', 'Platform login', 'Usuario') + '</label><input name="login" value="platform-admin" required /></div>' +
              '<div class="field"><label>' + L('Parola', 'Password', 'Contraseña') + '</label><input name="pass" type="password" value="demo-pass" required /></div>' +
              '<button class="btn" type="submit">' + L('MFA Adımına Geç →', 'Continue to MFA →', 'Continuar a MFA →') + '</button></form>'
          : '<form class="form" data-form="mfa">' +
              '<div class="field"><label>' + L('Tek kullanımlık 6 haneli TOTP kodu', '6-digit TOTP code', 'Código TOTP') + '</label><input name="code" placeholder="123456" value="482910" required /></div>' +
              '<button class="btn" type="submit">' + L('Güvenli Giriş Yap', 'Sign in', 'Entrar') + '</button></form>') +
        '<div class="callout warn small">' + L('Tasarım simülasyonu: Gerçek doğrulama yapılmaz. Gerçek TOTP süreli ve tek kullanımlıktır (phishing-resistant değildir).', 'Simulation only. Real TOTP is time-limited and single-use (not phishing-resistant).', 'Simulación de diseño.') + '</div>' +
        '<a class="small muted" href="index.html">← ' + L('Önizleme portalına dön', 'Back to launcher', 'Volver') + '</a>' +
      '</div></div>';
  }

  function viewOverview() {
    var totalLocs = db.platformTenants.reduce(function (s, t) { return s + t.locations; }, 0);
    return '<div class="page-head"><div><h1>' + L('Platform Kontrol Merkezi', 'Platform Control Center', 'Centro de Plataforma') + '</h1><p>' + L('Ayrı subdomain ve ayrı kimlik altında çalışan yönetim PWA’sı.', 'Separate admin PWA with isolated identity.', 'PWA separada de plataforma.') + '</p></div>' +
      '<button class="btn accent" data-nav="provision">＋ ' + L('Tenant Oluştur', 'Provision Tenant', 'Crear tenant') + '</button></div>' +
      '<div class="grid grid-3">' +
        '<div class="card"><div class="kpi-label">' + L('Aktif Tenant', 'Active Tenants', 'Tenants activos') + '</div><div class="kpi-val">' + db.platformTenants.length + '</div><div class="kpi-sub">' + L('Tam izolasyon (RLS)', 'Full RLS isolation', 'Aislamiento RLS') + '</div></div>' +
        '<div class="card"><div class="kpi-label">' + L('Toplam Şube', 'Total Locations', 'Sedes totales') + '</div><div class="kpi-val">' + totalLocs + '</div><div class="kpi-sub">' + L('Çoklu lokasyon destekli', 'Multi-location', 'Multi-sede') + '</div></div>' +
        '<div class="card brand"><div class="kpi-label" style="color:rgba(255,255,255,.72)">' + L('Aktif Destek Oturumu', 'Active Support', 'Soporte activo') + '</div><div class="kpi-val">' + (state.supportActive ? 1 : 0) + '</div><div class="kpi-sub" style="color:var(--accent)">' + L('Salt okunur + Denetimli', 'Read-only + Audited', 'Solo lectura') + '</div></div>' +
      '</div>' +
      '<div class="card"><div class="row wrap" style="margin-bottom:12px"><h2>' + L('Son Tenantlar', 'Tenants', 'Tenants') + '</h2><button class="btn ghost sm" data-nav="tenants">' + L('Tümü →', 'All →', 'Todos →') + '</button></div>' +
        '<div class="stack">' + db.platformTenants.map(function (t) {
          return '<div class="item-card"><div class="row wrap"><strong>' + esc(t.name) + '</strong><span class="badge ok">' + L('Aktif', 'Active', 'Activo') + '</span></div>' +
            '<div class="item-meta"><span>' + esc(t.country) + '</span><span>·</span><span>' + t.locations + ' ' + L('şube', 'locations', 'sedes') + '</span><span>·</span><span>' + t.activeUsers + ' ' + L('kullanıcı', 'users', 'usuarios') + '</span></div>' +
            '<div class="actions"><button class="btn soft sm" data-act="open-support" data-id="' + t.id + '">🛡 ' + L('Destek Oturumu Aç', 'Open Support', 'Abrir soporte') + '</button></div></div>';
        }).join('') + '</div></div>';
  }

  function viewTenants() {
    return '<div class="page-head"><div><h1>' + L('Tenantlar', 'Tenants', 'Tenants') + '</h1><p>' + L('Tüm kayıtlı işletmeler ve özet sayılar.', 'All provisioned businesses.', 'Negocios registrados.') + '</div>' +
      '<button class="btn accent" data-nav="provision">＋ ' + L('Yeni Tenant', 'New Tenant', 'Nuevo tenant') + '</button></div>' +
      '<div class="grid grid-2">' + db.platformTenants.map(function (t) {
        return '<div class="card"><div class="row wrap"><h3>' + esc(t.name) + '</h3><span class="badge info">' + esc(t.defaultLocale.toUpperCase()) + '</span></div>' +
          '<div class="kv"><span>' + L('Ülke / Kurulum', 'Country / Created', 'País / Alta') + '</span><strong>' + esc(t.country) + ' · ' + esc(t.createdAt) + '</strong></div>' +
          '<div class="kv"><span>' + L('Şube / Kullanıcı', 'Locations / Users', 'Sedes / Usuarios') + '</span><strong>' + t.locations + ' / ' + t.activeUsers + '</strong></div>' +
          '<div class="kv"><span>' + L('Açık ziyaret', 'Open visits', 'Visitas abiertas') + '</span><strong>' + t.openVisits + '</strong></div>' +
          '<div class="actions" style="margin-top:10px"><button class="btn soft sm" data-act="open-support" data-id="' + t.id + '">🛡 ' + L('Destek Aç', 'Support', 'Soporte') + '</button></div></div>';
      }).join('') + '</div>';
  }

  function viewProvision() {
    if (state.handoff) {
      return '<div class="page-head"><div><h1>' + L('Geçici Parola Teslimi', 'Temporary Password Handoff', 'Entrega de contraseña') + '</h1><p>' + L('İlk Tenant Admin ilk girişte şifresini değiştirmeye zorlanır.', 'First admin must change password on login.', 'Cambio obligatorio al entrar.') + '</p></div></div>' +
        '<div class="card"><div class="callout ok"><strong>' + esc(state.handoff.name) + '</strong> ' + L('oluşturuldu.', 'provisioned.', 'creado.') + '</div>' +
        '<div class="kv"><span>' + L('Kullanıcı adı', 'Login', 'Usuario') + '</span><strong>' + esc(state.handoff.adminLogin) + '</strong></div>' +
        '<div class="kv"><span>' + L('Geçici parola (demo)', 'Temp password (demo)', 'Contraseña (demo)') + '</span><strong>DEMO-ONLY-TEMP-PASS</strong></div>' +
        '<div class="actions" style="margin-top:12px"><button class="btn accent" data-act="handoff-done">' + L('Teslim Tamamlandı ✓', 'Handoff Complete ✓', 'Completado ✓') + '</button></div></div>';
    }
    return '<div class="page-head"><div><h1>' + L('Yeni Tenant ve İlk Admin', 'Provision Tenant & First Admin', 'Crear tenant y primer admin') + '</h1><p>' + L('Platform kimliği hiçbir zaman tenant rolüne dönüştürülmez.', 'Platform identity never becomes a tenant role.', 'Identidades separadas.') + '</p></div></div>' +
      '<div class="card"><form class="form" data-form="provision">' +
        '<div class="form-2"><div class="field"><label>' + L('Tenant Adı *', 'Tenant Name *', 'Nombre *') + '</label><input name="name" required placeholder="e.g. EcoDrive Ankara" /></div><div class="field"><label>' + L('İlk Şube *', 'Initial Location *', 'Sede inicial *') + '</label><input name="location" required placeholder="Ankara · Çankaya" /></div></div>' +
        '<div class="form-2"><div class="field"><label>' + L('İlk Admin Ad Soyad *', 'Admin Full Name *', 'Nombre admin *') + '</label><input name="adminName" required /></div><div class="field"><label>' + L('Admin Kullanıcı Adı *', 'Admin Login *', 'Usuario admin *') + '</label><input name="adminLogin" required /></div></div>' +
        '<div class="form-2"><div class="field"><label>' + L('Ülke kodu', 'Country', 'País') + '</label><input name="country" value="TR" required /></div><div class="field"><label>' + L('Varsayılan Dil', 'Default Locale', 'Idioma') + '</label><select name="locale"><option value="tr">Türkçe</option><option value="en">English</option><option value="es">Español</option></select></div></div>' +
        '<button class="btn accent" type="submit" style="justify-self:start">' + L('Tenant Oluştur', 'Create Tenant', 'Crear tenant') + '</button></form></div>';
  }

  function viewSupport() {
    var cur = db.platformTenants.find(function (t) { return t.id === state.supportTenant; }) || db.platformTenants[0];
    return '<div class="page-head"><div><h1>' + L('Gerekçeli Destek Oturumu', 'Reasoned Support Session', 'Sesión de soporte') + '</h1><p>' + L('Sadece salt okunur özet görüntülenir; her okuma audit izine yazılır.', 'Read-only summary only; every read is audited.', 'Solo lectura y auditado.') + '</p></div></div>' +
      '<div class="card"><form class="form" data-form="support">' +
        '<div class="form-2"><div class="field"><label>Tenant</label><select name="tenantId">' + db.platformTenants.map(function (t) { return '<option value="' + t.id + '"' + (t.id === state.supportTenant ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>' + L('Süre', 'Duration', 'Duración') + '</label><select name="minutes"><option value="15">15 dk</option><option value="30" selected>30 dk</option><option value="60">60 dk</option></select></div></div>' +
        '<div class="field"><label>' + L('Destek Gerekçesi *', 'Reason *', 'Motivo *') + '</label><textarea name="reason" required placeholder="' + esc(L('Örn: Müşteri giriş sorunu incelemesi', 'e.g. Investigating sign-in issue', 'Ej: Revisión acceso')) + '">' + esc(state.supportReason) + '</textarea></div>' +
        '<button class="btn accent" type="submit" style="justify-self:start">🛡 ' + L('Salt Okunur Oturum Aç', 'Open Read-Only Session', 'Abrir sesión') + '</button></form></div>' +
      (state.supportActive ? '<div class="card"><div class="row wrap"><h3>' + L('Aktif Oturum: ', 'Active Session: ', 'Sesión: ') + esc(cur.name) + '</h3><span class="badge warn">' + L('Salt Okunur · ', 'Read-Only · ', 'Solo lectura · ') + esc(state.supportMinutes) + ' dk</span></div>' +
        '<p class="small muted" style="margin:6px 0 12px">' + L('Gerekçe', 'Reason', 'Motivo') + ': ' + esc(state.supportReason) + '</p>' +
        '<div class="actions"><button class="btn soft sm" data-act="support-read">' + L('Tenant Özetini Oku (Audit’li)', 'Read Tenant Summary (Audited)', 'Leer resumen') + '</button><button class="btn danger sm" data-act="support-end">' + L('Oturumu Kapat', 'End Session', 'Cerrar sesión') + '</button></div>' +
        (state.supportSummary ? '<div class="callout ok" style="margin-top:12px"><strong>' + esc(state.supportSummary.name) + '</strong> — ' + state.supportSummary.locations + ' ' + L('şube', 'locations', 'sedes') + ' · ' + state.supportSummary.activeUsers + ' ' + L('kullanıcı', 'users', 'usuarios') + ' · ' + state.supportSummary.openVisits + ' ' + L('açık ziyaret', 'open visits', 'visitas abiertas') + '</div>' : '') + '</div>' : '') +
      (db.supportLogs.length ? '<div class="card flat"><h3 style="margin-bottom:10px">' + L('Denetim Kayıtları (Support Reads)', 'Support Read Audit', 'Auditoría de soporte') + '</h3><div class="stack">' + db.supportLogs.map(function (l) {
        return '<div class="item-card"><div class="row wrap"><strong>' + esc(l.tenant) + '</strong><span class="small muted">' + fmtDate(l.at, state.lang) + '</span></div><div class="small muted">' + esc(l.reason) + '</div></div>';
      }).join('') + '</div></div>' : '');
  }

  function render() {
    document.documentElement.lang = state.lang;
    if (!state.authed) {
      document.getElementById('root').innerHTML = viewLogin();
      return;
    }
    var body = state.view === 'overview' ? viewOverview()
      : state.view === 'tenants' ? viewTenants()
      : state.view === 'provision' ? viewProvision()
      : viewSupport();
    document.getElementById('root').innerHTML =
      '<div class="app">' + sidebarHtml() +
      '<div class="main"><header class="topbar"><div class="top-brand-mobile"><div class="brand-mark" style="background:#5fa8ff;color:#0a1f38">🛡</div><span>Platform</span></div><span class="chip">Platform Admin PWA · MFA</span>' +
        '<div class="top-right"><select class="top-select" id="lang-select"><option value="tr"' + (state.lang === 'tr' ? ' selected' : '') + '>TR</option><option value="en"' + (state.lang === 'en' ? ' selected' : '') + '>EN</option><option value="es"' + (state.lang === 'es' ? ' selected' : '') + '>ES</option></select></div></header>' +
      '<main class="content"><div class="sim-note">' + L('Tasarım prototipi: Tüm veriler bellektedir; gerçek MFA veya API yoktur.', 'Design prototype: In-memory only; no real MFA or API.', 'Prototipo en memoria.') + '</div>' + body + '</main>' +
      bottomNavHtml() + '</div></div>' + (state.toast ? '<div class="toast">' + esc(state.toast) + '</div>' : '');
  }

  document.addEventListener('click', function (ev) {
    var nav = ev.target.closest('[data-nav]');
    if (nav) { state.view = nav.dataset.nav; render(); window.scrollTo(0, 0); return; }
    var el = ev.target.closest('[data-act]');
    if (!el) return;
    var act = el.dataset.act;
    if (act === 'logout') { state.authed = false; state.loginStep = 0; render(); return; }
    if (act === 'open-support') { state.supportTenant = el.dataset.id; state.supportSummary = null; state.view = 'support'; render(); return; }
    if (act === 'handoff-done') { state.handoff = null; state.view = 'tenants'; render(); return; }
    if (act === 'support-read') {
      var cur = db.platformTenants.find(function (t) { return t.id === state.supportTenant; });
      if (cur) {
        state.supportSummary = cur;
        db.supportLogs.unshift({ tenant: cur.name, reason: state.supportReason, at: new Date().toISOString() });
        toast(L('Destek okuması audit izine yazıldı', 'Support read audited', 'Lectura auditada'));
      }
      return;
    }
    if (act === 'support-end') { state.supportActive = false; state.supportSummary = null; toast(L('Oturum kapatıldı', 'Session ended', 'Sesión cerrada')); return; }
  });

  document.addEventListener('change', function (ev) {
    if (ev.target.id === 'lang-select') { state.lang = ev.target.value; render(); }
  });

  document.addEventListener('submit', function (ev) {
    var form = ev.target.closest('[data-form]');
    if (!form) return;
    ev.preventDefault();
    var fd = Object.fromEntries(new FormData(form).entries());
    var kind = form.dataset.form;
    if (kind === 'login') { state.loginStep = 1; render(); return; }
    if (kind === 'mfa') { state.authed = true; state.view = 'overview'; render(); return; }
    if (kind === 'provision') {
      var nt = { id: 'T-0' + (db.platformTenants.length + 1), name: fd.name, country: fd.country.toUpperCase(), defaultLocale: fd.locale, locations: 1, activeUsers: 1, openVisits: 0, status: 'active', createdAt: new Date().toISOString().slice(0, 10) };
      db.platformTenants.unshift(nt);
      state.handoff = { name: fd.name, adminLogin: fd.adminLogin };
      toast(L('Tenant oluşturuldu', 'Tenant created', 'Tenant creado'));
      return;
    }
    if (kind === 'support') {
      state.supportTenant = fd.tenantId;
      state.supportMinutes = fd.minutes;
      state.supportReason = fd.reason;
      state.supportActive = true;
      state.supportSummary = null;
      toast(L('Salt okunur destek oturumu açıldı', 'Read-only session opened', 'Sesión abierta'));
      return;
    }
  });

  render();
})();
