(function () {
  'use strict';

  var db = window.GE_DATA;
  var esc = window.GE_UTIL.esc;
  var fmtDate = window.GE_UTIL.fmtDate;

  var state = {
    lang: 'tr',
    role: 'admin',
    location: 'istanbul',
    view: 'home',
    visitId: 'V-2408',
    visitTab: 'ops',
    visitFilter: 'all',
    appointmentFilter: 'all',
    customerId: 'C-101',
    vehicleFilter: '',
    historyVisitId: 'V-2408',
    customerSearch: '',
    historySearch: '',
    globalSearch: '',
    intakeStep: 0,
    intake: { customerId: '', vehicleId: '', plate: '', vin: '', km: '', kmReason: '', complaint: '', dropName: '', dropPhone: '', email: '', appointmentId: '' },
    ocrModal: null, // { field, stage, value }
    newApptModal: false,
    newCustModal: null, // 'person' | 'organization' | null
    newVehModal: false,
    closeMode: 'close',
    adminTab: 'users',
    auditSelected: 'AU-1005',
    toast: ''
  };

  function L(tr, en, es) { return state.lang === 'en' ? en : state.lang === 'es' ? es : tr; }
  function loc(id) { return db.locations.find(function (l) { return l.id === id; }) || db.locations[0]; }
  function cust(id) { return db.customers.find(function (c) { return c.id === id; }); }
  function veh(id) { return db.vehicles.find(function (v) { return v.id === id; }); }
  function visit(id) { return db.visits.find(function (v) { return v.id === id; }) || db.visits[0]; }
  function roleObj(id) { return db.roles.find(function (r) { return r.id === id; }) || db.roles[0]; }
  function isAdmin() { return state.role === 'admin'; }
  function canClose() { return state.role === 'chief' || state.role === 'admin'; }
  function canWriteVisit(v) { return v && v.status === 'open' && v.location === state.location; }
  function actorName() {
    var u = db.users.find(function (x) { return x.role === state.role; });
    return u ? u.name : 'Can Erdem';
  }
  function statusBadge(st) {
    var map = {
      open: ['ok', L('Açık', 'Open', 'Abierto')],
      closed: ['gray', L('Kapalı', 'Closed', 'Cerrado')],
      canceled: ['err', L('İptal', 'Canceled', 'Cancelado')],
      scheduled: ['warn', L('Planlı', 'Scheduled', 'Programada')],
      converted: ['ok', L('Kabul edildi', 'Checked in', 'Recibido')],
      draft: ['warn', L('Taslak', 'Draft', 'Borrador')],
      published: ['ok', L('Yayında', 'Published', 'Publicada')]
    };
    var row = map[st] || ['gray', st];
    return '<span class="badge ' + row[0] + '">' + esc(row[1]) + '</span>';
  }
  function toast(msg) {
    state.toast = msg;
    render();
    setTimeout(function () { if (state.toast === msg) { state.toast = ''; render(); } }, 2800);
  }
  function pushAudit(action, summary, visitId, target, before, after, reason) {
    db.audit.unshift({
      id: 'AU-' + Math.floor(1100 + Math.random() * 8800),
      action: action,
      actor: actorName(),
      visitId: visitId || '',
      target: target || visitId || '—',
      location: state.location,
      at: new Date().toISOString(),
      before: before || '—',
      after: after || '—',
      reason: reason || '—',
      summary: summary
    });
  }
  function go(view) {
    state.view = view;
    state.globalSearch = '';
    render();
    window.scrollTo(0, 0);
  }

  /* Navigation */
  function sidebarHtml() {
    var openCount = db.visits.filter(function (v) { return v.status === 'open'; }).length;
    var schedCount = db.appointments.filter(function (a) { return a.status === 'scheduled' && a.location === state.location; }).length;
    var activeKey = state.view === 'visit-detail' ? 'visits' : state.view;
    var ops = [
      ['home', '◉', L('Bugün', 'Today', 'Hoy'), ''],
      ['appointments', '◷', L('Randevular', 'Appointments', 'Citas'), schedCount || ''],
      ['intake', '＋', L('Araç Kabulü', 'Vehicle Intake', 'Recepción'), ''],
      ['visits', '⚙', L('Servis Ziyaretleri', 'Service Visits', 'Visitas'), openCount || ''],
      ['customers', '◎', L('Müşteri & Araç', 'Customers & Vehicles', 'Clientes y Vehículos'), ''],
      ['history', '↺', L('Servis Geçmişi', 'Service History', 'Historial'), '']
    ];
    var mgmt = [
      ['templates', '▤', L('Bakım Şablonları', 'Templates', 'Plantillas'), ''],
      ['admin', '⌘', L('Ekip & Lokasyon', 'Team & Locations', 'Equipo y Sedes'), ''],
      ['audit', '≡', L('Denetim İzi', 'Audit Log', 'Auditoría'), ''],
      ['trash', '✕', L('Çöp Kutusu', 'Trash', 'Papelera'), db.trash.length || '']
    ];
    function btn(row) {
      return '<button type="button" class="nav-btn ' + (activeKey === row[0] ? 'active' : '') + '" data-nav="' + row[0] + '">' +
        '<span class="nav-icon">' + row[1] + '</span><span>' + row[2] + '</span>' +
        (row[3] !== '' ? '<span class="nav-badge">' + row[3] + '</span>' : '') +
        '</button>';
    }
    return '<aside class="sidebar">' +
      '<div class="brand"><div class="brand-mark">↯</div><div><strong>Go Electric</strong><span>Service PWA</span></div></div>' +
      '<div class="nav-group"><div class="nav-label">' + L('Operasyon', 'Operations', 'Operaciones') + '</div>' + ops.map(btn).join('') + '</div>' +
      '<div class="nav-group"><div class="nav-label">' + L('Yönetim', 'Administration', 'Administración') + '</div>' + mgmt.map(btn).join('') + '</div>' +
      '<div class="side-footer">' +
        '<a href="index.html">← ' + L('Önizleme portalı', 'Preview launcher', 'Portal de vista previa') + '</a>' +
        '<a href="admin.html">' + L('Platform Admin PWA →', 'Platform Admin PWA →', 'Admin Plataforma PWA →') + '</a>' +
      '</div>' +
    '</aside>';
  }

  function bottomNavHtml() {
    var activeKey = state.view === 'visit-detail' ? 'visits' : state.view;
    var items = [
      ['home', '◉', L('Bugün', 'Today', 'Hoy')],
      ['appointments', '◷', L('Randevu', 'Appts', 'Citas')],
      ['intake', '＋', L('Kabul', 'Intake', 'Recepción')],
      ['visits', '⚙', L('Ziyaret', 'Visits', 'Visitas')],
      ['history', '↺', L('Geçmiş', 'History', 'Historial')]
    ];
    return '<nav class="bottom-nav" aria-label="Alt menü">' +
      items.map(function (row) {
        return '<button type="button" class="bnav-btn ' + (activeKey === row[0] ? 'active' : '') + '" data-nav="' + row[0] + '">' +
          '<span class="ico">' + row[1] + '</span><span>' + row[2] + '</span></button>';
      }).join('') +
    '</nav>';
  }

  function globalSearchHtml() {
    var q = state.globalSearch.trim();
    var ql = q.toLowerCase();
    var qDigits = q.replace(/\D/g, '');
    var panel = '';
    if (q.length > 0) {
      var vHits = db.vehicles.filter(function (v) { return [v.plate, v.vin, v.model, cust(v.customerId)?.name].join(' ').toLowerCase().includes(ql); }).slice(0, 4);
      var cHits = db.customers.filter(function (c) { return [c.name, c.phone, c.contact].join(' ').toLowerCase().includes(ql) || (qDigits.length >= 3 && c.phone.replace(/\D/g, '').includes(qDigits)); }).slice(0, 4);
      var visHits = db.visits.filter(function (x) { return [x.id, veh(x.vehicleId)?.plate, cust(x.customerId)?.name, x.complaint].join(' ').toLowerCase().includes(ql); }).slice(0, 3);
      var body = '';
      if (vHits.length) body += '<div class="gs-head">' + L('Araçlar', 'Vehicles', 'Vehículos') + '</div>' + vHits.map(function (v) {
        return '<button type="button" class="gs-row" data-act="gs-veh" data-id="' + v.id + '"><div><strong>' + esc(v.plate) + ' · ' + esc(v.model) + '</strong><span>' + esc(cust(v.customerId)?.name || '—') + (v.vin ? ' · ' + esc(v.vin) : '') + '</span></div><span class="badge ok">' + L('Geçmiş', 'History', 'Historial') + '</span></button>';
      }).join('');
      if (cHits.length) body += '<div class="gs-head">' + L('Müşteriler', 'Customers', 'Clientes') + '</div>' + cHits.map(function (c) {
        return '<button type="button" class="gs-row" data-act="gs-cust" data-id="' + c.id + '"><div><strong>' + esc(c.name) + '</strong><span>' + esc(c.phone) + (c.contact ? ' · ' + esc(c.contact) : '') + '</span></div><span class="badge gray">' + (c.kind === 'organization' ? L('Kurum', 'Org', 'Emp') : L('Kişi', 'Person', 'Per')) + '</span></button>';
      }).join('');
      if (visHits.length) body += '<div class="gs-head">' + L('Ziyaretler', 'Visits', 'Visitas') + '</div>' + visHits.map(function (x) {
        return '<button type="button" class="gs-row" data-act="gs-visit" data-id="' + x.id + '"><div><strong>' + esc(x.id) + ' · ' + esc(veh(x.vehicleId)?.plate || '—') + '</strong><span>' + esc(cust(x.customerId)?.name || '—') + '</span></div>' + statusBadge(x.status) + '</button>';
      }).join('');
      panel = '<div class="gsearch-panel">' + (body || '<div class="small muted" style="padding:14px;text-align:center">' + L('Sonuç bulunamadı.', 'No matches.', 'Sin resultados.') + '</div>') + '</div>';
    }
    return '<div class="gsearch"><span class="gsearch-icon">⌕</span><input id="global-search" type="search" autocomplete="off" placeholder="' + esc(L('Plaka, VIN, telefon veya müşteri ara (⌘K)', 'Search plate, VIN, phone or customer (⌘K)', 'Buscar matrícula, VIN, teléfono o cliente (⌘K)')) + '" value="' + esc(state.globalSearch) + '" />' + panel + '</div>';
  }

  function topbarHtml() {
    return '<header class="topbar">' +
      '<div class="top-brand-mobile"><div class="brand-mark">↯</div><span>Go Electric</span></div>' +
      globalSearchHtml() +
      '<div class="top-right">' +
        '<select class="top-select" id="loc-select" aria-label="' + esc(L('Aktif lokasyon', 'Active location', 'Sede activa')) + '">' +
          db.locations.map(function (l) { return '<option value="' + l.id + '"' + (l.id === state.location ? ' selected' : '') + '>' + esc(l.name) + '</option>'; }).join('') +
        '</select>' +
        '<select class="top-select" id="role-select" aria-label="' + esc(L('Rol önizleme', 'Role preview', 'Rol')) + '">' +
          db.roles.map(function (r) { return '<option value="' + r.id + '"' + (r.id === state.role ? ' selected' : '') + '>' + esc(r.label[state.lang]) + '</option>'; }).join('') +
        '</select>' +
        '<select class="top-select" id="lang-select" aria-label="' + esc(L('Dil', 'Language', 'Idioma')) + '">' +
          '<option value="tr"' + (state.lang === 'tr' ? ' selected' : '') + '>TR</option>' +
          '<option value="en"' + (state.lang === 'en' ? ' selected' : '') + '>EN</option>' +
          '<option value="es"' + (state.lang === 'es' ? ' selected' : '') + '>ES</option>' +
        '</select>' +
      '</div>' +
    '</header>';
  }

  /* Views */
  function viewHome() {
    var openHere = db.visits.filter(function (v) { return v.status === 'open' && v.location === state.location; });
    var apptsHere = db.appointments.filter(function (a) { return a.status === 'scheduled' && a.location === state.location; });
    var openAll = db.visits.filter(function (v) { return v.status === 'open'; }).length;

    return '<div class="page-head"><div><h1>' + L('Bugünün Özeti', 'Today Overview', 'Resumen de hoy') + '</h1><p>' + esc(loc(state.location).name) + ' · ' + esc(roleObj(state.role).label[state.lang]) + '</p></div>' +
      '<div class="actions"><button class="btn ghost" data-act="open-new-appt">＋ ' + L('Randevu', 'Appointment', 'Cita') + '</button><button class="btn accent" data-nav="intake">＋ ' + L('Araç Kabulü', 'Vehicle Intake', 'Recepción') + '</button></div></div>' +
      '<div class="grid grid-4">' +
        '<div class="card"><div class="kpi-label">' + L('Açık Ziyaret (bu şube)', 'Open Visits (here)', 'Visitas abiertas') + '</div><div class="kpi-val">' + openHere.length + '</div><div class="kpi-sub">' + esc(loc(state.location).name) + '</div></div>' +
        '<div class="card"><div class="kpi-label">' + L('Beklenen Randevu', 'Scheduled Appts', 'Citas programadas') + '</div><div class="kpi-val">' + apptsHere.length + '</div><div class="kpi-sub">' + L('Tek tıkla kabule aktar', 'One-tap check-in', 'Recepción rápida') + '</div></div>' +
        '<div class="card"><div class="kpi-label">' + L('Toplam Açık (tenant)', 'Total Open (tenant)', 'Total abiertas') + '</div><div class="kpi-val">' + openAll + '</div><div class="kpi-sub">' + L('Tüm şubeler okunabilir', 'All locations readable', 'Lectura global') + '</div></div>' +
        '<div class="card brand"><div class="kpi-label" style="color:rgba(255,255,255,.72)">' + L('Kayıtlı Araç / Müşteri', 'Vehicles / Customers', 'Vehículos / Clientes') + '</div><div class="kpi-val">' + db.vehicles.length + ' / ' + db.customers.length + '</div><div class="kpi-sub" style="color:var(--accent)">⌘K ' + L('ile anında bul', 'instant search', 'búsqueda rápida') + '</div></div>' +
      '</div>' +
      '<div class="split">' +
        '<div class="card"><div class="row wrap" style="margin-bottom:12px"><h2>' + L('Beklenen Randevular', 'Upcoming Appointments', 'Próximas citas') + '</h2><button class="btn ghost sm" data-nav="appointments">' + L('Tümü →', 'All →', 'Todas →') + '</button></div>' +
          '<div class="stack">' + (apptsHere.length ? apptsHere.map(function (a) {
            return '<div class="item-card"><div class="row wrap"><strong>' + esc(a.name) + (a.plate ? ' · ' + esc(a.plate) : '') + '</strong>' + statusBadge(a.status) + '</div>' +
              '<div class="item-meta"><span>' + esc(a.local.replace('T', ' ')) + '</span><span>·</span><span>' + esc(a.phone) + '</span></div>' +
              '<p class="small">' + esc(a.reason) + '</p>' +
              '<div class="actions"><button class="btn accent sm" data-act="appt-checkin" data-id="' + a.id + '">' + L('Araç Geldi → Kabul', 'Arrived → Check-in', 'Llegó → Recepción') + '</button></div></div>';
          }).join('') : '<div class="small muted">' + L('Bu şubede beklenen randevu yok.', 'No scheduled appointments here.', 'Sin citas pendientes.') + '</div>') + '</div></div>' +
        '<div class="card"><div class="row wrap" style="margin-bottom:12px"><h2>' + L('Açık Ziyaretler', 'Open Visits', 'Visitas abiertas') + '</h2><button class="btn ghost sm" data-nav="visits">' + L('Tümü →', 'All →', 'Todas →') + '</button></div>' +
          '<div class="stack">' + db.visits.filter(function (v) { return v.status === 'open'; }).map(function (v) {
            var vo = veh(v.vehicleId);
            return '<div class="item-card"><div class="row wrap"><strong>' + esc(vo?.plate || '—') + ' · ' + esc(v.id) + '</strong><span class="badge ' + (v.location === state.location ? 'ok' : 'gray') + '">' + esc(loc(v.location).name) + '</span></div>' +
              '<div class="item-meta"><span>' + esc(cust(v.customerId)?.name || '—') + '</span><span>·</span><span>' + Number(v.km || 0).toLocaleString() + ' km</span></div>' +
              '<p class="small">' + esc(v.complaint) + '</p>' +
              '<div class="actions"><button class="btn soft sm" data-act="open-visit" data-id="' + v.id + '">' + L('Detayı aç →', 'Open →', 'Abrir →') + '</button></div></div>';
          }).join('') + '</div></div>' +
      '</div>';
  }

  function viewAppointments() {
    var rows = db.appointments.filter(function (a) { return state.appointmentFilter === 'all' || a.location === state.appointmentFilter; });
    return '<div class="page-head"><div><h1>' + L('Randevular', 'Appointments', 'Citas') + '</h1><p>' + L('Lokasyon yerel saati ve IANA dilimiyle planlanır; araç gelince tek tıkla kabule aktarılır.', 'Scheduled in location local time; one-tap check-in on arrival.', 'Programadas en hora local; recepción en un clic.') + '</p></div>' +
      '<button class="btn accent" data-act="open-new-appt">＋ ' + L('Yeni Randevu', 'New Appointment', 'Nueva cita') + '</button></div>' +
      '<div class="gap">' +
        [['all', L('Tüm şubeler', 'All locations', 'Todas')]].concat(db.locations.map(function (l) { return [l.id, l.name]; })).map(function (pair) {
          return '<button type="button" class="pill-btn ' + (state.appointmentFilter === pair[0] ? 'active' : '') + '" data-act="appt-filter" data-val="' + pair[0] + '">' + esc(pair[1]) + '</button>';
        }).join('') +
      '</div>' +
      '<div class="grid grid-2">' + rows.map(function (a) {
        var canArrive = a.status === 'scheduled' && a.location === state.location;
        return '<div class="item-card"><div class="row wrap"><strong>' + esc(a.name) + '</strong>' + statusBadge(a.status) + '</div>' +
          '<div class="item-meta"><span>◷ ' + esc(a.local.replace('T', ' ')) + ' (' + esc(loc(a.location).zone) + ')</span><span>·</span><span>' + esc(loc(a.location).name) + '</span></div>' +
          '<div class="item-meta"><span>' + esc(a.phone) + '</span>' + (a.plate ? '<span>·</span><strong>' + esc(a.plate) + '</strong>' : '') + '</div>' +
          '<p class="small">' + esc(a.reason) + '</p>' +
          '<div class="actions">' +
            (canArrive ? '<button class="btn accent sm" data-act="appt-checkin" data-id="' + a.id + '">' + L('Araç Geldi → Kabul', 'Arrived → Check-in', 'Llegó → Recepción') + '</button>' : '') +
            (a.status === 'scheduled' ? '<button class="btn danger sm" data-act="appt-cancel" data-id="' + a.id + '">' + L('İptal', 'Cancel', 'Cancelar') + '</button>' : '') +
          '</div></div>';
      }).join('') + '</div>';
  }

  function viewIntake() {
    var steps = [L('Müşteri & Araç', 'Customer & Vehicle', 'Cliente y Vehículo'), L('Km & Şikayet', 'Odometer & Issue', 'Km y Motivo'), L('Teslim Eden', 'Drop-off Person', 'Entrega'), L('Özet & Açılış', 'Review & Open', 'Resumen')];
    var d = state.intake;
    var body = '';
    if (state.intakeStep === 0) {
      body = '<form class="form" data-form="intake">' +
        (d.appointmentId ? '<div class="callout ok">' + L('Randevudan aktarıldı', 'Carried from appointment', 'Importado de cita') + ': <strong>' + esc(d.appointmentId) + '</strong></div>' : '') +
        '<div class="form-2">' +
          '<div class="field"><label>' + L('Müşteri *', 'Customer *', 'Cliente *') + '</label><select name="customerId" required><option value="">' + L('Seçiniz...', 'Select...', 'Elegir...') + '</option>' + db.customers.map(function (c) { return '<option value="' + c.id + '"' + (d.customerId === c.id ? ' selected' : '') + '>' + esc(c.name) + ' · ' + esc(c.phone) + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>' + L('Araç *', 'Vehicle *', 'Vehículo *') + '</label><select name="vehicleId" required><option value="">' + L('Seçiniz...', 'Select...', 'Elegir...') + '</option>' + db.vehicles.map(function (v) { return '<option value="' + v.id + '"' + (d.vehicleId === v.id ? ' selected' : '') + '>' + esc(v.plate) + ' · ' + esc(v.model) + '</option>'; }).join('') + '</select></div>' +
        '</div>' +
        '<div class="actions"><button type="submit" class="btn accent">' + L('Devam Et →', 'Continue →', 'Continuar →') + '</button><button type="button" class="btn ghost" data-act="open-new-cust" data-kind="person">＋ ' + L('Yeni Müşteri', 'New Customer', 'Nuevo cliente') + '</button><button type="button" class="btn ghost" data-act="open-new-veh">＋ ' + L('Yeni Araç', 'New Vehicle', 'Nuevo vehículo') + '</button></div></form>';
    } else if (state.intakeStep === 1) {
      var vObj = veh(d.vehicleId);
      body = '<form class="form" data-form="intake">' +
        '<div class="form-2">' +
          '<div class="field"><label>' + L('Plaka *', 'Plate *', 'Matrícula *') + '</label><input name="plate" required value="' + esc(d.plate || vObj?.plate || '') + '" /><button type="button" class="btn soft sm" style="justify-self:start" data-act="open-ocr" data-field="plate">📷 ' + L('Kamera / OCR Dene', 'Try Camera / OCR', 'Cámara / OCR') + '</button></div>' +
          '<div class="field"><label>VIN (' + L('opsiyonel', 'optional', 'opcional') + ')</label><input name="vin" value="' + esc(d.vin || vObj?.vin || '') + '" /><button type="button" class="btn soft sm" style="justify-self:start" data-act="open-ocr" data-field="vin">📷 ' + L('VIN Oku (OCR)', 'Scan VIN (OCR)', 'Leer VIN') + '</button></div>' +
        '</div>' +
        '<div class="form-2">' +
          '<div class="field"><label>' + L('Kilometre', 'Odometer (km)', 'Kilometraje') + '</label><input name="km" type="number" min="0" value="' + esc(d.km || vObj?.km || '') + '" /><button type="button" class="btn soft sm" style="justify-self:start" data-act="open-ocr" data-field="km">📷 ' + L('Km Oku (OCR)', 'Scan Odometer', 'Leer km') + '</button></div>' +
          '<div class="field"><label>' + L('Km okunamıyorsa nedeni', 'Reason if unavailable', 'Motivo si no disponible') + '</label><input name="kmReason" value="' + esc(d.kmReason || '') + '" /></div>' +
        '</div>' +
        '<div class="field"><label>' + L('Şikayet / Geliş Nedeni *', 'Complaint / Reason *', 'Motivo *') + '</label><textarea name="complaint" required>' + esc(d.complaint || '') + '</textarea></div>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="intake-prev">← ' + L('Geri', 'Back', 'Atrás') + '</button><button type="submit" class="btn accent">' + L('Devam Et →', 'Continue →', 'Continuar →') + '</button></div></form>';
    } else if (state.intakeStep === 2) {
      var co = cust(d.customerId);
      body = '<form class="form" data-form="intake">' +
        '<div class="form-2">' +
          '<div class="field"><label>' + L('Aracı teslim eden ad soyad *', 'Drop-off full name *', 'Quien entrega *') + '</label><input name="dropName" required value="' + esc(d.dropName || co?.contact || co?.name || '') + '" /></div>' +
          '<div class="field"><label>' + L('Telefon *', 'Phone *', 'Teléfono *') + '</label><input name="dropPhone" type="tel" required value="' + esc(d.dropPhone || co?.phone || '') + '" /></div>' +
        '</div>' +
        '<div class="field"><label>' + L('Kabul Fotoğrafı (opsiyonel)', 'Intake Photo (optional)', 'Foto de recepción (opcional)') + '</label><input type="file" accept="image/*" capture="environment" /></div>' +
        '<div class="actions"><button type="button" class="btn ghost" data-act="intake-prev">← ' + L('Geri', 'Back', 'Atrás') + '</button><button type="submit" class="btn accent">' + L('Özeti Gör →', 'Review →', 'Revisar →') + '</button></div></form>';
    } else {
      body = '<div class="card flat soft">' +
        '<div class="kv"><span>' + L('Şube (sabit)', 'Location (fixed)', 'Sede (fija)') + '</span><strong>' + esc(loc(state.location).name) + '</strong></div>' +
        '<div class="kv"><span>' + L('Müşteri', 'Customer', 'Cliente') + '</span><strong>' + esc(cust(d.customerId)?.name || '—') + '</strong></div>' +
        '<div class="kv"><span>' + L('Araç', 'Vehicle', 'Vehículo') + '</span><strong>' + esc(d.plate || veh(d.vehicleId)?.plate || '—') + '</strong></div>' +
        '<div class="kv"><span>' + L('Kilometre', 'Odometer', 'Kilometraje') + '</span><strong>' + esc(d.km || d.kmReason || '—') + '</strong></div>' +
        '<div class="kv"><span>' + L('Şikayet', 'Complaint', 'Motivo') + '</span><strong>' + esc(d.complaint || '—') + '</strong></div>' +
        '<div class="kv"><span>' + L('Teslim eden', 'Drop-off', 'Entrega') + '</span><strong>' + esc(d.dropName) + ' · ' + esc(d.dropPhone) + '</strong></div>' +
      '</div>' +
      '<div class="callout">' + L('Kabul eden personel ve UTC zamanı sunucu tarafından otomatik kaydedilir.', 'Receiving staff and UTC timestamp are recorded by the server.', 'El empleado y la hora UTC se registran en el servidor.') + '</div>' +
      '<div class="actions"><button type="button" class="btn ghost" data-act="intake-prev">← ' + L('Geri', 'Back', 'Atrás') + '</button><button type="button" class="btn accent" data-act="intake-confirm">' + L('Servis Ziyaretini Aç ✓', 'Open Service Visit ✓', 'Abrir visita ✓') + '</button></div>';
    }
    return '<div class="page-head"><div><h1>' + L('Araç Kabulü', 'Vehicle Intake', 'Recepción del vehículo') + '</h1><p>' + L('Randevulu veya randevusuz tüm girişler tek akışla açılır.', 'Appointments and walk-ins use the same flow.', 'Con o sin cita, mismo flujo.') + '</p></div></div>' +
      '<div class="card"><div class="stepper" style="margin-bottom:16px">' + steps.map(function (s, i) { return '<span class="step ' + (i === state.intakeStep ? 'active' : i < state.intakeStep ? 'done' : '') + '">' + (i + 1) + '. ' + s + '</span>'; }).join('') + '</div>' + body + '</div>';
  }

  function viewVisits() {
    var list = db.visits.filter(function (v) { return state.visitFilter === 'all' || v.status === state.visitFilter; });
    return '<div class="page-head"><div><h1>' + L('Servis Ziyaretleri', 'Service Visits', 'Visitas de servicio') + '</h1><p>' + L('Tüm şubeler okunabilir; düzenleme sadece aktif şubenizdeki açık ziyaretlerde açıktır.', 'All locations are readable; edits apply to open visits at your active location.', 'Todas las sedes son visibles; edición solo en la sede activa.') + '</p></div>' +
      '<button class="btn accent" data-nav="intake">＋ ' + L('Yeni Kabul', 'New Intake', 'Nueva recepción') + '</button></div>' +
      '<div class="gap">' + [['all', L('Tümü', 'All', 'Todas')], ['open', L('Açık', 'Open', 'Abiertas')], ['closed', L('Kapalı', 'Closed', 'Cerradas')], ['canceled', L('İptal', 'Canceled', 'Canceladas')]].map(function (p) {
        return '<button type="button" class="pill-btn ' + (state.visitFilter === p[0] ? 'active' : '') + '" data-act="visit-filter" data-val="' + p[0] + '">' + p[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="grid grid-2">' + list.map(function (v) {
        var vo = veh(v.vehicleId);
        return '<div class="item-card"><div class="row wrap"><strong>' + esc(vo?.plate || '—') + ' · ' + esc(v.id) + '</strong>' + statusBadge(v.status) + '</div>' +
          '<div class="item-meta"><span>' + esc(cust(v.customerId)?.name || '—') + '</span><span>·</span><span>' + esc(loc(v.location).name) + '</span><span>·</span><span>' + fmtDate(v.opened, state.lang) + '</span></div>' +
          '<p class="small">' + esc(v.complaint) + '</p>' +
          '<div class="gap"><span class="badge gray">' + v.ops.length + ' ' + L('işlem', 'ops', 'ops') + '</span><span class="badge gray">' + v.parts.length + ' ' + L('parça', 'parts', 'piezas') + '</span><span class="badge gray">' + v.media.length + ' ' + L('foto', 'photos', 'fotos') + '</span></div>' +
          '<div class="actions"><button class="btn soft sm" data-act="open-visit" data-id="' + v.id + '">' + L('Ziyaret Detayı →', 'Open Visit →', 'Abrir visita →') + '</button></div></div>';
      }).join('') + '</div>';
  }

  function viewVisitDetail() {
    var v = visit(state.visitId);
    var vo = veh(v.vehicleId);
    var editable = canWriteVisit(v);
    var tabHtml = '';
    var pendingItems = [];
    v.ops.forEach(function (op) { (op.items || []).forEach(function (it) { if (it.status === 'pending') pendingItems.push(it.label); }); });

    if (state.visitTab === 'ops') {
      tabHtml = '<div class="stack">' +
        v.ops.map(function (op, opIdx) {
          var items = op.items || [];
          var done = items.filter(function (i) { return i.status !== 'pending'; }).length;
          var pct = items.length ? Math.round((done / items.length) * 100) : 100;
          return '<div class="card flat"><div class="row wrap"><div><h3>' + esc(op.title) + '</h3><div class="item-meta"><span>' + esc(op.actor) + '</span><span>·</span><span>' + fmtDate(op.at, state.lang) + '</span></div></div><span class="badge ' + (op.type === 'maintenance' ? 'ok' : 'gray') + '">' + (op.type === 'maintenance' ? L('Bakım', 'Maintenance', 'Mantenimiento') : L('Serbest', 'Free', 'Libre')) + '</span></div>' +
            (op.note ? '<p class="small muted" style="margin-top:8px">' + esc(op.note) + '</p>' : '') +
            (items.length ? '<div style="margin:12px 0"><div class="row small" style="margin-bottom:4px"><strong>' + done + '/' + items.length + ' ' + L('tamamlandı', 'completed', 'completados') + '</strong><span>%' + pct + '</span></div><div class="progress"><span style="width:' + pct + '%"></span></div></div>' +
              '<div class="stack">' + items.map(function (it, idx) {
                return '<div class="check-row"><div class="row wrap"><strong class="small">' + esc(it.label) + '</strong>' +
                  '<div class="seg">' +
                    '<button type="button" class="' + (it.status === 'pending' ? 'active pending' : '') + '" data-act="chk" data-op="' + opIdx + '" data-i="' + idx + '" data-st="pending"' + (editable ? '' : ' disabled') + '>' + L('Bekliyor', 'Pending', 'Pendiente') + '</button>' +
                    '<button type="button" class="' + (it.status === 'done' ? 'active done' : '') + '" data-act="chk" data-op="' + opIdx + '" data-i="' + idx + '" data-st="done"' + (editable ? '' : ' disabled') + '>' + L('Yapıldı', 'Done', 'Hecho') + '</button>' +
                    '<button type="button" class="' + (it.status === 'na' ? 'active na' : '') + '" data-act="chk" data-op="' + opIdx + '" data-i="' + idx + '" data-st="na"' + (editable ? '' : ' disabled') + '>' + L('Uygulanmaz', 'N/A', 'N/A') + '</button>' +
                  '</div></div>' +
                  (it.status === 'na' ? '<input placeholder="' + esc(L('Uygulanmaz gerekçesi...', 'Reason for N/A...', 'Motivo...')) + '" value="' + esc(it.reason || '') + '" data-na-op="' + opIdx + '" data-na-i="' + idx + '"' + (editable ? '' : ' disabled') + ' />' : '') +
                  (it.actor ? '<span class="hint">' + esc(it.actor) + ' · ' + fmtDate(it.at, state.lang) + '</span>' : '') +
                '</div>';
              }).join('') + '</div>' : '') +
          '</div>';
        }).join('') +
        (editable ? '<div class="card flat soft"><h3 style="margin-bottom:10px">' + L('Hızlı İşlem Ekle', 'Add Operation', 'Añadir operación') + '</h3>' +
          '<form class="form" data-form="add-free-op"><div class="form-2"><div class="field"><label>' + L('Başlık *', 'Title *', 'Título *') + '</label><input name="title" required placeholder="' + esc(L('Örn: Şarj soketi temizliği', 'e.g. Charge port cleaning', 'Ej: Limpieza puerto')) + '" /></div><div class="field"><label>' + L('Not *', 'Note *', 'Nota *') + '</label><input name="note" required placeholder="' + esc(L('Kısa açıklama', 'Short note', 'Nota breve')) + '" /></div></div><button type="submit" class="btn accent sm" style="justify-self:start">＋ ' + L('Serbest İşlem Ekle', 'Add Free Operation', 'Añadir operación') + '</button></form></div>' : '') +
      '</div>';
    } else if (state.visitTab === 'parts') {
      tabHtml = '<div class="grid grid-2">' +
        '<div class="card flat"><h3 style="margin-bottom:10px">' + L('Değişen Parçalar', 'Replaced Parts', 'Piezas') + '</h3>' +
          '<div class="stack">' + (v.parts.length ? v.parts.map(function (p) { return '<div class="item-card"><div class="row"><strong>' + esc(p.name) + ' × ' + esc(p.qty) + '</strong><span class="badge gray">' + esc(p.code || '—') + '</span></div><span class="hint">' + esc(p.actor) + '</span></div>'; }).join('') : '<div class="small muted">' + L('Parça kaydı yok.', 'No parts recorded.', 'Sin piezas.') + '</div>') + '</div>' +
          (editable ? '<form class="form" data-form="add-part" style="margin-top:12px"><div class="form-2"><div class="field"><label>' + L('Parça adı *', 'Part name *', 'Nombre *') + '</label><input name="name" required /></div><div class="field"><label>' + L('Miktar *', 'Qty *', 'Cantidad *') + '</label><input name="qty" type="number" min="1" value="1" required /></div></div><div class="field"><label>' + L('Kod (opsiyonel)', 'Code (optional)', 'Código (opcional)') + '</label><input name="code" /></div><button class="btn soft sm" type="submit" style="justify-self:start">＋ ' + L('Parça Ekle', 'Add Part', 'Añadir pieza') + '</button></form>' : '') +
        '</div>' +
        '<div class="card flat"><h3 style="margin-bottom:10px">' + L('Fotoğraflar', 'Photos', 'Fotos') + '</h3>' +
          '<div class="stack">' + (v.media.length ? v.media.map(function (m) { return '<div class="item-card"><div class="row"><strong>▧ ' + esc(m.name) + '</strong><span class="badge gray">' + esc(m.target) + '</span></div><span class="hint">' + esc(m.actor) + ' · ' + fmtDate(m.at, state.lang) + '</span></div>'; }).join('') : '<div class="small muted">' + L('Fotoğraf yok.', 'No photos.', 'Sin fotos.') + '</div>') + '</div>' +
          (editable ? '<form class="form" data-form="add-media" style="margin-top:12px"><div class="field"><label>' + L('Bağlanacak yer', 'Attach to', 'Vincular a') + '</label><select name="target"><option value="Araç kabulü">' + L('Araç kabulü (genel)', 'Vehicle intake', 'Recepción') + '</option>' + v.ops.map(function (op) { return '<option value="' + esc(op.title) + '">' + L('İşlem: ', 'Op: ', 'Op: ') + esc(op.title) + '</option>'; }).join('') + '</select></div><div class="field"><input name="file" type="file" accept="image/*" required /></div><button class="btn soft sm" type="submit" style="justify-self:start">＋ ' + L('Fotoğraf Ekle', 'Add Photo', 'Añadir foto') + '</button></form>' : '') +
        '</div></div>';
    } else if (state.visitTab === 'timeline') {
      var events = db.audit.filter(function (a) { return a.visitId === v.id; });
      tabHtml = '<div class="card flat">' + (events.length ? '<div class="timeline">' + events.map(function (e) { return '<div class="tl-item"><strong>' + esc(e.summary) + '</strong><span>' + esc(e.actor) + ' · ' + fmtDate(e.at, state.lang) + '</span></div>'; }).join('') + '</div>' : '<div class="small muted">' + L('Henüz olay yok.', 'No events yet.', 'Sin eventos.') + '</div>') + '</div>';
    } else if (state.visitTab === 'close') {
      tabHtml = !editable ? '<div class="callout warn">' + L('Bu ziyaret kapalı veya başka şubeye ait olduğu için kilitlidir.', 'This visit is locked (closed or another location).', 'Visita bloqueada.') + '</div>'
        : !canClose() ? '<div class="callout warn">' + L('Kapatma/iptal için Şef veya Tenant Admin rolü gerekir.', 'Closing/canceling requires Chief or Tenant Admin role.', 'Requiere rol Jefe o Admin.') + '</div>'
        : '<div class="card flat"><div class="gap" style="margin-bottom:14px"><button type="button" class="pill-btn ' + (state.closeMode === 'close' ? 'active' : '') + '" data-act="close-mode" data-val="close">' + L('Teslim Ederek Kapat', 'Close & Handover', 'Cerrar y entregar') + '</button><button type="button" class="pill-btn ' + (state.closeMode === 'cancel' ? 'active' : '') + '" data-act="close-mode" data-val="cancel">' + L('İptal Et', 'Cancel Visit', 'Cancelar visita') + '</button></div>' +
          (state.closeMode === 'close'
            ? '<form class="form" data-form="close-visit">' +
                '<div class="callout">' + v.ops.length + ' ' + L('işlem', 'ops', 'ops') + ' · ' + v.parts.length + ' ' + L('parça', 'parts', 'piezas') + ' · ' + (pendingItems.length ? '<strong>' + pendingItems.length + ' ' + L('bekleyen madde var', 'pending items', 'pendientes') + '</strong>' : L('Bekleyen madde yok ✓', 'No pending items ✓', 'Sin pendientes ✓')) + '</div>' +
                '<div class="field"><label>' + L('Sonuç Özeti *', 'Result Summary *', 'Resumen *') + '</label><textarea name="result" required></textarea></div>' +
                (pendingItems.length ? '<div class="field"><label>' + L('Bekleyen Maddeler İçin Gerekçe *', 'Pending Items Reason *', 'Motivo pendientes *') + '</label><input name="pendingReason" required placeholder="' + esc(pendingItems.join(', ')) + '" /></div>' : '') +
                '<div class="field"><label>' + L('Aracı Teslim Alan Ad Soyad *', 'Pickup Person Full Name *', 'Quien recoge *') + '</label><input name="pickup" required value="' + esc(v.dropName) + '" /></div>' +
                '<button class="btn accent" type="submit" style="justify-self:start">' + L('Teslim Et ve Kilitle ✓', 'Handover & Lock ✓', 'Entregar y bloquear ✓') + '</button></form>'
            : '<form class="form" data-form="cancel-visit"><div class="field"><label>' + L('İptal Gerekçesi *', 'Cancellation Reason *', 'Motivo *') + '</label><textarea name="reason" required></textarea></div><button class="btn danger" type="submit" style="justify-self:start">' + L('Ziyareti İptal Et', 'Cancel Visit', 'Cancelar visita') + '</button></form>') +
        '</div>';
    }

    return '<div class="page-head"><div><button class="btn ghost sm" style="margin-bottom:8px" data-nav="visits">← ' + L('Ziyaret Listesi', 'Visits', 'Visitas') + '</button><h1>' + esc(vo?.plate || '—') + ' · ' + esc(v.id) + '</h1><p>' + esc(cust(v.customerId)?.name || '—') + ' · ' + esc(loc(v.location).name) + ' · ' + Number(v.km || 0).toLocaleString() + ' km</p></div>' +
      '<div class="gap">' + statusBadge(v.status) + '<button class="btn ghost sm" data-act="gs-veh" data-id="' + v.vehicleId + '">' + L('Servis Geçmişi', 'History', 'Historial') + '</button></div></div>' +
      (!editable ? '<div class="callout warn">' + L('Salt okunur görünüm. Düzenlemek için aktif şube eşleşmeli ve ziyaret açık olmalıdır.', 'Read-only view. Editing requires matching active location and open status.', 'Solo lectura.') + '</div>' : '') +
      '<div class="tabs">' +
        [['ops', L('İşlemler', 'Operations', 'Operaciones')], ['parts', L('Parça & Foto', 'Parts & Photos', 'Piezas y Fotos')], ['timeline', L('Zaman Çizelgesi', 'Timeline', 'Cronología')], ['close', L('Teslim / İptal', 'Handover / Cancel', 'Entrega / Cancelar')]].map(function (t) {
          return '<button type="button" class="tab ' + (state.visitTab === t[0] ? 'active' : '') + '" data-act="visit-tab" data-val="' + t[0] + '">' + t[1] + '</button>';
        }).join('') +
      '</div>' + tabHtml;
  }

  function viewCustomers() {
    var q = state.customerSearch.trim().toLowerCase();
    var cList = db.customers.filter(function (c) { return !q || [c.name, c.phone, c.contact, c.email].join(' ').toLowerCase().includes(q); });
    var vList = db.vehicles.filter(function (v) { return !q || [v.plate, v.vin, v.model, cust(v.customerId)?.name].join(' ').toLowerCase().includes(q); });
    return '<div class="page-head"><div><h1>' + L('Müşteri & Araçlar', 'Customers & Vehicles', 'Clientes y Vehículos') + '</h1><p>' + L('Tüm tenant içinde arayın; tek tıkla geçmişe gidin veya araç kabulü başlatın.', 'Search tenant-wide; jump to history or start intake in one tap.', 'Busca en todo el tenant.') + '</p></div>' +
      '<div class="actions"><button class="btn ghost" data-act="open-new-cust" data-kind="person">＋ ' + L('Müşteri', 'Customer', 'Cliente') + '</button><button class="btn accent" data-act="open-new-veh">＋ ' + L('Araç', 'Vehicle', 'Vehículo') + '</button></div></div>' +
      '<div class="field"><input id="cust-search" placeholder="' + esc(L('Plaka, VIN, telefon, müşteri veya kurum ara...', 'Search plate, VIN, phone, customer or org...', 'Buscar matrícula, VIN, teléfono...')) + '" value="' + esc(state.customerSearch) + '" /></div>' +
      '<div class="grid grid-2">' +
        '<div><h2 style="margin-bottom:10px">' + L('Araçlar', 'Vehicles', 'Vehículos') + ' (' + vList.length + ')</h2><div class="stack">' + vList.map(function (v) {
          return '<div class="item-card"><div class="row wrap"><strong>' + esc(v.plate) + '</strong><span class="badge gray">' + esc(v.model) + '</span></div>' +
            '<div class="item-meta"><span>' + esc(cust(v.customerId)?.name || '—') + '</span><span>·</span><span>VIN: ' + esc(v.vin || L('Eksik', 'Missing', 'Falta')) + '</span></div>' +
            '<div class="actions"><button class="btn soft sm" data-act="gs-veh" data-id="' + v.id + '">' + L('Geçmiş', 'History', 'Historial') + '</button><button class="btn accent sm" data-act="quick-intake-veh" data-id="' + v.id + '">＋ ' + L('Kabul', 'Intake', 'Recepción') + '</button></div></div>';
        }).join('') + '</div></div>' +
        '<div><h2 style="margin-bottom:10px">' + L('Müşteriler', 'Customers', 'Clientes') + ' (' + cList.length + ')</h2><div class="stack">' + cList.map(function (c) {
          return '<div class="item-card"><div class="row wrap"><strong>' + esc(c.name) + '</strong><span class="badge gray">' + (c.kind === 'organization' ? L('Kurum', 'Org', 'Emp') : L('Kişi', 'Person', 'Per')) + '</span></div>' +
            '<div class="item-meta"><span>' + esc(c.phone) + '</span>' + (c.contact ? '<span>·</span><span>' + esc(c.contact) + '</span>' : '') + '</div>' +
            '<div class="actions"><button class="btn soft sm" data-act="gs-cust" data-id="' + c.id + '">' + L('Geçmiş', 'History', 'Historial') + '</button></div></div>';
        }).join('') + '</div></div>' +
      '</div>';
  }

  function viewHistory() {
    var q = state.historySearch.trim().toLowerCase();
    var cObj = cust(state.customerId) || db.customers[0];
    if (q) {
      var vHit = db.vehicles.find(function (v) { return [v.plate, v.vin, v.model].join(' ').toLowerCase().includes(q); });
      var cHit = db.customers.find(function (c) { return [c.name, c.phone, c.contact].join(' ').toLowerCase().includes(q); });
      if (vHit) cObj = cust(vHit.customerId) || cObj;
      else if (cHit) cObj = cHit;
    }
    var vehs = db.vehicles.filter(function (v) { return v.customerId === cObj.id || v.prior === cObj.name; });
    var activeVeh = state.vehicleFilter && vehs.some(function (v) { return v.id === state.vehicleFilter; }) ? state.vehicleFilter : '';
    var visits = db.visits.filter(function (x) { return activeVeh ? x.vehicleId === activeVeh : x.customerId === cObj.id; }).sort(function (a, b) { return b.opened.localeCompare(a.opened); });
    var selVisit = visits.find(function (x) { return x.id === state.historyVisitId; }) || visits[0] || null;
    var tl = selVisit ? db.audit.filter(function (a) { return a.visitId === selVisit.id; }) : [];

    return '<div class="page-head"><div><h1>' + L('Servis Geçmişi', 'Service History', 'Historial de servicio') + '</h1><p>' + L('Tüm ziyaretler, yapılan işlemler, değişen parçalar ve zaman çizelgesi tek ekranda.', 'All visits, operations, parts and timeline at a glance.', 'Visitas, operaciones, piezas y cronología de un vistazo.') + '</p></div></div>' +
      '<div class="card"><div class="form-2">' +
        '<div class="field"><label>' + L('Hızlı Ara', 'Quick Search', 'Búsqueda rápida') + '</label><input id="hist-search" placeholder="' + esc(L('Plaka, VIN, telefon veya müşteri...', 'Plate, VIN, phone or customer...', 'Matrícula, VIN, teléfono...')) + '" value="' + esc(state.historySearch) + '" /></div>' +
        '<div class="field"><label>' + L('Müşteri Seç', 'Customer', 'Cliente') + '</label><select id="hist-cust">' + db.customers.map(function (c) { return '<option value="' + c.id + '"' + (c.id === cObj.id ? ' selected' : '') + '>' + esc(c.name) + ' · ' + esc(c.phone) + '</option>'; }).join('') + '</select></div>' +
      '</div>' +
      '<div class="gap" style="margin-top:12px">' +
        '<button type="button" class="pill-btn ' + (!activeVeh ? 'active' : '') + '" data-act="hist-veh" data-val="">' + L('Tüm Araçlar', 'All Vehicles', 'Todos') + ' (' + db.visits.filter(function (x) { return x.customerId === cObj.id; }).length + ')</button>' +
        vehs.map(function (v) { return '<button type="button" class="pill-btn ' + (activeVeh === v.id ? 'active' : '') + '" data-act="hist-veh" data-val="' + v.id + '">' + esc(v.plate) + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="split">' +
        '<div class="stack">' + (visits.length ? visits.map(function (x) {
          var isSel = selVisit && selVisit.id === x.id;
          return '<div class="item-card ' + (isSel ? 'selected' : '') + '">' +
            '<div class="row wrap"><div class="gap"><strong>' + esc(veh(x.vehicleId)?.plate || '—') + '</strong><span class="small muted">' + esc(x.id) + '</span>' + statusBadge(x.status) + '</div><span class="badge gray">' + esc(loc(x.location).name) + '</span></div>' +
            '<div class="item-meta"><span>' + fmtDate(x.opened, state.lang) + '</span><span>·</span><span>' + Number(x.km || 0).toLocaleString() + ' km</span></div>' +
            '<p class="small"><strong>' + L('Şikayet', 'Complaint', 'Motivo') + ':</strong> ' + esc(x.complaint) + '</p>' +
            (x.result ? '<p class="small"><strong>' + L('Sonuç', 'Result', 'Resultado') + ':</strong> ' + esc(x.result) + '</p>' : '') +
            (x.ops.length ? '<p class="small muted"><strong>' + L('İşlemler', 'Operations', 'Operaciones') + ':</strong> ' + x.ops.map(function (o) { return esc(o.title); }).join(', ') + '</p>' : '') +
            (x.parts.length ? '<p class="small muted"><strong>' + L('Parçalar', 'Parts', 'Piezas') + ':</strong> ' + x.parts.map(function (p) { return esc(p.name) + ' ×' + esc(p.qty); }).join(', ') + '</p>' : '') +
            '<div class="actions"><button class="btn ' + (isSel ? 'accent' : 'ghost') + ' sm" data-act="hist-pick" data-id="' + x.id + '">' + L('Olayları Göster', 'Show Timeline', 'Ver cronología') + '</button><button class="btn soft sm" data-act="open-visit" data-id="' + x.id + '">' + L('Ziyareti Aç →', 'Open Visit →', 'Abrir visita →') + '</button></div>' +
          '</div>';
        }).join('') : '<div class="card flat small muted">' + L('Bu araç/müşteri için servis ziyareti yok.', 'No visits found.', 'Sin visitas.') + '</div>') + '</div>' +
        '<div class="card flat"><h2 style="margin-bottom:12px">' + (selVisit ? L('Zaman Çizelgesi · ', 'Timeline · ', 'Cronología · ') + esc(selVisit.id) : L('Zaman Çizelgesi', 'Timeline', 'Cronología')) + '</h2>' +
          (tl.length ? '<div class="timeline">' + tl.map(function (e) { return '<div class="tl-item"><strong>' + esc(e.summary) + '</strong><span>' + esc(e.actor) + ' · ' + fmtDate(e.at, state.lang) + '</span></div>'; }).join('') + '</div>' : '<div class="small muted">' + L('Bu ziyarette henüz olay kaydı yok.', 'No timeline events.', 'Sin eventos.') + '</div>') +
        '</div>' +
      '</div>';
  }

  function viewTemplates() {
    return '<div class="page-head"><div><h1>' + L('Bakım Şablonları', 'Maintenance Templates', 'Plantillas') + '</h1><p>' + L('Yayımlanmış sürümler kilitlidir; değişiklik için yeni revizyon açılır.', 'Published revisions are frozen; changes create a new revision.', 'Versiones publicadas inmutables.') + '</p></div></div>' +
      '<div class="grid grid-2">' + db.templates.map(function (t) {
        return '<div class="card"><div class="row wrap"><div><h3>' + esc(t.title[state.lang]) + '</h3><div class="item-meta"><span>' + esc(t.code) + ' · v' + t.revision + '</span><span>·</span><span>' + t.suggestKm.toLocaleString() + ' km</span></div></div>' + statusBadge(t.status) + '</div>' +
          '<div class="stack" style="margin-top:12px">' + t.items.map(function (i, idx) { return '<div class="small">' + (idx + 1) + '. ' + esc(i[state.lang]) + '</div>'; }).join('') + '</div>' +
          (t.status === 'draft' && isAdmin() ? '<button class="btn accent sm" style="margin-top:12px" data-act="pub-tpl" data-id="' + t.id + '">' + L('Yayımla', 'Publish', 'Publicar') + '</button>' : '') +
        '</div>';
      }).join('') + '</div>';
  }

  function viewAdmin() {
    return '<div class="page-head"><div><h1>' + L('Ekip, Roller & Lokasyonlar', 'Team, Roles & Locations', 'Equipo, Roles y Sedes') + '</h1><p>' + L('Tenant yönetimi sadece bu işletmeye aittir. Son aktif Tenant Admin korunur.', 'Tenant-scoped administration. Last active Tenant Admin is protected.', 'Administración del tenant.') + '</p></div></div>' +
      '<div class="tabs">' + [['users', L('Kullanıcılar', 'Users', 'Usuarios')], ['roles', L('Roller', 'Roles', 'Roles')], ['locations', L('Şubeler', 'Locations', 'Sedes')]].map(function (t) {
        return '<button type="button" class="tab ' + (state.adminTab === t[0] ? 'active' : '') + '" data-act="admin-tab" data-val="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      (state.adminTab === 'users' ? '<div class="grid grid-2">' + db.users.map(function (u) {
        return '<div class="item-card"><div class="row"><strong>' + esc(u.name) + '</strong><span class="badge ok">' + esc(roleObj(u.role).label[state.lang]) + '</span></div>' +
          '<div class="item-meta"><span>@' + esc(u.login) + '</span><span>·</span><span>' + u.locations.map(function (id) { return loc(id).name; }).join(', ') + '</span></div></div>';
      }).join('') + '</div>'
        : state.adminTab === 'roles' ? '<div class="grid grid-2">' + db.roles.map(function (r) {
          return '<div class="item-card"><div class="row"><strong>' + esc(r.label[state.lang]) + '</strong><span class="badge gray">' + r.perms.length + ' ' + L('izin', 'perms', 'permisos') + '</span></div><p class="small muted">' + esc(r.perms.join(', ')) + '</p></div>';
        }).join('') + '</div>'
        : '<div class="grid grid-3">' + db.locations.map(function (l) {
          return '<div class="item-card"><div class="row"><strong>' + esc(l.name) + '</strong><span class="badge ok">' + L('Aktif', 'Active', 'Activa') + '</span></div><div class="item-meta"><span>' + esc(l.zone) + '</span></div></div>';
        }).join('') + '</div>');
  }

  function viewAudit() {
    if (!isAdmin()) return '<div class="callout warn">' + L('Denetim izini sadece Tenant Admin görüntüleyebilir.', 'Only Tenant Admin can view audit logs.', 'Solo Admin Tenant.') + '</div>';
    var sel = db.audit.find(function (a) { return a.id === state.auditSelected; }) || db.audit[0];
    return '<div class="page-head"><div><h1>' + L('Denetim İzi (Audit)', 'Audit Log', 'Auditoría') + '</h1><p>' + L('Değiştirilemez teknik olay kayıtları.', 'Immutable technical event stream.', 'Registro inmutable.') + '</p></div></div>' +
      '<div class="split"><div class="stack">' + db.audit.map(function (a) {
        return '<button type="button" class="item-card ' + (sel && sel.id === a.id ? 'selected' : '') + '" style="text-align:left" data-act="audit-pick" data-id="' + a.id + '">' +
          '<div class="row wrap"><strong>' + esc(a.action) + '</strong><span class="small muted">' + fmtDate(a.at, state.lang) + '</span></div>' +
          '<div class="item-meta"><span>' + esc(a.actor) + '</span><span>·</span><span>' + esc(a.target) + '</span></div></button>';
      }).join('') + '</div>' +
      (sel ? '<div class="card flat"><h2 style="margin-bottom:10px">' + esc(sel.action) + '</h2>' +
        '<div class="kv"><span>ID</span><strong>' + esc(sel.id) + '</strong></div>' +
        '<div class="kv"><span>' + L('Aktör', 'Actor', 'Actor') + '</span><strong>' + esc(sel.actor) + '</strong></div>' +
        '<div class="kv"><span>' + L('Özet', 'Summary', 'Resumen') + '</span><strong>' + esc(sel.summary) + '</strong></div>' +
        '<div class="kv"><span>' + L('Önce', 'Before', 'Antes') + '</span><strong>' + esc(sel.before) + '</strong></div>' +
        '<div class="kv"><span>' + L('Sonra', 'After', 'Después') + '</span><strong>' + esc(sel.after) + '</strong></div>' +
        '<div class="kv"><span>' + L('Gerekçe', 'Reason', 'Motivo') + '</span><strong>' + esc(sel.reason) + '</strong></div></div>' : '') + '</div>';
  }

  function viewTrash() {
    if (!isAdmin()) return '<div class="callout warn">' + L('Çöp kutusuna sadece Tenant Admin erişebilir.', 'Only Tenant Admin can access trash.', 'Solo Admin Tenant.') + '</div>';
    return '<div class="page-head"><div><h1>' + L('Çöp Kutusu', 'Trash', 'Papelera') + '</h1><p>' + L('Uygun silinmiş kayıtlar çakışma kontrolüyle geri yüklenebilir.', 'Restore eligible deleted records with conflict checks.', 'Restaura registros con control de conflictos.') + '</p></div></div>' +
      '<div class="stack">' + (db.trash.length ? db.trash.map(function (t) {
        return '<div class="item-card"><div class="row wrap"><strong>' + esc(t.label) + '</strong><span class="badge gray">' + esc(t.type) + '</span></div>' +
          '<div class="item-meta"><span>' + esc(t.deletedBy) + '</span><span>·</span><span>' + fmtDate(t.deletedAt, state.lang) + '</span></div>' +
          (t.conflict ? '<div class="callout warn">' + esc(t.conflict) + '</div>' : '') +
          '<div class="actions"><button class="btn accent sm" data-act="restore" data-id="' + t.id + '"' + (t.conflict ? ' disabled' : '') + '>' + L('Geri Yükle', 'Restore', 'Restaurar') + '</button></div></div>';
      }).join('') : '<div class="card flat small muted">' + L('Çöp kutusu boş.', 'Trash is empty.', 'Papelera vacía.') + '</div>') + '</div>';
  }

  /* Modals */
  function modalHtml() {
    if (state.ocrModal) {
      var m = state.ocrModal;
      var sample = m.field === 'vin' ? 'WVWZZZ1JZXW000321' : m.field === 'km' ? '42910' : '34 GE 482';
      return '<div class="modal-backdrop"><div class="modal"><h2>📷 ' + L('Kamera / OCR Simülasyonu', 'Camera / OCR Simulation', 'Cámara / OCR') + '</h2>' +
        (m.stage === 'start'
          ? '<p class="small muted">' + L('Sunucu tarafı OCR sonucu aday olarak döner; kaydetmeden önce onaylarsınız.', 'Server OCR proposes a candidate for your confirmation.', 'OCR propone un valor.') + '</p><div class="actions"><button class="btn accent" data-act="ocr-sim" data-val="' + sample + '">' + L('Okuma Başarılı (Aday)', 'Simulate Success', 'Éxito') + '</button><button class="btn ghost" data-act="ocr-fail">' + L('Okuma Hatası', 'Simulate Fail', 'Fallo') + '</button><button class="btn soft" data-act="modal-close">' + L('Kapat', 'Close', 'Cerrar') + '</button></div>'
          : m.stage === 'fail'
          ? '<div class="callout warn">' + L('OCR okuyamadı. Değeri elle girin.', 'OCR failed. Enter manually.', 'Fallo OCR.') + '</div><div class="actions"><button class="btn accent" data-act="modal-close">' + L('Elle Gir', 'Enter Manually', 'Manual') + '</button></div>'
          : '<div class="callout ok">' + L('Önerilen aday', 'Candidate', 'Candidato') + ': <strong>' + esc(m.value) + '</strong></div><form class="form" data-form="ocr-apply"><div class="field"><label>' + L('Onayla veya düzelt', 'Confirm or edit', 'Confirmar') + '</label><input name="val" required value="' + esc(m.value) + '" /></div><div class="actions"><button class="btn accent" type="submit">' + L('Uygula', 'Apply', 'Aplicar') + '</button><button class="btn ghost" type="button" data-act="modal-close">' + L('Vazgeç', 'Cancel', 'Cancelar') + '</button></div></form>') +
      '</div></div>';
    }
    if (state.newApptModal) {
      return '<div class="modal-backdrop"><div class="modal"><h2>' + L('Yeni Randevu', 'New Appointment', 'Nueva cita') + '</h2>' +
        '<form class="form" data-form="new-appt">' +
          '<div class="form-2"><div class="field"><label>' + L('Ad Soyad *', 'Name *', 'Nombre *') + '</label><input name="name" required /></div><div class="field"><label>' + L('Telefon *', 'Phone *', 'Teléfono *') + '</label><input name="phone" required /></div></div>' +
          '<div class="form-2"><div class="field"><label>' + L('Tarih/Saat *', 'Date/Time *', 'Fecha/Hora *') + '</label><input name="local" type="datetime-local" value="2026-12-30T11:00" required /></div><div class="field"><label>' + L('Plaka (opsiyonel)', 'Plate (optional)', 'Matrícula') + '</label><input name="plate" /></div></div>' +
          '<div class="field"><label>' + L('Geliş Nedeni *', 'Reason *', 'Motivo *') + '</label><input name="reason" required /></div>' +
          '<div class="actions"><button class="btn accent" type="submit">' + L('Kaydet', 'Save', 'Guardar') + '</button><button class="btn ghost" type="button" data-act="modal-close">' + L('Vazgeç', 'Cancel', 'Cancelar') + '</button></div>' +
        '</form></div></div>';
    }
    if (state.newCustModal) {
      var isOrg = state.newCustModal === 'organization';
      return '<div class="modal-backdrop"><div class="modal"><h2>' + L('Yeni Müşteri', 'New Customer', 'Nuevo cliente') + '</h2>' +
        '<div class="gap"><button type="button" class="pill-btn ' + (!isOrg ? 'active' : '') + '" data-act="open-new-cust" data-kind="person">' + L('Kişi', 'Person', 'Persona') + '</button><button type="button" class="pill-btn ' + (isOrg ? 'active' : '') + '" data-act="open-new-cust" data-kind="organization">' + L('Kurum', 'Organization', 'Empresa') + '</button></div>' +
        '<form class="form" data-form="new-cust">' +
          '<div class="field"><label>' + (isOrg ? L('Kurum Adı *', 'Company *', 'Empresa *') : L('Ad Soyad *', 'Full Name *', 'Nombre *')) + '</label><input name="name" required /></div>' +
          (isOrg ? '<div class="field"><label>' + L('Birincil İrtibat *', 'Primary Contact *', 'Contacto *') + '</label><input name="contact" required /></div>' : '') +
          '<div class="field"><label>' + L('Telefon *', 'Phone *', 'Teléfono *') + '</label><input name="phone" required /></div>' +
          '<div class="actions"><button class="btn accent" type="submit">' + L('Kaydet', 'Save', 'Guardar') + '</button><button class="btn ghost" type="button" data-act="modal-close">' + L('Vazgeç', 'Cancel', 'Cancelar') + '</button></div>' +
        '</form></div></div>';
    }
    if (state.newVehModal) {
      return '<div class="modal-backdrop"><div class="modal"><h2>' + L('Yeni Araç', 'New Vehicle', 'Nuevo vehículo') + '</h2>' +
        '<form class="form" data-form="new-veh">' +
          '<div class="form-2"><div class="field"><label>' + L('Plaka *', 'Plate *', 'Matrícula *') + '</label><input name="plate" required /></div><div class="field"><label>VIN</label><input name="vin" /></div></div>' +
          '<div class="field"><label>' + L('Marka / Model *', 'Make / Model *', 'Marca / Modelo *') + '</label><input name="model" required /></div>' +
          '<div class="field"><label>' + L('Müşteri *', 'Customer *', 'Cliente *') + '</label><select name="customerId" required>' + db.customers.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') + '</select></div>' +
          '<div class="actions"><button class="btn accent" type="submit">' + L('Kaydet', 'Save', 'Guardar') + '</button><button class="btn ghost" type="button" data-act="modal-close">' + L('Vazgeç', 'Cancel', 'Cancelar') + '</button></div>' +
        '</form></div></div>';
    }
    return '';
  }

  function render() {
    document.documentElement.lang = state.lang;
    var body = state.view === 'home' ? viewHome()
      : state.view === 'appointments' ? viewAppointments()
      : state.view === 'intake' ? viewIntake()
      : state.view === 'visits' ? viewVisits()
      : state.view === 'visit-detail' ? viewVisitDetail()
      : state.view === 'customers' ? viewCustomers()
      : state.view === 'history' ? viewHistory()
      : state.view === 'templates' ? viewTemplates()
      : state.view === 'admin' ? viewAdmin()
      : state.view === 'audit' ? viewAudit()
      : state.view === 'trash' ? viewTrash()
      : viewHome();

    document.getElementById('root').innerHTML =
      '<div class="app">' + sidebarHtml() +
      '<div class="main">' + topbarHtml() +
      '<main class="content"><div class="sim-note">' + L('Tasarım prototipi: Tüm veriler tarayıcı belleğindedir; gerçek API veya veritabanı yoktur.', 'Design prototype: In-memory sample data only; no API or database.', 'Prototipo de diseño: Datos en memoria; sin API ni base de datos.') + '</div>' + body + '</main>' +
      bottomNavHtml() + '</div></div>' + modalHtml() + (state.toast ? '<div class="toast">' + esc(state.toast) + '</div>' : '');
  }

  /* Events */
  document.addEventListener('click', function (ev) {
    var nav = ev.target.closest('[data-nav]');
    if (nav) { go(nav.dataset.nav); return; }
    var el = ev.target.closest('[data-act]');
    if (!el || el.disabled) return;
    var act = el.dataset.act;
    var id = el.dataset.id;
    var val = el.dataset.val;
    if (act === 'modal-close') { state.ocrModal = null; state.newApptModal = false; state.newCustModal = null; state.newVehModal = false; render(); return; }
    if (act === 'open-new-appt') { state.newApptModal = true; render(); return; }
    if (act === 'open-new-cust') { state.newCustModal = el.dataset.kind || 'person'; render(); return; }
    if (act === 'open-new-veh') { state.newVehModal = true; render(); return; }
    if (act === 'open-ocr') { state.ocrModal = { field: el.dataset.field, stage: 'start', value: '' }; render(); return; }
    if (act === 'ocr-sim') { state.ocrModal.stage = 'candidate'; state.ocrModal.value = val; render(); return; }
    if (act === 'ocr-fail') { state.ocrModal.stage = 'fail'; render(); return; }
    if (act === 'appt-filter') { state.appointmentFilter = val; render(); return; }
    if (act === 'appt-cancel') {
      var a = db.appointments.find(function (x) { return x.id === id; });
      if (a) { a.status = 'canceled'; pushAudit('appointment.cancel', 'Randevu iptal edildi: ' + a.name, '', a.id, 'scheduled', 'canceled'); toast(L('Randevu iptal edildi', 'Appointment canceled', 'Cita cancelada')); }
      return;
    }
    if (act === 'appt-checkin') {
      var ap = db.appointments.find(function (x) { return x.id === id; });
      if (!ap) return;
      var cMatch = db.customers.find(function (c) { return c.phone === ap.phone; });
      var vMatch = db.vehicles.find(function (v) { return ap.plate && v.plate === ap.plate; });
      state.intake = { appointmentId: ap.id, customerId: cMatch?.id || '', vehicleId: vMatch?.id || '', plate: ap.plate, complaint: ap.reason, dropName: ap.name, dropPhone: ap.phone, km: vMatch?.km || '', vin: vMatch?.vin || '', kmReason: '' };
      state.intakeStep = 0;
      go('intake');
      return;
    }
    if (act === 'intake-prev') { state.intakeStep = Math.max(0, state.intakeStep - 1); render(); return; }
    if (act === 'intake-confirm') {
      var d = state.intake;
      var newId = 'V-' + (2410 + db.visits.length);
      db.visits.unshift({ id: newId, vehicleId: d.vehicleId, customerId: d.customerId, location: state.location, status: 'open', opened: new Date().toISOString(), closedAt: '', km: d.km || 0, dropName: d.dropName, dropPhone: d.dropPhone, complaint: d.complaint, result: '', deliveredBy: '', pickup: '', previousVisitId: '', ops: [], parts: [], media: [] });
      if (d.appointmentId) {
        var linked = db.appointments.find(function (x) { return x.id === d.appointmentId; });
        if (linked) linked.status = 'converted';
      }
      pushAudit('visit.create', 'Araç kabul edildi (' + newId + ')', newId, newId, '—', 'open');
      state.visitId = newId;
      state.visitTab = 'ops';
      state.intake = { customerId: '', vehicleId: '', plate: '', vin: '', km: '', kmReason: '', complaint: '', dropName: '', dropPhone: '', email: '', appointmentId: '' };
      state.intakeStep = 0;
      toast(L('Servis ziyareti açıldı: ', 'Visit opened: ', 'Visita abierta: ') + newId);
      go('visit-detail');
      return;
    }
    if (act === 'visit-filter') { state.visitFilter = val; render(); return; }
    if (act === 'open-visit') { state.visitId = id; state.visitTab = 'ops'; go('visit-detail'); return; }
    if (act === 'visit-tab') { state.visitTab = val; render(); return; }
    if (act === 'close-mode') { state.closeMode = val; render(); return; }
    if (act === 'chk') {
      var vCur = visit(state.visitId);
      var item = vCur.ops[Number(el.dataset.op)]?.items[Number(el.dataset.i)];
      if (item) {
        var oldSt = item.status;
        item.status = el.dataset.st;
        item.actor = actorName();
        item.at = new Date().toISOString();
        pushAudit('checklist.update', item.label + ' → ' + el.dataset.st, vCur.id, vCur.ops[Number(el.dataset.op)].id, oldSt, el.dataset.st);
        render();
      }
      return;
    }
    if (act === 'gs-veh') {
      var gv = veh(id);
      if (gv) { state.customerId = gv.customerId; state.vehicleFilter = gv.id; state.historySearch = ''; }
      go('history');
      return;
    }
    if (act === 'gs-cust') { state.customerId = id; state.vehicleFilter = ''; state.historySearch = ''; go('history'); return; }
    if (act === 'gs-visit') { state.visitId = id; state.visitTab = 'ops'; go('visit-detail'); return; }
    if (act === 'quick-intake-veh') {
      var qv = veh(id);
      var qc = cust(qv.customerId);
      state.intake = { customerId: qv.customerId, vehicleId: qv.id, plate: qv.plate, vin: qv.vin || '', km: qv.km || '', complaint: '', dropName: qc?.contact || qc?.name || '', dropPhone: qc?.phone || '', appointmentId: '' };
      state.intakeStep = 1;
      go('intake');
      return;
    }
    if (act === 'hist-veh') { state.vehicleFilter = val; render(); return; }
    if (act === 'hist-pick') { state.historyVisitId = id; render(); return; }
    if (act === 'admin-tab') { state.adminTab = val; render(); return; }
    if (act === 'audit-pick') { state.auditSelected = id; render(); return; }
    if (act === 'pub-tpl') {
      var tpl = db.templates.find(function (t) { return t.id === id; });
      if (tpl) { tpl.status = 'published'; pushAudit('template.publish', tpl.title.tr + ' yayımlandı', '', tpl.id, 'draft', 'published'); toast(L('Şablon yayımlandı', 'Template published', 'Plantilla publicada')); }
      return;
    }
    if (act === 'restore') {
      db.trash = db.trash.filter(function (t) { return t.id !== id; });
      pushAudit('trash.restore', 'Kayıt geri yüklendi: ' + id, '', id, 'deleted', 'active');
      toast(L('Kayıt geri yüklendi', 'Record restored', 'Registro restaurado'));
      return;
    }
  });

  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (el.id === 'loc-select') { state.location = el.value; render(); return; }
    if (el.id === 'role-select') { state.role = el.value; render(); return; }
    if (el.id === 'lang-select') { state.lang = el.value; render(); return; }
    if (el.id === 'hist-cust') { state.customerId = el.value; state.vehicleFilter = ''; state.historySearch = ''; render(); return; }
    if (el.dataset.naOp !== undefined) {
      var vCur = visit(state.visitId);
      var it = vCur.ops[Number(el.dataset.naOp)]?.items[Number(el.dataset.naI)];
      if (it) it.reason = el.value;
    }
  });

  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.id === 'global-search' || el.id === 'cust-search' || el.id === 'hist-search') {
      var id = el.id;
      var pos = el.selectionStart;
      if (id === 'global-search') state.globalSearch = el.value;
      if (id === 'cust-search') state.customerSearch = el.value;
      if (id === 'hist-search') state.historySearch = el.value;
      render();
      var next = document.getElementById(id);
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (_) {} }
    }
  });

  document.addEventListener('keydown', function (ev) {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      var gs = document.getElementById('global-search');
      if (gs) { gs.focus(); gs.select(); }
    } else if (ev.key === 'Escape') {
      if (state.ocrModal || state.newApptModal || state.newCustModal || state.newVehModal) {
        state.ocrModal = null; state.newApptModal = false; state.newCustModal = null; state.newVehModal = false; render();
      } else if (state.globalSearch) {
        state.globalSearch = ''; render();
      }
    }
  });

  document.addEventListener('submit', function (ev) {
    var form = ev.target.closest('[data-form]');
    if (!form) return;
    ev.preventDefault();
    var fd = Object.fromEntries(new FormData(form).entries());
    var kind = form.dataset.form;
    if (kind === 'intake') {
      Object.assign(state.intake, fd);
      state.intakeStep = Math.min(3, state.intakeStep + 1);
      render();
      return;
    }
    if (kind === 'ocr-apply') {
      var f = state.ocrModal.field;
      state.intake[f] = fd.val.trim();
      state.ocrModal = null;
      toast(L('OCR değeri uygulandı', 'OCR value applied', 'Valor OCR aplicado'));
      return;
    }
    if (kind === 'new-appt') {
      var aid = 'A-' + Math.floor(1050 + Math.random() * 900);
      db.appointments.unshift({ id: aid, name: fd.name, phone: fd.phone, plate: fd.plate || '', reason: fd.reason, local: fd.local, location: state.location, status: 'scheduled' });
      pushAudit('appointment.create', 'Randevu oluşturuldu: ' + fd.name, '', aid, '—', 'scheduled');
      state.newApptModal = false;
      toast(L('Randevu kaydedildi', 'Appointment saved', 'Cita guardada'));
      return;
    }
    if (kind === 'new-cust') {
      var cid = 'C-' + Math.floor(200 + Math.random() * 700);
      db.customers.unshift({ id: cid, kind: state.newCustModal, name: fd.name, phone: fd.phone, contact: fd.contact || '', email: '' });
      state.intake.customerId = cid;
      state.newCustModal = null;
      toast(L('Müşteri eklendi', 'Customer added', 'Cliente añadido'));
      return;
    }
    if (kind === 'new-veh') {
      var vid = 'VH-' + Math.floor(400 + Math.random() * 500);
      db.vehicles.unshift({ id: vid, plate: fd.plate, vin: fd.vin || '', model: fd.model, customerId: fd.customerId, km: 0, prior: '' });
      state.intake.vehicleId = vid;
      state.intake.customerId = fd.customerId;
      state.newVehModal = false;
      toast(L('Araç eklendi', 'Vehicle added', 'Vehículo añadido'));
      return;
    }
    if (kind === 'add-free-op') {
      var cv = visit(state.visitId);
      cv.ops.push({ id: 'OP-' + Math.floor(50 + Math.random() * 90), type: 'free', title: fd.title, note: fd.note, actor: actorName(), at: new Date().toISOString(), items: [] });
      pushAudit('operation.create', 'Serbest işlem: ' + fd.title, cv.id, cv.id, '—', fd.title);
      toast(L('İşlem eklendi', 'Operation added', 'Operación añadida'));
      return;
    }
    if (kind === 'add-part') {
      var vp = visit(state.visitId);
      vp.parts.push({ id: 'P-' + Date.now(), name: fd.name, qty: fd.qty, code: fd.code || '', actor: actorName() });
      pushAudit('part.add', 'Parça eklendi: ' + fd.name, vp.id, vp.id, '—', fd.name);
      toast(L('Parça eklendi', 'Part added', 'Pieza añadida'));
      return;
    }
    if (kind === 'add-media') {
      var vm = visit(state.visitId);
      var fname = form.elements.file?.files?.[0]?.name || 'kabul-foto.jpg';
      vm.media.push({ id: 'M-' + Date.now(), target: fd.target, name: fname, actor: actorName(), at: new Date().toISOString() });
      pushAudit('media.add', 'Fotoğraf eklendi: ' + fname, vm.id, vm.id, '—', fname);
      toast(L('Fotoğraf eklendi', 'Photo added', 'Foto añadida'));
      return;
    }
    if (kind === 'close-visit') {
      var vc = visit(state.visitId);
      vc.status = 'closed';
      vc.result = fd.result;
      vc.pickup = fd.pickup;
      vc.closedAt = new Date().toISOString();
      vc.deliveredBy = actorName();
      pushAudit('visit.close', 'Araç teslim edildi ve ziyaret kapatıldı', vc.id, vc.id, 'open', 'closed', fd.pendingReason || '—');
      state.visitTab = 'timeline';
      toast(L('Ziyaret kapatıldı ve kilitlendi', 'Visit closed and locked', 'Visita cerrada'));
      return;
    }
    if (kind === 'cancel-visit') {
      var vx = visit(state.visitId);
      vx.status = 'canceled';
      vx.result = fd.reason;
      pushAudit('visit.cancel', 'Ziyaret iptal edildi', vx.id, vx.id, 'open', 'canceled', fd.reason);
      state.visitTab = 'timeline';
      toast(L('Ziyaret iptal edildi', 'Visit canceled', 'Visita cancelada'));
      return;
    }
  });

  render();
})();
