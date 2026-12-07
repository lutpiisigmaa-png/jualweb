// MARKAZ AT-TA'ALLUM — Real-Time 3D Floating Taalo Head (Three.js + Autonomous Chatter)
// - Kepala 3D Taalo melayang bersih tanpa tangan, dengan antena bulan sabit (hilal) & ear-pod
// - Visor kaca gelap menghadap kamera (+Z) dengan mata neon biru-sian berkedip & ikut kursor
// - Mulut animasi berbicara otomatis + gelembung chat acak sesuai role (Santri/Guru/Admin/Eksekutif)

const THREE_CDN = 'https://esm.sh/three@0.170.0';
let threePromise = null;
let activeCleanup = null;

function loadThree() {
  if (!threePromise) {
    threePromise = import(THREE_CDN).catch(() => null);
  }
  return threePromise;
}

export function taaloSvgMarkup(mood = 'curious') {
  return `<div class="taalo-3d-wrap" data-taalo-3d-host>
    <svg class="taalo-live-svg is-${mood}" viewBox="0 0 320 200" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Maskot 3D Taalo Markaz At-Ta'allum">
      <defs>
        <radialGradient id="taaloHeadGrad" cx="42%" cy="24%" r="72%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="58%" stop-color="#eef5fc"/>
          <stop offset="100%" stop-color="#c9ddf0"/>
        </radialGradient>
        <linearGradient id="taaloVisorGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0b1526"/>
          <stop offset="100%" stop-color="#132642"/>
        </linearGradient>
      </defs>
      <g class="taalo-head-group">
        <path d="M162 12C151 13 146 23 151 32C155 39 166 41 173 36C165 36 159 31 159 24C159 18 161 14 162 12Z" fill="#eef5fc"/>
        <rect x="78" y="46" width="164" height="134" rx="64" fill="url(#taaloHeadGrad)"/>
        <rect x="96" y="76" width="128" height="84" rx="36" fill="url(#taaloVisorGrad)"/>
        <g class="taalo-face-track" data-taalo-face>
          <g class="taalo-eyes-normal">
            <g class="taalo-eye-lid"><rect x="120" y="100" width="26" height="30" rx="13" fill="#5ce1ff"/></g>
            <g class="taalo-eye-lid"><rect x="174" y="100" width="26" height="30" rx="13" fill="#5ce1ff"/></g>
          </g>
          <g class="taalo-eyes-happy">
            <path d="M119 118C124 105 142 105 147 118" stroke="#5ce1ff" stroke-width="6.5" stroke-linecap="round"/>
            <path d="M173 118C178 105 196 105 201 118" stroke="#5ce1ff" stroke-width="6.5" stroke-linecap="round"/>
          </g>
          <path class="taalo-mouth-smile" d="M148 138C153 146 167 146 172 138" stroke="#5ce1ff" stroke-width="4.5" stroke-linecap="round"/>
        </g>
      </g>
    </svg>
  </div>`;
}

const TAALO_CHATTER = {
  student: [
    'Halo! Sudah siap belajar dan murajaah hari ini?',
    'Bismillah, satu langkah kecil hari ini sangat berarti.',
    'Jangan lupa cek jadwal halaqah supaya tidak terlewat ya.',
    'Jaga kehadiran di hari berjadwal agar streak tetap menyala.',
    'Kalau ada materi baru, yuk buka dan catat poin pentingnya.',
    'Istiqomah sedikit demi sedikit jauh lebih baik daripada berhenti.'
  ],
  teacher: [
    'Halo Ustadz dan Ustadzah! Semangat membimbing santri hari ini.',
    'Jangan lupa isi absensi kelas pada hari berjadwal ya.',
    'Nilai ujian dan mutabaah langsung tampil di akun santri.',
    'Ada rekaman kelas baru? Bisa langsung diunggah di menu Materi.'
  ],
  admin: [
    'Halo Admin! Semangat melayani keluarga Markaz hari ini.',
    'Cek antrean verifikasi pendaftaran program dan pembayaran ya.',
    'Setiap persetujuan program otomatis menerbitkan NIA santri.',
    'Data santri, KTA, dan galeri tersimpan rapi di Supabase.'
  ],
  executive: [
    'Halo Eksekutif! Semua laporan dan metrik Markaz siap dipantau.',
    'Program, penugasan guru, dan keuangan terhubung dalam satu sistem.',
    'Semangat memimpin perjalanan ilmu Markaz At-Taallum hari ini.',
    'Gunakan ekspor CSV kapan saja untuk rekap operasional cepat.'
  ]
};

// Menggambar layar wajah neon Taalo (mata berkedip, ikut kursor, bahagia ^ ^, dan mulut berbicara!)
function drawTaaloFace(ctx, w, h, { happy, blink, talkAmp, lookX, lookY }) {
  ctx.clearRect(0, 0, w, h);

  // Latar kaca visor gelap berbentuk oval/pil memanjang (sudut bulat, luar transparan)
  const padX = 14;
  const padY = 20;
  const pillW = w - padX * 2;
  const pillH = h - padY * 2;
  const pillR = pillH / 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(padX, padY, pillW, pillH, pillR);
  ctx.clip();

  const bg = ctx.createLinearGradient(0, padY, 0, padY + pillH);
  bg.addColorStop(0, '#050d1a');
  bg.addColorStop(0.55, '#0b1930');
  bg.addColorStop(1, '#112645');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Kilau kaca lembut di bagian atas visor
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.28, padY + 26);
  ctx.quadraticCurveTo(w * 0.5, padY + 12, w * 0.72, padY + 26);
  ctx.stroke();

  const ox = lookX * 24;
  const oy = lookY * 14;
  const leftX = w * 0.34 + ox;
  const rightX = w * 0.66 + ox;
  const eyeY = h * 0.43 + oy;

  ctx.save();
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#5ce1ff';
  ctx.strokeStyle = '#5ce1ff';
  ctx.lineCap = 'round';

  if (happy) {
    // Mata lengkung bahagia ^ ^ full biru neon
    ctx.lineWidth = 18;
    [leftX, rightX].forEach(cx => {
      ctx.beginPath();
      ctx.arc(cx, eyeY + 18, 34, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    });
  } else {
    // Mata full biru-sian menyala tanpa titik hitam, berkedip pas di tengah
    const eyeH = Math.max(8, 78 * (1 - blink));
    const eyeW = 60;
    [leftX, rightX].forEach(cx => {
      ctx.beginPath();
      ctx.roundRect(cx - eyeW / 2, eyeY - eyeH / 2, eyeW, eyeH, Math.min(30, eyeH / 2));
      ctx.fill();
    });
  }

  // Mulut: bergerak terbuka-tertutup saat ngoceh (talkAmp > 0), atau senyum ceria
  const mx = w * 0.5 + ox;
  const my = h * 0.71 + oy;
  if (talkAmp > 0.08) {
    const openH = 12 + talkAmp * 32;
    const openW = 28 + talkAmp * 16;
    ctx.beginPath();
    ctx.roundRect(mx - openW, my - openH / 2, openW * 2, openH, openH / 2);
    ctx.fill();
  } else if (happy) {
    ctx.beginPath();
    ctx.moveTo(mx - 36, my - 6);
    ctx.lineTo(mx + 36, my - 6);
    ctx.quadraticCurveTo(mx + 30, my + 26, mx, my + 26);
    ctx.quadraticCurveTo(mx - 30, my + 26, mx - 36, my - 6);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(mx - 30, my - 2);
    ctx.quadraticCurveTo(mx, my + 20, mx + 30, my - 2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  // Bingkai tepi oval visor agar menyatu rapi dengan kepala putih
  ctx.strokeStyle = '#183254';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(padX, padY, pillW, pillH, pillR);
  ctx.stroke();
}

async function mountThreeTaalo(host, state) {
  const THREE = await loadThree();
  if (!THREE || !host.isConnected) return null;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }

  const width = host.clientWidth || 300;
  const height = host.clientHeight || 200;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.className = 'taalo-3d-canvas';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 50);
  camera.position.set(0, 0.18, 5.85);

  // Pencahayaan studio 3 titik (putih + biru langit + aksen oranye)
  scene.add(new THREE.AmbientLight(0xe0f2fe, 1.4));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
  keyLight.position.set(3.0, 4.5, 5.5);
  scene.add(keyLight);

  const rimBlue = new THREE.PointLight(0x38bdf8, 4.5, 14);
  rimBlue.position.set(-3.4, 2.2, 2.0);
  scene.add(rimBlue);

  const rimOrange = new THREE.PointLight(0xf59e0b, 2.2, 12);
  rimOrange.position.set(3.2, -1.6, 2.2);
  scene.add(rimOrange);

  const whiteShellMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7fbff,
    roughness: 0.15,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08
  });
  const silverMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    roughness: 0.22,
    metalness: 0.45,
    clearcoat: 0.9
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x162b46,
    roughness: 0.35,
    metalness: 0.25
  });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0x5ce1ff,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.9,
    roughness: 0.2
  });

  // Kepala Taalo melayang utuh (tanpa tangan, ruang lega di atas agar hilal tidak terpotong)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, -0.18, 0);
  scene.add(headGroup);

  // 1. Kepala Robot 3D Glossy
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(1.12, 48, 36), whiteShellMat);
  headMesh.scale.set(1.18, 0.95, 0.92);
  headGroup.add(headMesh);

  // 2. Indikator biru neon di dahi
  const foreheadGlow = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.2, 8, 16), cyanGlowMat);
  foreheadGlow.rotation.z = Math.PI / 2;
  foreheadGlow.position.set(0, 0.78, 0.74);
  headGroup.add(foreheadGlow);

  // 3. Antena Bulan Sabit (Hilal) 3D di atas kepala
  const hilalGroup = new THREE.Group();
  hilalGroup.position.set(0, 1.04, 0.02);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.2, 16), silverMat);
  stem.position.y = 0.06;
  hilalGroup.add(stem);

  const crescentShape = new THREE.Shape();
  crescentShape.absarc(0, 0, 0.26, Math.PI * 0.25, Math.PI * 1.75, false);
  crescentShape.absarc(0.10, 0.02, 0.20, Math.PI * 1.65, Math.PI * 0.35, true);
  const crescentGeo = new THREE.ExtrudeGeometry(crescentShape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.025,
    bevelThickness: 0.025
  });
  crescentGeo.center();
  const hilalMesh = new THREE.Mesh(crescentGeo, silverMat);
  hilalMesh.position.set(0, 0.34, 0);
  hilalMesh.rotation.z = -0.35;
  hilalGroup.add(hilalMesh);
  headGroup.add(hilalGroup);

  // 4. Ear-Pods Kiri & Kanan
  [-1, 1].forEach(side => {
    const ear = new THREE.Group();
    ear.position.set(side * 1.30, -0.02, 0);
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.32, 12, 24), whiteShellMat);
    pod.scale.set(0.75, 1, 0.95);
    ear.add(pod);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.045, 12, 24), darkTrimMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = -side * 0.08;
    ear.add(ring);
    headGroup.add(ear);
  });

  // 5. Layar Visor Melengkung MENGHADAP DEPAN (+Z, phi = PI/2) + CanvasTexture Wajah
  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = 512;
  faceCanvas.height = 320;
  const faceCtx = faceCanvas.getContext('2d');
  const faceTexture = new THREE.CanvasTexture(faceCanvas);
  faceTexture.colorSpace = THREE.SRGBColorSpace;

  // Di Three.js SphereGeometry, z = r * sin(phi) * sin(theta), sehingga phi = PI/2 adalah persis +Z (menghadap kamera!)
  const visorGeo = new THREE.SphereGeometry(1.135, 48, 32, Math.PI * 0.5 - 0.80, 1.60, 1.00, 1.12);
  const visorMat = new THREE.MeshPhysicalMaterial({
    map: faceTexture,
    emissive: 0xffffff,
    emissiveMap: faceTexture,
    emissiveIntensity: 0.92,
    transparent: true,
    alphaTest: 0.04,
    roughness: 0.08,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04
  });
  const visorMesh = new THREE.Mesh(visorGeo, visorMat);
  visorMesh.scale.set(1.18, 0.95, 0.95);
  visorMesh.position.set(0, -0.05, 0.03);
  headGroup.add(visorMesh);

  host.replaceChildren(renderer.domElement);

  let rafId = 0;
  let visible = true;
  let currentRotX = 0, currentRotY = 0;
  let nextBlinkAt = performance.now() + 2400;
  let blinkStart = 0;

  const observer = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting !== false; }, { threshold: 0.05 })
    : null;
  observer?.observe(host);

  const onResize = () => {
    if (!host.isConnected) return;
    const nw = host.clientWidth || 300;
    const nh = host.clientHeight || 200;
    camera.aspect = nw / nh;
    camera.updateProjectionMatrix();
    renderer.setSize(nw, nh, false);
  };
  window.addEventListener('resize', onResize);

  const animate = nowMs => {
    rafId = requestAnimationFrame(animate);
    if (!visible) return;

    const t = nowMs * 0.001;

    // Kedipan mata natural
    let blink = 0;
    if (nowMs >= nextBlinkAt) {
      blinkStart = nowMs;
      nextBlinkAt = nowMs + 2600 + Math.random() * 2400;
    }
    if (blinkStart > 0) {
      const elapsed = nowMs - blinkStart;
      if (elapsed < 170) blink = Math.sin((elapsed / 170) * Math.PI);
      else blinkStart = 0;
    }

    // Animasi mulut ngoceh-ngoceh saat sedang bicara
    let talkAmp = 0;
    let talkTilt = 0;
    if (nowMs < state.talkingUntil) {
      talkAmp = (Math.sin(t * 22) * 0.5 + 0.5) * (0.65 + 0.35 * Math.sin(t * 9.5));
      talkTilt = Math.sin(t * 7.5) * 0.045;
    }

    // Lompatan senang saat diklik / kuis benar
    let jumpY = 0;
    let spinZ = 0;
    if (state.jumpStarted > 0) {
      const je = (nowMs - state.jumpStarted) / 560;
      if (je < 1) {
        jumpY = Math.sin(je * Math.PI) * 0.24;
        spinZ = Math.sin(je * Math.PI * 2) * 0.1;
      } else {
        state.jumpStarted = 0;
      }
    }

    // Rotasi 3D halus mengikuti kursor + melayang ringan
    currentRotY += (state.targetX * 0.36 - currentRotY) * 0.1;
    currentRotX += (state.targetY * 0.22 - currentRotX) * 0.1;

    headGroup.rotation.y = currentRotY;
    headGroup.rotation.x = currentRotX;
    headGroup.rotation.z = spinZ + talkTilt;
    headGroup.position.y = -0.18 + Math.sin(t * 2.3) * 0.08 + jumpY;
    hilalGroup.rotation.z = Math.sin(t * 2.7) * 0.14;

    drawTaaloFace(faceCtx, faceCanvas.width, faceCanvas.height, {
      happy: state.happy,
      blink,
      talkAmp,
      lookX: state.targetX,
      lookY: state.targetY
    });
    faceTexture.needsUpdate = true;

    renderer.render(scene, camera);
  };
  rafId = requestAnimationFrame(animate);

  return () => {
    cancelAnimationFrame(rafId);
    observer?.disconnect();
    window.removeEventListener('resize', onResize);
    faceTexture.dispose();
    renderer.dispose();
  };
}

export function initTaaloInteractions(root = document) {
  if (activeCleanup) { activeCleanup(); activeCleanup = null; }

  const stage = root.querySelector('[data-taalo-stage]');
  const host = root.querySelector('[data-taalo-3d-host]');
  const trigger = root.querySelector('[data-taalo-trigger]');
  const bubble = root.querySelector('[data-taalo-bubble]');
  if (!stage || !host) return;

  const role = stage.dataset.taaloRole || 'student';
  const baseMood = stage.dataset.taaloMood || 'curious';
  const messages = TAALO_CHATTER[role] || TAALO_CHATTER.student;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const state = {
    happy: baseMood === 'happy',
    targetX: 0,
    targetY: 0,
    jumpStarted: 0,
    talkingUntil: performance.now() + 1800
  };

  let msgIndex = 0;
  let happyTimer = null;
  let chatterTimer = null;
  let threeDispose = null;

  function speak(text, { jump = false, makeHappy = false } = {}) {
    state.talkingUntil = performance.now() + 2200;
    if (makeHappy) state.happy = true;
    if (jump) state.jumpStarted = performance.now();

    if (bubble && text) {
      bubble.textContent = text;
      bubble.classList.add('is-active');
    }

    clearTimeout(happyTimer);
    happyTimer = setTimeout(() => {
      state.happy = baseMood === 'happy';
      bubble?.classList.remove('is-active');
    }, 2800);
  }

  // Taalo ngoceh sendiri secara acak tiap 8–12 detik dengan mulut bergerak!
  function scheduleChatter() {
    clearTimeout(chatterTimer);
    chatterTimer = setTimeout(() => {
      if (!document.hidden && host.isConnected) {
        const nextIdx = (msgIndex + 1 + Math.floor(Math.random() * (messages.length - 1))) % messages.length;
        msgIndex = nextIdx;
        speak(messages[msgIndex], { jump: false, makeHappy: false });
      }
      scheduleChatter();
    }, 8000 + Math.random() * 4000);
  }
  scheduleChatter();

  const onMove = event => {
    if (reduced || event.pointerType === 'touch') return;
    const rect = host.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    state.targetX = Math.max(-1, Math.min(1, (event.clientX - cx) / 280));
    state.targetY = Math.max(-1, Math.min(1, (event.clientY - cy) / 240));
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  const onGlobalReact = event => {
    const detail = event.detail || {};
    speak(detail.text || 'Bagus sekali! Teruskan semangat belajarmu.', { jump: true, makeHappy: true });
  };
  window.addEventListener('markaz:taalo-react', onGlobalReact);

  trigger?.addEventListener('click', () => {
    msgIndex = (msgIndex + 1) % messages.length;
    speak(messages[msgIndex], { jump: true, makeHappy: true });
  });

  stage.querySelectorAll('.dribbble-cta, .dribbble-day-dot').forEach(el => {
    el.addEventListener('pointerenter', () => { if (!reduced) state.happy = true; });
    el.addEventListener('pointerleave', () => { if (baseMood !== 'happy' && !state.jumpStarted) state.happy = false; });
    el.addEventListener('click', () => speak('', { jump: true, makeHappy: true }));
  });

  if (!reduced) {
    mountThreeTaalo(host, state).then(disposeFn => {
      if (disposeFn) threeDispose = disposeFn;
    });
  }

  activeCleanup = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('markaz:taalo-react', onGlobalReact);
    clearTimeout(happyTimer);
    clearTimeout(chatterTimer);
    threeDispose?.();
  };
  window.addEventListener('pagehide', () => { activeCleanup?.(); activeCleanup = null; }, { once: true });
}
