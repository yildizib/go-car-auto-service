(function (w) {
  'use strict';

  var data = {
    tenant: { name: 'Go Electric İstanbul', defaultLocale: 'tr' },
    locations: [
      { id: 'istanbul', name: 'İstanbul · Maslak', zone: 'Europe/Istanbul', active: true },
      { id: 'madrid', name: 'Madrid · Centro', zone: 'Europe/Madrid', active: true },
      { id: 'izmir', name: 'İzmir · Bornova', zone: 'Europe/Istanbul', active: true }
    ],
    roles: [
      { id: 'reception', label: { tr: 'Resepsiyon', en: 'Reception', es: 'Recepción' }, perms: ['appointment.*', 'customer.*', 'vehicle.open', 'visit.create', 'visit.update', 'media.add', 'history.read'] },
      { id: 'technician', label: { tr: 'Usta', en: 'Technician', es: 'Técnico' }, perms: ['appointment.read', 'customer.read', 'vehicle.read', 'visit.update', 'checklist.*', 'operation.*', 'media.add', 'history.read'] },
      { id: 'chief', label: { tr: 'Şef', en: 'Chief', es: 'Jefe' }, perms: ['appointment.*', 'customer.*', 'vehicle.*', 'visit.close', 'visit.cancel', 'checklist.*', 'operation.*', 'media.*', 'history.read'] },
      { id: 'admin', label: { tr: 'Tenant Admin', en: 'Tenant Admin', es: 'Admin Tenant' }, perms: ['* (Protected)'] }
    ],
    users: [
      { id: 'U-1', name: 'Ayşe Yıldız', login: 'ayse', email: 'ayse@goelectric.test', role: 'reception', locations: ['istanbul'], status: 'active' },
      { id: 'U-2', name: 'Mehmet Demir', login: 'mehmet', email: 'mehmet@goelectric.test', role: 'technician', locations: ['istanbul', 'izmir'], status: 'active' },
      { id: 'U-3', name: 'Elif Kaya', login: 'elif', email: 'elif@goelectric.test', role: 'chief', locations: ['istanbul', 'madrid'], status: 'active' },
      { id: 'U-4', name: 'Can Erdem', login: 'can', email: 'can@goelectric.test', role: 'admin', locations: ['istanbul', 'madrid', 'izmir'], status: 'active' }
    ],
    customers: [
      { id: 'C-101', kind: 'person', name: 'Deniz Arslan', phone: '+90 532 410 22 11', email: 'deniz@example.test', contact: '' },
      { id: 'C-102', kind: 'organization', name: 'Volt Lojistik A.Ş.', phone: '+90 212 400 10 20', email: 'filo@volt.example.test', contact: 'Selin Aksoy' },
      { id: 'C-103', kind: 'person', name: 'Sofia Ruiz', phone: '+34 612 330 844', email: 'sofia@example.test', contact: '' },
      { id: 'C-104', kind: 'person', name: 'Mert Özkan', phone: '+90 544 720 88 05', email: '', contact: '' }
    ],
    vehicles: [
      { id: 'VH-301', plate: '34 GE 482', vin: 'WVWZZZ1JZXW000321', model: 'Tesla Model 3 Long Range', customerId: 'C-101', km: 42860, prior: 'Volt Lojistik A.Ş.' },
      { id: 'VH-302', plate: '34 ELC 90', vin: '', model: 'Renault Kangoo E-Tech', customerId: 'C-102', km: 18520, prior: '' },
      { id: 'VH-303', plate: 'M 4218 EV', vin: 'VSSZZZKJZNR012345', model: 'Cupra Born 58 kWh', customerId: 'C-103', km: 10800, prior: '' },
      { id: 'VH-304', plate: '35 EV 712', vin: 'TMBJB7NY5NF019881', model: 'Skoda Enyaq iV 80', customerId: 'C-104', km: 29400, prior: '' }
    ],
    appointments: [
      { id: 'A-1042', name: 'Deniz Arslan', phone: '+90 532 410 22 11', plate: '34 GE 482', reason: 'Periyodik 40.000 km bakım ve menzil kontrolü', local: '2026-12-29T11:30', location: 'istanbul', status: 'scheduled' },
      { id: 'A-1043', name: 'Mert Özkan', phone: '+90 544 720 88 05', plate: '35 EV 712', reason: 'DC hızlı şarj soketi ısınma uyarısı', local: '2026-12-29T14:00', location: 'istanbul', status: 'scheduled' },
      { id: 'A-1044', name: 'Sofia Ruiz', phone: '+34 612 330 844', plate: 'M 4218 EV', reason: 'Ön fren balata kontrolü', local: '2026-12-29T10:30', location: 'madrid', status: 'scheduled' },
      { id: 'A-1041', name: 'Volt Lojistik A.Ş.', phone: '+90 212 400 10 20', plate: '34 ELC 90', reason: 'Kabin filtresi ve lastik rotasyonu', local: '2026-12-28T09:30', location: 'istanbul', status: 'converted' }
    ],
    templates: [
      {
        id: 'T-1', code: 'M-40K', revision: 3, suggestKm: 40000, status: 'published',
        title: { tr: '40.000 km EV Bakımı', en: '40,000 km EV Service', es: 'Mantenimiento EV 40.000 km' },
        items: [
          { tr: 'Yüksek voltaj batarya sağlık testi (SoH)', en: 'HV battery health test (SoH)', es: 'Prueba de salud de batería (SoH)' },
          { tr: 'Fren sistemi ve rejeneratif kalibrasyon', en: 'Brake & regen calibration', es: 'Frenos y calibración regenerativa' },
          { tr: 'Kabin polen filtresi kontrolü', en: 'Cabin pollen filter check', es: 'Revisión filtro de cabina' },
          { tr: 'Soğutma sıvısı seviye ve kaçak testi', en: 'Coolant level & leak check', es: 'Nivel y fugas de refrigerante' }
        ]
      },
      {
        id: 'T-2', code: 'M-20K', revision: 1, suggestKm: 20000, status: 'draft',
        title: { tr: '20.000 km Hızlı Kontrol', en: '20,000 km Quick Check', es: 'Revisión rápida 20.000 km' },
        items: [
          { tr: 'Lastik diş ve basınç ölçümü', en: 'Tire tread & pressure', es: 'Neumáticos y presión' },
          { tr: 'Şarj portu temizliği', en: 'Charge port cleaning', es: 'Limpieza puerto de carga' }
        ]
      }
    ],
    visits: [
      {
        id: 'V-2408', vehicleId: 'VH-301', customerId: 'C-101', location: 'istanbul', status: 'open',
        opened: '2026-12-29T08:12:00Z', closedAt: '', km: 42860, dropName: 'Deniz Arslan', dropPhone: '+90 532 410 22 11',
        complaint: 'Menzil düşüşü ve yıllık 40.000 km bakım', result: '', deliveredBy: '', pickup: '', previousVisitId: '',
        ops: [
          {
            id: 'OP-41', type: 'maintenance', title: '40.000 km EV Bakımı', note: 'Batarya hücre dengesi normal; frenler inceleniyor.', actor: 'Mehmet Demir', at: '2026-12-29T09:05:00Z',
            items: [
              { label: 'Yüksek voltaj batarya sağlık testi (SoH)', status: 'done', reason: '', actor: 'Mehmet Demir', at: '2026-12-29T09:10:00Z' },
              { label: 'Fren sistemi ve rejeneratif kalibrasyon', status: 'pending', reason: '', actor: '', at: '' },
              { label: 'Kabin polen filtresi kontrolü', status: 'na', reason: 'Önceki ziyarette yeni değişmişti.', actor: 'Mehmet Demir', at: '2026-12-29T09:18:00Z' },
              { label: 'Soğutma sıvısı seviye ve kaçak testi', status: 'done', reason: '', actor: 'Mehmet Demir', at: '2026-12-29T09:24:00Z' }
            ]
          }
        ],
        parts: [{ id: 'P-1', opId: 'OP-41', name: 'Kabin filtresi (karbonlu)', qty: 1, code: 'KF-120', actor: 'Mehmet Demir' }],
        media: [{ id: 'M-1', target: 'Araç kabulü', name: 'on-tampon-kabul.jpg', actor: 'Ayşe Yıldız', at: '2026-12-29T08:14:00Z' }]
      },
      {
        id: 'V-2407', vehicleId: 'VH-302', customerId: 'C-102', location: 'madrid', status: 'open',
        opened: '2026-12-28T13:20:00Z', closedAt: '', km: 18520, dropName: 'Selin Aksoy', dropPhone: '+90 212 400 10 20',
        complaint: 'AC şarjda kesinti uyarısı', result: '', deliveredBy: '', pickup: '', previousVisitId: '',
        ops: [{ id: 'OP-39', type: 'free', title: 'Şarj soketi temizliği ve ölçüm', note: 'Pin temas direnci ölçüldü, test şarjı sürüyor.', actor: 'Elif Kaya', at: '2026-12-28T14:15:00Z', items: [] }],
        parts: [],
        media: []
      },
      {
        id: 'V-2396', vehicleId: 'VH-301', customerId: 'C-101', location: 'istanbul', status: 'closed',
        opened: '2026-10-18T09:20:00Z', closedAt: '2026-10-18T11:15:00Z', km: 39150, dropName: 'Deniz Arslan', dropPhone: '+90 532 410 22 11',
        complaint: 'Lastik kontrolü ve kabin filtresi', result: 'Lastik basınçları ayarlandı, filtre değiştirildi ve yol testi tamamlandı.', deliveredBy: 'Elif Kaya', pickup: 'Deniz Arslan', previousVisitId: '',
        ops: [{ id: 'OP-31', type: 'free', title: 'Lastik rotasyonu ve filtre değişimi', note: 'Tümü tamamlandı.', actor: 'Mehmet Demir', at: '2026-10-18T10:10:00Z', items: [] }],
        parts: [{ id: 'P-0', opId: 'OP-31', name: 'Kabin filtresi', qty: 1, code: 'KF-120', actor: 'Mehmet Demir' }],
        media: [{ id: 'M-0', target: 'Araç kabulü', name: 'lastik-dis.jpg', actor: 'Ayşe Yıldız', at: '2026-10-18T09:25:00Z' }]
      }
    ],
    audit: [
      { id: 'AU-1005', action: 'checklist.update', actor: 'Mehmet Demir', visitId: 'V-2408', target: 'OP-41', location: 'istanbul', at: '2026-12-29T09:24:00Z', before: 'pending', after: 'done', reason: '—', summary: 'Soğutma sıvısı kontrolü yapıldı' },
      { id: 'AU-1004', action: 'checklist.update', actor: 'Mehmet Demir', visitId: 'V-2408', target: 'OP-41', location: 'istanbul', at: '2026-12-29T09:18:00Z', before: 'pending', after: 'not_applicable', reason: 'Önceki ziyarette yeni değişmişti.', summary: 'Kabin filtresi uygulanmaz olarak işaretlendi' },
      { id: 'AU-1003', action: 'operation.create', actor: 'Mehmet Demir', visitId: 'V-2408', target: 'OP-41', location: 'istanbul', at: '2026-12-29T09:05:00Z', before: '—', after: '40.000 km EV Bakımı', reason: '—', summary: 'Bakım işlemi eklendi' },
      { id: 'AU-1002', action: 'visit.create', actor: 'Ayşe Yıldız', visitId: 'V-2408', target: 'V-2408', location: 'istanbul', at: '2026-12-29T08:12:00Z', before: '—', after: 'open', reason: '—', summary: 'Araç kabul edildi (V-2408)' },
      { id: 'AU-0990', action: 'visit.close', actor: 'Elif Kaya', visitId: 'V-2396', target: 'V-2396', location: 'istanbul', at: '2026-10-18T11:15:00Z', before: 'open', after: 'closed', reason: '—', summary: 'Araç teslim edildi ve ziyaret kapatıldı' }
    ],
    trash: [
      { id: 'TR-1', type: 'appointment', refId: 'A-1039', label: 'Hatalı Randevu · 34 XX 00', location: 'istanbul', deletedBy: 'Can Erdem', deletedAt: '2026-12-27T16:00:00Z', conflict: '' },
      { id: 'TR-2', type: 'vehicle', refId: 'VH-299', label: '34 GE 999 · Tesla Model 3', location: 'istanbul', deletedBy: 'Can Erdem', deletedAt: '2026-12-26T14:20:00Z', conflict: 'Bu VIN (WVWZZZ1JZXW000321) etkin başka bir araçta (34 GE 482) kayıtlı.' }
    ],
    platformTenants: [
      { id: 'T-01', name: 'Go Electric İstanbul', country: 'TR', defaultLocale: 'tr', locations: 3, activeUsers: 4, openVisits: 2, status: 'active', createdAt: '2026-09-01' },
      { id: 'T-02', name: 'Volt Fleet Madrid', country: 'ES', defaultLocale: 'es', locations: 1, activeUsers: 6, openVisits: 4, status: 'active', createdAt: '2026-10-14' }
    ],
    supportLogs: []
  };

  w.GE_DATA = data;
  w.GE_UTIL = {
    esc: function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); },
    fmtDate: function (iso, lang) {
      if (!iso) return '—';
      try {
        return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang === 'es' ? 'es-ES' : 'tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
      } catch (_) { return iso; }
    }
  };
})(window);
