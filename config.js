
import { supabase, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabase-client.js';
import * as tus from 'https://esm.sh/tus-js-client@4.3.1';

export const SCHEMA_VERSION = 7;
export const STORAGE_KEYS = Object.freeze({
  database: 'markaz:supabase-cache',
  session: 'sb-pzlxsizsxkatrsqclepy-auth-token'
});
export const MARKAZ_INFO = Object.freeze({
  name: "Markaz At-Ta'allum",
  tagline: 'Membimbing Generasi dengan Ilmu dan Adab',
  motto: 'Menerangi Ilmu dengan Hati',
  founder: 'Hilwah Habibah',
  founded: 2024,
  location: 'Hayy Sabik, Kairo, Mesir',
  timezone: 'Africa/Cairo',
  phone: '+20 155 101 8457',
  whatsappClean: '201551018457',
  ktaWhatsapp: '201507369779',
  email: 'attaallumy@gmail.com',
  instagram: '@attaallumarkaz'
});
export const ROLES = Object.freeze({
  student: {label: 'Santri', page: 'student-dash.html'},
  teacher: {label: 'Guru / Asatidzah', page: 'teacher-dash.html'},
  admin: {label: 'Admin Operasional', page: 'admin-dash.html'},
  executive: {label: 'Eksekutif', page: 'executive-dash.html'}
});
export const DAYS = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const HOLIDAYS = Object.freeze([5, 6]);
export const DOMICILES = ["Hayy Sabi'", 'Hayy Asyir', 'Darrasah', 'Nasr City', "Raba'ah", 'Muqattam', 'Lainnya'];
export const EXAM_TYPES = Object.freeze(['Mutabaah', 'Kelas', 'Ujian', 'Ujian Awal', 'Ujian Akhir', 'Ujian Lisan']);
export const STATUS_LABELS = Object.freeze({
  active:'Aktif', suspended:'Nonaktif', pending:'Menunggu verifikasi',
  rejected:'Ditolak', expired:'Berakhir', hadir:'Hadir', izin:'Izin', alpha:'Alpha',
  requested:'Pengajuan terkirim', printing:'Proses cetak', missing:'Belum ada',
  all:'Intensif penuh', selected:'Pilihan madah',
  unpaid:'Belum dibayar', pending_verification:'Menunggu verifikasi', paid:'Lunas',
  cancelled:'Dibatalkan', verified:'Terverifikasi',
  bulanan:'Bulanan', per_program:'Per Program', sekali_bayar:'Sekali Bayar',
  manual_transfer:'Transfer Manual', kris_qris:'KRIS / QRIS'
});
export const BRAND_LOGO_SVG = `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M26 48c10-2 20-1 28 3V25c-8-4-18-5-28-3" stroke="#1677c8" stroke-width="4" stroke-linejoin="round"/><path d="M32 42c8-2 15-1 22 2" stroke="#38bdf8" stroke-width="3"/><path d="M18 46C10 34 12 20 22 12c-6 10-7 22-1 32" fill="#1677c8"/><path d="M18 56C20 40 26 20 38 6c3 10 1 18-4 23 6 0 4 4 1 6 3 2-1 6-4 8-5 4-10 9-13 13Z" fill="#f59e0b"/><path d="m18 56 13-27" stroke="#ea580c" stroke-width="2"/></svg>`;

const ICON_PATHS = {
  home: '<path d="m3 10 9-7 9 7v10H4V10m5 10v-6h6v6"/>',
  book: '<path d="M12 6v15M3 4c4-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-2-2-5-3-9-2Z"/>',
  users: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-17a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v3"/>',
  video: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 8 6 4-6 4Z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-14 4h3m4 0h3"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-9 13h6"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="10" r="2"/><path d="M5 16c0-3 6-3 6 0m3-6h4m-4 4h4"/>',
  flame: '<path d="M13 3c1 5-3 6-3 9-2-1-3-3-3-3-3 4-4 10 1 12 7 3 13-3 10-9-1-2-2-3-2-3 0 3-2 4-2 4 2-5-1-10-1-10Z"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
  chart: '<path d="M4 3v18h17M8 17v-5m5 5V7m5 10v-8"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14Z"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  logout: '<path d="M9 3H4v18h5m5-14 5 5-5 5m-6-5h13"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  file: '<path d="M14 3H5v18h14V8Zm0 0v5h5M8 12h8m-8 4h6"/>',
  trophy: '<path d="M8 3h8v7a4 4 0 0 1-8 0ZM8 5H3v2a5 5 0 0 0 5 5m8-7h5v2a5 5 0 0 1-5 5m-4 2v6m-4 1h8"/>',
  snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3"/>',
  spark: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>'
};
export function icon(name = 'book') {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${Object.hasOwn(ICON_PATHS,name) ? ICON_PATHS[name] : ICON_PATHS.book}</svg>`;
}
export const now = () => new Date().toISOString();
export function createId(prefix = 'row') {
  const id = globalThis.crypto.randomUUID?.() || Array.from(
    globalThis.crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2,'0')
  ).join('');
  return `${prefix}-${id}`;
}
export const clone = value => structuredClone(value);
export function escapeHtml(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
}
export function safeUrl(value = '') {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
export function getYoutubeId(value = '') {
  try {
    const url = new URL(value);
    const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) :
      ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)
        ? url.searchParams.get('v') || url.pathname.split('/')[2] : '';
    return /^[\w-]{11}$/.test(id || '') ? id : '';
  } catch { return ''; }
}
export function toEmbedUrl(value = '') {
  const id = getYoutubeId(value);
  if (id) return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
  try {
    const url = new URL(value);
    const match = url.pathname.match(/^\/file\/d\/([\w-]+)/);
    return url.hostname === 'drive.google.com' && match ? `https://drive.google.com/file/d/${match[1]}/preview` : '';
  } catch { return ''; }
}
export function cairoDate(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MARKAZ_INFO.timezone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(value));
  const get = type => parts.find(part => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function isDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export const weekday = date => new Date(`${date}T12:00:00Z`).getUTCDay();
export function addDays(date, amount) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + amount);
  return result.toISOString().slice(0, 10);
}
export function formatDate(value, options = {}) {
  if (!value) return '—';
  const date = new Date(isDateKey(value) ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: MARKAZ_INFO.timezone, day: 'numeric', month: 'short', year: 'numeric', ...options
  }).format(date);
}

const COLUMNS = {
  users: 'id nia code name email phone parentWhatsapp domicile role status title authId',
  studentDetails: 'id studentId passportNumber fatherName fatherPhone motherName motherPhone originProvince originCity egyptAddress',
  programs: 'id name description isOpen',
  packages: 'id programId name mode isOpen minSubjects maxSubjects',
  subjects: 'id name description',
  programSubjects: 'id programId subjectId active',
  assignments: 'id teacherId programId subjectId active',
  schedules: 'id assignmentId weekday startTime endTime room active',
  enrollments: 'id studentId programId packageId status requestedAt reviewedAt reviewedBy reviewNote startDate endDate',
  enrollmentSubjects: 'id enrollmentId subjectId',
  attendance: 'id studentId enrollmentId subjectId date status teacherId countsForStreak method scannedAt',
  materials: 'id programId subjectId teacherId title description videoUrl pdfUrl quizUrl general published',
  announcements: 'id title body category published authorId',
  evaluations: 'id studentId teacherId programId subjectId examType date score body',
  learning: 'id studentId materialId done note',
  ktaNames: 'id studentId officialName active',
  ktaRequests: 'id studentId nameId gmail phone domicile status source requestedAt whatsappOpenedAt',
  invoices: 'id studentId enrollmentId programId title periodScheme periodLabel amount currency noInstallment dueDate status paymentProvider gatewayRef paymentUrl',
  payments: 'id invoiceId studentId method amountPaid status transactionRef note verifiedBy verifiedAt',
  sessionSchedules: 'id date dayName startTime endTime room programId subjectId programName subjectName teacherName sessionType source active',
  siteMedia: 'id category title subtitle description imageUrl sortOrder published',
  siteSettings: 'id value updatedBy'
};
export const TABLE_COLUMNS = Object.freeze(Object.fromEntries(
  Object.entries(COLUMNS).map(([name, fields]) => [name, Object.freeze(`${fields} createdAt updatedAt`.split(' '))])
));
export const TABLE_NAMES = Object.freeze(Object.keys(TABLE_COLUMNS));

const TABLE_MAP = Object.freeze({
  users: {table:'markaz_pengguna', pk:'id', columns:{
    id:'id', nia:'nia', code:'kode', name:'nama', email:'alamat_email', phone:'nomor_telepon',
    parentWhatsapp:'nomor_wa_ortu', domicile:'domisili', role:'peran', status:'status', title:'gelar',
    authId:'id_pengguna_auth', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  studentDetails: {table:'markaz_detail_santri', pk:'id_santri', columns:{
    id:'id_santri', studentId:'id_santri', passportNumber:'nomor_paspor', fatherName:'nama_ayah',
    fatherPhone:'telepon_ayah', motherName:'nama_ibu', motherPhone:'telepon_ibu',
    originProvince:'provinsi_asal', originCity:'kota_asal', egyptAddress:'alamat_mesir',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  programs: {table:'markaz_program', pk:'id', columns:{
    id:'id', name:'nama', description:'deskripsi', isOpen:'pendaftaran_dibuka', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  packages: {table:'markaz_paket', pk:'id', columns:{
    id:'id', programId:'id_program', name:'nama', mode:'mode_pemilihan', isOpen:'pendaftaran_dibuka',
    minSubjects:'minimal_mata_pelajaran', maxSubjects:'maksimal_mata_pelajaran', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  subjects: {table:'markaz_mata_pelajaran', pk:'id', columns:{
    id:'id', name:'nama', description:'deskripsi', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  programSubjects: {table:'markaz_program_mata_pelajaran', pk:'id', columns:{
    id:'id', programId:'id_program', subjectId:'id_mata_pelajaran', active:'aktif', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  assignments: {table:'markaz_penugasan_pengajar', pk:'id', columns:{
    id:'id', teacherId:'id_pengajar', programId:'id_program', subjectId:'id_mata_pelajaran',
    active:'aktif', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  schedules: {table:'markaz_jadwal', pk:'id', columns:{
    id:'id', assignmentId:'id_penugasan', weekday:'hari', startTime:'waktu_mulai', endTime:'waktu_selesai',
    room:'ruang', active:'aktif', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  enrollments: {table:'markaz_pendaftaran_program', pk:'id', columns:{
    id:'id', studentId:'id_santri', programId:'id_program', packageId:'id_paket', status:'status',
    requestedAt:'diajukan_pada', reviewedAt:'ditinjau_pada', reviewedBy:'ditinjau_oleh',
    reviewNote:'catatan_tinjauan', startDate:'tanggal_mulai', endDate:'tanggal_selesai',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  enrollmentSubjects: {table:'markaz_pendaftaran_mata_pelajaran', pk:'id', columns:{
    id:'id', enrollmentId:'id_pendaftaran', subjectId:'id_mata_pelajaran', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  attendance: {table:'markaz_absensi', pk:'id', columns:{
    id:'id', studentId:'id_santri', enrollmentId:'id_pendaftaran', subjectId:'id_mata_pelajaran',
    date:'tanggal', status:'status', teacherId:'id_pengajar', countsForStreak:'dihitung_untuk_rangkaian',
    method:'metode_absen', scannedAt:'waktu_scan',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  materials: {table:'markaz_materi', pk:'id', columns:{
    id:'id', programId:'id_program', subjectId:'id_mata_pelajaran', teacherId:'id_pengajar',
    title:'judul', description:'deskripsi', videoUrl:'tautan_video', pdfUrl:'tautan_pdf',
    quizUrl:'tautan_kuis', general:'umum', published:'diterbitkan',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  announcements: {table:'markaz_pengumuman', pk:'id', columns:{
    id:'id', title:'judul', body:'isi', category:'kategori', published:'diterbitkan',
    authorId:'id_penulis', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  evaluations: {table:'markaz_evaluasi', pk:'id', columns:{
    id:'id', studentId:'id_santri', teacherId:'id_pengajar', programId:'id_program',
    subjectId:'id_mata_pelajaran', examType:'jenis_ujian', date:'tanggal', score:'nilai',
    body:'catatan', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  learning: {table:'markaz_progres_belajar', pk:'id', columns:{
    id:'id', studentId:'id_santri', materialId:'id_materi', done:'selesai', note:'catatan',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  ktaNames: {table:'markaz_nama_kta', pk:'id', columns:{
    id:'id', studentId:'id_santri', officialName:'nama_resmi', active:'aktif',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  ktaRequests: {table:'markaz_pengajuan_kta', pk:'id', columns:{
    id:'id', studentId:'id_santri', nameId:'id_nama_kta', gmail:'alamat_email',
    phone:'nomor_telepon', domicile:'domisili', status:'status', source:'sumber',
    requestedAt:'diajukan_pada', whatsappOpenedAt:'whatsapp_dibuka_pada',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  invoices: {table:'markaz_tagihan', pk:'id', columns:{
    id:'id', studentId:'id_santri', enrollmentId:'id_pendaftaran', programId:'id_program',
    title:'judul', periodScheme:'skema_periode', periodLabel:'periode_label',
    amount:'nominal', currency:'mata_uang', noInstallment:'tanpa_cicilan',
    dueDate:'jatuh_tempo', status:'status', paymentProvider:'provider_pembayaran',
    gatewayRef:'id_referensi_gateway', paymentUrl:'tautan_pembayaran',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  payments: {table:'markaz_pembayaran', pk:'id', columns:{
    id:'id', invoiceId:'id_tagihan', studentId:'id_santri', method:'metode',
    amountPaid:'jumlah_dibayar', status:'status', transactionRef:'referensi_transaksi',
    note:'catatan', verifiedBy:'diverifikasi_oleh', verifiedAt:'diverifikasi_pada',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  sessionSchedules: {table:'markaz_jadwal_sesi', pk:'id', columns:{
    id:'id', date:'tanggal', dayName:'hari', startTime:'waktu_mulai', endTime:'waktu_selesai',
    room:'ruang', programId:'id_program', subjectId:'id_mata_pelajaran', programName:'nama_program',
    subjectName:'nama_maddah', teacherName:'nama_pengajar', sessionType:'sesi_pertemuan',
    source:'sumber', active:'aktif', createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  siteMedia: {table:'markaz_media_galeri', pk:'id', columns:{
    id:'id', category:'kategori', title:'judul', subtitle:'subjudul', description:'deskripsi',
    imageUrl:'tautan_gambar', sortOrder:'urutan', published:'diterbitkan',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }},
  siteSettings: {table:'markaz_pengaturan_situs', pk:'id', columns:{
    id:'id', value:'nilai', updatedBy:'diperbarui_oleh',
    createdAt:'dibuat_pada', updatedAt:'diperbarui_pada'
  }}
});

const NULLABLE_FIELDS = new Set([
  'reviewedAt','reviewedBy','startDate','endDate','programId','subjectId','teacherId',
  'nameId','whatsappOpenedAt','authId','enrollmentId','dueDate','verifiedBy','verifiedAt',
  'score','scannedAt','updatedBy'
]);
const WRITE_ORDER = ['studentDetails','users','programs','subjects','packages','programSubjects',
  'assignments','schedules','enrollments','enrollmentSubjects','attendance','materials',
  'announcements','evaluations','learning','ktaNames','ktaRequests','invoices','payments','sessionSchedules','siteMedia','siteSettings'];
const DELETE_ORDER = [...WRITE_ORDER].reverse();
const CONFLICT_TARGETS = Object.freeze({
  studentDetails:'id_santri',
  programSubjects:'id_program,id_mata_pelajaran',
  assignments:'id_pengajar,id_program,id_mata_pelajaran',
  enrollmentSubjects:'id_pendaftaran,id_mata_pelajaran',
  attendance:'id_santri,id_pendaftaran,id_mata_pelajaran,tanggal',
  learning:'id_santri,id_materi',
  ktaRequests:'id_santri'
});

let databaseCache = null;
let authSession = null;
let authProfile = null;
let writeQueue = Promise.resolve();
let writeFailure = null;
let authListenerInstalled = false;
let financeSchemaReady = true;

export function isFinanceSchemaReady() {
  return financeSchemaReady;
}

const emptyDatabase = () => ({
  schemaVersion: SCHEMA_VERSION,
  meta: {revision:0, niaSerial:0, createdAt:now(), updatedAt:now(), migratedFrom:'supabase'},
  tables: Object.fromEntries(TABLE_NAMES.map(name => [name, []]))
});

function fromDbRow(name, source) {
  const spec = TABLE_MAP[name], output = {};
  for (const [jsKey, dbKey] of Object.entries(spec.columns)) {
    let value = source[dbKey];
    if (value == null) value = '';
    if (['startTime','endTime'].includes(jsKey) && typeof value === 'string') value = value.slice(0,5);
    output[jsKey] = value;
  }
  if (name === 'studentDetails') {
    output.id = source.id_santri;
    output.studentId = source.id_santri;
  }
  return output;
}

function toDbRow(name, source, {forUpdate=false} = {}) {
  const spec = TABLE_MAP[name], output = {};
  for (const [jsKey, dbKey] of Object.entries(spec.columns)) {
    if (name === 'studentDetails' && jsKey === 'studentId') continue;
    if (name === 'users' && ['createdAt','updatedAt'].includes(jsKey)) continue;
    if (name === 'users' && forUpdate && ['role','authId','email'].includes(jsKey)) continue;
    if (name === 'users' && jsKey === 'authId' && !source.authId) { output[dbKey] = null; continue; }
    if (name === 'users' && jsKey === 'parentWhatsapp' && !source.parentWhatsapp && !forUpdate) continue;
    if (name === 'attendance' && ['method','scannedAt'].includes(jsKey) && (!source[jsKey] || source[jsKey] === 'manual')) continue;
    if (name === 'evaluations' && ['examType','date','score'].includes(jsKey) && (!source.examType || source.examType === 'Mutabaah') && (source.score === '' || source.score == null)) continue;
    if (jsKey === 'password') continue;
    let value = source[jsKey];
    if (NULLABLE_FIELDS.has(jsKey) && value === '') value = null;
    if (value !== undefined) output[dbKey] = value;
  }
  if (name === 'studentDetails') output.id_santri = source.studentId || source.id;
  return output;
}

async function selectRawPages(table,columns='*',orderBy='id') {
  const rows = [];
  for (let start=0; ; start+=1000) {
    const {data,error} = await supabase.from(table).select(columns)
      .order(orderBy,{ascending:true}).range(start,start+999);
    if (error) throw new Error(`Gagal membaca ${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}
async function selectTable(name) {
  const spec = TABLE_MAP[name];
  try {
    const data = await selectRawPages(spec.table,'*',spec.pk);
    return data.map(row => fromDbRow(name,row));
  } catch (error) {
    if (['invoices','payments','sessionSchedules','siteMedia','siteSettings'].includes(name) && /does not exist|Could not find the table|PGRST205|42P01/i.test(error.message)) {
      if (['invoices','payments'].includes(name)) financeSchemaReady = false;
      return [];
    }
    throw error;
  }
}

function tablesForRole(role) {
  if (role === 'student') {
    return ['programs','packages','subjects','programSubjects','announcements','assignments',
      'schedules','sessionSchedules','enrollments','enrollmentSubjects','attendance','materials','evaluations',
      'learning','ktaNames','ktaRequests','invoices','payments','siteMedia','siteSettings'];
  }
  if (role === 'teacher') {
    return ['programs','subjects','programSubjects','announcements','assignments','schedules','sessionSchedules',
      'enrollments','enrollmentSubjects','attendance','materials','evaluations','siteMedia','siteSettings'];
  }
  return TABLE_NAMES;
}

async function loadSnapshot(session = authSession) {
  const db = emptyDatabase();
  const publicTables = ['programs','packages','subjects','programSubjects','announcements','siteMedia','siteSettings'];
  let ownProfile = null;
  if (session?.user?.id) {
    ownProfile = await fetchOwnProfile(session);
    authProfile = ownProfile;
  } else {
    authProfile = null;
  }
  const names = session ? tablesForRole(ownProfile?.role) : publicTables;
  const results = await Promise.all(names.map(async name => [name, await selectTable(name)]));
  for (const [name, rows] of results) db.tables[name] = rows;

  if (session?.user?.id) {
    if (ownProfile && !db.tables.users.some(user => user.id === ownProfile.id)) {
      db.tables.users.push(ownProfile);
    }
    let relatedRows = [];
    if (ownProfile?.role === 'teacher') {
      const data = await selectRawPages('markaz_daftar_santri_pengajar','id,nia,nama,peran,status,gelar','id');
      relatedRows = data.map(item => ({
        id:item.id, nia:item.nia || '', code:'', name:item.nama || '', email:'',
        phone:'', domicile:'', role:item.peran || 'student',
        status:item.status || 'active', title:item.gelar || '', authId:'',
        createdAt:'', updatedAt:''
      }));
    } else if (ownProfile?.role === 'student') {
      const data = await selectRawPages('markaz_daftar_pengajar_santri','id,nia,kode,nama,peran,status,gelar','id');
      relatedRows = data.map(item => ({
        id:item.id, nia:item.nia || '', code:item.kode || '', name:item.nama || '', email:'',
        phone:'', domicile:'', role:item.peran || 'teacher',
        status:item.status || 'active', title:item.gelar || '', authId:'',
        createdAt:'', updatedAt:''
      }));
    }
    const known = new Set(db.tables.users.map(user => user.id));
    for (const item of relatedRows) if (!known.has(item.id)) db.tables.users.push(item);
  }

  db.meta.revision = Date.now();
  databaseCache = db;
  return db;
}

function installAuthListener() {
  if (authListenerInstalled) return;
  supabase.auth.onAuthStateChange((_event,session) => { authSession = session; });
  authListenerInstalled = true;
}

function setAuthOnlyCache(profile = null) {
  const db = emptyDatabase();
  if (profile) db.tables.users = [profile];
  db.meta.revision = Date.now();
  databaseCache = db;
  authProfile = profile;
  return db;
}

async function fetchOwnProfile(session) {
  if (!session?.user?.id) return null;
  const {data,error} = await supabase
    .from('markaz_pengguna')
    .select('*')
    .eq('id_pengguna_auth', session.user.id)
    .maybeSingle();
  if (error) throw new Error(`Gagal membaca profil akun: ${error.message}`);
  return data ? fromDbRow('users',data) : null;
}

// Halaman login/registrasi hanya membutuhkan status sesi dan satu profil.
// Tidak perlu memuat 17 tabel (atau 5 tabel publik) sebelum formulir tampil.
export async function initializeAuthPage() {
  const {data,error} = await supabase.auth.getSession();
  if (error) throw new Error(`Sesi Supabase tidak dapat dibaca: ${error.message}`);
  authSession = data.session;
  installAuthListener();
  const profile = await fetchOwnProfile(authSession);
  return setAuthOnlyCache(profile);
}

export async function initializeDatabase() {
  const {data,error} = await supabase.auth.getSession();
  if (error) throw new Error(`Sesi Supabase tidak dapat dibaca: ${error.message}`);
  authSession = data.session;
  installAuthListener();
  return loadSnapshot(authSession);
}

export async function refreshDatabase() {
  const db = await loadSnapshot(authSession);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('markaz:data-changed',{detail:{revision:db.meta.revision}}));
  return db;
}

export function getDatabase() {
  if (!databaseCache) throw new Error('Database belum dimuat. Muat ulang halaman.');
  return databaseCache;
}
export function getTable(name, db = getDatabase()) {
  if (!TABLE_NAMES.includes(name)) throw new Error('Tabel tidak dikenali.');
  return clone(db.tables[name]);
}
export function upsertRow(db, table, data) {
  if (!TABLE_NAMES.includes(table)) throw new Error('Tabel tidak dikenali.');
  const index = db.tables[table].findIndex(item => item.id === data.id);
  const old = index >= 0 ? db.tables[table][index] : {};
  const timestamp = now();
  const item = Object.fromEntries(TABLE_COLUMNS[table].map(key => [key,
    data[key] ?? old[key] ?? (['createdAt','updatedAt'].includes(key) ? timestamp : (key === 'active' || key === 'published' || key === 'isOpen' || key === 'done' || key === 'countsForStreak' ? false : ''))
  ]));
  item.id = data.id || old.id || createId(table);
  item.createdAt = old.createdAt || data.createdAt || timestamp;
  item.updatedAt = timestamp;
  if (index < 0) db.tables[table].push(item); else db.tables[table][index] = item;
  return item;
}

async function persistDiff(before, after) {
  for (const name of DELETE_ORDER) {
    const spec = TABLE_MAP[name], oldRows = before.tables[name] || [], newIds = new Set((after.tables[name] || []).map(row => row.id));
    const removedRows = oldRows.filter(row => !newIds.has(row.id));
    const removed = removedRows.map(row => row.id);
    if (removed.length) {
      if (name === 'users' || name === 'studentDetails') throw new Error('Penghapusan profil langsung dinonaktifkan. Gunakan status nonaktif agar riwayat tetap aman.');
      if (name === 'learning') {
        const deletedMaterialIds = new Set((before.tables.materials || [])
          .filter(row => !(after.tables.materials || []).some(next => next.id === row.id)).map(row => row.id));
        const onlyCascaded = removedRows.every(row => deletedMaterialIds.has(row.materialId));
        if (onlyCascaded) continue;
      }
      const {error} = await supabase.from(spec.table).delete().in(spec.pk,removed);
      if (error) throw new Error(`Gagal menghapus data ${spec.table}: ${error.message}`);
    }
  }
  for (const name of WRITE_ORDER) {
    const spec = TABLE_MAP[name], oldRows = before.tables[name] || [], oldMap = new Map(oldRows.map(row => [row.id,row]));
    for (const row of after.tables[name] || []) {
      const old = oldMap.get(row.id);
      if (old && JSON.stringify(old) === JSON.stringify(row)) continue;
      const payload = toDbRow(name,row,{forUpdate:!!old});
      let result;
      if (name === 'users' && old) {
        delete payload.id;
        result = await supabase.from(spec.table).update(payload).eq(spec.pk,row.id);
      } else if (name === 'users' && !old) {
        result = await supabase.from(spec.table).insert(payload);
      } else if (name === 'studentDetails') {
        result = await supabase.from(spec.table).upsert(payload,{onConflict:CONFLICT_TARGETS[name] || spec.pk});
      } else if (old) {
        const updatePayload = { ...payload };
        delete updatePayload[spec.pk];
        result = await supabase.from(spec.table).update(updatePayload).eq(spec.pk,row.id);
      } else if (CONFLICT_TARGETS[name] && !['enrollments','enrollmentSubjects','payments'].includes(name)) {
        result = await supabase.from(spec.table).upsert(payload,{onConflict:CONFLICT_TARGETS[name]});
      } else {
        result = await supabase.from(spec.table).insert(payload);
      }
      if (result.error) throw new Error(`Gagal menyimpan ${spec.table}: ${result.error.message}`);
    }
  }
}

export function mutateDatabase(mutator, expectedRevision) {
  if (!databaseCache) throw new Error('Database belum dimuat.');
  if (writeFailure) throw new Error('Penyimpanan sebelumnya gagal. Muat ulang halaman sebelum mengubah data lagi.');
  const before = clone(databaseCache), draft = clone(databaseCache), revision = draft.meta.revision;
  if (expectedRevision !== undefined && expectedRevision !== revision) throw new Error('Data berubah. Muat ulang lalu coba kembali.');
  const result = mutator(draft);
  if (result && typeof result.then === 'function') throw new Error('Mutasi harus sinkron; operasi jaringan dilakukan oleh adapter.');
  draft.meta.revision = revision + 1;
  draft.meta.updatedAt = now();
  databaseCache = draft;
  const after = clone(draft);
  writeQueue = writeQueue.then(() => { if (writeFailure) throw writeFailure; return persistDiff(before,after); }).catch(error => { writeFailure = error; });
  return result;
}

export async function flushDatabaseWrites() {
  await writeQueue;
  if (writeFailure) {
    const error = writeFailure;
    writeFailure = null;
    try {
      await refreshDatabase();
    } catch (refreshError) {
      writeFailure = refreshError;
      console.error('Penyegaran ulang setelah kegagalan simpan juga gagal:',refreshError);
    }
    throw error;
  }
}

export function getSession() {
  return authSession ? {userId:authSession.user.id, signedInAt:authSession.user.last_sign_in_at || now()} : null;
}
export function getPendingProfile() {
  if (!authSession?.user?.id || !databaseCache) return null;
  return databaseCache.tables.users.find(user => user.authId === authSession.user.id) || null;
}
export function currentUser(db = getDatabase()) {
  if (!authSession?.user?.id) return null;
  return db.tables.users.find(user => user.authId === authSession.user.id && user.status === 'active') || null;
}
export function requireRole(...roles) {
  const user = currentUser();
  if (!user || (roles.length && !roles.includes(user.role))) throw new Error('Akses akun tidak diizinkan atau akun belum aktif.');
  return user;
}
export async function login(identifier,password) {
  const email = String(identifier || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Masuk menggunakan alamat email dan kata sandi.');
  const {data,error} = await supabase.auth.signInWithPassword({email,password});
  if (error) throw new Error(`Login gagal: ${error.message}`);
  authSession = data.session;
  const profile = await fetchOwnProfile(authSession);
  setAuthOnlyCache(profile);
  if (!profile) {
    await supabase.auth.signOut(); authSession = null; setAuthOnlyCache(null);
    throw new Error('Profil Markaz belum ditemukan. Hubungi admin.');
  }
  if (profile.status !== 'active') {
    await supabase.auth.signOut(); authSession = null; setAuthOnlyCache(null);
    throw new Error(profile.status === 'pending' ? 'Akun berhasil ditemukan, tetapi masih menunggu verifikasi admin.' : 'Akun tidak aktif. Hubungi admin Markaz.');
  }
  return currentUser();
}
export async function registerStudent(input) {
  const required = ['name','email','phone','domicile'];
  for (const key of required) if (!String(input[key] || '').trim()) throw new Error('Lengkapi nama, email, nomor WhatsApp, dan domisili.');
  const normalizedEmail = String(input.email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Alamat email tidak valid.');
  if (String(input.password || '').length < 6) throw new Error('Kata sandi minimal 6 karakter.');
  const metadata = {
    jenis_akun:'santri',
    nama:String(input.name).trim(),
    nomor_telepon:String(input.phone).trim(),
    nomor_wa_ortu:String(input.parentWhatsapp || '').trim(),
    domisili:String(input.domicile).trim(),
    nomor_paspor:String(input.passportNumber || '').trim(),
    nama_ayah:String(input.fatherName || '').trim(),
    telepon_ayah:String(input.fatherPhone || '').trim(),
    nama_ibu:String(input.motherName || '').trim(),
    telepon_ibu:String(input.motherPhone || '').trim(),
    provinsi_asal:String(input.originProvince || '').trim(),
    kota_asal:String(input.originCity || '').trim(),
    alamat_mesir:String(input.egyptAddress || '').trim()
  };
  const emailRedirectTo = typeof location !== 'undefined' ? new URL('login.html', location.href).href : undefined;
  const {data,error} = await supabase.auth.signUp({
    email:normalizedEmail,
    password:String(input.password),
    options:{data:metadata, ...(emailRedirectTo ? {emailRedirectTo} : {})}
  });
  if (error) throw new Error(`Pendaftaran gagal: ${error.message}`);
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new Error('Alamat email ini sudah terdaftar. Silakan masuk melalui halaman login.');
  }
  if (data.session) {
    await supabase.auth.signOut();
    authSession = null;
    setAuthOnlyCache(null);
  }
  return {email:normalizedEmail, status:'active', needsConfirmation: !data.session};
}
export async function callStaffAccountFunction(payload) {
  const {data, error:sessionError} = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (sessionError || !token) throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali.');
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/buat-akun-markaz`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_PUBLISHABLE_KEY
      },
      body: JSON.stringify(payload)
    });
  } catch (networkError) {
    throw new Error('Gagal menghubungi Edge Function buat-akun-markaz. Periksa koneksi atau status deployment fungsi.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Permintaan akun gagal (HTTP ${response.status}).`);
  return result;
}
export async function createXenditPayment(invoiceId) {
  const {data, error:sessionError} = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (sessionError || !token) throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali.');
  const slugs = ['hyper-service', 'buat-pembayaran-xendit'];
  let lastError = 'Gagal menghubungi Edge Function pembayaran Xendit.';
  for (const slug of slugs) {
    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/${slug}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: SUPABASE_PUBLISHABLE_KEY
        },
        body: JSON.stringify({invoiceId})
      });
      if (response.status === 404) continue;
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.paymentUrl) {
        throw new Error(result.error || result.message || `Gagal membuat pembayaran Xendit (HTTP ${response.status}).`);
      }
      return result;
    } catch (err) {
      if (err instanceof TypeError) { lastError = `Tidak dapat terhubung ke fungsi ${slug}.`; continue; }
      throw err;
    }
  }
  throw new Error(lastError);
}
export async function clearSession() {
  const {error} = await supabase.auth.signOut();
  if (error) throw new Error(`Logout gagal: ${error.message}`);
  authSession = null; authProfile = null;
}

export function generateNia(db = getDatabase()) {
  const max = Math.max(db.meta.niaSerial || 0, ...db.tables.users.filter(u => u.role === 'student').map(u => Number((u.nia || '').slice(3)) || 0), 0);
  if (max >= 999) throw new Error('Kapasitas NIA001–NIA999 tercapai.');
  return `NIA${String(max + 1).padStart(3,'0')}`;
}
export function reserveNia(db) {
  const nia = generateNia(db); db.meta.niaSerial = Number(nia.slice(3)); return nia;
}
export function getActiveEnrollments(studentId, db = getDatabase(), date = cairoDate()) {
  return db.tables.enrollments.filter(e => e.studentId === studentId && e.status === 'active' && e.startDate <= date && (!e.endDate || e.endDate >= date));
}
export function canTeach(teacherId, programId, subjectId, db = getDatabase()) {
  return db.tables.users.some(u => u.id === teacherId && u.role === 'teacher' && u.status === 'active') &&
    db.tables.assignments.some(a => a.teacherId === teacherId && a.programId === programId && a.subjectId === subjectId && a.active);
}
export function canAccessMaterial(studentId, material, db = getDatabase(), date = cairoDate()) {
  if (!material.published || !db.tables.users.some(u => u.id === studentId && u.role === 'student' && u.status === 'active')) return false;
  return getActiveEnrollments(studentId,db,date).some(e =>
    (!material.programId || material.programId === e.programId) &&
    (material.general || db.tables.enrollmentSubjects.some(s => s.enrollmentId === e.id && s.subjectId === material.subjectId))
  );
}
export function requiredWeekdays(studentId, db = getDatabase(), date = cairoDate()) {
  const result = new Set();
  for (const e of getActiveEnrollments(studentId,db,date)) {
    const pack = db.tables.packages.find(p => p.id === e.packageId);
    if (pack?.mode === 'all') { [0,1,2,3,4].forEach(day => result.add(day)); continue; }
    const subjects = db.tables.enrollmentSubjects.filter(s => s.enrollmentId === e.id).map(s => s.subjectId);
    const assignments = db.tables.assignments.filter(a => a.programId === e.programId && subjects.includes(a.subjectId) && a.active && canTeach(a.teacherId,a.programId,a.subjectId,db)).map(a => a.id);
    db.tables.schedules.filter(s => s.active && assignments.includes(s.assignmentId) && !HOLIDAYS.includes(s.weekday)).forEach(s => result.add(s.weekday));
  }
  return [...result].sort();
}

export async function uploadMarkazFile(file,folder='materi',onProgress=()=>{}) {
  if (!authSession?.user?.id) throw new Error('Sesi login tidak ditemukan.');
  const safeName = String(file.name || 'berkas').normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g,'-').slice(-100);
  const path = `${authSession.user.id}/${folder}/${createId('berkas')}-${safeName}`;
  const contentType = file.type || 'application/octet-stream';

  // Unggahan kecil memakai Storage SDK biasa; video besar memakai TUS agar
  // dapat dilanjutkan kembali jika koneksi terputus.
  if (file.size <= 6 * 1024 * 1024) {
    const {error} = await supabase.storage.from('berkas-markaz').upload(path,file,{upsert:false,contentType});
    if (error) throw new Error(`Unggah berkas gagal: ${error.message}`);
    return path;
  }

  const {data,error:sessionError} = await supabase.auth.getSession();
  if (sessionError || !data.session?.access_token) throw new Error('Sesi unggah tidak tersedia. Silakan masuk kembali.');
  await new Promise((resolve,reject) => {
    const upload = new tus.Upload(file,{
      endpoint:`${SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays:[0,3000,5000,10000,20000],
      chunkSize:6*1024*1024,
      removeFingerprintOnSuccess:true,
      headers:{
        authorization:`Bearer ${data.session.access_token}`,
        apikey:SUPABASE_PUBLISHABLE_KEY,
        'x-upsert':'false'
      },
      metadata:{
        bucketName:'berkas-markaz',
        objectName:path,
        contentType,
        cacheControl:'3600'
      },
      onError:error => reject(new Error(`Unggah video gagal: ${error.message}`)),
      onProgress:(uploaded,total) => onProgress({uploaded,total,percent:Math.round(uploaded/total*100)}),
      onSuccess:() => resolve()
    });
    upload.start();
  });
  return path;
}
export async function deleteLargeVideoFile(value) {
  const path = String(value || '').replace(/^storage:\/\//,'');
  if (!path) return;
  const {error} = await supabase.storage.from('berkas-markaz').remove([path]);
  if (error) throw new Error(`Gagal menghapus berkas: ${error.message}`);
}
export async function acquireVideoSource(value) {
  const raw = String(value || '');
  if (raw.startsWith('storage://')) {
    const path = raw.slice('storage://'.length);
    const {data,error} = await supabase.storage.from('berkas-markaz').createSignedUrl(path,3600);
    if (error) throw new Error(`Video tidak dapat dibuka: ${error.message}`);
    return {url:data.signedUrl,release:()=>{}};
  }
  return {url:raw,release:()=>{}};
}

export async function uploadPublicMedia(file, folder = 'kegiatan') {
  if (!authSession?.user?.id) throw new Error('Sesi login tidak ditemukan.');
  if (!file || !file.size) throw new Error('Pilih file gambar yang valid.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 10 MB.');
  const safeName = String(file.name || 'gambar.png').normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80);
  const path = `${folder}/${createId('img')}-${safeName}`;
  const {error} = await supabase.storage.from('media-publik').upload(path, file, {
    upsert: true,
    contentType: file.type || 'image/jpeg',
    cacheControl: '3600'
  });
  if (error) throw new Error(`Gagal mengunggah gambar ke media-publik: ${error.message}`);
  const {data} = supabase.storage.from('media-publik').getPublicUrl(path);
  return data.publicUrl;
}
export async function deletePublicMedia(publicUrl) {
  const marker = '/storage/v1/object/public/media-publik/';
  const idx = String(publicUrl || '').indexOf(marker);
  if (idx < 0) return;
  const path = decodeURIComponent(publicUrl.slice(idx + marker.length));
  if (!path) return;
  await supabase.storage.from('media-publik').remove([path]).catch(() => {});
}
export async function pingEdgeFunction(slug) {
  const started = performance.now();
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${slug}`, { method: 'OPTIONS' });
    return { slug, ok: res.ok, status: res.status, ms: Math.round(performance.now() - started) };
  } catch (err) {
    return { slug, ok: false, status: 'NETWORK_ERR', ms: Math.round(performance.now() - started), error: err.message };
  }
}

export async function createBackup(includeMedia = false) {
  requireRole('executive');
  await flushDatabaseWrites();
  return {application:'markaz-at-taallum-lms',version:SCHEMA_VERSION,exportedAt:now(),database:clone(getDatabase()),media:[],mediaStoredInSupabase:true};
}

export async function deleteTeacherPermanent(teacherId) {
  requireRole('executive', 'admin');
  await flushDatabaseWrites();
  const { data, error } = await supabase.rpc('markaz_hapus_guru', { p_id_guru: teacherId });
  if (error) throw new Error(`Gagal menghapus guru: ${error.message}`);
  return data;
}
Debugging syntax error location
