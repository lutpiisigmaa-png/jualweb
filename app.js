import {
  STORAGE_KEYS, MARKAZ_INFO, ROLES, DAYS, HOLIDAYS, DOMICILES, EXAM_TYPES, TABLE_NAMES,
  STATUS_LABELS, BRAND_LOGO_SVG, icon, now, createId, escapeHtml, safeUrl,
  toEmbedUrl, cairoDate, isDateKey, weekday, addDays, formatDate,
  initializeDatabase, initializeAuthPage, getDatabase, mutateDatabase, upsertRow, reserveNia,
  currentUser, getPendingProfile, requireRole, login, registerStudent as registerStudentAuth,
  clearSession, getActiveEnrollments, flushDatabaseWrites, refreshDatabase,
  callStaffAccountFunction, createXenditPayment, isFinanceSchemaReady, deleteTeacherPermanent,
  canTeach, canAccessMaterial, requiredWeekdays, uploadMarkazFile,
  deleteLargeVideoFile, acquireVideoSource, uploadPublicMedia, deletePublicMedia, pingEdgeFunction, createBackup
} from './config.js';
import { initMotionEnhancements } from './motion.js';
import { taaloSvgMarkup, initTaaloInteractions } from './taalo.js';
// Data jadwal, absensi, dan materi sekarang dibaca langsung dari Supabase.

const e = escapeHtml;
const byId = (rows, id) => rows.find(row => row.id === id);
const label = status => STATUS_LABELS[status] || status;
const archivePrefix = '[Arsip] ';
function assert(condition, message) { if (!condition) throw new Error(message); }
function text(value, name, max = 200, optional = false) {
  const result = String(value ?? '').trim();
  assert((optional || result.length > 0) && result.length <= max, `${name} wajib diisi dengan panjang maksimal ${max} karakter.`);
  return result;
}
function email(value) {
  const result = text(value, 'Email', 254).toLowerCase();
  assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result), 'Alamat email tidak valid.');
  return result;
}
function phone(value) {
  const result = String(value ?? '').replace(/[\s()+.-]/g, '');
  assert(/^\d{8,16}$/.test(result), 'Nomor WhatsApp harus berisi 8–16 digit. Gunakan kode negara.');
  return result;
}

function url(value, name = 'Tautan') {
  const result = String(value ?? '').trim();
  assert(!result || safeUrl(result), `${name} harus berupa URL HTTP atau HTTPS yang valid.`);
  return result;
}
function commit(roles, action, revision) {
  const actor = requireRole(...roles);
  let result;
  mutateDatabase(db => {
    const user = byId(db.tables.users, actor.id);
    assert(user?.status === 'active' && roles.includes(user.role), 'Sesi atau akses akun berubah. Silakan masuk kembali.');
    result = action(db, user);
  }, revision);
  return result;
}
function activeProgramSubjects(db, programId) {
  return db.tables.programSubjects.filter(row => row.programId === programId && row.active).map(row => row.subjectId);
}
function enrolledSubject(db, enrollment, subjectId) {
  return db.tables.enrollmentSubjects.some(row => row.enrollmentId === enrollment.id && row.subjectId === subjectId);
}
function enrollmentValid(enrollment, date) {
  return enrollment?.status === 'active' && enrollment.startDate <= date && (!enrollment.endDate || enrollment.endDate >= date);
}
function isStaff(user) { return ['admin', 'executive'].includes(user?.role); }
export function canViewMaterial(user, material, db = getDatabase()) {
  if (!user || !material || user.status !== 'active') return false;
  if (isStaff(user)) return true;
  if (user.role === 'student') return canAccessMaterial(user.id, material, db);
  return user.role === 'teacher' && (material.teacherId === user.id ||
    (!material.general && canTeach(user.id, material.programId, material.subjectId, db)) ||
    (material.general && db.tables.assignments.some(a => a.teacherId === user.id && a.active && (!material.programId || a.programId === material.programId))));
}

// Akun dasar aktif langsung; program dibeli melalui enrollment terpisah.
export async function registerStudent(input) {
  return registerStudentAuth(input);
}
export function submitEnrollment(input, revision) {
  return commit(['student'], (db, user) => {
    const program = byId(db.tables.programs, input.programId);
    const pack = byId(db.tables.packages, input.packageId);
    assert(program?.isOpen && pack?.isOpen && pack.programId === program.id, 'Program atau paket sudah ditutup. Pilih program yang masih dibuka.');
    assert(!db.tables.enrollments.some(item => item.studentId === user.id && item.programId === program.id &&
      (item.status === 'pending' || enrollmentValid(item, cairoDate()))), 'Kamu sudah memiliki pengajuan atau langganan aktif untuk program ini.');
    const available = activeProgramSubjects(db, program.id);
    const chosen = pack.mode === 'all' ? available : [...new Set(input.subjectIds || [])];
    assert(chosen.length > 0 && chosen.every(id => available.includes(id)), 'Pilih madah yang tersedia dalam program ini.');
    if (pack.mode === 'selected') assert(chosen.length >= pack.minSubjects && chosen.length <= pack.maxSubjects,
      `Pilih ${pack.minSubjects}–${pack.maxSubjects} madah sesuai paket.`);
    const enrollment = upsertRow(db, 'enrollments', {
      studentId: user.id, programId: program.id, packageId: pack.id, status: 'pending',
      requestedAt: now(), reviewedAt: '', reviewedBy: '', reviewNote: '', startDate: '', endDate: ''
    });
    chosen.forEach(subjectId => upsertRow(db, 'enrollmentSubjects', {enrollmentId: enrollment.id, subjectId}));
    return enrollment;
  }, revision);
}
export function reviewEnrollment(id, decision, input = {}, revision) {
  assert(['active', 'rejected'].includes(decision), 'Keputusan tidak valid.');
  return commit(['admin', 'executive'], (db, user) => {
    const item = byId(db.tables.enrollments, id);
    assert(item?.status === 'pending', 'Pengajuan sudah diproses atau tidak ditemukan.');
    const endDate = String(input.endDate || '');
    assert(!endDate || (isDateKey(endDate) && endDate >= cairoDate()), 'Tanggal akhir langganan tidak valid.');
    return upsertRow(db, 'enrollments', {
      ...item, status: decision, startDate: decision === 'active' ? cairoDate() : '',
      endDate: decision === 'active' ? endDate : '', reviewedAt: now(), reviewedBy: user.id,
      reviewNote: text(input.note, 'Catatan verifikasi', 2000, true)
    });
  }, revision);
}
export function saveLearning(materialId, patch) {
  return commit(['student'], (db, user) => {
    const material = byId(db.tables.materials, materialId);
    assert(material && canAccessMaterial(user.id, material, db), 'Akses materi ini tidak tersedia.');
    const old = db.tables.learning.find(row => row.studentId === user.id && row.materialId === materialId);
    const note = patch.note === undefined ? old?.note || '' : String(patch.note);
    assert(note.length <= 50000, 'Catatan maksimal 50.000 karakter.');
    return upsertRow(db, 'learning', {
      id: old?.id, studentId: user.id, materialId, note,
      done: patch.done === undefined ? old?.done || false : !!patch.done
    });
  });
}
export function teachingRoster(teacherId, programId, subjectId, date = cairoDate(), db = getDatabase()) {
  if (!canTeach(teacherId, programId, subjectId, db)) return [];
  return db.tables.enrollments.filter(item => item.programId === programId && enrollmentValid(item, date) && enrolledSubject(db, item, subjectId))
    .map(enrollment => ({enrollment, student: byId(db.tables.users, enrollment.studentId)}))
    .filter(row => row.student?.status === 'active')
    .sort((a, b) => a.student.name.localeCompare(b.student.name, 'id'));
}
export function saveAttendance(input, revision) {
  return commit(['teacher', 'executive'], (db, actor) => {
    const date = String(input.date || cairoDate());
    assert(isDateKey(date) && date <= cairoDate(), 'Absensi harus memakai tanggal Kairo hari ini atau sebelumnya.');
    assert(!HOLIDAYS.includes(weekday(date)), 'Jumat dan Sabtu hari libur resmi. Absensi streak tidak diisi pada hari libur.');
    assert(['hadir', 'izin', 'alpha'].includes(input.status), 'Status absensi tidak valid.');
    const teacherId = actor.role === 'teacher' ? actor.id : input.teacherId;
    const enrollment = byId(db.tables.enrollments, input.enrollmentId);
    assert(enrollmentValid(enrollment, date) && byId(db.tables.users, enrollment.studentId)?.status === 'active', 'Langganan santri tidak aktif pada tanggal ini.');
    assert(canTeach(teacherId, enrollment.programId, input.subjectId, db), 'Madah ini bukan penugasan guru yang dipilih.');
    assert(enrolledSubject(db, enrollment, input.subjectId), 'Santri tidak mengambil madah ini.');
    const assignmentIds = db.tables.assignments.filter(a => a.teacherId === teacherId && a.programId === enrollment.programId && a.subjectId === input.subjectId && a.active).map(a => a.id);
    assert(db.tables.schedules.some(s => s.active && assignmentIds.includes(s.assignmentId) && s.weekday === weekday(date)), 'Madah ini tidak dijadwalkan pada tanggal yang dipilih.');
    const old = db.tables.attendance.find(a => a.enrollmentId === enrollment.id && a.subjectId === input.subjectId && a.date === date);
    return upsertRow(db, 'attendance', {
      id: old?.id, studentId: enrollment.studentId, enrollmentId: enrollment.id,
      subjectId: input.subjectId, date, status: input.status, teacherId, countsForStreak: true
    });
  }, revision);
}
function dailyAttendance(records) {
  if (records.some(row => row.status === 'alpha')) return 'alpha';
  if (records.some(row => row.status === 'hadir')) return 'hadir';
  if (records.some(row => row.status === 'izin')) return 'izin';
  return 'waiting';
}
export function streakFor(studentId, db = getDatabase(), today = cairoDate()) {
  assert(isDateKey(today), 'Tanggal streak tidak valid.');
  const grouped = new Map();
  db.tables.attendance.filter(row => row.studentId === studentId && row.date <= today && row.countsForStreak && !HOLIDAYS.includes(weekday(row.date)))
    .forEach(row => grouped.set(row.date, [...(grouped.get(row.date) || []), row]));
  let count = 0;
  [...grouped.keys()].sort().forEach(date => {
    const status = dailyAttendance(grouped.get(date));
    if (status === 'alpha') count = 0;
    else if (status === 'hadir') count++;
  });
  const todayStatus = dailyAttendance(grouped.get(today) || []);
  let state = todayStatus;
  let message;
  if (HOLIDAYS.includes(weekday(today))) { state = 'freeze'; message = 'Streak Freeze · Hari Libur'; }
  else if (!getActiveEnrollments(studentId, db, today).length) { state = 'inactive'; message = 'Daftar program untuk memulai perjalanan istiqomah.'; }
  else if (!requiredWeekdays(studentId, db, today).includes(weekday(today))) { state = 'freeze'; message = 'Hari Tanpa Jadwal · Streak Aman'; }
  else message = {
    hadir: 'Hadir hari ini · Api istiqomah menyala!', alpha: 'Alpha hari ini · Mulai kembali pada pertemuan berikutnya.',
    izin: 'Izin tercatat · Streak aman tanpa tambahan hitungan.', waiting: 'Menunggu absensi guru · Belum dianggap Alpha.'
  }[todayStatus];
  const week = Array.from({length: 7}, (_, index) => {
    const date = addDays(today, index - 6), records = grouped.get(date) || [];
    const status = HOLIDAYS.includes(weekday(date)) ? 'freeze' : records.length ? dailyAttendance(records) :
      requiredWeekdays(studentId, db, date).includes(weekday(date)) ? 'waiting' : 'freeze';
    return {date, day: DAYS[weekday(date)], status};
  });
  return {count, state, message, week};
}
export function streakLeaderboard(db = getDatabase(), today = cairoDate()) {
  return db.tables.users.filter(u => u.role === 'student' && u.status === 'active')
    .map(user => ({id: user.id, name: user.name, nia: user.nia, ...streakFor(user.id, db, today)}))
    .filter(row => row.count > 0 || getActiveEnrollments(row.id, db, today).length)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'id')).slice(0, 5);
}
export function claimKta() {
  return commit(['student'], (db, user) => {
    const old = db.tables.ktaRequests.find(row => row.studentId === user.id);
    const name = db.tables.ktaNames.find(row => row.studentId === user.id && row.active);
    return upsertRow(db, 'ktaRequests', {
      id: old?.id, studentId: user.id, nameId: name?.id || '', gmail: old?.gmail || '',
      phone: old?.phone || user.phone, domicile: old?.domicile || user.domicile,
      status: 'active', source: 'self', requestedAt: old?.requestedAt || now(), whatsappOpenedAt: old?.whatsappOpenedAt || ''
    });
  });
}
export function submitKta(input, revision) {
  return commit(['student'], (db, user) => {
    const name = byId(db.tables.ktaNames, input.nameId);
    assert(name?.active && name.studentId === user.id, 'Pilih nama resmi milik akunmu dari master santri.');
    const gmail = email(input.gmail);
    assert(/@gmail\.com$/i.test(gmail), 'Gunakan alamat Gmail dengan akhiran @gmail.com.');
    const old = db.tables.ktaRequests.find(row => row.studentId === user.id);
    return upsertRow(db, 'ktaRequests', {
      id: old?.id, studentId: user.id, nameId: name.id, gmail,
      phone: phone(input.phone), domicile: text(input.domicile, 'Domisili Kairo', 120),
      status: 'requested', source: 'request', requestedAt: now(), whatsappOpenedAt: ''
    });
  }, revision);
}
export function ktaWhatsappLink(request, db = getDatabase()) {
  const student = byId(db.tables.users, request.studentId);
  const name = byId(db.tables.ktaNames, request.nameId);
  assert(student && name?.studentId === student.id, 'Data nama KTA tidak cocok.');
  const message = [
    "Assalamu'alaikum. Saya mengajukan pembuatan KTA Markaz At-Ta'allum.", '',
    `Nama Resmi: ${name.officialName}`, `NIA: ${student.nia}`, `Gmail: ${request.gmail}`,
    `No HP / WhatsApp: ${request.phone}`, `Domisili Kairo: ${request.domicile}`, '',
    "*⚠️ JANGAN LUPA LAMPIRKAN FOTO DIRI ANDA PADA CHAT INI UNTUK PEMBUATAN KTA MARKAZ AT-TA'ALLUM!*"
  ].join('\n');
  return `https://wa.me/${MARKAZ_INFO.ktaWhatsapp}?text=${encodeURIComponent(message)}`;
}
export function updateKtaStatus(studentId, status, revision) {
  assert(['missing', 'requested', 'printing', 'active'].includes(status), 'Status KTA tidak valid.');
  return commit(['admin', 'executive'], (db) => {
    const user = byId(db.tables.users, studentId);
    assert(user?.role === 'student', 'Santri tidak ditemukan.');
    const old = db.tables.ktaRequests.find(row => row.studentId === studentId);
    const name = db.tables.ktaNames.find(row => row.studentId === studentId && row.active);
    return upsertRow(db, 'ktaRequests', {
      id: old?.id, studentId, nameId: old?.nameId || name?.id || '', gmail: old?.gmail || '',
      phone: old?.phone || user.phone, domicile: old?.domicile || user.domicile,
      status, source: old?.source || 'admin', requestedAt: old?.requestedAt || now(), whatsappOpenedAt: old?.whatsappOpenedAt || ''
    });
  }, revision);
}
export function saveEvaluation(input, revision) {
  return commit(['teacher', 'executive'], (db, actor) => {
    const teacherId = actor.role === 'teacher' ? actor.id : input.teacherId;
    assert(canTeach(teacherId, input.programId, input.subjectId, db), 'Penugasan guru tidak sesuai.');
    const student = byId(db.tables.users, input.studentId);
    assert(student?.status === 'active' && student.role === 'student' && getActiveEnrollments(student.id, db).some(enrollment =>
      enrollment.programId === input.programId && enrolledSubject(db, enrollment, input.subjectId)), 'Santri tidak mengambil madah ini.');
    const examType = EXAM_TYPES.includes(input.examType) ? input.examType : 'Mutabaah';
    const evalDate = input.date && isDateKey(input.date) ? input.date : cairoDate();
    const rawScore = String(input.score ?? '').trim().replace(',', '.');
    let score = '';
    if (rawScore !== '') {
      const parsed = Number(rawScore);
      assert(Number.isFinite(parsed) && parsed >= 0 && parsed <= 100, 'Nilai ujian harus berada di rentang 0–100.');
      score = Math.round(parsed * 100) / 100;
    }
    const bodyText = text(input.body, 'Catatan perkembangan', 4000, score !== '');
    assert(score !== '' || bodyText.length > 0, 'Isi nilai ujian atau catatan perkembangan.');
    return upsertRow(db, 'evaluations', {
      id: input.id, studentId: student.id, teacherId, programId: input.programId, subjectId: input.subjectId,
      examType, date: evalDate, score, body: bodyText
    });
  }, revision);
}
export async function saveMaterial(input, file = null, revision, onProgress = () => {}) {
  const actor = requireRole('teacher', 'admin', 'executive');
  const base = getDatabase();
  const general = actor.role !== 'teacher' && !!input.general;
  const data = {
    title: text(input.title, 'Judul materi', 160), description: text(input.description, 'Deskripsi', 3000, true),
    programId: String(input.programId || ''), subjectId: general ? '' : String(input.subjectId || ''),
    teacherId: actor.role === 'teacher' ? actor.id : '', general, published: input.published !== false,
    videoUrl: (() => { const value = String(input.videoUrl || '').trim(); assert(!value || safeUrl(value) || value.startsWith('storage://'), 'Tautan video tidak valid.'); return value; })(),
    pdfUrl: url(input.pdfUrl, 'Link modul'), quizUrl: url(input.quizUrl, 'Link kuis')
  };
  const old = input.id ? byId(base.tables.materials, input.id) : null;
  assert(!input.id || old, 'Materi tidak ditemukan.');
  if (isStaff(actor) && old) data.teacherId = old.teacherId;
  assert(actor.role !== 'teacher' || !old || old.teacherId === actor.id, 'Guru hanya dapat mengubah unggahannya sendiri.');
  if (actor.role === 'teacher') assert(canTeach(actor.id, data.programId, data.subjectId, base), 'Pilih madah yang ditugaskan kepadamu.');
  if (!data.videoUrl && old && !file && input.keepVideo !== false) data.videoUrl = old.videoUrl;
  assert(!file || file.size > 0, 'File video kosong. Pilih file yang berisi rekaman.');
  assert(file?.size || data.videoUrl || data.pdfUrl || data.quizUrl, 'Isi video, modul PDF atau link kuis.');
  let stagedPath;
  try {
    if (file?.size) {
      assert(file.type.startsWith('video/') || /\.(mp4|webm|ogg|mkv)$/i.test(file.name), 'Pilih file video yang valid.');
      stagedPath = await uploadMarkazFile(file, 'rekaman', onProgress);
      data.videoUrl = `storage://${stagedPath}`;
    }
    const result = commit(['teacher', 'admin', 'executive'], (db, user) => {
      assert(user.id === actor.id, 'Akun berubah selama pengunggahan.');
      const current = input.id ? byId(db.tables.materials, input.id) : null;
      assert(!input.id || current, 'Materi sudah dihapus.');
      if (user.role === 'teacher') assert(canTeach(user.id, data.programId, data.subjectId, db) && (!current || current.teacherId === user.id), 'Penugasan atau kepemilikan materi berubah.');
      return upsertRow(db, 'materials', {...data, id: input.id || createId('material')});
    }, revision ?? base.meta.revision);
    await flushDatabaseWrites();
    if (old?.videoUrl.startsWith('storage://') && old.videoUrl !== result.videoUrl &&
        !getDatabase().tables.materials.some(m => m.videoUrl === old.videoUrl))
      await deleteLargeVideoFile(old.videoUrl.slice('storage://'.length)).catch(() => {});
    return result;
  } catch (error) {
    if (stagedPath) await deleteLargeVideoFile(stagedPath).catch(() => {});
    throw error;
  }
}
export async function removeMaterial(id) {
  let removed;
  commit(['teacher', 'admin', 'executive'], (db, user) => {
    removed = byId(db.tables.materials, id);
    assert(removed && (isStaff(user) || removed.teacherId === user.id), 'Materi tidak ditemukan atau bukan unggahanmu.');
    db.tables.materials = db.tables.materials.filter(row => row.id !== id);
    db.tables.learning = db.tables.learning.filter(row => row.materialId !== id);
  });
  await flushDatabaseWrites();
  if (removed?.videoUrl?.startsWith('storage://'))
    await deleteLargeVideoFile(removed.videoUrl.slice('storage://'.length)).catch(() => {});
}
export function saveAnnouncement(input, revision) {
  return commit(['admin', 'executive'], (db, user) => upsertRow(db, 'announcements', {
    id: input.id, title: text(input.title, 'Judul pengumuman', 160), body: text(input.body, 'Isi pengumuman', 5000),
    category: text(input.category || 'Informasi', 'Kategori', 100), published: input.published !== false, authorId: user.id
  }), revision);
}
export function removeAnnouncement(id) {
  return commit(['admin', 'executive'], db => { db.tables.announcements = db.tables.announcements.filter(row => row.id !== id); });
}
export function saveProgram(input, revision) {
  return commit(['executive'], db => {
    const name = text(input.name, 'Nama program', 150);
    assert(!db.tables.programs.some(row => row.id !== input.id && row.name.trim().toLowerCase() === name.toLowerCase()),
      'Nama program tersebut sudah terdaftar.');
    const program = upsertRow(db, 'programs', {
      id: input.id, name, description: text(input.description, 'Deskripsi', 1000, true), isOpen: !!input.isOpen
    });
    const subjectIds = Array.isArray(input.subjectIds) ? [...new Set(input.subjectIds.filter(Boolean))] : [];
    if (!input.id && subjectIds.length) {
      subjectIds.forEach(subjectId => {
        if (byId(db.tables.subjects, subjectId)) {
          upsertRow(db, 'programSubjects', {programId: program.id, subjectId, active: true});
        }
      });
      const activeCount = activeProgramSubjects(db, program.id).length;
      if (activeCount > 0 && input.createDefaultPackages !== false) {
        upsertRow(db, 'packages', {
          programId: program.id, name: 'Mutqin / Seluruh Maddah', mode: 'all',
          isOpen: !!input.isOpen, minSubjects: activeCount, maxSubjects: activeCount
        });
        if (activeCount > 1) {
          upsertRow(db, 'packages', {
            programId: program.id, name: 'Reguler / Pilihan Maddah', mode: 'selected',
            isOpen: !!input.isOpen, minSubjects: 1, maxSubjects: activeCount
          });
        }
      }
    }
    return program;
  }, revision);
}
export function removeProgram(id) {
  return commit(['executive'], db => {
    const program = byId(db.tables.programs, id);
    assert(program, 'Program tidak ditemukan.');
    assert(!db.tables.enrollments.some(row => row.programId === id),
      'Program sudah memiliki riwayat pendaftaran santri dan tidak boleh dihapus permanen. Matikan sakelar pendaftaran untuk menutupnya.');
    assert(!db.tables.materials.some(row => row.programId === id) && !db.tables.evaluations.some(row => row.programId === id) && !db.tables.invoices.some(row => row.programId === id),
      'Program masih memiliki materi, nilai evaluasi, atau tagihan terkait. Matikan sakelar pendaftaran agar riwayat tetap aman.');
    const assignmentIds = new Set(db.tables.assignments.filter(a => a.programId === id).map(a => a.id));
    db.tables.schedules = db.tables.schedules.filter(s => !assignmentIds.has(s.assignmentId));
    db.tables.assignments = db.tables.assignments.filter(a => a.programId !== id);
    db.tables.programSubjects = db.tables.programSubjects.filter(ps => ps.programId !== id);
    db.tables.packages = db.tables.packages.filter(pk => pk.programId !== id);
    db.tables.programs = db.tables.programs.filter(p => p.id !== id);
  });
}
export function removePackage(id) {
  return commit(['executive'], db => {
    const pack = byId(db.tables.packages, id);
    assert(pack, 'Paket tidak ditemukan.');
    assert(!db.tables.enrollments.some(row => row.packageId === id),
      'Paket sudah digunakan pada pendaftaran santri. Tutup pendaftaran paket sebagai gantinya.');
    db.tables.packages = db.tables.packages.filter(row => row.id !== id);
    return pack.programId;
  });
}
export function savePackage(input, revision) {
  return commit(['executive'], db => {
    const old = input.id ? byId(db.tables.packages, input.id) : null;
    assert(byId(db.tables.programs, input.programId), 'Program tidak ditemukan.');
    assert(['all', 'selected'].includes(input.mode), 'Mode paket tidak valid.');
    assert(!old || !db.tables.enrollments.some(row => row.packageId === old.id) || (old.mode === input.mode && old.programId === input.programId), 'Mode dan program paket yang sudah digunakan tidak boleh diganti. Buat paket baru.');
    const max = activeProgramSubjects(db, input.programId).length;
    assert(max > 0, 'Tambahkan madah program terlebih dahulu.');
    const minSubjects = input.mode === 'all' ? max : Number(input.minSubjects);
    const maxSubjects = input.mode === 'all' ? max : Number(input.maxSubjects);
    assert(Number.isInteger(minSubjects) && Number.isInteger(maxSubjects) && minSubjects >= 1 && maxSubjects >= minSubjects && maxSubjects <= max, 'Batas pilihan madah tidak valid.');
    return upsertRow(db, 'packages', {id: input.id, programId: input.programId, name: text(input.name, 'Nama paket', 150),
      mode: input.mode, isOpen: !!input.isOpen, minSubjects, maxSubjects});
  }, revision);
}
export function saveProgramSubject(input, revision) {
  return commit(['executive'], db => {
    assert(byId(db.tables.programs, input.programId), 'Program tidak ditemukan.');
    let subject = input.subjectId ? byId(db.tables.subjects, input.subjectId) : null;
    if (!subject) {
      const name = text(input.name, 'Nama madah', 120);
      subject = db.tables.subjects.find(row => row.name.toLowerCase() === name.toLowerCase()) ||
        upsertRow(db, 'subjects', {name, description: text(input.description, 'Deskripsi madah', 500, true)});
    }
    const old = db.tables.programSubjects.find(row => row.programId === input.programId && row.subjectId === subject.id);
    const result = upsertRow(db, 'programSubjects', {id: old?.id, programId: input.programId, subjectId: subject.id, active: input.active !== false});
    const count = activeProgramSubjects(db, input.programId).length;
    assert(count > 0 || !db.tables.packages.some(pack => pack.programId === input.programId), 'Sisakan minimal satu madah pada program yang memiliki paket.');
    db.tables.packages.filter(pack => pack.programId === input.programId).forEach(pack => {
      upsertRow(db, 'packages', {...pack, maxSubjects: count, minSubjects: pack.mode === 'all' ? count : Math.min(pack.minSubjects, count)});
    });
    return result;
  }, revision);
}
export function saveTeacher(input, revision) {
  return commit(['executive'], db => {
    const old = input.id ? byId(db.tables.users, input.id) : null;
    assert(!input.id || old?.role === 'teacher', 'Akun guru tidak ditemukan.');
    const code = text(input.code, 'Kode guru', 30).toUpperCase();
    assert(/^UST-[A-Z0-9-]{2,25}$/.test(code), 'Kode guru menggunakan format UST-01 atau UST-02.');
    assert(['active', 'suspended'].includes(input.status), 'Status guru tidak valid.');
    assert(!old?.title.startsWith(archivePrefix), 'Akun ini telah diarsipkan. Buat akun guru baru.');
    return upsertRow(db, 'users', {
      id: input.id, nia: '', code, name: text(input.name, 'Nama guru', 150), email: old?.authId ? old.email : email(input.email),
      phone: input.phone ? phone(input.phone) : '', domicile: text(input.domicile, 'Domisili', 120, true),
      role: 'teacher', status: old?.authId ? input.status : 'pending', title: text(input.title || 'Pengajar', 'Status jabatan', 150)
    });
  }, revision);
}
export function saveAssignment(input, revision) {
  return commit(['executive'], db => {
    const teacher = byId(db.tables.users, input.teacherId);
    assert(teacher?.role === 'teacher' && !teacher.title.startsWith(archivePrefix), 'Guru tidak ditemukan atau sudah diarsipkan.');
    assert(db.tables.programSubjects.some(link => link.programId === input.programId && link.subjectId === input.subjectId), 'Madah tidak terdaftar pada program.');
    const old = db.tables.assignments.find(row => row.teacherId === input.teacherId && row.programId === input.programId && row.subjectId === input.subjectId);
    return upsertRow(db, 'assignments', {id: old?.id, teacherId: input.teacherId, programId: input.programId, subjectId: input.subjectId, active: input.active !== false});
  }, revision);
}
export function saveSchedule(input, revision) {
  return commit(['executive'], db => {
    const assignment = byId(db.tables.assignments, input.assignmentId);
    assert(assignment?.active && canTeach(assignment.teacherId, assignment.programId, assignment.subjectId, db), 'Penugasan harus aktif dan gurunya terverifikasi.');
    const day = Number(input.weekday);
    assert(Number.isInteger(day) && day >= 0 && day <= 4, 'Jadwal aktif hanya Ahad sampai Kamis.');
    const startTime = String(input.startTime || ''), endTime = String(input.endTime || '');
    assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) && /^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) && endTime > startTime, 'Jam mulai dan selesai tidak valid.');
    const room = text(input.room, 'Ruangan', 120), active = input.active !== false;
    if (active) for (const schedule of db.tables.schedules.filter(row => row.id !== input.id && row.active && row.weekday === day)) {
      const other = byId(db.tables.assignments, schedule.assignmentId);
      if (!other?.active || !canTeach(other.teacherId, other.programId, other.subjectId, db)) continue;
      assert(!(schedule.startTime < endTime && startTime < schedule.endTime && (other.teacherId === assignment.teacherId || schedule.room.toLowerCase() === room.toLowerCase())), 'Jadwal bertabrakan dengan jam mengajar guru atau penggunaan ruangan.');
    }
    return upsertRow(db, 'schedules', {id: input.id, assignmentId: assignment.id, weekday: day, startTime, endTime, room, active});
  }, revision);
}
export function removeSchedule(id) {
  return commit(['executive'], db => { db.tables.schedules = db.tables.schedules.filter(row => row.id !== id); });
}
export function removeTeacher(id) {
  return commit(['executive'], db => {
    const teacher = byId(db.tables.users, id);
    assert(teacher?.role === 'teacher', 'Guru tidak ditemukan.');
    const assignmentIds = db.tables.assignments.filter(a => a.teacherId === id).map(a => a.id);
    upsertRow(db, 'users', {...teacher, status: 'suspended', title: teacher.title.startsWith(archivePrefix) ? teacher.title : archivePrefix + teacher.title});
    db.tables.assignments.filter(a => a.teacherId === id).forEach(a => upsertRow(db, 'assignments', {...a, active: false}));
    db.tables.schedules.filter(s => assignmentIds.includes(s.assignmentId)).forEach(s => upsertRow(db, 'schedules', {...s, active: false}));
    return 'archived';
  });
}
export function updateStudent(input, revision) {
  return commit(['admin', 'executive'], db => {
    const old = byId(db.tables.users, input.id);
    assert(old?.role === 'student', 'Santri tidak ditemukan.');
    const nia = String(input.nia ?? old.nia ?? '').trim().toUpperCase();
    assert(['active', 'suspended', 'rejected'].includes(input.status), 'Status akun tidak valid.');
    if (nia) {
      assert(/^NIA\d{3}$/.test(nia) && nia !== 'NIA000', 'Gunakan format NIA001–NIA999.');
      assert(!db.tables.users.some(u => u.id !== old.id && (u.nia || '').toUpperCase() === nia), `NIA ${nia} sudah digunakan oleh santri lain.`);
      db.meta.niaSerial = Math.max(db.meta.niaSerial, Number(nia.slice(3)));
    }
    const phoneValue = input.phone ? phone(input.phone) : old.phone || '';
    const parentWaValue = input.parentWhatsapp !== undefined ? (String(input.parentWhatsapp).trim() ? phone(input.parentWhatsapp) : '') : (old.parentWhatsapp || '');
    const domicileValue = String(input.domicile ?? old.domicile ?? '').trim();
    const previousDetail = db.tables.studentDetails.find(item => item.studentId === old.id) || {};
    const detail = {
      id: old.id, studentId: old.id,
      passportNumber: String(input.passportNumber ?? previousDetail.passportNumber ?? '').trim(),
      fatherName: String(input.fatherName ?? previousDetail.fatherName ?? '').trim(),
      fatherPhone: String(input.fatherPhone ?? previousDetail.fatherPhone ?? '').trim(),
      motherName: String(input.motherName ?? previousDetail.motherName ?? '').trim(),
      motherPhone: String(input.motherPhone ?? previousDetail.motherPhone ?? '').trim(),
      originProvince: String(input.originProvince ?? previousDetail.originProvince ?? '').trim(),
      originCity: String(input.originCity ?? previousDetail.originCity ?? '').trim(),
      egyptAddress: String(input.egyptAddress ?? previousDetail.egyptAddress ?? '').trim()
    };
    if (detail.passportNumber) {
      const normalizedPassport = detail.passportNumber.replace(/\s+/g, '').toUpperCase();
      assert(!db.tables.studentDetails.some(item => item.studentId !== old.id && item.passportNumber.replace(/\s+/g, '').toUpperCase() === normalizedPassport),
        'Nomor paspor tersebut sudah terdaftar pada santri lain.');
      upsertRow(db,'studentDetails',detail);
    }
    return upsertRow(db, 'users', {...old, nia, name: text(input.name, 'Nama', 150), email: old.email,
      phone: phoneValue, parentWhatsapp: parentWaValue, domicile: domicileValue, status: input.status});
  }, revision);
}
export function saveInvoice(input, revision) {
  return commit(['admin', 'executive'], db => {
    const student = byId(db.tables.users, input.studentId);
    assert(student?.role === 'student', 'Santri tidak ditemukan.');
    const amount = Number(input.amount);
    assert(Number.isInteger(amount) && amount > 0, 'Nominal tagihan harus berupa bilangan bulat lebih dari 0.');
    assert(['bulanan', 'per_program', 'sekali_bayar'].includes(input.periodScheme), 'Skema periode pembayaran tidak valid.');
    const old = input.id ? byId(db.tables.invoices, input.id) : null;
    return upsertRow(db, 'invoices', {
      id: old?.id, studentId: student.id, enrollmentId: input.enrollmentId || old?.enrollmentId || '',
      programId: input.programId || old?.programId || '', title: text(input.title, 'Judul tagihan', 160),
      periodScheme: input.periodScheme, periodLabel: text(input.periodLabel || '', 'Label periode', 80, true),
      amount, currency: text(input.currency || 'EGP', 'Mata uang', 10), noInstallment: true,
      dueDate: input.dueDate && isDateKey(input.dueDate) ? input.dueDate : '',
      status: old?.status || 'unpaid', paymentProvider: old?.paymentProvider || '',
      gatewayRef: old?.gatewayRef || '', paymentUrl: old?.paymentUrl || ''
    });
  }, revision);
}
export function submitManualPayment(invoiceId, input, revision) {
  return commit(['student'], (db, user) => {
    const invoice = byId(db.tables.invoices, invoiceId);
    assert(invoice && invoice.studentId === user.id, 'Tagihan tidak ditemukan.');
    assert(['unpaid', 'pending_verification'].includes(invoice.status), 'Tagihan ini tidak dapat dibayar lagi.');
    upsertRow(db, 'payments', {
      invoiceId: invoice.id, studentId: user.id, method: 'manual_transfer',
      amountPaid: invoice.amount, status: 'pending',
      transactionRef: text(input.transactionRef, 'Referensi / kode transfer', 120),
      note: text(input.note, 'Catatan pembayaran', 1000, true), verifiedBy: '', verifiedAt: ''
    });
    return upsertRow(db, 'invoices', {...invoice, status: 'pending_verification'});
  }, revision);
}
export function verifyPayment(paymentId, decision, note = '', revision) {
  assert(['verified', 'rejected'].includes(decision), 'Keputusan verifikasi tidak valid.');
  return commit(['admin', 'executive'], (db, actor) => {
    const payment = byId(db.tables.payments, paymentId);
    assert(payment && payment.status === 'pending', 'Pembayaran tidak ditemukan atau sudah diverifikasi.');
    const invoice = byId(db.tables.invoices, payment.invoiceId);
    assert(invoice, 'Tagihan terkait tidak ditemukan.');
    upsertRow(db, 'payments', {
      ...payment, status: decision, note: text(note || payment.note, 'Catatan verifikasi', 1000, true),
      verifiedBy: actor.id, verifiedAt: now()
    });
    return upsertRow(db, 'invoices', {...invoice, status: decision === 'verified' ? 'paid' : 'unpaid'});
  }, revision);
}
export function removeStudent(id) {
  return commit(['admin', 'executive'], db => {
    const student = byId(db.tables.users,id);
    assert(student?.role === 'student', 'Santri tidak ditemukan.');
    upsertRow(db,'users',{...student,status:'suspended'});
    db.tables.enrollments.filter(row => row.studentId === id && row.status === 'active')
      .forEach(row => upsertRow(db,'enrollments',{...row,status:'expired',endDate:row.endDate || cairoDate()}));
  });
}
export function saveMasterName(input, revision) {
  return commit(['executive'], db => {
    assert(byId(db.tables.users, input.studentId)?.role === 'student', 'Akun santri tidak ditemukan.');
    const old = input.id ? byId(db.tables.ktaNames, input.id) : null;
    assert(!old || old.studentId === input.studentId, 'Pemilik nama master tidak boleh diganti.');
    return upsertRow(db, 'ktaNames', {id: input.id, studentId: input.studentId, officialName: text(input.officialName, 'Nama resmi', 150), active: input.active !== false});
  }, revision);
}
export function attendanceAnalytics(db = getDatabase(), today = cairoDate()) {
  return Array.from({length: 7}, (_, index) => {
    const date = addDays(today, index - 6), groups = new Map();
    db.tables.attendance.filter(row => row.date === date && row.countsForStreak && !HOLIDAYS.includes(weekday(date)))
      .forEach(row => groups.set(row.studentId, [...(groups.get(row.studentId) || []), row]));
    const statuses = [...groups.values()].map(dailyAttendance);
    return {date, hadir: statuses.filter(s => s === 'hadir').length, izin: statuses.filter(s => s === 'izin').length, alpha: statuses.filter(s => s === 'alpha').length, total: statuses.length};
  });
}

// Controller antarmuka. Bootstrap dijaga agar fungsi domain dapat diuji di Node.
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
let page = '', root, activeView = null, cinemaGeneration = 0;
const pendingNotes = new Map();
let ui = {materialQuery: '', completion: 'all', subject: '', studentQuery: '', studentStatus: 'all', studentPage: 1, studentPageSize: 25, assignmentId: '', attendanceDate: '', lastDate: '', invoiceStatus: 'all', invoiceQuery: ''};
function debounce(fn, delay = 180) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); };
}
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
const badge = (value, display = label(value)) => `<span class="badge ${e(value)}">${e(display)}</span>`;
const button = (action, title, value = '', variant = '') => `<button type="button" class="btn btn-sm ${variant}" data-action="${action}" data-id="${e(value)}">${title}</button>`;
const empty = (title, description = '') => `<div class="empty-state">${icon('book')}<h3>${e(title)}</h3>${description ? `<p>${e(description)}</p>` : ''}</div>`;
const brand = (subtitle, db = null) => {
  let logoHtml = BRAND_LOGO_SVG;
  try {
    const activeDb = db || getDatabase();
    const logoItem = (activeDb?.tables?.siteMedia || []).find(m => m.category === 'logo' && m.published && safeUrl(m.imageUrl));
    if (logoItem) logoHtml = `<img src="${e(safeUrl(logoItem.imageUrl))}" alt="${e(MARKAZ_INFO.name)}">`;
  } catch { /* fallback to SVG when DB not loaded yet */ }
  return `<a class="brand" href="index.html"><span class="brand-mark">${logoHtml}</span><span class="brand-name">${e(MARKAZ_INFO.name)}<small>${e(subtitle)}</small></span></a>`;
};
function getFeatureFlags(db = null) {
  const defaults = {video_landing: true, pembayaran_xendit: true, kartu_streak: true, galeri_publik: true, banner_teks: ''};
  try {
    const activeDb = db || getDatabase();
    const row = (activeDb?.tables?.siteSettings || []).find(s => s.id === 'feature_flags');
    return row?.value && typeof row.value === 'object' ? {...defaults, ...row.value} : defaults;
  } catch { return defaults; }
}
function getCustomWidgets(db = null) {
  try {
    const activeDb = db || getDatabase();
    const row = (activeDb?.tables?.siteSettings || []).find(s => s.id === 'custom_widgets');
    return Array.isArray(row?.value?.items) ? row.value.items : [];
  } catch { return []; }
}
function globalBannerHtml(db) {
  const textVal = String(getFeatureFlags(db).banner_teks || '').trim();
  return textVal ? `<div class="notice-banner orange" style="margin-bottom:16px"><p>${e(textVal)}</p></div>` : '';
}
function customWidgetsSection(targetRole, db) {
  const items = getCustomWidgets(db).filter(w => w.active !== false && (w.target === 'all' || w.target === targetRole));
  if (!items.length) return '';
  return `<section class="panel" id="fitur-kustom">${panelHeading('Fitur & Informasi Tambahan', 'Dikelola langsung melalui Markaz Developer Console.')}<div class="feature-grid">${items.map(w => `<article class="feature-card"><h3>${e(w.title)}</h3><p>${e(w.description || '')}</p>${safeUrl(w.linkUrl) ? `<a class="btn btn-secondary btn-sm" href="${e(safeUrl(w.linkUrl))}" target="_blank" rel="noopener noreferrer">${e(w.linkLabel || 'Buka Fitur ↗')}</a>` : ''}</article>`).join('')}</div></section>`;
}
const panelHeading = (title, description = '', action = '') => `<div class="panel-head"><div><h2>${e(title)}</h2>${description ? `<p>${e(description)}</p>` : ''}</div>${action}</div>`;
const stat = (title, value, symbol, hint) => `<article class="stat-card"><div class="stat-top">${e(title)}<span class="stat-symbol">${icon(symbol)}</span></div><strong>${e(value)}</strong><small>${e(hint)}</small></article>`;
function field(name, title, value = '', type = 'text', attributes = '') {
  return `<div class="form-group"><label for="field-${name}">${e(title)}</label><input id="field-${name}" name="${name}" type="${type}" value="${e(value)}" ${attributes}></div>`;
}
function textarea(name, title, value = '', attributes = '') {
  return `<div class="form-group"><label for="field-${name}">${e(title)}</label><textarea id="field-${name}" name="${name}" ${attributes}>${e(value)}</textarea></div>`;
}
function options(rows, selected = '', getLabel = row => row.name) {
  return rows.map(row => `<option value="${e(row.id)}" ${row.id === selected ? 'selected' : ''}>${e(getLabel(row))}</option>`).join('');
}
function select(name, title, content, attributes = '') {
  return `<div class="form-group"><label for="field-${name}">${e(title)}</label><select id="field-${name}" name="${name}" ${attributes}>${content}</select></div>`;
}
const checkbox = (name, title, checked = false) => `<label class="check-label"><input name="${name}" type="checkbox" ${checked ? 'checked' : ''}> ${e(title)}</label>`;
const formEnd = (title = 'Simpan') => `<p class="dialog-error" role="alert" data-form-error></p><div class="form-actions"><button class="btn" type="submit">${e(title)}</button></div></form>`;
function formStart(name, db = getDatabase()) { return `<form data-form="${name}" data-revision="${db.meta.revision}">`; }
const readForm = form => Object.fromEntries(new FormData(form));
function showToast(message, type = 'info') {
  const host = activeView?.dialog.open ? activeView.dialog : document.body;
  let container = $('.toast-container', host);
  if (!container) {
    container = document.createElement('div'); container.className = 'toast-container';
    container.setAttribute('role', 'status'); container.setAttribute('aria-live', 'polite'); host.append(container);
  }
  const toast = document.createElement('div'); toast.className = `toast-item ${type}`; toast.textContent = message;
  container.append(toast); setTimeout(() => { toast.remove(); if (!container.children.length) container.remove(); }, 6000);
}
function openDialog(title, html, wide = false, id = '') {
  activeView?.close();
  const previousFocus = document.activeElement, oldOverflow = document.body.style.overflow;
  const dialog = document.createElement('dialog'); dialog.className = `app-dialog ${wide ? 'wide' : ''}`;
  if (id) dialog.id = id;
  const titleId = createId('dialog-title'); dialog.setAttribute('aria-labelledby', titleId);
  dialog.innerHTML = `<div class="dialog-header"><h2 id="${titleId}">${e(title)}</h2><button type="button" class="btn btn-secondary btn-icon" data-close aria-label="Tutup dialog">${icon('close')}</button></div>${html}`;
  const callbacks = []; let closed = false;
  const view = {dialog, locked: false, onClose: callback => callbacks.push(callback), close: () => {
    if (closed || view.locked) return;
    closed = true;
    callbacks.forEach(callback => { try { callback(); } catch (error) { console.error(error); } });
    dialog.close(); dialog.remove(); document.body.style.overflow = oldOverflow;
    if (activeView === view) activeView = null;
    if (previousFocus?.isConnected) previousFocus.focus({preventScroll: true});
    else $('#dashboard-main h1')?.focus({preventScroll: true});
  }};
  $('[data-close]', dialog).onclick = view.close;
  dialog.addEventListener('cancel', event => { event.preventDefault(); view.close(); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) view.close();
  });
  document.body.append(dialog); document.body.style.overflow = 'hidden'; activeView = view;
  dialog.showModal();
  return view;
}
function ask(title, message, acceptLabel = 'Lanjutkan') {
  return new Promise(resolve => {
    const view = openDialog(title, `<p>${e(message)}</p><div class="dialog-actions"><button class="btn btn-secondary" data-cancel>Batal</button><button class="btn btn-danger" data-accept>${e(acceptLabel)}</button></div>`);
    let accepted = false;
    view.onClose(() => resolve(accepted));
    $('[data-cancel]', view.dialog).onclick = view.close;
    $('[data-accept]', view.dialog).onclick = () => { accepted = true; view.close(); };
    $('[data-cancel]', view.dialog).focus();
  });
}
function bindForm(view, handler) {
  const form = $('form', view.dialog);
  form.onsubmit = async event => {
    event.preventDefault(); if (form.dataset.busy) return;
    const submit = $('[type=submit]', form), errorNode = $('[data-form-error]', form);
    errorNode.textContent = ''; form.dataset.busy = 'true'; submit.disabled = true;
    try {
      await handler(readForm(form), form, Number(form.dataset.revision));
      await flushDatabaseWrites();
    } catch (error) {
      if (view.dialog.isConnected) { errorNode.textContent = error.message; errorNode.tabIndex = -1; errorNode.focus(); }
      else showToast(error.message, 'error');
    } finally { delete form.dataset.busy; submit.disabled = false; }
  };
  return form;
}
function download(blob, filename) {
  const source = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = source; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(source), 1000);
}
function resourceLinks(material) {
  return [['pdfUrl', 'Unduh Modul', 'file'], ['quizUrl', 'Kerjakan Latihan', 'edit']].map(([key, title, glyph]) => safeUrl(material[key]) ?
    `<a class="btn btn-secondary btn-sm" href="${e(safeUrl(material[key]))}" target="_blank" rel="noopener noreferrer">${icon(glyph)}${title}</a>` : '').join('');
}
function materialCard(material, user, db) {
  const learning = db.tables.learning.find(row => row.studentId === user.id && row.materialId === material.id);
  const subject = byId(db.tables.subjects, material.subjectId), teacher = byId(db.tables.users, material.teacherId);
  const canEdit = isStaff(user) || user.role === 'teacher' && material.teacherId === user.id;
  return `<article class="video-card ${learning?.done ? 'completed' : ''}">
    <button type="button" class="video-thumb" data-action="play" data-id="${e(material.id)}" aria-label="Buka materi ${e(material.title)}"><span class="lesson-label">${learning?.done ? 'SELESAI DITONTON' : e(subject?.name || 'MATERI UMUM')}</span>${icon(material.videoUrl ? 'video' : 'file')}</button>
    <div class="video-info"><div>${badge('blue', byId(db.tables.programs, material.programId)?.name || 'Seluruh Program')} ${!material.published ? badge('pending', 'Draf') : ''}</div>
    <h3>${e(material.title)}</h3><p>${e(material.description)}</p><p class="teacher-label">${e(teacher?.name || 'Tim Markaz')}</p>
    <div class="card-actions">${button('play', material.videoUrl ? 'Putar materi' : 'Buka materi', material.id)}
    ${user.role === 'student' ? `<button class="btn btn-secondary btn-sm" data-action="toggle-done" data-id="${e(material.id)}" aria-pressed="${!!learning?.done}">${learning?.done ? '✓ Selesai' : 'Tandai Selesai'}</button>` : ''}
    ${canEdit ? button('edit-material', 'Edit', material.id, 'btn-secondary') + button('remove-material', 'Hapus', material.id, 'btn-danger') : ''}</div>
    <div class="resources">${resourceLinks(material)}</div></div></article>`;
}
function materialSection(user, db, id = 'materi') {
  const visible = db.tables.materials.filter(m => canViewMaterial(user, m, db));
  const subjects = db.tables.subjects.filter(s => visible.some(m => m.subjectId === s.id));
  return `<section id="${id}">${panelHeading('Pustaka pembelajaran', user.role === 'student' ? 'Materi sesuai program dan madah yang kamu ambil.' : 'Kelola video, modul dan latihan per madah.', user.role !== 'student' ? button('add-material', `${icon('plus')}Tambah materi`) : '')}
    <div class="material-toolbar"><div class="video-filter" role="group" aria-label="Filter penyelesaian">${user.role === 'student' ? [['all', 'Semua Materi'], ['unwatched', 'Belum Ditonton'], ['done', 'Selesai Ditonton']].map(([value, title]) => `<button class="filter-chip ${ui.completion === value ? 'active' : ''}" data-action="completion-filter" data-id="${value}" aria-pressed="${ui.completion === value}">${title}</button>`).join('') : ''}</div>
    <label class="search-label" for="material-search">Cari judul<input type="search" id="material-search" value="${e(ui.materialQuery)}" placeholder="Cari materi…"></label>
    <label class="search-label" for="material-subject">Madah<select id="material-subject"><option value="">Semua Madah</option>${options(subjects, ui.subject)}</select></label></div>
    <p class="file-note" id="material-result-count" role="status"></p><div class="video-grid" id="material-grid"></div></section>`;
}
function renderMaterials() {
  if (!$('#material-grid')) return;
  const db = getDatabase(), user = currentUser(db); if (!user) return;
  const visible = db.tables.materials.filter(m => canViewMaterial(user, m, db))
    .filter(m => !ui.subject || m.subjectId === ui.subject)
    .filter(m => m.title.toLowerCase().includes(ui.materialQuery.trim().toLowerCase()))
    .filter(m => {
      if (user.role !== 'student' || ui.completion === 'all') return true;
      const done = !!db.tables.learning.find(r => r.studentId === user.id && r.materialId === m.id)?.done;
      return done === (ui.completion === 'done');
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  $('#material-grid').innerHTML = visible.length ? visible.map(m => materialCard(m, user, db)).join('') : empty('Belum ada materi yang cocok', 'Coba pencarian lain atau periksa status langgananmu.');
  $('#material-result-count').textContent = `${visible.length} materi ditampilkan`;
}
function announcementsSection(db, editable = false) {
  const items = db.tables.announcements.filter(row => editable || row.published).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return `<section id="kabar" class="panel">${panelHeading('Kabar Markaz', 'Informasi akademik dan kegiatan terbaru.', editable ? button('add-announcement', 'Terbitkan pengumuman') : '')}<div class="announcement-list">${items.length ? items.map(item => `<article class="announcement-row"><div><small>${e(item.category)} · ${e(formatDate(item.createdAt))}${!item.published ? ' · Draf' : ''}</small><h3>${e(item.title)}</h3><p>${e(item.body)}</p></div>${editable ? `<div class="card-actions">${button('edit-announcement', 'Edit', item.id, 'btn-secondary')}${button('remove-announcement', 'Hapus', item.id, 'btn-danger')}</div>` : ''}</article>`).join('') : empty('Belum ada pengumuman')}</div></section>`;
}
function schedulesSection(user, db) {
  const today = cairoDate();
  const matchedSessions = (db.tables.sessionSchedules || [])
    .filter(s => s.active)
    .filter(s => {
      if (user.role === 'student') {
        return getActiveEnrollments(user.id, db).some(enr =>
          enr.programId === s.programId &&
          (!s.subjectId || enrolledSubject(db, enr, s.subjectId))
        );
      }
      if (user.role === 'teacher') {
        const myName = user.name.trim().toLowerCase();
        return (s.teacherName || '').toLowerCase().includes(myName) ||
          db.tables.assignments.some(a => a.teacherId === user.id && a.active && a.programId === s.programId && a.subjectId === s.subjectId);
      }
      return true;
    });

  const upcomingOnly = matchedSessions
    .filter(s => s.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

  // Jika tidak ada jadwal >= hari ini, tampilkan 24 sesi terbaru yang sudah disinkronkan
  const shownSessions = (upcomingOnly.length
    ? upcomingOnly
    : matchedSessions.sort((a, b) => b.date.localeCompare(a.date) || a.startTime.localeCompare(b.startTime))
  ).slice(0, 24);

  const sessionCards = shownSessions.map(s => `<article class="schedule-card"><div class="schedule-time"><strong>${e(s.dayName || DAYS[weekday(s.date)])}</strong><span>${e(s.startTime)}</span><small>s.d. ${e(s.endTime)} · ${e(formatDate(s.date))}</small></div><div>${badge('blue', s.programName || byId(db.tables.programs, s.programId)?.name || 'Program')} ${s.sessionType && s.sessionType !== 'Kelas' ? badge('pending', s.sessionType) : ''}<h3>${e(s.subjectName || byId(db.tables.subjects, s.subjectId)?.name || 'Pertemuan')}</h3><p>${e(s.teacherName || 'Pengajar Markaz')}<br>Ruangan: ${e(s.room || '—')}</p></div></article>`);

  let schedules = db.tables.schedules.filter(s => s.active && !HOLIDAYS.includes(s.weekday));
  if (user.role === 'student') schedules = schedules.filter(s => {
    const a = byId(db.tables.assignments, s.assignmentId);
    return a?.active && canTeach(a.teacherId, a.programId, a.subjectId, db) && getActiveEnrollments(user.id, db).some(enrollment => enrollment.programId === a.programId && enrolledSubject(db, enrollment, a.subjectId));
  });
  else if (user.role === 'teacher') schedules = schedules.filter(s => {
    const a = byId(db.tables.assignments, s.assignmentId); return a?.teacherId === user.id && a.active;
  });
  const recurringCards = schedules.sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime)).map(s => {
    const a = byId(db.tables.assignments, s.assignmentId);
    return `<article class="schedule-card"><div class="schedule-time"><strong>${DAYS[s.weekday]}</strong><span>${e(s.startTime)}</span><small>s.d. ${e(s.endTime)} · Kairo</small></div><div>${badge('blue', byId(db.tables.programs, a.programId)?.name)}<h3>${e(byId(db.tables.subjects, a.subjectId)?.name)}</h3><p>${e(byId(db.tables.users, a.teacherId)?.name)}<br>Ruangan: ${e(s.room)}</p>${user.role === 'executive' ? `<div class="card-actions">${button('edit-schedule', 'Edit', s.id, 'btn-secondary')}${button('remove-schedule', 'Hapus', s.id, 'btn-danger')}</div>` : ''}</div></article>`;
  });
  const allCards = [...sessionCards, ...recurringCards];
  return `<section id="jadwal" class="panel">${panelHeading('Jadwal Halaqah', 'Jam lokal Kairo · Sinkron otomatis dari Spreadsheet Jadwal & jadwal rutin. Jumat dan Sabtu libur resmi.', user.role === 'executive' ? button('add-schedule', 'Tambah jadwal') : '')}<div class="schedule-grid">${allCards.length ? allCards.join('') : empty('Jadwal belum tersedia')}</div></section>`;
}
function streakMarkup(user, db) {
  const streak = streakFor(user.id, db);
  const style = streak.state === 'freeze' || streak.state === 'izin' ? 'freeze' : streak.count === 0 || streak.state === 'alpha' ? 'off' : '';
  return `<article class="streak-card ${style}"><div class="streak-top"><div class="streak-flame">${icon(streak.state === 'freeze' ? 'snow' : 'flame')}</div><div><div class="streak-count">${streak.count}</div><strong>Hari Istiqomah</strong><div class="streak-caption">Setiap hadir adalah langkah baik.</div></div></div><div class="streak-status">${e(streak.message)}</div><div class="week-strip">${streak.week.map(day => `<div class="week-day ${day.status}" title="${e(formatDate(day.date))} · ${e(label(day.status))}"><span>${day.day.slice(0, 3)}</span>${icon(day.status === 'hadir' ? 'flame' : day.status === 'freeze' ? 'snow' : day.status === 'alpha' ? 'close' : 'clock')}</div>`).join('')}</div></article>`;
}
function leaderboardMarkup(user, db) {
  const leaders = streakLeaderboard(db);
  return `<article class="panel">${panelHeading('Papan Istiqomahan', 'Top 5 streak santri')}<ol class="leaderboard">${leaders.length ? leaders.map((row, index) => `<li class="${row.id === user.id ? 'me' : ''}"><span class="rank">${index + 1}</span><span class="leader-name">${e(row.name)}${row.id === user.id ? ' · Kamu' : ''}</span><span class="leader-score">${icon('flame')} ${row.count}</span></li>`).join('') : '<li>Belum ada catatan istiqomah.</li>'}</ol></article>`;
}
function ktaPanel(user, db) {
  if (!user.nia) {
    return `<section id="kta" class="kta-panel">${panelHeading('Kartu Tanda At-Ta’allum', 'Kartu identitas santri untuk keperluan absensi.')}${badge('pending', 'Menunggu NIA')}
      <p class="muted" style="margin-top:12px">NIA dan pengajuan KTA akan tersedia otomatis setelah pengajuan program pertamamu disetujui oleh admin Markaz.</p></section>`;
  }
  const request = db.tables.ktaRequests.find(row => row.studentId === user.id);
  const missing = !request || request.status === 'missing';
  return `<section id="kta" class="kta-panel">${panelHeading('Kartu Tanda At-Ta’allum', 'Kartu identitas santri untuk keperluan absensi.')}${badge(request?.status || 'missing')}
    <p class="muted" style="margin-top:12px">${missing ? 'Lengkapi status kartu absensimu atau ajukan pembuatan KTA.' : request.source === 'self' ? 'Kepemilikan KTA telah kamu konfirmasi.' : 'Pengajuan tersimpan. Untuk pembuatan kartu, lanjutkan percakapan WhatsApp dan lampirkan foto diri.'}</p>
    <div class="card-actions">${missing ? button('claim-kta', 'Sudah Punya KTA', '', 'btn-secondary') + button('create-kta', 'Belum Punya KTA (Buat Sekarang)', '', 'btn-orange') : request.status === 'requested' ? button('create-kta', 'Lihat / Lengkapi Pengajuan', '', 'btn-secondary') : ''}
    ${request?.nameId && request.source === 'request' ? `<a class="btn btn-orange btn-sm" href="${e(ktaWhatsappLink(request, db))}" target="_blank" rel="noopener noreferrer">Lanjutkan ke WhatsApp</a>` : ''}</div></section>`;
}
function subscriptions(user, db) {
  const items = db.tables.enrollments.filter(enrollment => enrollment.studentId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return `<section id="langganan" class="panel">${panelHeading('Program belajarmu', 'Pilih program dan madah yang sesuai kebutuhan.', button('enroll', 'Daftar Program Belajar', '', 'btn-orange'))}
    ${items.length ? items.map(item => {
      const pack = byId(db.tables.packages, item.packageId);
      const subjectNames = db.tables.enrollmentSubjects.filter(link => link.enrollmentId === item.id).map(link => byId(db.tables.subjects, link.subjectId)?.name).join(', ');
      const effective = item.status === 'active' && !enrollmentValid(item, cairoDate()) ? item.startDate > cairoDate() ? 'pending' : 'expired' : item.status;
      return `<article class="subscription-card ${effective}"><div class="panel-head"><h3>${e(byId(db.tables.programs, item.programId)?.name)}</h3>${badge(effective)}</div><p>${e(pack?.name)}</p><p class="muted">${e(subjectNames)}</p>${item.reviewNote ? `<p class="file-note">Catatan admin: ${e(item.reviewNote)}</p>` : ''}${item.startDate ? `<small>Mulai ${e(formatDate(item.startDate))}${item.endDate ? ` · Berakhir ${e(formatDate(item.endDate))}` : ''}</small>` : ''}</article>`;
    }).join('') : empty('Belum berlangganan program', 'Akunmu sudah aktif. Daftarkan program dan paket untuk membuka materi belajar.')}</section>`;
}
function studentAttendanceSection(user, db) {
  const rows = db.tables.attendance.filter(item => item.studentId === user.id)
    .sort((a,b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0,100);
  return `<section id="riwayat" class="panel">${panelHeading('Riwayat kehadiran', 'Catatan absensi tersimpan di database Markaz.')}
    <div class="table-wrap"><table><thead><tr><th>Tanggal Kairo</th><th>Program / Madah</th><th>Pengajar</th><th>Status</th></tr></thead><tbody>
    ${rows.length ? rows.map(item => {
      const enrollment = byId(db.tables.enrollments,item.enrollmentId);
      const assignment = db.tables.assignments.find(a => a.programId === enrollment?.programId && a.subjectId === item.subjectId && a.teacherId === item.teacherId);
      return `<tr><td>${e(formatDate(item.date))}</td><td>${e(byId(db.tables.programs,enrollment?.programId)?.name || '—')} · ${e(byId(db.tables.subjects,item.subjectId)?.name || '—')}</td><td>${e(byId(db.tables.users,item.teacherId)?.name || '—')}</td><td>${badge(item.status)}</td></tr>`;
    }).join('') : '<tr><td colspan="4">Belum ada catatan kehadiran.</td></tr>'}
    </tbody></table></div></section>`;
}
function studentFinanceSection(user, db) {
  if (!isFinanceSchemaReady()) {
    return `<section id="keuangan" class="panel">${panelHeading('Tagihan & Pembayaran', 'Pembayaran program tanpa cicilan.')}<p class="file-note">Modul tagihan siap digunakan setelah migrasi SQL 07 dijalankan di Supabase.</p></section>`;
  }
  const invoices = db.tables.invoices.filter(item => item.studentId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return `<section id="keuangan" class="panel">${panelHeading('Tagihan & Pembayaran', 'Skema pembayaran penuh sesuai periode program (tanpa cicilan).')}
    <div class="table-wrap"><table><thead><tr><th>Tagihan</th><th>Skema</th><th>Nominal</th><th>Jatuh Tempo</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
    ${invoices.length ? invoices.map(inv => {
      const canPay = ['unpaid', 'pending_verification'].includes(inv.status);
      const xenditEnabled = getFeatureFlags(db).pembayaran_xendit !== false;
      const xenditBtn = canPay && xenditEnabled && inv.currency === 'IDR' ? button('pay-xendit', 'Bayar QRIS / Xendit', inv.id, 'btn-orange') : '';
      const manualBtn = canPay ? button('pay-invoice', 'Konfirmasi Transfer', inv.id, 'btn-secondary') : '';
      return `<tr><td><strong>${e(inv.title)}</strong><br><small>${e(byId(db.tables.programs, inv.programId)?.name || 'Umum')}${inv.periodLabel ? ` · ${e(inv.periodLabel)}` : ''}</small></td><td>${e(label(inv.periodScheme))}</td><td><strong>${e(inv.currency)} ${e(Number(inv.amount).toLocaleString('id-ID'))}</strong></td><td>${e(formatDate(inv.dueDate))}</td><td>${badge(inv.status)}</td><td><div class="table-actions">${xenditBtn}${manualBtn}${!canPay ? '—' : ''}</div></td></tr>`;
    }).join('') : '<tr><td colspan="6">Belum ada tagihan tercatat.</td></tr>'}
    </tbody></table></div></section>`;
}
function studentContent(user, db) {
  const evaluations = db.tables.evaluations.filter(row => row.studentId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const activeEnrollments = getActiveEnrollments(user.id,db);
  const identityLine = user.nia ? `${e(user.nia)} · ${e(user.domicile || 'Domisili belum diisi')}` : `Calon Santri (Belum memiliki NIA) · ${e(user.domicile || 'Domisili belum diisi')}`;
  const showStreak = getFeatureFlags(db).kartu_streak !== false;
  return `${globalBannerHtml(db)}<section id="overview"><article class="panel"><span class="page-kicker">Ringkasan akun santri</span><h2>${e(user.name)}</h2><p class="muted">${identityLine}</p><div class="stats-grid">${stat('Program aktif',activeEnrollments.length,'book','Program belajar terverifikasi')}${stat('Kehadiran tercatat',db.tables.attendance.filter(row => row.studentId === user.id).length,'check','Riwayat absensi')}${stat('Materi tersedia',db.tables.materials.filter(m => canViewMaterial(user,m,db)).length,'video','Materi sesuai langganan')}</div></article>${showStreak ? '' : ''}</section>${customWidgetsSection('student', db)}${schedulesSection(user,db)}${subscriptions(user,db)}${studentFinanceSection(user,db)}${materialSection(user, db)}${ktaPanel(user, db)}${studentAttendanceSection(user,db)}
    <section id="evaluasi" class="panel">${panelHeading('Nilai Ujian & Mutaba’ah', 'Rekap nilai ujian dan catatan perkembangan belajar dari pengajar.')}<div class="evaluation-list">${evaluations.length ? evaluations.map(item => `<article class="evaluation-card"><div class="panel-head"><small>${e(byId(db.tables.programs, item.programId)?.name || '')} · ${e(byId(db.tables.subjects, item.subjectId)?.name)} · ${e(byId(db.tables.users, item.teacherId)?.name)} · ${e(formatDate(item.date || item.createdAt))}</small><div>${badge('blue', item.examType || 'Mutabaah')}${item.score !== '' && item.score != null ? ` ${badge('active', `Nilai: ${Number(item.score).toLocaleString('id-ID')}`)}` : ''}</div></div>${item.body ? `<p>${e(item.body)}</p>` : ''}</article>`).join('') : empty('Belum ada nilai atau catatan perkembangan')}</div></section>${announcementsSection(db)}`;
}

function teacherContent(user, db) {
  const assignments = db.tables.assignments.filter(a => a.teacherId === user.id && a.active);
  if (!assignments.some(a => a.id === ui.assignmentId)) ui.assignmentId = assignments[0]?.id || '';
  const selected = byId(assignments, ui.assignmentId);
  const date = ui.attendanceDate || cairoDate();
  const roster = selected ? teachingRoster(user.id, selected.programId, selected.subjectId, date, db) : [];
  const days = db.tables.schedules.filter(s => s.active && assignments.some(a => a.id === s.assignmentId)).map(s => s.weekday);
  const myEvaluations = db.tables.evaluations.filter(ev => ev.teacherId === user.id).sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt)).slice(0, 30);
  return `<section id="overview"><div class="stats-grid">${stat('Kode guru', user.code, 'id', user.title)}${stat('Madah ditugaskan', assignments.length, 'book', 'Penugasan guru aktif')}${stat('Hari mengajar', [...new Set(days)].length, 'calendar', 'Jadwal lokal Kairo')}${stat('Materi unggahan', db.tables.materials.filter(m => m.teacherId === user.id).length, 'video', 'Rekaman dan bahan ajar')}</div>
    <article class="panel">${panelHeading('Profil penugasan', user.name)}<div class="assignment-tags">${assignments.length ? assignments.map(a => badge('blue', `${byId(db.tables.programs, a.programId)?.name} · ${byId(db.tables.subjects, a.subjectId)?.name}`)).join('') : '<p class="muted">Belum ada penugasan. Hubungi eksekutif Markaz.</p>'}</div></article></section>
    <section id="absensi" class="panel">${panelHeading('Absensi kelas', 'Satu tanggal Kairo dihitung maksimal sekali untuk streak. Alpha memiliki prioritas bila ada status berbeda pada hari yang sama.', `${button('export-attendance-csv', `${icon('download')}CSV Absensi`, '', 'btn-secondary')} ${button('export-evaluations-csv', `${icon('download')}CSV Nilai`, '', 'btn-secondary')}`)}
      <div class="toolbar">${select('attendanceAssignment', 'Program / Madah', options(assignments, ui.assignmentId, a => `${byId(db.tables.programs, a.programId)?.name} · ${byId(db.tables.subjects, a.subjectId)?.name}`))}
      ${field('attendanceDate', 'Tanggal Kairo', date, 'date', `max="${cairoDate()}"`)}</div>
      <div id="attendance-notice">${HOLIDAYS.includes(weekday(date)) ? '<div class="notice-banner orange"><p>Hari libur resmi. Streak dibekukan dan absensi tidak dapat diisi.</p></div>' : ''}</div>
      <div class="table-wrap"><table><caption>Santri yang mengambil madah ini pada tanggal pilihan</caption><thead><tr><th>Santri</th><th>NIA</th><th>Status</th><th>Tandai kehadiran</th><th>Nilai &amp; Mutaba’ah</th></tr></thead><tbody>${roster.length ? roster.map(({student, enrollment}) => {
        const attendance = db.tables.attendance.find(a => a.enrollmentId === enrollment.id && a.subjectId === selected.subjectId && a.date === date);
        const enabled = !HOLIDAYS.includes(weekday(date)) && date <= cairoDate() && db.tables.schedules.some(s => s.assignmentId === selected.id && s.active && s.weekday === weekday(date));
        return `<tr><td>${e(student.name)}</td><td>${e(student.nia)}</td><td>${attendance ? badge(attendance.status) : badge('pending', 'Belum diisi')}</td><td><div class="attendance-actions">${['hadir', 'izin', 'alpha'].map(status => `<button class="btn btn-secondary btn-sm ${attendance?.status === status ? 'selected' : ''}" data-action="attendance" data-id="${e(enrollment.id)}" data-status="${status}" ${!enabled ? 'disabled' : ''} aria-pressed="${attendance?.status === status}">${label(status)}</button>`).join('')}</div></td><td>${button('add-evaluation', 'Input nilai / mutaba’ah', student.id, 'btn-secondary')}</td></tr>`;
      }).join('') : '<tr><td colspan="5">Belum ada santri aktif pada pilihan ini.</td></tr>'}</tbody></table></div></section>
    <section id="rekap-nilai" class="panel">${panelHeading('Log Nilai Ujian & Mutaba’ah Terbaru', 'Sesuai format Sesi Ujian & Log Nilai Markaz.', assignments.length ? button('add-evaluation', `${icon('plus')}Input Nilai / Ujian`, '') : '')}
      <div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Santri</th><th>Program / Madah</th><th>Jenis</th><th>Nilai</th><th>Catatan</th></tr></thead><tbody>${myEvaluations.length ? myEvaluations.map(ev => {
        const st = byId(db.tables.users, ev.studentId);
        return `<tr><td>${e(formatDate(ev.date || ev.createdAt))}</td><td>${e(st?.name || '—')}<br><small>${e(st?.nia || '')}</small></td><td>${e(byId(db.tables.programs, ev.programId)?.name || '—')} · ${e(byId(db.tables.subjects, ev.subjectId)?.name || '—')}</td><td>${badge('blue', ev.examType || 'Mutabaah')}</td><td><strong>${ev.score !== '' && ev.score != null ? e(Number(ev.score).toLocaleString('id-ID')) : '—'}</strong></td><td>${e(ev.body || '—')}</td></tr>`;
      }).join('') : '<tr><td colspan="6">Belum ada nilai ujian atau mutaba’ah yang dicatat.</td></tr>'}</tbody></table></div></section>
    ${materialSection(user, db)}${schedulesSection(user, db)}${announcementsSection(db)}`;
}
function filteredStudents(db) {
  return db.tables.users.filter(s => s.role === 'student')
    .filter(s => ui.studentStatus === 'all' || s.status === ui.studentStatus)
    .filter(s => `${s.name} ${s.nia} ${s.email} ${s.domicile}`.toLowerCase().includes(ui.studentQuery.trim().toLowerCase()));
}
function studentManagement(user, db) {
  const all = filteredStudents(db);
  const totalPages = Math.max(1, Math.ceil(all.length / ui.studentPageSize));
  if (ui.studentPage > totalPages) ui.studentPage = totalPages;
  if (ui.studentPage < 1) ui.studentPage = 1;
  const start = (ui.studentPage - 1) * ui.studentPageSize;
  const students = all.slice(start, start + ui.studentPageSize);
  return `<section id="santri" class="panel">${panelHeading('Data santri dan KTA', 'Akun dasar aktif terpisah dari status langganan program. Menampilkan sesuai filter.', `${button('add-student', `${icon('plus')}Tambah Santri`, '', 'btn-secondary')} ${button('export-csv', `${icon('download')}Ekspor CSV`, '', 'btn-secondary')}`)}<div class="toolbar"><label for="student-search">Cari santri<input id="student-search" type="search" value="${e(ui.studentQuery)}" placeholder="Nama, NIA, email, domisili"></label><label for="student-status">Status akun<select id="student-status"><option value="all">Semua</option><option value="pending" ${ui.studentStatus === 'pending' ? 'selected' : ''}>Menunggu verifikasi</option><option value="active" ${ui.studentStatus === 'active' ? 'selected' : ''}>Aktif</option><option value="suspended" ${ui.studentStatus === 'suspended' ? 'selected' : ''}>Nonaktif</option><option value="rejected" ${ui.studentStatus === 'rejected' ? 'selected' : ''}>Ditolak</option></select></label></div><p class="file-note" role="status">Menampilkan ${students.length} dari ${all.length} santri (Halaman ${ui.studentPage}/${totalPages})</p><div class="table-wrap"><table><thead><tr><th>Santri</th><th>NIA</th><th>Kontak</th><th>Akun</th><th>KTA</th><th>Aksi</th></tr></thead><tbody>${students.length ? students.map(student => {
    const kta = db.tables.ktaRequests.find(k => k.studentId === student.id);
    const detail = db.tables.studentDetails.find(item => item.studentId === student.id);
    const detailLine = detail
      ? `Paspor: ${detail.passportNumber} · Asal: ${detail.originCity}, ${detail.originProvince} · Ayah: ${detail.fatherName} · Ibu: ${detail.motherName}`
      : 'Data identitas belum lengkap';
    return `<tr><td><strong>${e(student.name)}</strong><br><small>${e(student.domicile || '—')} · ${e(detailLine)}</small></td><td>${e(student.nia || 'Calon Santri')}</td><td>${e(student.email)}<br><small>WA: ${e(student.phone || '—')}${student.parentWhatsapp ? ` · Ortu: ${e(student.parentWhatsapp)}` : ''}</small></td><td>${badge(student.status)}</td><td>${badge(kta?.status || 'missing')}</td><td><div class="table-actions">${button('edit-student', 'Edit akun', student.id, 'btn-secondary')}${button('manage-kta', 'Kelola KTA', student.id, 'btn-secondary')}${user.role === 'executive' ? button('master-name', 'Nama resmi KTA', student.id, 'btn-secondary') : ''}</div></td></tr>`;
  }).join('') : '<tr><td colspan="6">Tidak ada santri yang cocok.</td></tr>'}</tbody></table></div>${totalPages > 1 ? `<div class="card-actions" style="margin-top:12px">${ui.studentPage > 1 ? button('student-prev', '← Sebelumnya', '', 'btn-secondary') : ''}${ui.studentPage < totalPages ? button('student-next', 'Berikutnya →', '', 'btn-secondary') : ''}</div>` : ''}</section>`;
}
function verificationSection(db) {
  const requests = db.tables.enrollments.filter(row => row.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return `<section id="verifikasi" class="panel">${panelHeading('Verifikasi langganan dan pembayaran', 'Periksa pembayaran secara mandiri, lalu setujui atau tolak pengajuan.')}<div class="table-wrap"><table><thead><tr><th>Santri</th><th>Program / Paket</th><th>Madah</th><th>Pengajuan</th><th>Keputusan</th></tr></thead><tbody>${requests.length ? requests.map(item => `<tr><td>${e(byId(db.tables.users, item.studentId)?.name)}<br><small>${e(byId(db.tables.users, item.studentId)?.nia)}</small></td><td>${e(byId(db.tables.programs, item.programId)?.name)}<br><small>${e(byId(db.tables.packages, item.packageId)?.name)}</small></td><td>${e(db.tables.enrollmentSubjects.filter(s => s.enrollmentId === item.id).map(s => byId(db.tables.subjects, s.subjectId)?.name).join(', '))}</td><td>${e(formatDate(item.requestedAt))}</td><td><div class="table-actions">${button('approve-enrollment', 'Setujui', item.id)}${button('reject-enrollment', 'Tolak', item.id, 'btn-danger')}</div></td></tr>`).join('') : '<tr><td colspan="5">Tidak ada pengajuan yang menunggu verifikasi.</td></tr>'}</tbody></table></div></section>`;
}
function programManagement(db) {
  return `<section id="program" class="panel">${panelHeading('Kendali program dan paket', 'Khusus Eksekutif: tambah, atur, buka/tutup, atau hapus program belajar.', button('add-program', `${icon('plus')}Tambah Program`))}
    ${db.tables.programs.length ? db.tables.programs.map(program => {
      const subjectCount = activeProgramSubjects(db, program.id).length;
      const packageCount = db.tables.packages.filter(p => p.programId === program.id).length;
      return `<article class="program-control"><div><h3>${e(program.name)}</h3><p>${e(program.description || 'Belum ada deskripsi.')}</p><small class="muted">${subjectCount} maddah aktif · ${packageCount} paket</small><div class="card-actions" style="margin-top:8px">${badge(program.isOpen ? 'active' : 'suspended', program.isOpen ? 'Pendaftaran dibuka' : 'Pendaftaran ditutup')}${button('edit-program', 'Edit program', program.id, 'btn-secondary')}${button('manage-packages', 'Paket', program.id, 'btn-secondary')}${button('manage-subjects', 'Madah', program.id, 'btn-secondary')}${button('remove-program', 'Hapus', program.id, 'btn-danger')}</div></div><label class="switch"><input type="checkbox" data-program-toggle="${e(program.id)}" ${program.isOpen ? 'checked' : ''} aria-label="Buka pendaftaran ${e(program.name)}"><span class="switch-track"></span></label></article>`;
    }).join('') : empty('Belum ada program belajar', 'Klik tombol Tambah Program di kanan atas untuk membuat program baru.')}</section>`;
}
function teacherManagement(db) {
  const teachers = db.tables.users.filter(user => user.role === 'teacher');
  return `<section id="guru" class="panel">${panelHeading('Akun dan penugasan guru', 'Atur kode, jabatan, program, madah dan jadwal mengajar.', button('add-teacher', 'Tambah guru'))}<div class="table-wrap"><table><thead><tr><th>Guru / Kode</th><th>Jabatan</th><th>Penugasan aktif</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${teachers.map(teacher => `<tr><td><strong>${e(teacher.name)}</strong><br>${e(teacher.code)}<br><small>${e(teacher.email)}</small></td><td>${e(teacher.title)}</td><td>${e(db.tables.assignments.filter(a => a.teacherId === teacher.id && a.active).map(a => `${byId(db.tables.programs, a.programId)?.name}: ${byId(db.tables.subjects, a.subjectId)?.name}`).join('; ') || 'Belum ada')}</td><td>${badge(teacher.status)}</td><td><div class="table-actions">${!teacher.title.startsWith(archivePrefix) ? button('edit-teacher', 'Edit akun', teacher.id, 'btn-secondary') + button('manage-assignment', 'Penugasan', teacher.id, 'btn-secondary') + button('remove-teacher', 'Nonaktifkan', teacher.id, 'btn-secondary') : ''}${button('delete-teacher', 'Hapus', teacher.id, 'btn-danger')}</div></td></tr>`).join('')}</tbody></table></div></section>`;
}
function analyticsSection(db) {
  const days = attendanceAnalytics(db);
  const programRows = db.tables.programs.map(program => ({...program, total: new Set(getAllActiveEnrollments(db).filter(enrollment => enrollment.programId === program.id).map(enrollment => enrollment.studentId)).size}));
  const max = Math.max(1, ...programRows.map(p => p.total));
  return `<section id="analitik" class="panel">${panelHeading('Monitoring seluruh Markaz', 'Grafik absensi menghitung santri per tanggal Kairo; data yang belum diisi tidak dianggap Alpha.')}<div class="panel-grid"><article><h3>Santri aktif per program</h3><div class="chart-bars">${programRows.map(program => `<div class="chart-row"><span>${e(program.name)}</span><div class="chart-track"><div class="chart-fill" style="width:${Math.round(program.total / max * 100)}%"></div></div><strong>${program.total}</strong></div>`).join('')}</div></article><article><h3>Keaktifan absen · 7 hari</h3><div class="chart-bars">${days.map(day => `<div class="chart-row"><span>${e(formatDate(day.date, {day: 'numeric', month: 'short', year: undefined}))}</span><progress max="${Math.max(1, day.total)}" value="${day.hadir}" aria-label="Hadir ${e(day.date)}: ${day.hadir} dari ${day.total} catatan"></progress><strong>${day.hadir}/${day.total}</strong></div>`).join('')}</div><p class="file-note">${days.reduce((sum, d) => sum + d.hadir, 0)} Hadir · ${days.reduce((sum, d) => sum + d.izin, 0)} Izin · ${days.reduce((sum, d) => sum + d.alpha, 0)} Alpha</p></article></div></section>`;
}
function getAllActiveEnrollments(db) { return db.tables.enrollments.filter(item => enrollmentValid(item, cairoDate())); }
function staffManagement(actor, db) {
  const staff = db.tables.users.filter(u => ['admin', 'executive', 'teacher'].includes(u.role));
  return `<section id="staf" class="panel">${panelHeading('Manajemen Akun Staf & Pengelola', 'Buat akun admin, guru, atau eksekutif via Edge Function dengan sinkronisasi Auth.', button('add-staff', `${icon('plus')}Buat Akun Staf`))}<div class="table-wrap"><table><thead><tr><th>Nama / Kode</th><th>Peran</th><th>Email</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${staff.length ? staff.map(member => `<tr><td><strong>${e(member.name)}</strong><br><small>${e(member.code || '—')} · ${e(member.title || '—')}</small></td><td>${e(ROLES[member.role]?.label || member.role)}</td><td>${e(member.email)}</td><td>${badge(member.status)}</td><td><div class="table-actions">${member.id !== actor.id ? button('toggle-staff-status', member.status === 'active' ? 'Nonaktifkan' : 'Aktifkan', member.id, member.status === 'active' ? 'btn-danger' : 'btn-secondary') : '<small class="muted">Akun aktif Anda</small>'}</div></td></tr>`).join('') : '<tr><td colspan="5">Belum ada akun staf.</td></tr>'}</tbody></table></div></section>`;
}
function filteredInvoices(db) {
  return db.tables.invoices
    .filter(inv => ui.invoiceStatus === 'all' || inv.status === ui.invoiceStatus)
    .filter(inv => {
      const student = byId(db.tables.users, inv.studentId);
      return `${inv.title} ${student?.name || ''} ${student?.nia || ''} ${inv.periodLabel}`.toLowerCase().includes(ui.invoiceQuery.trim().toLowerCase());
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function financeSection(db) {
  if (!isFinanceSchemaReady()) {
    return `<section id="keuangan" class="panel">${panelHeading('Keuangan & Tagihan Santri', 'Modul tagihan campuran tanpa cicilan & kerangka KRIS.')}<p class="file-note">Tabel <code>markaz_tagihan</code> dan <code>markaz_pembayaran</code> belum terpasang di Supabase. Jalankan <code>sql/07_perbaikan_auth_dan_modul_keuangan.sql</code> untuk mengaktifkan modul ini.</p></section>`;
  }
  const invoices = filteredInvoices(db);
  const pendingPayments = db.tables.payments.filter(p => p.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return `<section id="keuangan" class="panel">${panelHeading('Keuangan & Tagihan Santri', 'Periode campuran tanpa cicilan. Mendukung verifikasi manual dan struktur webhook KRIS/QRIS.', `${button('add-invoice', `${icon('plus')}Buat Tagihan`)} ${button('export-finance-csv', `${icon('download')}Ekspor CSV`, '', 'btn-secondary')}`)}
    <div class="toolbar"><label for="invoice-search">Cari tagihan<input id="invoice-search" type="search" value="${e(ui.invoiceQuery)}" placeholder="Santri, NIA, judul tagihan"></label><label for="invoice-status">Status<select id="invoice-status"><option value="all">Semua</option><option value="unpaid" ${ui.invoiceStatus === 'unpaid' ? 'selected' : ''}>Belum dibayar</option><option value="pending_verification" ${ui.invoiceStatus === 'pending_verification' ? 'selected' : ''}>Menunggu verifikasi</option><option value="paid" ${ui.invoiceStatus === 'paid' ? 'selected' : ''}>Lunas</option><option value="cancelled" ${ui.invoiceStatus === 'cancelled' ? 'selected' : ''}>Dibatalkan</option></select></label></div>
    ${pendingPayments.length ? `<h3 style="margin:14px 0 8px">Menunggu Verifikasi Pembayaran (${pendingPayments.length})</h3><div class="table-wrap"><table><thead><tr><th>Santri</th><th>Tagihan</th><th>Metode / Referensi</th><th>Nominal</th><th>Aksi</th></tr></thead><tbody>${pendingPayments.map(pay => {
      const inv = byId(db.tables.invoices, pay.invoiceId);
      const student = byId(db.tables.users, pay.studentId);
      return `<tr><td>${e(student?.name || '—')}<br><small>${e(student?.nia || 'Calon Santri')}</small></td><td>${e(inv?.title || '—')}</td><td>${e(label(pay.method))}<br><small>${e(pay.transactionRef)}</small></td><td>${e(inv?.currency || 'EGP')} ${e(Number(pay.amountPaid).toLocaleString('id-ID'))}</td><td><div class="table-actions">${button('verify-payment', 'Verifikasi Lunas', pay.id)}${button('reject-payment', 'Tolak', pay.id, 'btn-danger')}</div></td></tr>`;
    }).join('')}</tbody></table></div>` : ''}
    <h3 style="margin:16px 0 8px">Daftar Tagihan (${invoices.length})</h3>
    <div class="table-wrap"><table><thead><tr><th>Santri</th><th>Tagihan & Skema</th><th>Nominal</th><th>Jatuh Tempo</th><th>Status</th></tr></thead><tbody>${invoices.length ? invoices.slice(0, 50).map(inv => {
      const student = byId(db.tables.users, inv.studentId);
      return `<tr><td>${e(student?.name || '—')}<br><small>${e(student?.nia || 'Calon Santri')}</small></td><td><strong>${e(inv.title)}</strong><br><small>${e(label(inv.periodScheme))}${inv.periodLabel ? ` · ${e(inv.periodLabel)}` : ''} · Tanpa cicilan</small></td><td>${e(inv.currency)} ${e(Number(inv.amount).toLocaleString('id-ID'))}</td><td>${e(formatDate(inv.dueDate))}</td><td>${badge(inv.status)}</td></tr>`;
    }).join('') : '<tr><td colspan="5">Belum ada tagihan sesuai filter.</td></tr>'}</tbody></table></div>
    <p class="file-note" style="margin-top:10px">Integrasi otomatis payment gateway KRIS/QRIS membutuhkan kredensial merchant &amp; webhook secret dari pemilik di Supabase Edge Function Secrets (<code>KRIS_MERCHANT_ID</code>, <code>KRIS_API_KEY</code>, <code>KRIS_WEBHOOK_SECRET</code>).</p></section>`;
}
const MEDIA_CAT_LABELS = {logo: 'Logo Resmi Markaz', pengajar: 'Foto & Profil Pengajar', fasilitas: 'Foto Fasilitas & Ruang', kegiatan: 'Foto Kegiatan & Pencapaian'};
function siteMediaManagement(db) {
  const items = (db.tables.siteMedia || []).slice().sort((a, b) => a.category.localeCompare(b.category) || (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
  return `<section id="galeri" class="panel">${panelHeading('Logo, Foto Guru & Galeri Kegiatan', 'Atur & crop logo resmi sesuai bingkai aplikasi/web, serta unggah foto pengajar, fasilitas, dan dokumentasi kegiatan ke Supabase Storage (media-publik).', `${button('edit-logo-frame', `${icon('edit')}Atur & Crop Logo`, '', 'btn-orange')} ${button('add-site-media', `${icon('upload')}Unggah Foto Galeri`)}`)}
    <div class="table-wrap"><table><thead><tr><th>Pratinjau</th><th>Kategori</th><th>Judul &amp; Keterangan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
    ${items.length ? items.map(item => `<tr><td>${safeUrl(item.imageUrl) ? `<img src="${e(safeUrl(item.imageUrl))}" alt="${e(item.title)}" style="width:56px;height:56px;object-fit:cover;border-radius:10px;border:1px solid #dbe6f0">` : '—'}</td><td>${badge('blue', MEDIA_CAT_LABELS[item.category] || item.category)}</td><td><strong>${e(item.title)}</strong>${item.subtitle ? `<br><small>${e(item.subtitle)}</small>` : ''}${item.description ? `<br><small class="muted">${e(item.description.slice(0, 90))}</small>` : ''}</td><td>${badge(item.published ? 'active' : 'suspended', item.published ? 'Tampil di web' : 'Disembunyikan')}</td><td><div class="table-actions">${button('edit-site-media', 'Edit', item.id, 'btn-secondary')}${button('remove-site-media', 'Hapus', item.id, 'btn-danger')}</div></td></tr>`).join('') : '<tr><td colspan="5">Belum ada foto atau logo yang diunggah. Klik tombol Unggah Foto / Logo di atas (pastikan SQL 11 sudah dijalankan).</td></tr>'}
    </tbody></table></div></section>`;
}
function staffContent(user, db) {
  const students = db.tables.users.filter(s => s.role === 'student');
  const stats = `${globalBannerHtml(db)}<section id="overview"><div class="stats-grid">${stat('Total santri', students.length, 'users', 'Akun dasar terdaftar')}${stat('Menunggu pembayaran', db.tables.enrollments.filter(s => s.status === 'pending').length, 'clock', 'Pengajuan perlu diverifikasi')}${stat('Langganan aktif', getAllActiveEnrollments(db).length, 'check', 'Program dan paket terverifikasi')}${stat('Materi tersimpan', db.tables.materials.length, 'video', 'Video, modul dan kuis')}</div></section>`;
  const backup = user.role === 'executive' ? `<section id="cadangan" class="panel">${panelHeading('Backup database Supabase', 'Ekspor snapshot data operasional Markaz. Berkas video tetap berada di Storage.')}<div class="backup-tools"><div class="card-actions">${button('backup', 'Ekspor Snapshot Database (.json)', '', 'btn-secondary')}${button('export-csv', 'Ekspor CSV Santri', '', 'btn-secondary')}${button('export-attendance-csv', 'Ekspor CSV Absensi', '', 'btn-secondary')}${button('export-evaluations-csv', 'Ekspor CSV Nilai', '', 'btn-secondary')}</div><p class="file-note">Snapshot diambil dari Supabase. Berkas video tetap berada di Supabase Storage.</p></div></section>` : '';
  return stats + customWidgetsSection(user.role, db) + (user.role === 'executive' ? analyticsSection(db) + staffManagement(user, db) + programManagement(db) + teacherManagement(db) : '') + verificationSection(db) + financeSection(db) + studentManagement(user, db) + siteMediaManagement(db) + materialSection(user, db) + announcementsSection(db, true) + schedulesSection(user, db) + backup;
}
const NAV = {
  student: [['overview','home','Ringkasan'],['langganan','book','Program'],['keuangan','file','Tagihan'],['materi','video','Materi'],['kta','id','KTA'],['jadwal','calendar','Jadwal'],['riwayat','check','Kehadiran'],['evaluasi','edit','Mutaba’ah'],['kabar','bell','Kabar']],
  teacher: [['overview','home','Ringkasan'],['absensi','check','Absensi'],['materi','video','Materi'],['jadwal','calendar','Jadwal'],['kabar','bell','Kabar']],
  admin: [['overview','home','Ringkasan'],['verifikasi','check','Verifikasi'],['keuangan','file','Keuangan'],['santri','users','Santri & KTA'],['galeri','upload','Galeri & Logo'],['materi','video','Materi'],['kabar','bell','Kabar'],['jadwal','calendar','Jadwal']],
  executive: [['overview','home','Ringkasan'],['analitik','chart','Analitik'],['staf','shield','Akun Staf'],['program','book','Program'],['guru','users','Guru'],['verifikasi','check','Verifikasi'],['keuangan','file','Keuangan'],['santri','id','Santri & KTA'],['galeri','upload','Galeri & Logo'],['materi','video','Materi'],['kabar','bell','Kabar'],['jadwal','calendar','Jadwal'],['cadangan','download','Backup']]
};
function taaloHeroMarkup(user, db) {
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  let mood = 'curious';
  let speechText = 'Sentuh Taalo untuk interaksi cepat.';
  let sheetHtml = '';

  if (user.role === 'student') {
    const streak = streakFor(user.id, db);
    const visibleMaterials = db.tables.materials.filter(m => canViewMaterial(user, m, db));
    const doneCount = visibleMaterials.filter(m => db.tables.learning.some(l => l.studentId === user.id && l.materialId === m.id && l.done)).length;
    const pct = visibleMaterials.length ? Math.round((doneCount / visibleMaterials.length) * 100) : (getActiveEnrollments(user.id, db).length ? 12 : 0);
    if (streak.state === 'hadir') {
      mood = 'happy';
      speechText = `Hadir hari ini. Rangkaian istiqomah mencapai ${streak.count} hari.`;
    } else if (!user.nia) {
      mood = 'curious';
      speechText = 'Pilih program belajar agar NIA resmi segera diterbitkan.';
    } else {
      mood = 'curious';
      speechText = streak.message;
    }
    const dotGlyph = st => st === 'hadir' ? icon('flame') : (st === 'freeze' || st === 'izin') ? icon('snow') : st === 'alpha' ? icon('close') : icon('clock');
    const showStreak = getFeatureFlags(db).kartu_streak !== false;
    sheetHtml = `<div class="dribbble-card-grid">
      ${showStreak ? `<article class="dribbble-card">
        <div class="dribbble-card-head">
          <div class="dribbble-card-title">
            <span class="dribbble-icon-badge orange">${icon('flame')}</span>
            <div><strong>${streak.count} hari istiqomah</strong><small>${e(streak.state === 'freeze' ? 'Hari libur atau tanpa jadwal' : 'Pertahankan kehadiran rutin')}</small></div>
          </div>
          <span class="dribbble-metric-big orange">${streak.count}d</span>
        </div>
        <div class="dribbble-week-row">${streak.week.map(d => `<div class="dribbble-day-dot ${d.status}" title="${e(formatDate(d.date))} · ${e(label(d.status))}"><div class="dribbble-dot-circle">${dotGlyph(d.status)}</div><span>${d.day.slice(0, 3)}</span></div>`).join('')}</div>
      </article>` : ''}
      <article class="dribbble-card">
        <div class="dribbble-card-head">
          <div class="dribbble-card-title">
            <span class="dribbble-icon-badge">${icon('book')}</span>
            <div><strong>Progres Belajar</strong><small>${pct}% materi selesai ditonton</small></div>
          </div>
          <span class="dribbble-metric-big">${doneCount}/${visibleMaterials.length}</span>
        </div>
        <div class="dribbble-progress-track"><div class="dribbble-progress-fill" style="width:${pct}%"></div></div>
        <small style="color:#64748b;font-weight:500">${getActiveEnrollments(user.id, db).length} program aktif · ${db.tables.attendance.filter(r => r.studentId === user.id).length} kehadiran tercatat</small>
      </article>
    </div>
    <div class="dribbble-cta-row">
      <a class="dribbble-cta ${visibleMaterials.length ? '' : 'orange'}" href="${visibleMaterials.length ? '#materi' : '#langganan'}">
        <span class="dribbble-cta-left">${icon(visibleMaterials.length ? 'video' : 'book')}<span>${visibleMaterials.length ? 'Lanjutkan Materi Hari Ini' : 'Daftar Program Belajar'}</span></span>
        <span class="dribbble-cta-arrow">${icon('arrow')}</span>
      </a>
      <a class="dribbble-cta orange" href="#jadwal">
        <span class="dribbble-cta-left">${icon('calendar')}<span>Lihat Jadwal Halaqah</span></span>
        <span class="dribbble-cta-arrow">${icon('arrow')}</span>
      </a>
    </div>`;
  } else if (user.role === 'teacher') {
    const assignments = db.tables.assignments.filter(a => a.teacherId === user.id && a.active);
    const matCount = db.tables.materials.filter(m => m.teacherId === user.id).length;
    speechText = `${assignments.length} penugasan madah aktif siap didampingi hari ini.`;
    sheetHtml = `<div class="dribbble-card-grid">
      <article class="dribbble-card">
        <div class="dribbble-card-head">
          <div class="dribbble-card-title"><span class="dribbble-icon-badge orange">${icon('check')}</span><div><strong>Penugasan Mengajar</strong><small>Absensi dan nilai ujian santri</small></div></div>
          <span class="dribbble-metric-big orange">${assignments.length}</span>
        </div>
        <a class="dribbble-cta orange" href="#absensi"><span class="dribbble-cta-left">${icon('check')}<span>Isi Absensi &amp; Nilai</span></span><span class="dribbble-cta-arrow">${icon('arrow')}</span></a>
      </article>
      <article class="dribbble-card">
        <div class="dribbble-card-head">
          <div class="dribbble-card-title"><span class="dribbble-icon-badge">${icon('video')}</span><div><strong>Pustaka Bahan Ajar</strong><small>Rekaman kelas, modul PDF &amp; kuis</small></div></div>
          <span class="dribbble-metric-big">${matCount}</span>
        </div>
        <a class="dribbble-cta" href="#materi"><span class="dribbble-cta-left">${icon('video')}<span>Kelola Materi</span></span><span class="dribbble-cta-arrow">${icon('arrow')}</span></a>
      </article>
    </div>`;
  } else {
    const pendingEnr = db.tables.enrollments.filter(s => s.status === 'pending').length;
    const pendingPay = (db.tables.payments || []).filter(p => p.status === 'pending').length;
    const activeStudents = db.tables.users.filter(u => u.role === 'student' && u.status === 'active').length;
    const totalStudents = Math.max(1, db.tables.users.filter(u => u.role === 'student').length);
    const activePct = Math.round((activeStudents / totalStudents) * 100);
    mood = (pendingEnr + pendingPay === 0) ? 'happy' : 'curious';
    speechText = (pendingEnr + pendingPay > 0)
      ? `${pendingEnr} pengajuan program dan ${pendingPay} konfirmasi bayar menunggu verifikasi.`
      : 'Seluruh antrean verifikasi hari ini telah selesai.';
    sheetHtml = `<div class="dribbble-card-grid">
      <article class="dribbble-card">
        <div class="dribbble-card-head">
          <div class="dribbble-card-title"><span class="dribbble-icon-badge orange">${icon('clock')}</span><div><strong>Antrean Verifikasi</strong><small>Pendaftaran program dan pembayaran</small></div></div>
          <span class="dribbble-metric-big orange">${pendingEnr + pendingPay}</span>
        </div>
        <a class="dribbble-cta ${pendingEnr + pendingPay > 0 ? 'orange' : ''}" href="${pendingEnr > 0 ? '#verifikasi' : '#keuangan'}"><span class="dribbble-cta-left">${icon('check')}<span>${pendingEnr > 0 ? `Verifikasi ${pendingEnr} Pengajuan` : 'Buka Panel Keuangan'}</span></span><span class="dribbble-cta-arrow">${icon('arrow')}</span></a>
      </article>
      <article class="dribbble-card">
        <div class="dribbble-card-head">
          <div class="dribbble-card-title"><span class="dribbble-icon-badge">${icon('users')}</span><div><strong>Keaktifan Santri</strong><small>${activePct}% akun santri berstatus aktif</small></div></div>
          <span class="dribbble-metric-big">${activeStudents}</span>
        </div>
        <div class="dribbble-progress-track"><div class="dribbble-progress-fill" style="width:${activePct}%"></div></div>
        <a class="dribbble-cta" href="${user.role === 'executive' ? '#program' : '#santri'}"><span class="dribbble-cta-left">${icon(user.role === 'executive' ? 'book' : 'users')}<span>${user.role === 'executive' ? 'Kelola Program & Staf' : 'Kelola Santri & Galeri'}</span></span><span class="dribbble-cta-arrow">${icon('arrow')}</span></a>
      </article>
    </div>`;
  }

  return `<section class="dribbble-hero" data-taalo-stage data-taalo-role="${e(user.role)}" data-taalo-mood="${mood}">
    <div class="dribbble-hero-sky">
      <div class="dribbble-hero-bar">
        <span class="dribbble-role-pill">${e(ROLES[user.role].label)}</span>
        <span class="dribbble-date-pill">${e(formatDate(cairoDate()))}</span>
      </div>
      <button type="button" class="taalo-stage-btn" data-taalo-trigger aria-label="Interaksi dengan maskot Taalo">${taaloSvgMarkup(mood)}</button>
      <div class="dribbble-greeting-wrap">
        <h1 tabindex="-1">Assalamu’alaikum, ${e(firstName)}!</h1>
        <div class="dribbble-speech" data-taalo-bubble role="status">${e(speechText)}</div>
      </div>
    </div>
    <div class="dribbble-sheet">${sheetHtml}</div>
  </section>`;
}
function renderDashboard() {
  const db = getDatabase(), user = currentUser(db);
  if (!user) { clearSession(); location.replace('login.html'); return; }
  if (page !== user.role) { location.replace(ROLES[user.role].page); return; }
  const nav = NAV[user.role];
  const links = nav.map(([id, glyph, title]) => `<a href="#${id}"><span class="nav-icon">${icon(glyph)}</span>${e(title)}</a>`).join('');
  const mobileItems = nav.length <= 4 ? nav : nav.filter(([id]) => user.role === 'student' ? ['overview', 'langganan', 'materi', 'kta'].includes(id) : user.role === 'executive' ? ['overview', 'program', 'guru', 'verifikasi'].includes(id) : user.role === 'teacher' ? ['overview', 'absensi', 'materi', 'jadwal'].includes(id) : ['overview', 'verifikasi', 'santri', 'materi'].includes(id));
  root.innerHTML = `<aside class="sidebar">${brand(ROLES[user.role].label)}<div><span class="side-label">Ruang ${e(ROLES[user.role].label)}</span><nav class="side-nav" aria-label="Menu utama">${links}</nav></div><div class="sidebar-bottom">${button('logout', `${icon('logout')}Keluar`, '', 'btn-secondary')}<div class="profile-mini"><span class="avatar">${e(initials(user.name))}</span><div><strong>${e(user.name)}</strong><small>${e(user.nia || user.code || 'Calon Santri')}</small></div></div></div></aside>
    <header class="mobile-header">${brand(ROLES[user.role].label)}<span class="avatar">${e(initials(user.name))}</span></header>
    <main class="dash-main" id="dashboard-main">${taaloHeroMarkup(user, db)}
    ${user.role === 'student' ? studentContent(user, db) : user.role === 'teacher' ? teacherContent(user, db) : staffContent(user, db)}
    </main><nav class="mobile-nav" aria-label="Navigasi dashboard">${mobileItems.map(([id, glyph, title]) => `<a href="#${id}"><span class="nav-icon">${icon(glyph)}</span>${e(title)}</a>`).join('')}${nav.length > 4 ? `<button type="button" data-action="more-nav"><span class="nav-icon">${icon('plus')}</span>Lainnya</button>` : ''}${nav.length <= 4 ? `<button data-action="logout"><span class="nav-icon">${icon('logout')}</span>Keluar</button>` : ''}</nav>`;
  renderMaterials(); wirePageInputs(); initTaaloInteractions(root); updateScrollSpy(); ui.lastDate = cairoDate();
}
function wirePageInputs() {
  const onMaterialSearch = debounce(value => { ui.materialQuery = value; renderMaterials(); }, 160);
  $('#material-search')?.addEventListener('input', event => onMaterialSearch(event.target.value));
  $('#material-subject')?.addEventListener('change', event => { ui.subject = event.target.value; renderMaterials(); });
  const onStudentSearch = debounce(value => {
    ui.studentQuery = value;
    ui.studentPage = 1;
    const user = currentUser(), db = getDatabase(), scratch = document.createElement('div'); scratch.innerHTML = studentManagement(user, db);
    const current = $('#santri'), next = $('#santri', scratch);
    if (current && next) {
      $('tbody', current).innerHTML = $('tbody', next).innerHTML;
      const note = $('.file-note', current), nextNote = $('.file-note', next);
      if (note && nextNote) note.textContent = nextNote.textContent;
    }
  }, 180);
  $('#student-search')?.addEventListener('input', event => onStudentSearch(event.target.value));
  $('#student-status')?.addEventListener('change', event => { ui.studentStatus = event.target.value; ui.studentPage = 1; renderDashboard(); });
  const onInvoiceSearch = debounce(value => {
    ui.invoiceQuery = value;
    const db = getDatabase(), scratch = document.createElement('div'); scratch.innerHTML = financeSection(db);
    const current = $('#keuangan'), next = $('#keuangan', scratch);
    if (current && next) current.querySelectorAll('.table-wrap').forEach((wrap, i) => {
      const nextWrap = next.querySelectorAll('.table-wrap')[i];
      if (nextWrap) wrap.innerHTML = nextWrap.innerHTML;
    });
  }, 180);
  $('#invoice-search')?.addEventListener('input', event => onInvoiceSearch(event.target.value));
  $('#invoice-status')?.addEventListener('change', event => { ui.invoiceStatus = event.target.value; renderDashboard(); });
  $('#field-attendanceAssignment')?.addEventListener('change', event => { ui.assignmentId = event.target.value; refreshAttendanceTable(); });
  $('#field-attendanceDate')?.addEventListener('input', event => { if (!isDateKey(event.target.value)) return; ui.attendanceDate = event.target.value; refreshAttendanceTable(); });
  $('#field-attendanceDate')?.addEventListener('change', event => { if (!isDateKey(event.target.value) || ui.attendanceDate === event.target.value) return; ui.attendanceDate = event.target.value; refreshAttendanceTable(); });
}
function refreshAttendanceTable() {
  const db = getDatabase(), user = currentUser(db); if (user?.role !== 'teacher' || !$('#absensi')) return;
  const scratch = document.createElement('div'); scratch.innerHTML = teacherContent(user, db);
  $('#absensi tbody').innerHTML = $('#absensi tbody', scratch).innerHTML;
  $('#attendance-notice').innerHTML = $('#attendance-notice', scratch).innerHTML;
}
function updateScrollSpy() {
  if (!root || !NAV[page]) return;
  const links = $$('.sidebar a[href^="#"], .mobile-nav a[href^="#"]');
  const sections = NAV[page].map(([id]) => document.getElementById(id)).filter(Boolean);
  let selected = sections[0];
  for (const section of sections) if (section.getBoundingClientRect().top <= 125) selected = section;
  if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 8) selected = sections.at(-1);
  links.forEach(link => {
    const active = link.hash === `#${selected?.id}`; link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
  });
}

function openEnrollment() {
  requireRole('student'); const db = getDatabase(), programs = db.tables.programs.filter(p => p.isOpen);
  if (!programs.length) return openDialog('Pendaftaran program', empty('Belum ada program yang dibuka', 'Hubungi admin untuk informasi pendaftaran berikutnya.'));
  const view = openDialog('Daftar Program Belajar', formStart('enrollment', db) +
    select('programId', 'Program yang sedang dibuka', options(programs)) + '<div data-package-fields></div>' +
    '<div class="notice-banner orange"><p>Pengajuan akan berstatus menunggu verifikasi pembayaran. Materi terbuka setelah admin menyetujuinya.</p></div>' + formEnd('Kirim pengajuan'), true);
const form = bindForm(view, async (data, form, revision) => {
    submitEnrollment({...data, subjectIds: new FormData(form).getAll('subjectIds')}, revision);
    await flushDatabaseWrites();
    view.close(); renderDashboard(); showToast('Pengajuan tersimpan. Menunggu verifikasi pembayaran admin.', 'success');
  });
  const renderSubjects = () => {
    const programId = form.elements.programId.value, packageId = form.elements.packageId?.value;
    const pack = byId(db.tables.packages, packageId);
    const subjectIds = activeProgramSubjects(db, programId);
    const host = $('[data-subject-fields]', form);
    if (!pack) { host.innerHTML = empty('Paket belum tersedia'); return; }
    host.innerHTML = `<p class="file-note">${pack.mode === 'all' ? 'Mutqin mengambil seluruh madah dan wajib hadir Ahad–Kamis.' : `Pilih ${pack.minSubjects}–${pack.maxSubjects} madah. Jadwal hadir mengikuti madah yang dipilih.`}</p><div class="subject-picker">${subjectIds.map(id => `<label class="subject-option"><input type="checkbox" name="subjectIds" value="${e(id)}" ${pack.mode === 'all' ? 'checked disabled' : ''}>${e(byId(db.tables.subjects, id)?.name)}</label>`).join('')}</div>`;
  };
  const renderPackages = () => {
    const packages = db.tables.packages.filter(pack => pack.programId === form.elements.programId.value && pack.isOpen);
    $('[data-package-fields]', form).innerHTML = select('packageId', 'Paket belajar', packages.length ? options(packages) : '<option value="">Belum ada paket terbuka</option>') + '<div data-subject-fields></div>';
    form.elements.packageId.onchange = renderSubjects; renderSubjects();
  };
  form.elements.programId.onchange = renderPackages; renderPackages();
}
function openKtaForm() {
  const db = getDatabase(), user = requireRole('student');
  const names = db.tables.ktaNames.filter(n => n.studentId === user.id && n.active);
  if (!names.length) return openDialog('Nama resmi belum tersedia', '<p>Hubungi admin/eksekutif agar namamu dicocokkan dengan master daftar santri. Nama KTA tidak diisi manual.</p>');
  const old = db.tables.ktaRequests.find(row => row.studentId === user.id);
  const view = openDialog('Pembuatan KTA Markaz', formStart('kta', db) +
    field('nameSearch', 'Cari nama resmi', '', 'search', 'autocomplete="off" placeholder="Cari pada master nama…"') +
    select('nameId', 'Nama lengkap dari master santri', options(names, old?.nameId, item => item.officialName), 'required') +
    field('gmail', 'Alamat Gmail', old?.gmail || (/@gmail\.com$/i.test(user.email) ? user.email : ''), 'email', 'required autocomplete="email"') +
    field('phone', 'Nomor HP / WhatsApp', old?.phone || user.phone, 'tel', 'required autocomplete="tel"') +
    field('domicile', 'Domisili Kairo', old?.domicile || user.domicile, 'text', 'required list="domicile-options" maxlength="120"') +
    `<datalist id="domicile-options">${DOMICILES.map(name => `<option value="${e(name)}"></option>`).join('')}</datalist><div data-kta-preview aria-live="polite"></div><p class="kta-preview-label">Pratinjau data kartu · Kartu dicetak oleh pengelola</p><p class="kta-warning">Lampirkan foto diri setelah WhatsApp terbuka agar KTA dapat diproses.</p>` + formEnd('Generate & Kirim ke WhatsApp'), true);
  const form = bindForm(view, (data, form, revision) => {
    const request = submitKta(data, revision);
    const link = ktaWhatsappLink(request);
    // Hanya membuka draf WhatsApp; pengiriman pesan dilakukan pengguna.
    window.open(link, '_blank', 'noopener,noreferrer');
    try { mutateDatabase(db => upsertRow(db, 'ktaRequests', {...request, whatsappOpenedAt: now()})); } catch { /* Pengajuan utama sudah tersimpan; penanda pembukaan WA opsional. */ }
    view.close(); renderDashboard();
    openDialog('Pengajuan KTA tersimpan', `<p>Lanjutkan di WhatsApp, kirim pesannya, lalu lampirkan foto diri.</p><p class="kta-warning">⚠️ JANGAN LUPA LAMPIRKAN FOTO DIRI ANDA PADA CHAT INI UNTUK PEMBUATAN KTA MARKAZ AT-TA'ALLUM!</p><a class="btn btn-orange" href="${e(link)}" target="_blank" rel="noopener noreferrer">Buka WhatsApp</a>`);
  });
  const preview = () => {
    const name = byId(names, form.elements.nameId.value);
    $('[data-kta-preview]', form).innerHTML = `<article class="kta-preview">${brand('Kartu Tanda At-Ta’allum')}<h3>${e(name?.officialName || 'Pilih nama resmi')}</h3><div class="kta-nia">${e(user.nia)}</div><div class="kta-details">${e(form.elements.gmail.value || 'Alamat Gmail')}<br>${e(form.elements.phone.value || 'Nomor WhatsApp')}<br>${e(form.elements.domicile.value || 'Domisili Kairo')}</div><small class="kta-foot">ILMU · ADAB · ISTIQOMAH</small></article>`;
  };
  form.addEventListener('input', event => {
    if (event.target.name === 'nameSearch') {
      const query = event.target.value.toLowerCase(), selected = form.elements.nameId.value;
      const matches = names.filter(name => name.officialName.toLowerCase().includes(query));
      form.elements.nameId.innerHTML = matches.length ? options(matches, selected, name => name.officialName) : '<option value="">Nama tidak ditemukan</option>';
    }
    preview();
  });
  form.addEventListener('change', preview); preview();
}
async function openCinema(materialId) {
  const db = getDatabase(), user = currentUser(db), material = byId(db.tables.materials, materialId);
  assert(canViewMaterial(user, material, db), 'Kamu tidak memiliki akses ke materi ini.');
  const generation = ++cinemaGeneration;
  const student = user.role === 'student';
  const learning = db.tables.learning.find(row => row.studentId === user.id && row.materialId === materialId);
  const view = openDialog(material.title, `<div class="cinema-stage" aria-live="polite">${material.videoUrl ? 'Memuat video…' : 'Materi ini tersedia dalam bentuk modul atau latihan.'}</div><div class="cinema-details"><p>${e(byId(db.tables.subjects, material.subjectId)?.name || 'Materi umum')} · ${e(byId(db.tables.users, material.teacherId)?.name || 'Tim Markaz')}</p><p>${e(material.description)}</p><div class="card-actions">${resourceLinks(material)}${safeUrl(material.videoUrl) ? `<a class="btn btn-secondary btn-sm" href="${e(safeUrl(material.videoUrl))}" target="_blank" rel="noopener noreferrer">Buka sumber ↗</a>` : ''}</div></div>
    ${student ? `<section class="smart-notes"><div class="panel-head"><h3>Catatan Santri</h3><label class="done-label"><input id="cinema-done" type="checkbox" ${learning?.done ? 'checked' : ''}> Tandai Selesai</label></div><label for="cinema-note">Rangkuman dan pertanyaanmu</label><textarea id="cinema-note" maxlength="50000" placeholder="Tulis poin penting pelajaran ini…"></textarea><div class="note-footer"><span id="cinema-note-status" role="status">Catatan disimpan otomatis.</span><button class="btn btn-secondary btn-sm" type="button" id="download-note">Unduh Catatan (.txt)</button></div></section>` : ''}`, true, 'cinema-modal');
  let alive = true, source = null, unsaved = false;
  view.onClose(() => {
    alive = false;
    const video = $('video', view.dialog);
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
    const iframe = $('iframe', view.dialog); if (iframe) iframe.src = 'about:blank';
    source?.release();
    if (unsaved) setTimeout(() => showToast('Catatan terakhir belum tersimpan. Buka kembali materi dan simpan salinan TXT sebelum meninggalkan halaman.', 'error'), 0);
  });
  if (student) {
    const noteKey = `${user.id}:${materialId}`;
    const note = $('#cinema-note', view.dialog); note.value = pendingNotes.get(noteKey) ?? learning?.note ?? '';
    unsaved = pendingNotes.has(noteKey);
    note.oninput = () => {
      try { assert(requireRole('student').id === user.id, 'Sesi akun berubah.'); saveLearning(materialId, {note: note.value}); pendingNotes.delete(noteKey); unsaved = false; $('#cinema-note-status', view.dialog).textContent = 'Tersimpan otomatis.'; }
      catch (error) { unsaved = true; pendingNotes.set(noteKey, note.value); $('#cinema-note-status', view.dialog).textContent = `Belum tersimpan: ${error.message} Unduh TXT untuk menyimpan salinan.`; }
    };
    $('#cinema-done', view.dialog).onchange = event => {
      try { assert(requireRole('student').id === user.id, 'Sesi akun berubah.'); saveLearning(materialId, {done: event.target.checked}); renderDashboard(); }
      catch (error) { event.target.checked = !event.target.checked; showToast(error.message, 'error'); }
    };
    $('#download-note', view.dialog).onclick = () => download(new Blob([
      `${MARKAZ_INFO.name}\n${material.title}\n${user.name} · ${user.nia}\n${formatDate(cairoDate())}\n\n${note.value}`
    ], {type: 'text/plain;charset=utf-8'}), `Catatan-${materialId}.txt`);
  }
  if (!material.videoUrl) return;
  try {
    source = await acquireVideoSource(material.videoUrl);
    if (!alive || generation !== cinemaGeneration) { source.release(); return; }
    const stage = $('.cinema-stage', view.dialog), embed = toEmbedUrl(source.url);
    if (embed) stage.innerHTML = `<iframe title="${e(material.title)}" src="${e(embed)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    else if (material.videoUrl.startsWith('storage://') || /^data:video\//.test(source.url) || safeUrl(source.url) && /\.(mp4|webm|ogg)([?#].*)?$/i.test(source.url)) {
      stage.innerHTML = `<video src="${e(source.url)}" controls autoplay playsinline preload="metadata"></video>`;
      $('video', stage).addEventListener('error', () => {
        if (!alive) return;
        const message = document.createElement('p'); message.className = 'player-error'; message.setAttribute('role', 'alert');
        message.textContent = 'Video tidak dapat diputar. Periksa codec, jaringan atau buka sumber videonya.'; stage.after(message);
      }, {once: true});
    } else stage.textContent = 'Sumber video ini belum mendukung pemutaran di sini. Gunakan tombol Buka sumber.';
  } catch (error) { if (alive) $('.cinema-stage', view.dialog).textContent = error.message; }
}
function openReview(enrollmentId, decision) {
  const db = getDatabase(), item = byId(db.tables.enrollments, enrollmentId);
  assert(item, 'Pengajuan tidak ditemukan.');
  const view = openDialog(decision === 'active' ? 'Verifikasi pembayaran dan aktifkan' : 'Tolak pengajuan',
    `<p>${e(byId(db.tables.users, item.studentId)?.name)} · ${e(byId(db.tables.programs, item.programId)?.name)}</p>` + formStart('review', db) +
    (decision === 'active' ? field('endDate', 'Tanggal akhir langganan (opsional)', '', 'date', `min="${cairoDate()}"`) : '') +
    textarea('note', 'Catatan untuk santri', '', 'maxlength="2000"') + formEnd(decision === 'active' ? 'Pembayaran terverifikasi · Aktifkan' : 'Tolak pengajuan'));
  bindForm(view, async (data, form, revision) => {
    reviewEnrollment(enrollmentId, decision, data, revision);
    await flushDatabaseWrites();
    await refreshDatabase();
    view.close(); renderDashboard(); showToast('Status langganan berhasil diperbarui.', 'success');
  });
}
function openMaterialForm(id = '') {
  const db = getDatabase(), user = requireRole('teacher', 'admin', 'executive');
  const old = byId(db.tables.materials, id);
  assert(!id || old && (isStaff(user) || old.teacherId === user.id), 'Materi tidak dapat diedit.');
  const assignments = db.tables.assignments.filter(a => a.teacherId === user.id && a.active);
  const programs = user.role === 'teacher' ? db.tables.programs.filter(p => assignments.some(a => a.programId === p.id)) : db.tables.programs;
  if (!programs.length && user.role === 'teacher') return openDialog('Belum ada penugasan', '<p>Eksekutif perlu menetapkan program dan madah sebelum kamu mengunggah materi.</p>');
  const view = openDialog(old ? 'Edit materi pembelajaran' : 'Tambah materi pembelajaran', formStart('material', db) +
    field('title', 'Judul materi', old?.title, 'text', 'required maxlength="160"') +
    select('programId', 'Program', (user.role !== 'teacher' ? '<option value="">Seluruh Program (materi umum)</option>' : '') + options(programs, old?.programId || programs[0]?.id)) +
    (user.role !== 'teacher' ? checkbox('general', 'Materi umum untuk seluruh santri berlangganan pada program ini', old?.general) : '') +
    '<div data-material-subject></div>' +
    field('videoUrl', old?.videoUrl.startsWith('storage://') ? 'URL video pengganti (opsional)' : 'URL video (opsional)', safeUrl(old?.videoUrl) || '', 'url', 'placeholder="https://…"') +
    field('videoFile', 'Atau pilih file video lokal', '', 'file', 'accept="video/*,.mp4,.webm,.ogg,.mkv"') +
    (old?.videoUrl ? checkbox('keepVideo', 'Pertahankan video lama jika tidak diisi pengganti', true) : '') +
    '<p class="file-note">Video diunggah ke Supabase Storage (berkas-markaz). Video &gt; 6 MB memakai unggahan resumable otomatis.</p>' +
    '<p class="file-note" data-upload-progress role="status"></p>' +
    field('pdfUrl', 'Link Modul PDF / Google Drive (opsional)', old?.pdfUrl, 'url') +
    field('quizUrl', 'Link Kuis / Latihan (opsional)', old?.quizUrl, 'url') +
    textarea('description', 'Deskripsi', old?.description, 'maxlength="3000"') + checkbox('published', 'Terbitkan materi', old?.published !== false) + formEnd('Simpan materi'), true);
  const form = bindForm(view, async (data, form, revision) => {
    const file = form.elements.videoFile.files[0];
    const progressNode = $('[data-upload-progress]', form);
    view.locked = true; $('[data-close]', view.dialog).disabled = true;
    try {
      await saveMaterial({...data, id, general: !!data.general, keepVideo: !!data.keepVideo, published: !!data.published}, file, revision, ({percent}) => {
        if (progressNode) progressNode.textContent = `Mengunggah video ke Supabase Storage… ${percent}%`;
      });
      view.locked = false; view.close(); renderDashboard(); showToast('Materi berhasil disimpan.', 'success');
    } finally { view.locked = false; $('[data-close]', view.dialog).disabled = false; }
  });
  const renderSubject = () => {
    const subjectIds = user.role === 'teacher' ? assignments.filter(a => a.programId === form.elements.programId.value).map(a => a.subjectId) : activeProgramSubjects(db, form.elements.programId.value);
    const general = !!form.elements.general?.checked;
    $('[data-material-subject]', form).innerHTML = general ? '<p class="file-note">Materi umum tetap memerlukan langganan aktif; tidak terbuka untuk akun tanpa program.</p>' :
      select('subjectId', 'Madah', options(db.tables.subjects.filter(s => subjectIds.includes(s.id)), old?.subjectId), 'required');
  };
  form.elements.programId.onchange = renderSubject; if (form.elements.general) form.elements.general.onchange = renderSubject; renderSubject();
}
function openEvaluation(studentId = '') {
  const db = getDatabase(), user = requireRole('teacher');
  const assignments = db.tables.assignments.filter(a => a.teacherId === user.id && a.active);
  assert(assignments.length, 'Belum ada penugasan guru.');
  const view = openDialog('Input Nilai Ujian / Mutaba’ah Santri', formStart('evaluation', db) +
    select('assignmentId', 'Program / Madah', options(assignments, ui.assignmentId, a => `${byId(db.tables.programs, a.programId)?.name} · ${byId(db.tables.subjects, a.subjectId)?.name}`)) +
    '<div data-evaluation-student></div>' +
    `<div class="form-row">${select('examType', 'Jenis Evaluasi / Ujian', EXAM_TYPES.map(type => `<option value="${e(type)}">${e(type)}</option>`).join(''))}${field('date', 'Tanggal', cairoDate(), 'date', `max="${cairoDate()}" required`)}</div>` +
    field('score', 'Nilai Angka 0–100 (opsional untuk Mutaba’ah, contoh: 82.96)', '', 'text', 'inputmode="decimal" placeholder="Kosongkan jika hanya catatan mutaba’ah"') +
    textarea('body', 'Catatan perkembangan / evaluasi (opsional jika mengisi nilai angka)', '', 'maxlength="4000"') +
    formEnd('Simpan nilai & catatan'));
  const form = bindForm(view, (data, form, revision) => {
    const assignment = byId(assignments, data.assignmentId);
    saveEvaluation({...data, programId: assignment.programId, subjectId: assignment.subjectId}, revision);
    view.close(); renderDashboard(); showToast('Nilai / catatan perkembangan berhasil disimpan.', 'success');
  });
  const roster = () => {
    const assignment = byId(assignments, form.elements.assignmentId.value);
    const students = teachingRoster(user.id, assignment.programId, assignment.subjectId, cairoDate(), db).map(row => row.student);
    $('[data-evaluation-student]', form).innerHTML = select('studentId', 'Santri', options(students, studentId, s => `${s.nia} · ${s.name}`), 'required');
  };
  form.elements.assignmentId.onchange = roster; roster();
}
function openAnnouncementForm(id = '') {
  const db = getDatabase(); requireRole('admin', 'executive');
  const old = byId(db.tables.announcements, id);
  const view = openDialog(old ? 'Edit pengumuman' : 'Terbitkan pengumuman', formStart('announcement', db) +
    field('title', 'Judul', old?.title, 'text', 'required maxlength="160"') +
    select('category', 'Kategori', ['Informasi', 'Akademik', 'Pendaftaran', 'Agenda'].map(name => `<option ${old?.category === name ? 'selected' : ''}>${name}</option>`).join('')) +
    textarea('body', 'Isi pengumuman', old?.body, 'required maxlength="5000"') + checkbox('published', 'Terbitkan ke halaman publik dan santri', old?.published !== false) + formEnd());
  bindForm(view, (data, form, revision) => {
    saveAnnouncement({...data, id, published: !!data.published}, revision); view.close(); renderDashboard(); showToast('Pengumuman tersimpan.', 'success');
  });
}
function openProgramForm(id = '') {
  requireRole('executive'); const db = getDatabase(), old = byId(db.tables.programs, id);
  const subjectsPicker = !old && db.tables.subjects.length
    ? `<div class="form-group"><label>Pilih Maddah Awal (opsional)</label><div class="subject-picker">${db.tables.subjects.slice().sort((a, b) => a.name.localeCompare(b.name, 'id')).map(s => `<label class="subject-option"><input type="checkbox" name="subjectIds" value="${e(s.id)}">${e(s.name)}</label>`).join('')}</div></div>` +
      checkbox('createDefaultPackages', 'Buat paket otomatis (Mutqin & Pilihan Maddah) jika maddah dipilih', true)
    : '';
  const view = openDialog(old ? 'Edit program' : 'Tambah program baru', formStart('program', db) +
    field('name', 'Nama program', old?.name, 'text', 'required maxlength="150" placeholder="Contoh: Pra-Musabaqah 2 I’dadi"') +
    textarea('description', 'Deskripsi', old?.description, 'maxlength="1000"') +
    subjectsPicker +
    checkbox('isOpen', 'Buka pendaftaran program', old ? old.isOpen : true) + formEnd(old ? 'Simpan perubahan' : 'Tambah program'), !old && db.tables.subjects.length > 0);
  bindForm(view, (data, form, revision) => {
    const subjectIds = !old ? new FormData(form).getAll('subjectIds') : [];
    saveProgram({...data, id, isOpen: !!data.isOpen, subjectIds, createDefaultPackages: !!data.createDefaultPackages}, revision);
    view.close(); renderDashboard(); showToast(old ? 'Program diperbarui.' : 'Program baru berhasil ditambahkan.', 'success');
  });
}
function openPackageList(programId) {
  requireRole('executive'); const db = getDatabase();
  const packages = db.tables.packages.filter(p => p.programId === programId);
  openDialog('Pengaturan paket program', `<p>${e(byId(db.tables.programs, programId)?.name)}</p><div class="stack">${packages.length ? packages.map(pack => `<article class="package-card"><h3>${e(pack.name)}</h3><p>${e(label(pack.mode))} · ${pack.minSubjects}–${pack.maxSubjects} madah</p><div class="card-actions">${badge(pack.isOpen ? 'active' : 'suspended', pack.isOpen ? 'Paket dibuka' : 'Paket ditutup')}${button('edit-package', 'Edit paket', pack.id, 'btn-secondary')}${button('remove-package', 'Hapus', pack.id, 'btn-danger')}</div></article>`).join('') : empty('Belum ada paket pada program ini')}</div><div class="dialog-actions">${button('add-package', 'Tambah paket', programId)}</div>`);
}
function openPackageForm(id = '', programId = '') {
  requireRole('executive'); const db = getDatabase(), old = byId(db.tables.packages, id);
  programId = old?.programId || programId;
  const count = activeProgramSubjects(db, programId).length;
  const view = openDialog(old ? 'Edit paket' : 'Tambah paket', formStart('package', db) +
    field('name', 'Nama paket', old?.name, 'text', 'maxlength="150"') +
    select('mode', 'Jenis paket', `<option value="all" ${old?.mode === 'all' ? 'selected' : ''}>Mutqin / Semua madah</option><option value="selected" ${old?.mode === 'selected' ? 'selected' : ''}>Reguler / Pilihan madah</option>`) +
    '<p class="file-note">Jenis paket yang sudah dipakai langganan tidak boleh diubah. Batas paket Mutqin mengikuti seluruh madah aktif.</p>' +
    `<div class="form-row">${field('minSubjects', 'Minimal pilihan', old?.minSubjects || 1, 'number', `min="1" max="${count}" required`)}${field('maxSubjects', 'Maksimal pilihan', old?.maxSubjects || count, 'number', `min="1" max="${count}" required`)}</div>` +
    checkbox('isOpen', 'Buka pendaftaran paket', old?.isOpen !== false) + formEnd());
  bindForm(view, (data, form, revision) => {
    savePackage({...data, id, programId, isOpen: !!data.isOpen}, revision); view.close(); renderDashboard(); openPackageList(programId);
  });
}
function openSubjects(programId) {
  requireRole('executive'); const db = getDatabase();
  const links = db.tables.programSubjects.filter(p => p.programId === programId);
  const view = openDialog('Pengaturan madah program', `<p>${e(byId(db.tables.programs, programId)?.name)}</p><div class="stack">${links.map(link => `<article class="program-control"><div><strong>${e(byId(db.tables.subjects, link.subjectId)?.name)}</strong><p>${link.active ? 'Tersedia untuk pengajuan baru' : 'Tidak ditawarkan untuk pengajuan baru'}</p></div><label class="switch"><input type="checkbox" data-subject-toggle="${e(link.id)}" ${link.active ? 'checked' : ''} aria-label="Tawarkan ${e(byId(db.tables.subjects, link.subjectId)?.name)}"><span class="switch-track"></span></label></article>`).join('')}</div><hr>` +
    formStart('subject', db) + select('subjectId', 'Tambahkan madah dari master', '<option value="">Buat nama madah baru</option>' + options(db.tables.subjects.filter(s => !links.some(l => l.subjectId === s.id)))) +
    field('name', 'Atau nama madah baru', '', 'text', 'maxlength="120"') + textarea('description', 'Deskripsi madah', '', 'maxlength="500"') + formEnd('Tambahkan madah'));
  bindForm(view, (data, form, revision) => {
    saveProgramSubject({...data, programId, active: true}, revision); view.close(); renderDashboard(); openSubjects(programId);
  });
}
function openTeacherForm(id = '') {
  requireRole('executive'); const db = getDatabase(), old = byId(db.tables.users, id);
  const usedCodes = db.tables.users.filter(u => u.role === 'teacher').map(u => Number(u.code.replace(/^UST-/, '')) || 0);
  const code = `UST-${String(Math.max(0, ...usedCodes) + 1).padStart(2, '0')}`;
  const view = openDialog(old ? 'Edit akun guru' : 'Tambah akun guru', formStart('teacher', db) +
    field('name', 'Nama Ustadz / Ustadzah', old?.name, 'text', 'maxlength="150"') +
    `<div class="form-row">${field('code', 'Kode guru', old?.code || code, 'text', 'required maxlength="30"')}${field('email', 'Email', old?.email, 'email', old?.authId ? 'readonly' : 'required')}</div>` +
    `<p class="file-note">Akun guru dibuat sebagai profil menunggu undangan. Setelah email diundang melalui Supabase Auth dan undangan diterima, akun akan aktif otomatis.</p>` +
    field('title', 'Status jabatan', old?.title || 'Pengajar', 'text', 'maxlength="150"') +
    select('status', 'Status akun', `<option value="active" ${old?.status === 'active' ? 'selected' : ''}>Aktif</option><option value="suspended" ${old?.status === 'suspended' ? 'selected' : ''}>Nonaktif</option>`) +
    field('phone', 'Nomor WhatsApp (opsional)', old?.phone, 'tel') + field('domicile', 'Domisili (opsional)', old?.domicile, 'text', 'maxlength="120"') + formEnd());
  bindForm(view, (data, form, revision) => {
    const teacher = saveTeacher({...data, id}, revision); view.close(); renderDashboard(); openAssignments(teacher.id);
  });
}
function openAssignments(teacherId) {
  requireRole('executive'); const db = getDatabase(), teacher = byId(db.tables.users, teacherId);
  assert(teacher?.role === 'teacher', 'Guru tidak ditemukan.');
  const assignments = db.tables.assignments.filter(a => a.teacherId === teacherId);
  const view = openDialog('Penugasan guru', `<p>${e(teacher.code)} · ${e(teacher.name)}</p><div class="stack">${assignments.map(a => `<article class="program-control"><div><strong>${e(byId(db.tables.programs, a.programId)?.name)} · ${e(byId(db.tables.subjects, a.subjectId)?.name)}</strong><p>${e(db.tables.schedules.filter(s => s.assignmentId === a.id && s.active).map(s => `${DAYS[s.weekday]} ${s.startTime}–${s.endTime}`).join(', ') || 'Jadwal belum diatur')}</p>${button('schedule-assignment', 'Atur hari / jam', a.id, 'btn-secondary')}</div><label class="switch"><input type="checkbox" data-assignment-toggle="${e(a.id)}" ${a.active ? 'checked' : ''} aria-label="Aktifkan penugasan ${e(byId(db.tables.subjects, a.subjectId)?.name)}"><span class="switch-track"></span></label></article>`).join('')}</div><hr>` +
    formStart('assignment', db) + select('programId', 'Program', options(db.tables.programs)) + '<div data-assignment-subject></div>' + formEnd('Tambahkan penugasan'), true);
  const form = bindForm(view, (data, form, revision) => {
    saveAssignment({...data, teacherId, active: true}, revision); view.close(); renderDashboard(); openAssignments(teacherId);
  });
  const subjects = () => {
    const ids = activeProgramSubjects(db, form.elements.programId.value);
    $('[data-assignment-subject]', form).innerHTML = select('subjectId', 'Madah', options(db.tables.subjects.filter(s => ids.includes(s.id))), 'required');
  };
  form.elements.programId.onchange = subjects; subjects();
}
function openScheduleForm(id = '', assignmentId = '') {
  requireRole('executive'); const db = getDatabase(), old = byId(db.tables.schedules, id);
  const assignments = db.tables.assignments.filter(a => a.active && canTeach(a.teacherId, a.programId, a.subjectId, db));
  assert(assignments.length, 'Tetapkan guru aktif pada program dan madah terlebih dahulu.');
  const view = openDialog(old ? 'Edit jadwal halaqah' : 'Tambah jadwal halaqah', formStart('schedule', db) +
    select('assignmentId', 'Penugasan guru', options(assignments, old?.assignmentId || assignmentId, a => `${byId(db.tables.users, a.teacherId)?.name} · ${byId(db.tables.programs, a.programId)?.name} · ${byId(db.tables.subjects, a.subjectId)?.name}`), 'required') +
    select('weekday', 'Hari', DAYS.slice(0, 5).map((day, index) => `<option value="${index}" ${old?.weekday === index ? 'selected' : ''}>${day}</option>`).join('')) +
    `<div class="form-row">${field('startTime', 'Jam mulai Kairo', old?.startTime || '16:00', 'time', 'required')}${field('endTime', 'Jam selesai Kairo', old?.endTime || '17:00', 'time', 'required')}</div>` +
    field('room', 'Ruangan', old?.room || '', 'text', 'required maxlength="120"') + checkbox('active', 'Jadwal aktif', old?.active !== false) + formEnd());
  bindForm(view, (data, form, revision) => {
    saveSchedule({...data, id, active: !!data.active}, revision); view.close(); renderDashboard(); showToast('Jadwal tersimpan.', 'success');
  });
}
function openStudentForm(id) {
  requireRole('admin', 'executive'); const db = getDatabase(), user = byId(db.tables.users, id);
  assert(user?.role === 'student', 'Santri tidak ditemukan.');
  const view = openDialog('Kelola akun santri', formStart('student', db) +
    field('name', 'Nama akun', user.name, 'text', 'maxlength="150"') + field('nia', 'NIA', user.nia, 'text', 'pattern="NIA[0-9]{3}" maxlength="6"') +
    field('email', 'Email akun (tidak diubah dari dashboard)', user.email, 'email', 'readonly') +
    `<div class="form-row">${field('phone', 'Nomor WhatsApp Santri', user.phone, 'tel', '')}${field('parentWhatsapp', 'Nomor WA Orang Tua / Wali', user.parentWhatsapp || '', 'tel', 'placeholder="628xxxxxxxxxx"')}</div>` +
    field('domicile', 'Domisili', user.domicile, 'text', 'maxlength="120"') +
    (() => { const d = db.tables.studentDetails.find(item => item.studentId === user.id) || {}; return `<h3>Data identitas dan keluarga</h3>` +
      field('passportNumber','Nomor paspor',d.passportNumber || '','text','maxlength="40"') +
      field('fatherName','Nama ayah',d.fatherName || '','text','maxlength="150"') +
      field('fatherPhone','WhatsApp ayah',d.fatherPhone || '','tel','maxlength="24"') +
      field('motherName','Nama ibu',d.motherName || '','text','maxlength="150"') +
      field('motherPhone','WhatsApp ibu',d.motherPhone || '','tel','maxlength="24"') +
      field('originProvince','Provinsi asal',d.originProvince || '','text','maxlength="100"') +
      field('originCity','Kota / kabupaten asal',d.originCity || '','text','maxlength="100"') +
      field('egyptAddress','Alamat lengkap di Mesir',d.egyptAddress || '','text','maxlength="300"'); })() +
    select('status', 'Status akun dasar', `<option value="active" ${user.status === 'active' ? 'selected' : ''}>Aktif</option><option value="suspended" ${user.status === 'suspended' ? 'selected' : ''}>Nonaktif</option><option value="rejected" ${user.status === 'rejected' ? 'selected' : ''}>Ditolak</option>`) +
    '<p class="file-note">Program santri dikelola melalui langganan terverifikasi. Perubahan nama akun tidak mengubah nama resmi KTA.</p>' + formEnd());
  const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-danger'; remove.textContent = 'Nonaktifkan akun'; $('.form-actions', view.dialog).prepend(remove);
  remove.onclick = async () => {
    view.close();
    if (await ask('Nonaktifkan akun santri?', `Akun ${user.name} akan dinonaktifkan. Riwayat pendaftaran, absensi, KTA, catatan dan progres tetap tersimpan.`, 'Nonaktifkan')) {
      removeStudent(id); await flushDatabaseWrites(); renderDashboard(); showToast('Akun santri dinonaktifkan.');
    }
  };
  bindForm(view, (data, form, revision) => {
    updateStudent({...data, id}, revision); view.close(); renderDashboard(); showToast('Akun santri diperbarui.', 'success');
  });
}
function openKtaStatus(studentId) {
  requireRole('admin', 'executive'); const db = getDatabase(), student = byId(db.tables.users, studentId);
  const request = db.tables.ktaRequests.find(k => k.studentId === studentId);
  const view = openDialog('Kelola status KTA', `<p>${e(student?.nia)} · ${e(student?.name)}</p>` +
    (request ? `<p class="file-note">Nama resmi: ${e(byId(db.tables.ktaNames, request.nameId)?.officialName || '—')}<br>Gmail: ${e(request.gmail || '—')}<br>WhatsApp: ${e(request.phone)}<br>Domisili: ${e(request.domicile)}</p>` : '') +
    formStart('kta-status', db) + select('status', 'Status kartu', options(['missing', 'requested', 'printing', 'active'].map(id => ({id, name: label(id)})), request?.status || 'missing')) + formEnd());
  bindForm(view, (data, form, revision) => {
    updateKtaStatus(studentId, data.status, revision); view.close(); renderDashboard(); showToast('Status KTA diperbarui.', 'success');
  });
}
function openStaffAccountForm(defaultRole = 'admin') {
  const actor = requireRole('admin', 'executive');
  const db = getDatabase();
  const roleOptions = actor.role === 'executive'
    ? [['admin', 'Admin Operasional'], ['teacher', 'Guru / Asatidzah'], ['executive', 'Eksekutif'], ['student', 'Calon Santri']]
    : [['student', 'Calon Santri']];
  const view = openDialog(defaultRole === 'student' ? 'Tambah Akun Santri' : 'Buat Akun Staf via Edge Function', formStart('staff-account', db) +
    select('role', 'Peran Akun', roleOptions.map(([val, lbl]) => `<option value="${val}" ${defaultRole === val ? 'selected' : ''}>${e(lbl)}</option>`).join('')) +
    field('name', 'Nama Lengkap', '', 'text', 'required maxlength="150"') +
    field('email', 'Email Aktif', '', 'email', 'required maxlength="254"') +
    field('password', 'Kata Sandi Awal', '', 'password', `required minlength="${defaultRole === 'student' ? 6 : 8}" maxlength="128"`) +
    field('phone', 'Nomor WhatsApp (opsional)', '', 'tel', 'maxlength="24"') +
    (defaultRole === 'student' ? field('parentWhatsapp', 'Nomor WA Orang Tua / Wali (opsional)', '', 'tel', 'maxlength="24" placeholder="628xxxxxxxxxx"') : '') +
    field('domicile', 'Domisili (opsional)', '', 'text', 'maxlength="120" list="domicile-options"') +
    `<datalist id="domicile-options">${DOMICILES.map(name => `<option value="${e(name)}"></option>`).join('')}</datalist>` +
    (defaultRole !== 'student' ? field('title', 'Jabatan / Gelar (opsional)', '', 'text', 'maxlength="150"') : '') +
    '<p class="file-note">Akun dibuat melalui Edge Function <code>buat-akun-markaz</code> dengan <code>app_metadata</code> server-side dan kode peran otomatis.</p>' +
    formEnd('Buat Akun'));
  bindForm(view, async (data) => {
    await callStaffAccountFunction({action: 'create', ...data});
    await refreshDatabase();
    view.close(); renderDashboard(); showToast('Akun berhasil dibuat dan langsung aktif.', 'success');
  });
}
function openInvoiceForm() {
  requireRole('admin', 'executive');
  const db = getDatabase();
  const students = db.tables.users.filter(u => u.role === 'student').sort((a, b) => a.name.localeCompare(b.name, 'id'));
  assert(students.length, 'Belum ada data santri.');
  const programs = db.tables.programs;
  const view = openDialog('Buat Tagihan Santri (Tanpa Cicilan)', formStart('invoice', db) +
    select('studentId', 'Santri', options(students, '', s => `${s.nia || 'Calon'} · ${s.name}`), 'required') +
    select('programId', 'Program (opsional)', '<option value="">Umum / Non-program</option>' + options(programs)) +
    field('title', 'Judul Tagihan', '', 'text', 'required maxlength="160" placeholder="Contoh: Syahriyah Muharram / Daftar Ulang"') +
    `<div class="form-row">${select('periodScheme', 'Skema Periode', '<option value="bulanan">Bulanan</option><option value="per_program">Per Program</option><option value="sekali_bayar">Sekali Bayar</option>')}${field('periodLabel', 'Label Periode (opsional)', '', 'text', 'maxlength="80" placeholder="Contoh: Des 2026"')}</div>` +
    `<div class="form-row">${field('amount', 'Nominal Penuh (tanpa cicilan)', '', 'number', 'required min="1" step="1"')}${select('currency', 'Mata Uang', '<option value="IDR" selected>IDR (Rupiah · Xendit QRIS)</option><option value="EGP">EGP (Transfer Manual)</option>')}</div>` +
    field('dueDate', 'Jatuh Tempo (opsional)', '', 'date') +
    formEnd('Simpan Tagihan'));
  bindForm(view, (data, form, revision) => {
    saveInvoice(data, revision); view.close(); renderDashboard(); showToast('Tagihan berhasil dibuat.', 'success');
  });
}
function openPayInvoiceForm(invoiceId) {
  const user = requireRole('student'), db = getDatabase();
  const inv = byId(db.tables.invoices, invoiceId);
  assert(inv && inv.studentId === user.id, 'Tagihan tidak ditemukan.');
  const view = openDialog('Konfirmasi Pembayaran', `<p><strong>${e(inv.title)}</strong> · ${e(inv.currency)} ${e(Number(inv.amount).toLocaleString('id-ID'))} (pembayaran penuh, tanpa cicilan)</p>` +
    formStart('pay-invoice', db) +
    field('transactionRef', 'Nomor Referensi / Kode Transfer', '', 'text', 'required maxlength="120" placeholder="Contoh: TRF-20261206-01"') +
    textarea('note', 'Catatan (opsional)', '', 'maxlength="1000" placeholder="Nama pengirim atau metode transfer"') +
    '<p class="file-note">Pembayaran akan berstatus menunggu verifikasi admin. Pembayaran otomatis KRIS/QRIS akan aktif setelah kredensial merchant dikonfigurasi.</p>' +
    formEnd('Kirim Konfirmasi'));
 bindForm(view, async (data, form, revision) => {
    submitManualPayment(invoiceId, data, revision);
    await flushDatabaseWrites();
    view.close(); renderDashboard(); showToast('Konfirmasi pembayaran dikirim ke admin.', 'success');
  });
export async function saveSiteMedia(input, file = null, revision) {
  requireRole('admin', 'executive');
  const db = getDatabase();
  const category = ['logo', 'fasilitas', 'pengajar', 'kegiatan'].includes(input.category) ? input.category : 'kegiatan';
  const old = input.id ? byId(db.tables.siteMedia || [], input.id) : null;
  let imageUrl = String(input.imageUrl || old?.imageUrl || '').trim();
  if (file && file.size > 0) {
    assert(file.type.startsWith('image/') || /\.(png|jpe?g|webp|svg)$/i.test(file.name), 'Pilih file gambar (PNG, JPG, WEBP, atau SVG).');
    imageUrl = await uploadPublicMedia(file, category);
  }
  assert(safeUrl(imageUrl), 'Unggah file gambar atau masukkan URL gambar HTTPS yang valid.');
  const result = commit(['admin', 'executive'], draft => upsertRow(draft, 'siteMedia', {
    id: input.id || createId('media'),
    category,
    title: text(input.title, 'Judul / Nama', 150),
    subtitle: text(input.subtitle || '', 'Subjudul / Jabatan / Maddah', 150, true),
    description: text(input.description || '', 'Deskripsi', 1000, true),
    imageUrl,
    sortOrder: Number(input.sortOrder) || 0,
    published: input.published !== false
  }), revision ?? db.meta.revision);
  await flushDatabaseWrites();
  if (old?.imageUrl && old.imageUrl !== result.imageUrl) {
    await deletePublicMedia(old.imageUrl).catch(() => {});
  }
  return result;
}
export async function removeSiteMedia(id) {
  let removed = null;
  commit(['admin', 'executive'], db => {
    removed = byId(db.tables.siteMedia || [], id);
    assert(removed, 'Item galeri tidak ditemukan.');
    db.tables.siteMedia = (db.tables.siteMedia || []).filter(item => item.id !== id);
  });
  await flushDatabaseWrites();
  if (removed?.imageUrl) await deletePublicMedia(removed.imageUrl).catch(() => {});
}
export function saveSiteSetting(key, valueObj) {
  return commit(['executive'], (db, actor) => upsertRow(db, 'siteSettings', {
    id: key, value: valueObj, updatedBy: actor.id
  }));
}
function openLogoEditor() {
  requireRole('admin', 'executive');
  const db = getDatabase();
  const existingLogo = (db.tables.siteMedia || []).find(m => m.category === 'logo');
  const view = openDialog('Atur & Crop Logo Resmi Markaz', `<div style="display:grid;gap:14px">
    <div style="display:flex;flex-wrap:wrap;gap:18px;align-items:center;justify-content:center;padding:16px;border-radius:14px;background:#f1f6fb;border:1px solid #d7e5f2">
      <div style="text-align:center">
        <div id="logo-stage" style="width:150px;height:150px;border-radius:36px;overflow:hidden;border:2px dashed #1677c8;background:#ffffff;position:relative;cursor:grab;touch-action:none;margin:0 auto;box-shadow:0 8px 22px rgba(15,23,42,.1)">
          <canvas id="logo-canvas" width="512" height="512" style="width:100%;height:100%;display:block"></canvas>
        </div>
        <small class="muted" style="display:block;margin-top:6px">Geser gambar langsung atau atur slider</small>
      </div>
      <div style="display:grid;gap:10px;min-width:210px">
        <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;background:#1468b4;color:#fff">
          <span style="width:44px;height:44px;border-radius:14px;overflow:hidden;background:#fff;flex-shrink:0;display:block"><img id="logo-prev-dark" alt="Pratinjau sidebar" style="width:100%;height:100%;object-fit:cover;display:block"></span>
          <span style="font-weight:800;font-size:14px;line-height:1.2">Markaz At-Ta'allum<small style="display:block;font-size:10px;opacity:.85;letter-spacing:.08em">PRATINJAU SIDEBAR</small></span>
        </div>
        <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;background:#fff;color:#0f2b46;border:1px solid #dbe6f0">
          <span style="width:44px;height:44px;border-radius:14px;overflow:hidden;background:#fff;border:1px solid #dbe6f0;flex-shrink:0;display:block"><img id="logo-prev-light" alt="Pratinjau header" style="width:100%;height:100%;object-fit:cover;display:block"></span>
          <span style="font-weight:800;font-size:14px;line-height:1.2">Markaz At-Ta'allum<small style="display:block;font-size:10px;color:#64748b;letter-spacing:.08em">PRATINJAU HEADER WEB</small></span>
        </div>
      </div>
    </div>
    <form id="logo-editor-form">
      <div class="form-group"><label for="logo-file">Pilih File Logo (PNG/JPG/WEBP/SVG)</label><input id="logo-file" type="file" accept="image/*,.png,.jpg,.jpeg,.webp,.svg"></div>
      <div class="form-row">
        <div class="form-group"><label for="logo-zoom">Zoom / Skala (<span id="logo-zoom-val">100%</span>)</label><input id="logo-zoom" type="range" min="40" max="260" value="100"></div>
        <div class="form-group"><label for="logo-bg">Latar Bingkai</label><select id="logo-bg"><option value="#ffffff">Putih (#FFFFFF)</option><option value="transparent">Transparan (PNG)</option><option value="#1468b4">Biru Markaz</option><option value="#0f172a">Gelap</option></select></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label for="logo-x">Posisi Kiri / Kanan (<span id="logo-x-val">0</span>)</label><input id="logo-x" type="range" min="-250" max="250" value="0"></div>
        <div class="form-group"><label for="logo-y">Posisi Atas / Bawah (<span id="logo-y-val">0</span>)</label><input id="logo-y" type="range" min="-250" max="250" value="0"></div>
      </div>
      <p class="dialog-error" role="alert" data-form-error></p>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" id="logo-reset">Reset Posisi</button>
        <button type="submit" class="btn">Simpan &amp; Terapkan Logo (512×512)</button>
      </div>
    </form>
  </div>`, true);

  const canvas = $('#logo-canvas', view.dialog), ctx = canvas.getContext('2d');
  const stage = $('#logo-stage', view.dialog);
  const fileInput = $('#logo-file', view.dialog);
  const zoomInput = $('#logo-zoom', view.dialog);
  const xInput = $('#logo-x', view.dialog);
  const yInput = $('#logo-y', view.dialog);
  const bgInput = $('#logo-bg', view.dialog);
  const prevDark = $('#logo-prev-dark', view.dialog);
  const prevLight = $('#logo-prev-light', view.dialog);
  const form = $('#logo-editor-form', view.dialog);
  const errorNode = $('[data-form-error]', form);

  let img = null;
  const state = {zoom: 1, offsetX: 0, offsetY: 0, bg: '#ffffff'};

  function draw() {
    ctx.clearRect(0, 0, 512, 512);
    if (state.bg !== 'transparent') {
      ctx.fillStyle = state.bg;
      ctx.fillRect(0, 0, 512, 512);
    }
    if (img) {
      const baseScale = Math.min(512 / img.naturalWidth, 512 / img.naturalHeight);
      const w = img.naturalWidth * baseScale * state.zoom;
      const h = img.naturalHeight * baseScale * state.zoom;
      const dx = (512 - w) / 2 + state.offsetX;
      const dy = (512 - h) / 2 + state.offsetY;
      ctx.drawImage(img, dx, dy, w, h);
    }
    try {
      const dataUrl = canvas.toDataURL('image/png');
      prevDark.src = dataUrl;
      prevLight.src = dataUrl;
    } catch { /* tainted canvas fallback if CORS unavailable */ }
  }

  function loadImageUrl(src) {
    const loader = new Image();
    loader.crossOrigin = 'anonymous';
    loader.onload = () => { img = loader; draw(); };
    loader.onerror = () => { errorNode.textContent = 'Pratinjau gambar lama tidak dapat dimuat lintas domain. Pilih ulang file logo dari komputer Anda.'; };
    loader.src = src;
  }

  if (existingLogo?.imageUrl && safeUrl(existingLogo.imageUrl)) {
    loadImageUrl(safeUrl(existingLogo.imageUrl));
  } else {
    draw();
  }

  fileInput.onchange = () => {
    const f = fileInput.files[0];
    if (!f) return;
    errorNode.textContent = '';
    const reader = new FileReader();
    reader.onload = () => {
      state.zoom = 1; state.offsetX = 0; state.offsetY = 0;
      zoomInput.value = '100'; xInput.value = '0'; yInput.value = '0';
      $('#logo-zoom-val', view.dialog).textContent = '100%';
      $('#logo-x-val', view.dialog).textContent = '0';
      $('#logo-y-val', view.dialog).textContent = '0';
      loadImageUrl(String(reader.result));
    };
    reader.readAsDataURL(f);
  };

  zoomInput.oninput = () => { state.zoom = Number(zoomInput.value) / 100; $('#logo-zoom-val', view.dialog).textContent = `${zoomInput.value}%`; draw(); };
  xInput.oninput = () => { state.offsetX = Number(xInput.value); $('#logo-x-val', view.dialog).textContent = xInput.value; draw(); };
  yInput.oninput = () => { state.offsetY = Number(yInput.value); $('#logo-y-val', view.dialog).textContent = yInput.value; draw(); };
  bgInput.onchange = () => { state.bg = bgInput.value; draw(); };

  $('#logo-reset', view.dialog).onclick = () => {
    state.zoom = 1; state.offsetX = 0; state.offsetY = 0;
    zoomInput.value = '100'; xInput.value = '0'; yInput.value = '0';
    $('#logo-zoom-val', view.dialog).textContent = '100%';
    $('#logo-x-val', view.dialog).textContent = '0';
    $('#logo-y-val', view.dialog).textContent = '0';
    draw();
  };

  // Drag langsung pada bingkai pratinjau
  let dragging = false, startX = 0, startY = 0, origX = 0, origY = 0;
  stage.onpointerdown = ev => {
    if (!img) return;
    dragging = true; startX = ev.clientX; startY = ev.clientY;
    origX = state.offsetX; origY = state.offsetY;
    stage.style.cursor = 'grabbing';
    stage.setPointerCapture(ev.pointerId);
  };
  stage.onpointermove = ev => {
    if (!dragging) return;
    const scaleFactor = 512 / 150;
    state.offsetX = Math.max(-250, Math.min(250, Math.round(origX + (ev.clientX - startX) * scaleFactor)));
    state.offsetY = Math.max(-250, Math.min(250, Math.round(origY + (ev.clientY - startY) * scaleFactor)));
    xInput.value = String(state.offsetX); yInput.value = String(state.offsetY);
    $('#logo-x-val', view.dialog).textContent = String(state.offsetX);
    $('#logo-y-val', view.dialog).textContent = String(state.offsetY);
    draw();
  };
  const stopDrag = () => { dragging = false; stage.style.cursor = 'grab'; };
  stage.onpointerup = stopDrag;
  stage.onpointercancel = stopDrag;

  form.onsubmit = async ev => {
    ev.preventDefault();
    errorNode.textContent = '';
    if (!img) { errorNode.textContent = 'Pilih file logo terlebih dahulu.'; return; }
    const submitBtn = $('[type=submit]', form);
    submitBtn.disabled = true;
    try {
      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('Gagal memproses hasil crop logo.')), 'image/png')
      );
      const croppedFile = new File([blob], 'logo-markaz-512.png', {type: 'image/png'});
      await saveSiteMedia({
        id: existingLogo?.id || '',
        category: 'logo',
        title: existingLogo?.title || "Logo Resmi Markaz At-Ta'allum",
        subtitle: 'Logo Aplikasi & Website',
        description: 'Disesuaikan melalui editor bingkai logo 512x512.',
        sortOrder: 0,
        published: true
      }, croppedFile);
      view.close();
      renderDashboard();
      showToast('Logo resmi Markaz berhasil di-crop dan diterapkan ke seluruh website!', 'success');
    } catch (err) {
      errorNode.textContent = err.message;
    } finally {
      submitBtn.disabled = false;
    }
  };
}
function openSiteMediaForm(id = '') {
  requireRole('admin', 'executive');
  const db = getDatabase(), old = byId(db.tables.siteMedia || [], id);
  const view = openDialog(old ? 'Edit Foto / Logo' : 'Unggah Foto / Logo ke Supabase', formStart('site-media', db) +
    select('category', 'Penempatan di Website', Object.entries(MEDIA_CAT_LABELS).map(([k, v]) => `<option value="${k}" ${(old?.category || 'pengajar') === k ? 'selected' : ''}>${e(v)}</option>`).join('')) +
    field('title', 'Judul / Nama Pengajar', old?.title || '', 'text', 'required maxlength="150" placeholder="Contoh: Usth. Hilwah Habibah / Ruang Kelas Utama"') +
    field('subtitle', 'Subjudul / Maddah / Label (opsional)', old?.subtitle || '', 'text', 'maxlength="150" placeholder="Contoh: Pengajar Fiqh & Tafsir / Kegiatan Muharram"') +
    textarea('description', 'Deskripsi Singkat (opsional)', old?.description || '', 'maxlength="1000"') +
    field('imageFile', old ? 'Ganti File Gambar (opsional)' : 'Pilih File Gambar (PNG/JPG/WEBP, maks 10 MB)', '', 'file', 'accept="image/*,.png,.jpg,.jpeg,.webp,.svg"') +
    field('imageUrl', 'Atau URL Gambar HTTPS (opsional)', old?.imageUrl || '', 'url', 'placeholder="https://…"') +
    field('sortOrder', 'Urutan Tampil (angka kecil tampil dulu)', String(old?.sortOrder ?? 0), 'number', 'min="0" max="999"') +
    checkbox('published', 'Tampilkan langsung di halaman depan', old?.published !== false) +
    '<p class="file-note">Gambar diunggah langsung ke Supabase Storage bucket publik <code>media-publik</code>. Pastikan SQL 11 sudah dijalankan.</p>' +
    formEnd(old ? 'Simpan Perubahan' : 'Unggah & Terbitkan'), true);
  bindForm(view, async (data, form, revision) => {
    const file = form.elements.imageFile.files[0];
    await saveSiteMedia({...data, id, published: !!data.published}, file, revision);
    view.close(); renderDashboard(); showToast('Foto / logo berhasil disimpan ke Supabase.', 'success');
  });
}
function openCustomWidgetForm() {
  requireRole('executive');
  const db = getDatabase();
  const view = openDialog('Tambah Fitur / Widget Kustom', formStart('custom-widget', db) +
    field('title', 'Judul Fitur / Modul', '', 'text', 'required maxlength="120" placeholder="Contoh: Grup WhatsApp Wali Santri / Kalkulator Nilai"') +
    select('target', 'Tampilkan di Halaman', '<option value="all">Semua Dashboard</option><option value="landing">Halaman Depan (Landing)</option><option value="student">Dashboard Santri</option><option value="teacher">Dashboard Guru</option><option value="admin">Dashboard Admin</option><option value="executive">Dashboard Eksekutif</option>') +
    textarea('description', 'Deskripsi / Isi Informasi', '', 'required maxlength="1000"') +
    `<div class="form-row">${field('linkLabel', 'Teks Tombol (opsional)', '', 'text', 'maxlength="60" placeholder="Buka Tautan ↗"')}${field('linkUrl', 'URL Tautan / Tool (opsional)', '', 'url', 'placeholder="https://…"')}</div>` +
    formEnd('Terbitkan Fitur'));
  bindForm(view, async (data) => {
    const current = getCustomWidgets(getDatabase());
    const next = [...current, {
      id: createId('widget'),
      title: text(data.title, 'Judul fitur', 120),
      target: data.target || 'all',
      description: text(data.description, 'Deskripsi', 1000),
      linkLabel: String(data.linkLabel || '').trim(),
      linkUrl: url(data.linkUrl, 'URL fitur'),
      active: true,
      createdAt: now()
    }];
    saveSiteSetting('custom_widgets', {items: next});
    await flushDatabaseWrites();
    view.close(); renderDevConsole(); showToast('Fitur kustom berhasil ditambahkan ke website!', 'success');
  });
}
function renderDevConsole() {
  const db = getDatabase(), user = currentUser(db);
  if (!user || user.role !== 'executive') { location.replace(user ? ROLES[user.role].page : 'login.html'); return; }
  const flags = getFeatureFlags(db);
  const widgets = getCustomWidgets(db);
  const selectedTable = ui.devTable && TABLE_NAMES.includes(ui.devTable) ? ui.devTable : 'users';
  const rows = db.tables[selectedTable] || [];
  const sampleCols = rows.length ? Object.keys(rows[0]).slice(0, 6) : [];
  root.innerHTML = `<aside class="sidebar">${brand('Developer Console', db)}<div><span class="side-label">Mode Developer (Rahasia)</span><nav class="side-nav"><a href="#dev-health">${icon('shield')}System Health</a><a href="#dev-flags">${icon('spark')}Feature Flags</a><a href="#dev-widgets">${icon('plus')}Feature Builder</a><a href="#dev-db">${icon('chart')}DB Explorer</a><a href="executive-dash.html">${icon('arrow')}Dashboard Eksekutif</a></nav></div><div class="sidebar-bottom">${button('logout', `${icon('logout')}Keluar`, '', 'btn-secondary')}<div class="profile-mini"><span class="avatar">${e(initials(user.name))}</span><div><strong>${e(user.name)}</strong><small>DEV · ${e(user.code || 'EXE')}</small></div></div></div></aside>
    <header class="mobile-header">${brand('Dev Console', db)}<span class="avatar">${e(initials(user.name))}</span></header>
    <main class="dash-main" id="dashboard-main">
      <div class="dash-top"><div class="welcome"><span class="page-kicker">Markaz Dev Console · Akses Terproteksi RLS Eksekutif</span><h1 tabindex="-1">Pusat Kendali Developer</h1><p>Pantau kesehatan Supabase, aktif/nonaktifkan fitur secara real-time, tambah widget/fitur kustom tanpa edit kode, dan inspeksi seluruh tabel.</p></div><div class="card-actions"><a class="btn btn-secondary btn-sm" href="executive-dash.html">← Dashboard Eksekutif</a><a class="btn btn-secondary btn-sm" href="index.html" target="_blank">Lihat Web ↗</a></div></div>
      <section id="dev-health" class="panel">${panelHeading('System Health & Edge Functions', 'Uji koneksi real-time seluruh Edge Function Supabase dan statistik tabel aktif.', button('dev-ping-all', `${icon('spark')}Uji Semua Edge Function`))}
        <div class="stats-grid">${stat('Total Tabel Aktif', TABLE_NAMES.length, 'chart', 'Single Supabase Project')}${stat('Total Pengguna', db.tables.users.length, 'users', 'Santri + Staf')}${stat('Program & Maddah', `${db.tables.programs.length} / ${db.tables.subjects.length}`, 'book', 'Katalog aktif')}${stat('Galeri & Logo', (db.tables.siteMedia || []).length, 'upload', 'Bucket media-publik')}</div>
        <div id="dev-ping-results" style="margin-top:14px"><p class="file-note">Klik tombol "Uji Semua Edge Function" untuk mengecek status live <code>buat-akun-markaz</code>, <code>hyper-service</code>, <code>webhook-pembayaran-kris</code>, dan <code>sinkron-absensi-sheets</code>.</p></div>
      </section>
      <section id="dev-flags" class="panel">${panelHeading('Feature Flags & Banner Pengumuman Global', 'Nyalakan atau matikan fitur website secara real-time tanpa deploy ulang (memerlukan SQL 11).')}
        <form id="dev-flags-form">
          <div class="stack">
            ${checkbox('video_landing', 'Tampilkan Video Hero Landing Page (Markas.mp4)', flags.video_landing !== false)}
            ${checkbox('pembayaran_xendit', 'Aktifkan Tombol Bayar QRIS / Xendit di Dashboard Santri', flags.pembayaran_xendit !== false)}
            ${checkbox('kartu_streak', 'Tampilkan Kartu Api Streak Istiqomah di Dashboard Santri', flags.kartu_streak !== false)}
            ${checkbox('galeri_publik', 'Tampilkan Foto Guru, Fasilitas & Kegiatan dari Supabase di Landing Page', flags.galeri_publik !== false)}
          </div>
          ${field('banner_teks', 'Banner Pengumuman Global (muncul di atas semua dashboard & landing; kosongkan untuk sembunyikan)', flags.banner_teks || '', 'text', 'maxlength="240" placeholder="Contoh: Pemeliharaan jadwal selesai pukul 20.00 Kairo"')}
          <div class="form-actions"><button type="submit" class="btn">Simpan Pengaturan Fitur</button></div>
        </form>
      </section>
      <section id="dev-widgets" class="panel">${panelHeading('Feature Builder — Tambah Fitur / Widget Kustom', 'Tambahkan kartu fitur, tautan alat bantu, atau modul info baru langsung ke halaman yang dipilih tanpa menyentuh kode.', button('dev-add-widget', `${icon('plus')}Tambah Fitur Baru`))}
        <div class="table-wrap"><table><thead><tr><th>Judul Fitur</th><th>Target Halaman</th><th>Deskripsi</th><th>Tautan</th><th>Aksi</th></tr></thead><tbody>
        ${widgets.length ? widgets.map(w => `<tr><td><strong>${e(w.title)}</strong></td><td>${badge('blue', w.target)}</td><td>${e(w.description)}</td><td>${safeUrl(w.linkUrl) ? `<a href="${e(safeUrl(w.linkUrl))}" target="_blank" rel="noopener noreferrer">${e(w.linkLabel || 'Buka ↗')}</a>` : '—'}</td><td>${button('dev-remove-widget', 'Hapus', w.id, 'btn-danger')}</td></tr>`).join('') : '<tr><td colspan="5">Belum ada fitur kustom. Klik "Tambah Fitur Baru" untuk menambahkan modul ke dashboard atau halaman depan.</td></tr>'}
        </tbody></table></div>
      </section>
      <section id="dev-db" class="panel">${panelHeading('Database Explorer (Read-Only + Export JSON)', `Inspeksi langsung ${TABLE_NAMES.length} tabel Supabase sesuai izin RLS Eksekutif.`, button('dev-export-table', `${icon('download')}Unduh JSON Tabel`, selectedTable, 'btn-secondary'))}
        <div class="toolbar"><label for="dev-table-select">Pilih Tabel<select id="dev-table-select">${TABLE_NAMES.map(t => `<option value="${t}" ${t === selectedTable ? 'selected' : ''}>${t} (${(db.tables[t] || []).length} baris)</option>`).join('')}</select></label></div>
        <div class="table-wrap"><table><thead><tr>${sampleCols.length ? sampleCols.map(c => `<th>${e(c)}</th>`).join('') : '<th>Info</th>'}</tr></thead><tbody>
        ${rows.length ? rows.slice(0, 30).map(r => `<tr>${sampleCols.map(c => `<td><small>${e(typeof r[c] === 'object' ? JSON.stringify(r[c]) : String(r[c] ?? ''))}</small></td>`).join('')}</tr>`).join('') : '<tr><td>Tabel ini masih kosong (0 baris).</td></tr>'}
        </tbody></table></div>
      </section>
    </main>`;
  $('#dev-table-select')?.addEventListener('change', event => { ui.devTable = event.target.value; renderDevConsole(); });
  $('#dev-flags-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const nextFlags = {
      video_landing: fd.has('video_landing'),
      pembayaran_xendit: fd.has('pembayaran_xendit'),
      kartu_streak: fd.has('kartu_streak'),
      galeri_publik: fd.has('galeri_publik'),
      banner_teks: String(fd.get('banner_teks') || '').trim()
    };
    try {
      saveSiteSetting('feature_flags', nextFlags);
      await flushDatabaseWrites();
      showToast('Feature flags berhasil disimpan ke Supabase!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
function openMasterName(studentId) {
  requireRole('executive'); const db = getDatabase(), student = byId(db.tables.users, studentId);
  const names = db.tables.ktaNames.filter(n => n.studentId === studentId);
  const view = openDialog('Master nama resmi KTA', `<p>${e(student?.nia)} · ${e(student?.name)}</p><p class="file-note">Nama di sini menjadi pilihan resmi pada formulir KTA dan harus sesuai dengan identitas santri.</p>` +
    formStart('master-name', db) + select('id', 'Pilih record', '<option value="">Tambah nama resmi</option>' + options(names, names[0]?.id, n => `${n.officialName}${n.active ? '' : ' (nonaktif)'}`)) +
    field('officialName', 'Nama lengkap sesuai master', names[0]?.officialName || student?.name, 'text', 'maxlength="150"') + checkbox('active', 'Nama tersedia untuk dipilih santri', names[0]?.active !== false) + formEnd());
  const form = bindForm(view, (data, form, revision) => {
    saveMasterName({...data, id: data.id || undefined, studentId, active: !!data.active}, revision); view.close(); renderDashboard(); showToast('Nama resmi tersimpan.', 'success');
  });
  form.elements.id.onchange = () => {
    const record = byId(names, form.elements.id.value); form.elements.officialName.value = record?.officialName || student.name; form.elements.active.checked = record?.active !== false;
  };
}

function toCsvContent(rows) {
  const cell = value => {
    let result = String(value ?? '');
    if (/^[\t\r\n]|^\s*[=+@-]/.test(result)) result = `'${result}`;
    return `"${result.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}
export function studentsCsv(db = getDatabase()) {
  requireRole('admin', 'executive');
  const rows = [['NIA', 'Nama_Murid', 'Email_Murid', 'No_WA_Santri', 'No_WA_Ortu', 'Domisili', 'Status_Akun', 'Program', 'Maddah_Diambil', 'Status_KTA'],
    ...filteredStudents(db).map(user => {
      const enrollments = getActiveEnrollments(user.id, db), ids = enrollments.map(item => item.id);
      return [user.nia || 'Calon Santri', user.name, user.email, user.phone, user.parentWhatsapp || '', user.domicile, label(user.status),
        enrollments.map(item => byId(db.tables.programs, item.programId)?.name).join(' , '),
        [...new Set(db.tables.enrollmentSubjects.filter(link => ids.includes(link.enrollmentId)).map(link => byId(db.tables.subjects, link.subjectId)?.name))].join(' , '),
        label(db.tables.ktaRequests.find(k => k.studentId === user.id)?.status || 'missing')];
    })];
  return toCsvContent(rows);
}
export function evaluationsCsv(db = getDatabase()) {
  const actor = requireRole('teacher', 'admin', 'executive');
  const records = db.tables.evaluations
    .filter(ev => actor.role !== 'teacher' || ev.teacherId === actor.id)
    .sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  return toCsvContent([
    ['Tanggal', 'NIA', 'Nama_Murid', 'Program', 'Maddah', 'Jenis_Ujian', 'Nilai', 'Catatan', 'Pengajar'],
    ...records.map(ev => {
      const student = byId(db.tables.users, ev.studentId);
      return [
        ev.date || (ev.createdAt || '').slice(0, 10),
        student?.nia || '',
        student?.name || '—',
        byId(db.tables.programs, ev.programId)?.name || '—',
        byId(db.tables.subjects, ev.subjectId)?.name || '—',
        ev.examType || 'Mutabaah',
        ev.score !== '' && ev.score != null ? String(ev.score).replace('.', ',') : '',
        ev.body || '',
        byId(db.tables.users, ev.teacherId)?.name || '—'
      ];
    })
  ]);
}
export function attendanceCsv(db = getDatabase()) {
  const actor = requireRole('teacher', 'admin', 'executive');
  const assignment = actor.role === 'teacher' ? byId(db.tables.assignments, ui.assignmentId) : null;
  const dateFilter = actor.role === 'teacher' ? (ui.attendanceDate || cairoDate()) : '';
  const records = db.tables.attendance.filter(item => {
    if (actor.role === 'teacher') {
      if (item.teacherId !== actor.id) return false;
      if (assignment && item.subjectId !== assignment.subjectId) return false;
      if (dateFilter && item.date !== dateFilter) return false;
    }
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date));
  return toCsvContent([
    ['Tanggal Kairo', 'NIA', 'Nama Santri', 'Program', 'Madah', 'Pengajar', 'Status'],
    ...records.map(item => {
      const student = byId(db.tables.users, item.studentId);
      const enrollment = byId(db.tables.enrollments, item.enrollmentId);
      return [item.date, student?.nia || '', student?.name || '—',
        byId(db.tables.programs, enrollment?.programId)?.name || '—',
        byId(db.tables.subjects, item.subjectId)?.name || '—',
        byId(db.tables.users, item.teacherId)?.name || '—', label(item.status)];
    })
  ]);
}
export function financeCsv(db = getDatabase()) {
  requireRole('admin', 'executive');
  return toCsvContent([
    ['Santri', 'NIA', 'Judul Tagihan', 'Skema Periode', 'Label Periode', 'Nominal', 'Mata Uang', 'Jatuh Tempo', 'Status'],
    ...filteredInvoices(db).map(inv => {
      const student = byId(db.tables.users, inv.studentId);
      return [student?.name || '—', student?.nia || 'Calon Santri', inv.title, label(inv.periodScheme),
        inv.periodLabel, inv.amount, inv.currency, inv.dueDate || '', label(inv.status)];
    })
  ]);
}
async function runBackup() {
  requireRole('executive');
  const includeMedia = false;
  const view = openDialog('Menyiapkan backup', '<p role="status">Sedang mengambil snapshot database Supabase. Berkas video tetap berada di penyimpanan awan.</p>');
  view.locked = true; $('[data-close]', view.dialog).disabled = true;
  try {
    const payload = await createBackup(includeMedia);
    download(new Blob([JSON.stringify(payload)], {type: 'application/json'}), `Markaz-LMS-Backup-${cairoDate()}.json`);
    view.locked = false; view.close();
    showToast('Snapshot database berhasil dibuat. Video tetap tersimpan di Supabase Storage.', 'success');
  } catch (error) { view.locked = false; view.close(); showToast(error.message, 'error'); }
}
function openMoreNavigation() {
  const user = currentUser(); if (!user) return;
  const links = NAV[user.role];
  const view = openDialog('Semua menu', `<nav class="side-nav">${links.map(([id, glyph, title]) => `<a href="#${id}" data-jump="${id}"><span class="nav-icon">${icon(glyph)}</span>${e(title)}</a>`).join('')}${button('logout', `${icon('logout')}Keluar`, '', 'btn-secondary')}</nav>`);
  $$('[data-jump]', view.dialog).forEach(link => link.onclick = event => {
    event.preventDefault(); const target = document.getElementById(link.dataset.jump); view.close();
    history.replaceState(null, '', `#${link.dataset.jump}`); target?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    requestAnimationFrame(updateScrollSpy);
  });
}
async function handleAction(action, id, element) {
  switch (action) {
    case 'logout': activeView?.close(); await clearSession(); location.assign('login.html'); break;
    case 'more-nav': openMoreNavigation(); break;
    case 'enroll': openEnrollment(); break;
    case 'play': await openCinema(id); break;
    case 'toggle-done': {
      const user = requireRole('student'), db = getDatabase();
      const old = db.tables.learning.find(l => l.studentId === user.id && l.materialId === id);
      const nextDone = !old?.done;
      saveLearning(id, {done: nextDone}); renderDashboard();
      if (nextDone) window.dispatchEvent(new CustomEvent('markaz:taalo-react', {detail: {text: 'MasyaAllah! Satu materi lagi selesai kamu pelajari.'}}));
      break;
    }
    case 'completion-filter': ui.completion = id; renderMaterials();
      $$('.filter-chip').forEach(chip => { const active = chip.dataset.id === id; chip.classList.toggle('active', active); chip.setAttribute('aria-pressed', String(active)); }); break;
    case 'claim-kta': if (await ask('Konfirmasi kepemilikan KTA', 'Saya sudah memiliki Kartu Tanda At-Ta’allum untuk absensi.', 'Ya, sudah punya')) { claimKta(); renderDashboard(); showToast('Status kepemilikan KTA tersimpan.', 'success'); } break;
    case 'create-kta': openKtaForm(); break;
    case 'attendance': {
      const db = getDatabase(), assignment = byId(db.tables.assignments, ui.assignmentId);
      assert(assignment, 'Pilih penugasan terlebih dahulu.');
      saveAttendance({enrollmentId: id, subjectId: assignment.subjectId, date: ui.attendanceDate || cairoDate(), status: element.dataset.status}, db.meta.revision);
      renderDashboard(); showToast('Absensi tersimpan dan streak diperbarui.', 'success'); break;
    }
    case 'add-evaluation': openEvaluation(id); break;
    case 'add-material': openMaterialForm(); break;
    case 'edit-material': openMaterialForm(id); break;
    case 'remove-material': if (await ask('Hapus materi?', 'Materi beserta catatan dan progres terkait akan dihapus.')) { await removeMaterial(id); renderDashboard(); showToast('Materi dihapus.'); } break;
    case 'add-announcement': openAnnouncementForm(); break;
    case 'edit-announcement': openAnnouncementForm(id); break;
    case 'remove-announcement': if (await ask('Hapus pengumuman?', 'Pengumuman akan dihapus dari halaman publik dan dashboard.')) { removeAnnouncement(id); renderDashboard(); } break;
    case 'approve-enrollment': openReview(id, 'active'); break;
    case 'reject-enrollment': openReview(id, 'rejected'); break;
    case 'add-program': openProgramForm(); break;
    case 'edit-program': openProgramForm(id); break;
    case 'remove-program': {
      const prog = byId(getDatabase().tables.programs, id);
      assert(prog, 'Program tidak ditemukan.');
      if (await ask('Hapus program?', `Program "${prog.name}" beserta paket, penugasan, dan jadwal kosongnya akan dihapus. Program yang sudah memiliki riwayat santri tidak dapat dihapus.`, 'Hapus Program')) {
        removeProgram(id); await flushDatabaseWrites(); renderDashboard(); showToast(`Program "${prog.name}" berhasil dihapus.`, 'success');
      }
      break;
    }
    case 'manage-packages': openPackageList(id); break;
    case 'add-package': openPackageForm('', id); break;
    case 'edit-package': openPackageForm(id); break;
    case 'remove-package': {
      if (await ask('Hapus paket?', 'Paket yang belum pernah dipakai pendaftaran santri akan dihapus.', 'Hapus Paket')) {
        const programId = removePackage(id); await flushDatabaseWrites(); renderDashboard(); openPackageList(programId); showToast('Paket berhasil dihapus.', 'success');
      }
      break;
    }
    case 'manage-subjects': openSubjects(id); break;
    case 'add-teacher': openTeacherForm(); break;
    case 'edit-teacher': openTeacherForm(id); break;
    case 'manage-assignment': openAssignments(id); break;
    case 'remove-teacher': if (await ask('Nonaktifkan akun guru?', 'Akses mengajar akan dinonaktifkan. Riwayat absensi, evaluasi, dan materi tetap tersimpan.', 'Nonaktifkan')) { const result = removeTeacher(id); await flushDatabaseWrites(); renderDashboard(); showToast('Akun guru dinonaktifkan; riwayat belajar tetap tersimpan.'); } break;
    case 'delete-teacher': {
      if (await ask('Hapus permanen akun guru?', 'Jadwal dan penugasan guru akan dihapus. Jika guru belum punya riwayat absensi/materi, akun akan dihapus permanen dari database.', 'Hapus Guru')) {
        const res = await deleteTeacherPermanent(id);
        await refreshDatabase();
        renderDashboard();
        showToast(res?.message || 'Akun guru berhasil dihapus.', 'success');
      }
      break;
    }
    case 'add-schedule': openScheduleForm(); break;
    case 'edit-schedule': openScheduleForm(id); break;
    case 'schedule-assignment': openScheduleForm('', id); break;
    case 'remove-schedule': if (await ask('Hapus jadwal?', 'Jadwal mendatang akan berubah. Riwayat absensi yang sudah tercatat tetap tersimpan.')) { removeSchedule(id); renderDashboard(); } break;
    case 'edit-student': openStudentForm(id); break;
    case 'add-student': openStaffAccountForm('student'); break;
    case 'add-staff': openStaffAccountForm('admin'); break;
    case 'toggle-staff-status': {
      const db = getDatabase(), target = byId(db.tables.users, id);
      assert(target, 'Akun tidak ditemukan.');
      const nextStatus = target.status === 'active' ? 'suspended' : 'active';
      if (await ask(nextStatus === 'suspended' ? 'Nonaktifkan akun?' : 'Aktifkan kembali akun?',
        `Status akun ${target.name} akan diubah menjadi ${label(nextStatus)} dan disinkronkan dengan Supabase Auth.`)) {
        await callStaffAccountFunction({action: 'set_status', userId: id, status: nextStatus});
        await refreshDatabase();
        renderDashboard();
        showToast(`Akun ${target.name} kini ${label(nextStatus)}.`, 'success');
      }
      break;
    }
    case 'student-prev': ui.studentPage = Math.max(1, ui.studentPage - 1); renderDashboard(); break;
    case 'student-next': ui.studentPage += 1; renderDashboard(); break;
    case 'add-invoice': openInvoiceForm(); break;
    case 'pay-invoice': openPayInvoiceForm(id); break;
    case 'pay-xendit': {
      showToast('Menyiapkan halaman pembayaran Xendit…');
      const res = await createXenditPayment(id);
      await refreshDatabase();
      renderDashboard();
      window.open(res.paymentUrl, '_blank', 'noopener,noreferrer');
      openDialog('Tautan Pembayaran Xendit Siap', `<p>Halaman checkout demo/QRIS Xendit telah dibuka di tab baru.</p><p class="file-note">Jika tab tidak terbuka otomatis, klik tombol di bawah. Setelah melakukan simulasi pembayaran, klik segarkan halaman untuk melihat status <strong>Lunas</strong>.</p><div class="dialog-actions"><a class="btn btn-orange" href="${e(res.paymentUrl)}" target="_blank" rel="noopener noreferrer">Buka Checkout Xendit ↗</a></div>`);
      break;
    }
    case 'verify-payment': if (await ask('Verifikasi pembayaran lunas?', 'Status tagihan akan diubah menjadi Lunas.')) { verifyPayment(id, 'verified'); await flushDatabaseWrites(); renderDashboard(); showToast('Pembayaran terverifikasi lunas.', 'success'); } break;
    case 'reject-payment': if (await ask('Tolak konfirmasi pembayaran?', 'Tagihan kembali menjadi Belum dibayar agar santri dapat mengirim ulang bukti yang valid.')) { verifyPayment(id, 'rejected'); await flushDatabaseWrites(); renderDashboard(); showToast('Konfirmasi pembayaran ditolak.'); } break;
    case 'manage-kta': openKtaStatus(id); break;
    case 'master-name': openMasterName(id); break;
    case 'edit-logo-frame': openLogoEditor(); break;
    case 'add-site-media': openSiteMediaForm(); break;
    case 'edit-site-media': openSiteMediaForm(id); break;
    case 'remove-site-media': if (await ask('Hapus foto / logo ini?', 'Foto akan dihapus dari tampilan website dan Supabase Storage.')) { await removeSiteMedia(id); renderDashboard(); showToast('Foto / logo dihapus.'); } break;
    case 'dev-add-widget': openCustomWidgetForm(); break;
    case 'dev-remove-widget': {
      if (await ask('Hapus fitur kustom ini?', 'Widget akan langsung hilang dari halaman target.')) {
        const next = getCustomWidgets(getDatabase()).filter(w => w.id !== id);
        saveSiteSetting('custom_widgets', {items: next});
        await flushDatabaseWrites();
        renderDevConsole(); showToast('Fitur kustom dihapus.');
      }
      break;
    }
    case 'dev-export-table': {
      const db = getDatabase();
      const tbl = id || ui.devTable || 'users';
      download(new Blob([JSON.stringify(db.tables[tbl] || [], null, 2)], {type: 'application/json'}), `Markaz-Table-${tbl}-${cairoDate()}.json`);
      showToast(`JSON tabel ${tbl} berhasil diunduh.`, 'success');
      break;
    }
    case 'dev-ping-all': {
      const host = $('#dev-ping-results');
      if (host) host.innerHTML = '<p class="file-note">Sedang menguji koneksi ke Edge Functions…</p>';
      const slugs = ['buat-akun-markaz', 'hyper-service', 'buat-pembayaran-xendit', 'webhook-pembayaran-kris', 'sinkron-absensi-sheets'];
      const results = await Promise.all(slugs.map(pingEdgeFunction));
      if (host) host.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Edge Function</th><th>Status</th><th>HTTP</th><th>Latensi</th></tr></thead><tbody>${results.map(r => `<tr><td><code>${e(r.slug)}</code></td><td>${badge(r.ok ? 'active' : 'suspended', r.ok ? 'Online' : 'Offline / 404')}</td><td>${e(String(r.status))}</td><td>${r.ms} ms</td></tr>`).join('')}</tbody></table></div>`;
      break;
    }
    case 'export-csv': download(new Blob([studentsCsv()], {type: 'text/csv;charset=utf-8'}), `Markaz-Santri-${cairoDate()}.csv`); showToast('CSV santri berhasil dibuat.', 'success'); break;
    case 'export-attendance-csv': download(new Blob([attendanceCsv()], {type: 'text/csv;charset=utf-8'}), `Markaz-Absensi-${cairoDate()}.csv`); showToast('CSV absensi berhasil dibuat.', 'success'); break;
    case 'export-evaluations-csv': download(new Blob([evaluationsCsv()], {type: 'text/csv;charset=utf-8'}), `Markaz-Log-Nilai-${cairoDate()}.csv`); showToast('CSV nilai ujian & evaluasi berhasil dibuat.', 'success'); break;
    case 'export-finance-csv': download(new Blob([financeCsv()], {type: 'text/csv;charset=utf-8'}), `Markaz-Keuangan-${cairoDate()}.csv`); showToast('CSV keuangan berhasil dibuat.', 'success'); break;
    case 'backup': await runBackup(); break;
  }
  await flushDatabaseWrites();
}
function authLayout(type) {
  const register = type === 'register';
  return `<main class="auth-layout"><aside class="auth-side">${brand('Portal pembelajaran')}<div class="auth-side-copy"><span class="eyebrow">${register ? 'Langkah pertama' : 'Selamat datang kembali'}</span><h1>${register ? 'Mulai dari niat, tumbuh bersama ilmu.' : 'Ilmu dan adab menemani setiap langkah.'}</h1><p>${register ? 'Buat akun calon santri untuk melihat program yang dibuka dan mengajukan pendaftaran. NIA diterbitkan setelah pengajuan program disetujui admin.' : 'Satu portal untuk santri, asatidzah, pengelola dan eksekutif Markaz.'}</p></div><div class="auth-foot">Ilmu · Adab · Istiqomah</div></aside><section class="auth-main"><div class="auth-box"><span class="page-kicker">${register ? 'Pendaftaran calon santri' : 'Akses portal'}</span><h2>${register ? 'Buat akun santri' : 'Masuk ke portal'}</h2><p>${register ? 'Isi data dasar untuk membuat akun. Anda dapat langsung masuk untuk melihat dan memilih program belajar.' : 'Masuk menggunakan email dan kata sandi akun Markaz.'}</p>
    <div class="form-error" id="auth-message" role="alert"></div>${register ? `<form id="register-form">${field('name', 'Nama lengkap', '', 'text', 'required maxlength="150" autocomplete="name"')}${field('email', 'Email aktif', '', 'email', 'required autocomplete="email"')}${field('phone', 'Nomor WhatsApp Santri (dengan kode negara)', '', 'tel', 'required autocomplete="tel" placeholder="201xxxxxxxxx"')}${field('parentWhatsapp', 'Nomor WhatsApp Orang Tua / Wali (opsional)', '', 'tel', 'maxlength="24" placeholder="628xxxxxxxxxx"')}${field('domicile', 'Wilayah domisili di Mesir', '', 'text', 'required list="domicile-options" maxlength="120"')}<datalist id="domicile-options">${DOMICILES.map(name => `<option value="${e(name)}"></option>`).join('')}</datalist>${field('password', 'Kata sandi', '', 'password', 'required minlength="6" maxlength="128" autocomplete="new-password"')}${field('confirmPassword', 'Ulangi kata sandi', '', 'password', 'required minlength="6" maxlength="128" autocomplete="new-password"')}<p class="file-note">Akun baru otomatis berstatus calon santri tanpa NIA. NIA resmi diterbitkan setelah pengajuan program disetujui admin.</p><button class="btn full" type="submit">Buat Akun Santri</button></form><div class="auth-switch">Sudah punya akun? <a href="login.html">Masuk</a></div>` : `<form id="login-form"><div class="form-group"><label for="login-identifier">Alamat email</label><input id="login-identifier" name="identifier" type="email" required autocomplete="username" placeholder="nama@email.com"></div><div class="form-group"><label for="login-password">Kata sandi</label><input id="login-password" name="password" type="password" required autocomplete="current-password"></div><button class="btn full" type="submit">Masuk ${icon('arrow')}</button></form><div class="auth-switch">Belum punya akun santri? <a href="register.html">Daftar sekarang</a></div>`}
    </div></section></main>`;
}
function initAuth() {
  root.innerHTML = authLayout(page);
  const pending = getPendingProfile();
  if (pending && pending.status !== 'active') {
    const message = $('#auth-message');
    message.textContent = pending.status === 'pending'
      ? 'Akun masih menunggu aktivasi. Silakan hubungi admin Markaz.'
      : 'Akun Anda sedang dinonaktifkan. Hubungi admin Markaz.';
    message.classList.add('show');
    clearSession().catch(error => console.warn('Sesi tertunda tidak dapat ditutup:',error));
  }
  const active = currentUser();
  if (active && page === 'login') { location.replace(ROLES[active.role].page); return; }

  const form = $('#login-form') || $('#register-form');
  form.onsubmit = async event => {
    event.preventDefault(); const message = $('#auth-message'), submit = $('[type=submit]', form);
    message.textContent = ''; message.classList.remove('show'); submit.disabled = true;
    try {
      const data = readForm(form);
      if (page === 'register') {
        assert(data.password === data.confirmPassword, 'Kata sandi dan konfirmasi tidak sama.');
        const registered = await registerStudent(data);
        message.textContent = registered.needsConfirmation
          ? `Akun calon santri untuk ${registered.email} berhasil dibuat. Periksa kotak masuk email untuk konfirmasi sebelum masuk.`
          : `Akun calon santri untuk ${registered.email} berhasil dibuat. Silakan masuk untuk memilih program belajar.`;
        message.classList.add('show'); form.reset();
      } else {
        const user = await login(data.identifier, data.password);
        location.assign(ROLES[user.role].page);
      }
    } catch (error) { message.textContent = error.message; message.classList.add('show'); message.tabIndex = -1; message.focus(); }
    finally { submit.disabled = false; }
  };
}
function initLanding() {
  const db = getDatabase();
  const flags = getFeatureFlags(db);
  const media = (db.tables.siteMedia || []).filter(m => m.published && safeUrl(m.imageUrl)).sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
  const logoItem = media.find(m => m.category === 'logo');
  const logoMarkup = logoItem ? `<img src="${e(safeUrl(logoItem.imageUrl))}" alt="${e(MARKAZ_INFO.name)}">` : BRAND_LOGO_SVG;

  if (!root.innerHTML.trim()) root.innerHTML = `<header class="topbar"><div class="container nav-wrap">${brand('Hayy Sabik · Kairo', db)}<nav class="nav-links" aria-label="Navigasi utama"><a href="#program">Program</a><a href="#pengumuman">Kabar Markaz</a></nav><div class="nav-actions"><a class="btn btn-secondary" href="login.html">Masuk</a><a class="btn" href="register.html">Daftar Santri</a></div></div></header><main><section class="container hero"><div><span class="eyebrow">Berdiri sejak ${MARKAZ_INFO.founded}</span><h1>Membimbing generasi dengan <em>ilmu dan adab.</em></h1><p class="hero-copy">Bimbingan belajar Ma’had Al-Azhar dan Bahasa Arab di Hayy Sabik, Kairo. Pilih program dan madah sesuai perjalanan ilmumu.</p><div class="hero-actions"><a class="btn btn-orange" href="register.html">Mulai Perjalanan Ilmu ${icon('arrow')}</a><a class="btn btn-secondary" href="#program">Lihat Program</a></div></div><div class="hero-art"><div class="art-glow"></div><div class="learning-card"><span class="book-icon">${icon('book')}</span><h3>Mau · Sadar · Tekad</h3><p>Ilmu yang baik tumbuh bersama niat dan istiqomah.</p><span class="badge blue">${e(MARKAZ_INFO.motto)}</span></div></div></section><section id="program" class="container section"><div class="section-head"><div><span class="eyebrow">Perjalanan belajar</span><h2>Program Markaz</h2></div></div><div id="public-programs" class="feature-grid"></div></section><section id="pengumuman" class="container section"><div class="section-head"><h2>Kabar Markaz</h2></div><div class="announcement-grid" id="public-announcements"></div></section><section class="container cta-strip"><div><h2>Siap bertumbuh bersama?</h2><p>${e(MARKAZ_INFO.location)}</p></div><a class="btn" href="https://wa.me/${MARKAZ_INFO.whatsappClean}" target="_blank" rel="noopener noreferrer">Konsultasi Program</a></section></main><footer class="footer"><div class="container footer-inner"><span>© <span id="year"></span> ${e(MARKAZ_INFO.name)}</span><span>Ilmu · Adab · Istiqomah</span></div></footer>`;
  $$('.brand-mark').forEach(node => { node.innerHTML = logoMarkup; });
  $$('.nav-icon:empty,.stat-symbol:empty,.feature-icon:empty,.book-icon:empty,.notice-mark:empty').forEach(node => { node.innerHTML = icon(node.dataset.icon || 'book'); });
  if ($('#year')) $('#year').textContent = String(new Date(`${cairoDate()}T12:00:00Z`).getUTCFullYear());

  const videoSection = $('.landing-video');
  if (videoSection && flags.video_landing === false) videoSection.hidden = true;

  if (flags.banner_teks && $('main') && !$('#global-site-banner')) {
    const wrap = document.createElement('div');
    wrap.id = 'global-site-banner';
    wrap.className = 'container';
    wrap.style.marginTop = '14px';
    wrap.innerHTML = globalBannerHtml(db);
    $('main').prepend(wrap);
  }

  if (flags.galeri_publik !== false) {
    const fasilitas = media.filter(m => m.category === 'fasilitas');
    if (fasilitas.length && $('.discover-gallery')) {
      $('.discover-gallery').innerHTML = fasilitas.map(item => `<article class="discover-photo-card"><img class="discover-photo" src="${e(safeUrl(item.imageUrl))}" alt="${e(item.title)}" data-lightbox data-caption="${e(item.title + (item.description ? ' — ' + item.description : ''))}" loading="lazy" style="width:100%;height:190px;object-fit:cover;border-radius:12px;cursor:zoom-in"><strong>${e(item.title)}</strong><small>${e(item.description || item.subtitle || '')}</small></article>`).join('');
    }
    const pengajar = media.filter(m => m.category === 'pengajar');
    if (pengajar.length && $('.people-grid')) {
      $('.people-grid').innerHTML = pengajar.map(item => `<article class="person-card"><img src="${e(safeUrl(item.imageUrl))}" alt="${e(item.title)}" data-lightbox data-caption="${e(item.title)}" loading="lazy" style="width:100%;height:230px;object-fit:cover;border-radius:14px 14px 0 0;cursor:zoom-in"><div class="person-card-copy"><span class="person-label">${e(item.subtitle || 'PENGAJAR MARKAZ')}</span><h3>${e(item.title)}</h3><p>${e(item.description || 'Pengajar aktif Markaz At-Ta’allum.')}</p></div></article>`).join('');
    }
    const kegiatan = media.filter(m => m.category === 'kegiatan');
    if (kegiatan.length && $('.achievement-grid')) {
      $('.achievement-grid').innerHTML = kegiatan.map(item => `<article class="achievement-card"><img src="${e(safeUrl(item.imageUrl))}" alt="${e(item.title)}" data-lightbox data-caption="${e(item.title + (item.description ? ' — ' + item.description : ''))}" loading="lazy" style="width:100%;height:210px;object-fit:cover;border-radius:14px 14px 0 0;cursor:zoom-in"><div class="achievement-copy"><span class="person-label">${e(item.subtitle || 'MARKAZ MOMENTS')}</span><h3>${e(item.title)}</h3><p>${e(item.description || '')}</p></div></article>`).join('');
    }
  }

  const landingWidgets = customWidgetsSection('landing', db);
  if (landingWidgets && $('#program') && !$('#fitur-kustom')) {
    const holder = document.createElement('div');
    holder.className = 'container section';
    holder.innerHTML = landingWidgets;
    $('#program').before(holder);
  }

  if ($('#public-programs')) $('#public-programs').innerHTML = db.tables.programs.map(program => `<article class="feature-card"><span class="feature-icon">${icon('book')}</span>${badge(program.isOpen ? 'active' : 'suspended', program.isOpen ? 'Pendaftaran dibuka' : 'Pendaftaran ditutup')}<h3>${e(program.name)}</h3><p>${e(program.description)}</p><a class="btn btn-secondary btn-sm" href="${program.isOpen ? 'register.html' : `https://wa.me/${MARKAZ_INFO.whatsappClean}`}">${program.isOpen ? 'Buat akun dan pilih program' : 'Tanya jadwal pembukaan'}</a></article>`).join('');
  if ($('#public-announcements')) {
    const items = db.tables.announcements.filter(a => a.published).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
    $('#public-announcements').innerHTML = items.length ? items.map(item => `<article class="announcement-card"><div class="announcement-meta">${e(item.category)} · ${e(formatDate(item.createdAt))}</div><h3>${e(item.title)}</h3><p>${e(item.body)}</p></article>`).join('') : empty('Belum ada kabar terbaru');
  }
}
export async function bootstrap() {
  page = document.body.dataset.page || 'landing';
  root = $('#app');
  if (!root) { root = document.createElement('div'); root.id = 'app'; document.body.replaceChildren(root); }
  try {
    if (page === 'login' || page === 'register') {
      await initializeAuthPage();
      initAuth();
    } else {
      await initializeDatabase();
      if (page === 'dev') {
        renderDevConsole();
      } else if (NAV[page]) {
        const user = currentUser();
        if (!user || user.role !== page) { location.replace(user ? ROLES[user.role].page : 'login.html'); return; }
        renderDashboard();
      } else initLanding();
    }
  } catch (error) {
    root.innerHTML = `<main class="container section"><article class="panel">${empty('Portal belum dapat dimuat', error.message)}<p class="file-note">Periksa koneksi Supabase dan konfigurasi database Markaz.</p></article></main>`;
    return;
  }
  try { initMotionEnhancements(root); } catch (error) { console.warn('Motion enhancement skipped:', error); }
  document.addEventListener('click', event => {
    const target = event.target.closest('[data-action]'); if (!target || target.disabled) return;
    event.preventDefault(); Promise.resolve().then(() => handleAction(target.dataset.action, target.dataset.id || '', target)).catch(error => showToast(error.message, 'error'));
  });
  document.addEventListener('change', async event => {
    const target = event.target;
    try {
      if (target.matches('[data-program-toggle]')) {
        const program = byId(getDatabase().tables.programs, target.dataset.programToggle);
        saveProgram({...program, isOpen: target.checked}); await flushDatabaseWrites(); renderDashboard(); showToast('Status pendaftaran program diperbarui.', 'success');
      } else if (target.matches('[data-subject-toggle]')) {
        const link = byId(getDatabase().tables.programSubjects, target.dataset.subjectToggle);
        saveProgramSubject({...link, active: target.checked}); await flushDatabaseWrites(); renderDashboard(); openSubjects(link.programId);
      } else if (target.matches('[data-assignment-toggle]')) {
        const assignment = byId(getDatabase().tables.assignments, target.dataset.assignmentToggle);
        saveAssignment({...assignment, active: target.checked}); await flushDatabaseWrites(); renderDashboard(); openAssignments(assignment.teacherId);
      }
    } catch (error) { if ('checked' in target) target.checked = !target.checked; showToast(error.message, 'error'); }
  });
  let scrollQueued = false;
  window.addEventListener('scroll', () => { if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(() => { scrollQueued = false; updateScrollSpy(); }); } }, {passive: true});
  window.addEventListener('resize', updateScrollSpy);
  window.addEventListener('hashchange', updateScrollSpy);
  window.addEventListener('pagehide', () => { if (activeView) { activeView.locked = false; activeView.close(); } });
  window.addEventListener('markaz:data-changed', () => {
    if (activeView) return;
    if (NAV[page]) {
      const user = currentUser();
      if (!user || user.role !== page) { location.replace(user ? ROLES[user.role].page : 'login.html'); return; }
      renderDashboard();
    } else if (page === 'landing') initLanding();
  });
  window.addEventListener('storage', event => {
    if (event.key !== STORAGE_KEYS.session || activeView) return;
    refreshDatabase().catch(error => showToast(error.message,'error'));
  });
  setInterval(() => {
    if (!NAV[page] || activeView) return;
    refreshDatabase().catch(error => console.warn('Penyegaran data Supabase gagal:',error));
  }, 60000);
}
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap, {once: true});
  else bootstrap();
}
