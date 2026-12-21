/**
 * VOIP/LAN — browser client
 * - WebSocket signaling to /ws
 * - WebRTC full-mesh audio
 * - Room roster, mute, speaking indicator
 */
(() => {
  'use strict';

  // ------------------------------------------------------------
  // DOM
  // ------------------------------------------------------------
  const $ = (id) => document.getElementById(id);

  const statusPill = $('statusPill');
  const statusLabel = $('statusLabel');
  const roomBadge = $('roomBadge');
  const modeBadge = $('modeBadge');
  const peerCount = $('peerCount');
  const peerMax = $('peerMax');
  const shareLinkText = $('shareLinkText');
  const shareLinkInput = $('shareLinkInput');
  const shareNote = $('shareNote');
  const copyLinkBtn = $('copyLinkBtn');
  const shareBtn = $('shareBtn');
  const qrCanvas = $('qrCanvas');
  const qrUrlText = $('qrUrlText');
  const downloadQrBtn = $('downloadQrBtn');

  const joinForm = $('joinForm');
  const nameInput = $('nameInput');
  const roomInput = $('roomInput');
  const randomRoomBtn = $('randomRoomBtn');
  const listenOnlyCheck = $('listenOnlyCheck');
  const listenOnlyWrap = $('listenOnlyWrap');
  const listenOnlyHint = $('listenOnlyHint');
  const micWarning = $('micWarning');
  const micWarningText = $('micWarningText');
  const joinBtn = $('joinBtn');

  const joinedActions = $('joinedActions');
  const selfNameEl = $('selfName');
  const muteBtn = $('muteBtn');
  const muteIcon = $('muteIcon');
  const muteLabel = $('muteLabel');
  const upgradeBtn = $('upgradeBtn');
  const leaveBtn = $('leaveBtn');
  const controlNote = $('controlNote');

  const rosterList = $('rosterList');
  const rosterEmpty = $('rosterEmpty');
  const liveBadge = $('liveBadge');

  const logList = $('logList');
  const clearLogBtn = $('clearLogBtn');
  const footerSecure = $('footerSecure');
  const audioSink = $('audioSink');

  // ------------------------------------------------------------
  // State
  // ------------------------------------------------------------
  const STORAGE_KEY = 'voip-lan-name';
  const STORAGE_DEVICE = 'voip-lan-device';

  let ws = null;
  let wsReady = false;
  let reconnectTimer = null;
  let reconnectDelay = 800;
  let manualLeave = false;
  let joining = false;

  let selfId = null;
  let currentRoom = null;
  let currentName = '';
  let listenOnly = false;
  let muted = false;
  let roster = [];
  let maxRoom = 8;

  let localStream = null;
  let audioContext = null;
  let localAnalyser = null;
  let localSpeaking = false;
  let rafMeter = null;

  /** @type {Map<string, {pc: RTCPeerConnection, audio: HTMLAudioElement, stream: MediaStream|null, analyser: AnalyserNode|null, speaking: boolean, makingOffer: boolean, ignoreOffer: boolean, polite: boolean}>} */
  const peers = new Map();

  // ------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'd-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function getDeviceId() {
    let id = '';
    try { id = localStorage.getItem(STORAGE_DEVICE) || ''; } catch (_) {}
    if (!id || id.length < 8) {
      id = uid().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || uid();
      try { localStorage.setItem(STORAGE_DEVICE, id); } catch (_) {}
    }
    return id;
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function nowTime() {
    const d = new Date();
    return d.toLocaleTimeString('id-ID', { hour12: false });
  }

  function log(text, kind) {
    const li = document.createElement('li');
    li.className = 'log-item log-' + (kind || 'system');
    li.innerHTML = '<span class="log-time">' + esc(nowTime()) + '</span>' +
      '<span class="log-text">' + esc(text) + '</span>';
    logList.appendChild(li);
    // cap
    while (logList.children.length > 120) logList.removeChild(logList.firstChild);
    logList.scrollTop = logList.scrollHeight;
  }

  function setStatus(state, label) {
    statusPill.dataset.state = state;
    statusLabel.textContent = label;
  }

  function isSecureForMic() {
    return window.isSecureContext === true;
  }

  function roomFromUrl() {
    try {
      const u = new URL(window.location.href);
      const r = (u.searchParams.get('room') || '').trim().toLowerCase();
      return r.replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    } catch (_) {
      return '';
    }
  }

  function setRoomInUrl(room) {
    try {
      const u = new URL(window.location.href);
      if (room) u.searchParams.set('room', room);
      else u.searchParams.delete('room');
      history.replaceState(null, '', u.toString());
    } catch (_) {}
  }

  let preferredOrigin = '';

  function currentShareUrl() {
    try {
      const u = new URL(window.location.href);
      const room = (roomInput.value || currentRoom || 'utama').trim().toLowerCase() || 'utama';
      u.searchParams.set('room', sanitizeRoom(room));
      if (preferredOrigin && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) {
        const p = new URL(preferredOrigin);
        u.protocol = p.protocol;
        u.hostname = p.hostname;
        u.port = p.port;
      }
      return u.toString();
    } catch (_) {
      return window.location.href;
    }
  }

  function sanitizeRoom(raw) {
    return (String(raw || '').toLowerCase().match(/[a-z0-9_-]/g) || []).join('').slice(0, 32) || 'utama';
  }

  function sanitizeName(raw) {
    const clean = String(raw || '').replace(/[<>]/g, '').trim().slice(0, 24);
    return clean || 'Anonim';
  }

  function renderQr(url) {
    if (!qrCanvas) return;
    if (window.SimpleQR && typeof window.SimpleQR.draw === 'function') {
      try {
        window.SimpleQR.draw(qrCanvas, url, {
          size: 180,
          margin: 4,
          dark: '#121212',
          light: '#fffdf7'
        });
      } catch (e) {
        console.error('QR render error', e);
      }
    } else {
      // SimpleQR belum siap
      try {
        const ctx = qrCanvas.getContext('2d');
        qrCanvas.width = 180; qrCanvas.height = 180;
        ctx.fillStyle = '#fffdf7'; ctx.fillRect(0,0,180,180);
        ctx.fillStyle = '#121212'; ctx.font = '12px monospace';
        ctx.fillText('QR belum siap', 16, 90);
      } catch (_) {}
    }
    if (qrUrlText) {
      qrUrlText.textContent = url;
      qrUrlText.title = url;
    }
  }

  function updateShareUI() {
    const url = currentShareUrl();
    shareLinkInput.value = url;
    shareLinkText.textContent = url;
    shareLinkText.title = url;
    renderQr(url);
  }

  function setJoinedUI(joined) {
    joinForm.hidden = joined;
    joinedActions.hidden = !joined;
    nameInput.disabled = joined;
    roomInput.disabled = joined;
    listenOnlyCheck.disabled = joined;
    randomRoomBtn.disabled = joined;
    liveBadge.classList.toggle('on', joined);
    if (joined) {
      roomBadge.textContent = currentRoom || '—';
      selfNameEl.textContent = currentName || '—';
      modeBadge.textContent = listenOnly ? 'HANYA DENGAR' : (muted ? 'MUTE' : 'BICARA');
    } else {
      modeBadge.textContent = 'BELUM MASUK';
      roomBadge.textContent = (roomInput.value || '—');
      liveBadge.classList.remove('on');
    }
    updateShareUI();
    renderRoster();
  }

  function updateModeBadge() {
    if (!currentRoom) {
      modeBadge.textContent = 'BELUM MASUK';
      return;
    }
    if (listenOnly) modeBadge.textContent = 'HANYA DENGAR';
    else modeBadge.textContent = muted ? 'MUTE' : 'BICARA';
  }

  function updateMuteButton() {
    if (listenOnly) {
      muteBtn.disabled = true;
      muteIcon.textContent = '◦';
      muteLabel.textContent = 'LISTENER';
      upgradeBtn.hidden = !isSecureForMic();
      return;
    }
    muteBtn.disabled = false;
    upgradeBtn.hidden = true;
    if (muted) {
      muteIcon.textContent = '○';
      muteLabel.textContent = 'UNMUTE';
    } else {
      muteIcon.textContent = '●';
      muteLabel.textContent = 'MUTE';
    }
  }

  function showMicWarning(show, html) {
    micWarning.classList.toggle('show', !!show);
    micWarningText.innerHTML = html || '';
  }

  function refreshMicWarning() {
    if (isSecureForMic()) {
      showMicWarning(false, '');
      listenOnlyHint.textContent = 'Pakai ini kalau cuma mau dengar. Kamu tetap bisa dengar suara orang lain.';
      return;
    }
    // insecure context (HTTP LAN)
    showMicWarning(true,
      '<strong>Mikrofon diblokir browser di HTTP (non-secure).</strong> ' +
      'Kamu tetap bisa <strong>mendengar</strong>. Untuk bicara, buka link <strong>HTTPS</strong> ' +
      'yang dicetak server (contoh: <strong>https://IP-LAPTOP:3443</strong>), lalu izinkan sertifikat & mikrofon.'
    );
    listenOnlyHint.textContent = 'Otomatis dipilih karena mic butuh HTTPS. Buka link HTTPS untuk bicara.';
    // force listen-only on insecure origin
    if (!currentRoom) {
      listenOnlyCheck.checked = true;
      listenOnlyCheck.disabled = true;
      listenOnly = true;
    }
  }

  // ------------------------------------------------------------
  // WebSocket
  // ------------------------------------------------------------
  function wsUrl() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + window.location.host + '/ws';
  }

  function connectWS() {
    clearTimeout(reconnectTimer);
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    setStatus('connecting', 'MENGHUBUNGKAN');
    try {
      ws = new WebSocket(wsUrl());
    } catch (e) {
      setStatus('error', 'ERROR');
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      wsReady = true;
      reconnectDelay = 800;
      setStatus('online', 'TERHUBUNG');
      log('Tersambung ke server signaling.', 'system');
      // rejoin if we were in a room
      if (currentRoom && !manualLeave) {
        sendJoin();
      }
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      handleServerMsg(msg);
    };

    ws.onclose = () => {
      wsReady = false;
      setStatus('offline', 'OFFLINE');
      if (!manualLeave) {
        log('Koneksi terputus. Mencoba sambung ulang...', 'leave');
        scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose will handle reconnect
    };
  }

  function scheduleReconnect() {
    if (manualLeave) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 1.6, 6000);
      connectWS();
    }, reconnectDelay);
  }

  function wsSend(obj) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch (_) {
      return false;
    }
  }
  // ------------------------------------------------------------
  // Signaling / room
  // ------------------------------------------------------------
  function sendJoin() {
    if (!currentRoom) return;
    const payload = {
      type: 'join',
      room: currentRoom,
      name: currentName,
      listening: !!listenOnly,
      deviceId: getDeviceId(),
      reqId: uid(),
    };
    if (!wsSend(payload)) {
      log('Belum tersambung ke server. Menunggu koneksi...', 'error');
    }
  }

  async function joinRoom() {
    if (joining) return;
    joining = true;
    joinBtn.disabled = true;

    const room = sanitizeRoom(roomInput.value);
    const name = sanitizeName(nameInput.value);
    listenOnly = !!listenOnlyCheck.checked || !isSecureForMic();

    roomInput.value = room;
    nameInput.value = name;
    currentRoom = room;
    currentName = name;
    setRoomInUrl(room);
    updateShareUI();

    try { localStorage.setItem(STORAGE_KEY, name); } catch (_) {}

    if (!listenOnly) {
      try {
        await ensureLocalAudio();
      } catch (err) {
        console.error(err);
        const msg = micErrorMessage(err);
        log(msg, 'error');
        showMicWarning(true, '<strong>Gagal mengakses mikrofon.</strong> ' + esc(msg) +
          ' <br>Kalau kamu mau tetap masuk, centang <strong>Hanya mendengar</strong> lalu coba lagi.');
        joining = false;
        joinBtn.disabled = false;
        return;
      }
    } else {
      stopLocalAudio();
    }

    manualLeave = false;
    if (!wsReady) connectWS();
    sendJoin();

    // UI will be finalized on 'joined' ack; but show pending state
    selfNameEl.textContent = name;
    roomBadge.textContent = room;
    updateMuteButton();
    updateModeBadge();
    log('Meminta masuk room "' + room + '"...', 'system');

    joining = false;
    joinBtn.disabled = false;
  }

  function leaveRoom(userInitiated) {
    manualLeave = !!userInitiated;
    if (userInitiated) wsSend({ type: 'leave' });

    for (const peerId of Array.from(peers.keys())) {
      closePeer(peerId);
    }
    peers.clear();
    roster = [];
    stopLocalMeter();
    // keep localStream? stop it to release mic
    stopLocalAudio();

    if (userInitiated) {
      // keep WS open for quick rejoin
      log('Kamu keluar dari room.', 'leave');
    }

    const prevRoom = currentRoom;
    currentRoom = null;
    selfId = null;
    muted = false;
    // restore inputs
    nameInput.disabled = false;
    roomInput.disabled = false;
    randomRoomBtn.disabled = false;
    if (!isSecureForMic()) {
      listenOnlyCheck.checked = true;
      listenOnlyCheck.disabled = true;
      listenOnly = true;
    } else {
      listenOnlyCheck.disabled = false;
      listenOnly = !!listenOnlyCheck.checked;
    }
    setJoinedUI(false);
    refreshMicWarning();
    updateMuteButton();
    updateModeBadge();
    renderRoster();
    if (prevRoom) roomBadge.textContent = prevRoom;
  }

  function handleServerMsg(msg) {
    switch (msg.type) {
      case 'joined':
        onJoined(msg);
        break;
      case 'left':
        // server ack
        break;
      case 'roster':
        roster = Array.isArray(msg.members) ? msg.members : [];
        renderRoster();
        syncPeersWithRoster();
        break;
      case 'signal':
        onSignal(msg);
        break;
      case 'system':
        log(msg.text || 'Event', msg.kind || 'system');
        break;
      case 'pong':
        break;
      default:
        break;
    }
  }

  function onJoined(msg) {
    if (!msg.ok) {
      log(msg.error || 'Gagal masuk room.', 'error');
      // release mic if we grabbed it but couldn't join
      stopLocalAudio();
      currentRoom = null;
      selfId = null;
      setJoinedUI(false);
      updateMuteButton();
      updateModeBadge();
      return;
    }

    selfId = msg.selfId;
    currentRoom = msg.room || currentRoom;
    roster = Array.isArray(msg.roster) ? msg.roster : [];
    maxRoom = Number(msg.max) || maxRoom;
    peerMax.textContent = String(maxRoom);

    setJoinedUI(true);
    updateMuteButton();
    updateModeBadge();
    renderRoster();
    syncPeersWithRoster();
    ensureLocalMeter();
    log('Masuk room "' + currentRoom + '" sebagai ' + currentName + '.', 'join');
  }

  // ------------------------------------------------------------
  // Local audio
  // ------------------------------------------------------------
  async function ensureLocalAudio() {
    if (localStream) return localStream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Browser tidak mendukung getUserMedia.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    localStream = stream;
    muted = false;
    // if we had peers already, attach track
    for (const [peerId, p] of peers) {
      attachLocalTracksToPc(p.pc);
    }
    return localStream;
  }

  function stopLocalAudio() {
    if (localStream) {
      for (const t of localStream.getTracks()) {
        try { t.stop(); } catch (_) {}
      }
    }
    localStream = null;
    muted = false;
    localSpeaking = false;
    stopLocalMeter();
  }

  function micErrorMessage(err) {
    const name = err && err.name ? err.name : '';
    if (!isSecureForMic()) {
      return 'Mikrofon butuh HTTPS (secure context). Buka link HTTPS dari server.';
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Izin mikrofon ditolak. Izinkan mikrofon di browser lalu coba lagi.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Mikrofon tidak ditemukan di perangkat ini.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Mikrofon sedang dipakai aplikasi lain atau tidak bisa dibaca.';
    }
    if (name === 'OverconstrainedError') {
      return 'Konfigurasi mikrofon tidak cocok dengan perangkat.';
    }
    return 'Tidak bisa mengakses mikrofon. (' + (name || 'unknown') + ')';
  }

  function setMuted(next) {
    muted = !!next;
    if (localStream) {
      for (const t of localStream.getAudioTracks()) {
        t.enabled = !muted;
      }
    }
    updateMuteButton();
    updateModeBadge();
    wsSend({ type: 'mute', muted: muted });
    renderRoster();
  }

  async function upgradeToSpeaker() {
    if (!currentRoom) return;
    if (!isSecureForMic()) {
      log('Tidak bisa aktifkan mic di HTTP. Buka link HTTPS.', 'error');
      refreshMicWarning();
      return;
    }
    try {
      await ensureLocalAudio();
      listenOnly = false;
      muted = false;
      updateMuteButton();
      updateModeBadge();
      renderRoster();
      // renegotiate with existing peers to add track
      for (const [peerId, p] of peers) {
        attachLocalTracksToPc(p.pc);
        // trigger renegotiation by making an offer if we are the impolite/offerer side is handled by onnegotiationneeded
      }
      log('Mikrofon aktif. Kamu sekarang bisa bicara.', 'join');
    } catch (err) {
      console.error(err);
      log(micErrorMessage(err), 'error');
    }
  }
  // ------------------------------------------------------------
  // WebRTC mesh
  // ------------------------------------------------------------
  function makePcConfig() {
    return {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    };
  }

  function ensurePeer(peerId) {
    if (!peerId || peerId === selfId) return null;
    if (peers.has(peerId)) return peers.get(peerId);

    const polite = String(selfId || '') > String(peerId); // deterministic
    const pc = new RTCPeerConnection(makePcConfig());
    const entry = {
      pc,
      audio: null,
      stream: null,
      analyser: null,
      speaking: false,
      makingOffer: false,
      ignoreOffer: false,
      polite,
    };
    peers.set(peerId, entry);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        wsSend({ type: 'signal', to: peerId, kind: 'ice', data: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track]);
      attachRemoteAudio(peerId, stream);
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'disconnected') {
        // let renegotiation / reconnect happen naturally; log lightly
        // console.log('pc state', peerId, st);
      }
      if (st === 'closed') {
        closePeer(peerId);
        renderRoster();
      }
    };

    pc.onnegotiationneeded = async () => {
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        wsSend({ type: 'signal', to: peerId, kind: 'offer', data: pc.localDescription });
      } catch (err) {
        console.warn('negotiationneeded error', err);
      } finally {
        entry.makingOffer = false;
      }
    };

    // attach local tracks if we have them
    attachLocalTracksToPc(pc);

    return entry;
  }

  function attachLocalTracksToPc(pc) {
    if (!localStream) return;
    const existing = new Set();
    for (const sender of pc.getSenders()) {
      if (sender.track) existing.add(sender.track.id);
    }
    for (const track of localStream.getAudioTracks()) {
      if (!existing.has(track.id)) {
        try {
          pc.addTrack(track, localStream);
        } catch (e) {
          console.warn('addTrack failed', e);
        }
      }
    }
  }

  function attachRemoteAudio(peerId, stream) {
    const entry = peers.get(peerId);
    if (!entry) return;
    entry.stream = stream;
    let audio = entry.audio;
    if (!audio) {
      audio = document.createElement('audio');
      audio.autoplay = true;
      audio.playsInline = true;
      audio.dataset.peerId = peerId;
      // do not mute remote
      audioSink.appendChild(audio);
      entry.audio = audio;
    }
    if (audio.srcObject !== stream) {
      audio.srcObject = stream;
    }
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Autoplay may be blocked; will work after user gesture (join click).
      });
    }
    ensureRemoteMeter(peerId);
    renderRoster();
  }

  function closePeer(peerId) {
    const entry = peers.get(peerId);
    if (!entry) return;
    try { entry.pc.onicecandidate = null; entry.pc.ontrack = null; entry.pc.onconnectionstatechange = null; entry.pc.onnegotiationneeded = null; } catch (_) {}
    try { entry.pc.close(); } catch (_) {}
    if (entry.audio) {
      try { entry.audio.pause(); } catch (_) {}
      try { entry.audio.srcObject = null; } catch (_) {}
      if (entry.audio.parentNode) entry.audio.parentNode.removeChild(entry.audio);
    }
    peers.delete(peerId);
  }

  function syncPeersWithRoster() {
    if (!currentRoom || !selfId) return;
    const ids = new Set(roster.map((m) => m.id).filter(Boolean));
    // remove peers not in roster
    for (const peerId of Array.from(peers.keys())) {
      if (!ids.has(peerId)) {
        closePeer(peerId);
      }
    }
    // ensure peers for others; deterministic offerer: lower id offers
    for (const member of roster) {
      const peerId = member.id;
      if (!peerId || peerId === selfId) continue;
      const entry = ensurePeer(peerId);
      if (!entry) continue;
      // If we're the "impolite" one (selfId < peerId => polite false?), we initiate
      // Our rule: polite = selfId > peerId. So initiator is the one with smaller id.
      const shouldOffer = String(selfId) < String(peerId);
      if (shouldOffer && entry.pc.signalingState === 'stable') {
        // Kick negotiation if we have no local description / no senders yet in a weird case
        // onnegotiationneeded will handle normal cases; but ensure at least one side starts.
        // no-op: adding tracks already triggered negotiationneeded.
      }
    }
    renderRoster();
  }

  async function onSignal(msg) {
    const from = msg.from;
    const kind = msg.kind;
    const data = msg.data;
    if (!from || from === selfId) return;
    if (!currentRoom) return;

    // make sure peer exists
    let entry = ensurePeer(from);
    if (!entry) return;
    const pc = entry.pc;

    try {
      if (kind === 'offer') {
        const offer = data;
        const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
        entry.ignoreOffer = !entry.polite && offerCollision;
        if (entry.ignoreOffer) return;

        if (offerCollision) {
          // polite peer rolls back
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(offer);
        // make sure local tracks are attached before answering
        attachLocalTracksToPc(pc);
        await pc.setLocalDescription();
        wsSend({ type: 'signal', to: from, kind: 'answer', data: pc.localDescription });
      } else if (kind === 'answer') {
        if (pc.signalingState === 'have-local-offer' || pc.signalingState === 'have-local-pranswer') {
          await pc.setRemoteDescription(data);
        }
      } else if (kind === 'ice') {
        try {
          await pc.addIceCandidate(data);
        } catch (err) {
          if (!entry.ignoreOffer) {
            console.warn('ice add failed', err);
          }
        }
      }
    } catch (err) {
      console.warn('signal handling error', kind, err);
    }
  }
  // ------------------------------------------------------------
  // Speaking indicator (simple RMS meter)
  // ------------------------------------------------------------
  function ensureAudioContext() {
    if (audioContext) return audioContext;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioContext = new Ctx();
    } catch (_) {
      audioContext = null;
    }
    return audioContext;
  }

  function ensureLocalMeter() {
    if (!localStream) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      const source = ctx.createMediaStreamSource(localStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      localAnalyser = analyser;
    } catch (e) {
      console.warn('local meter failed', e);
    }
    startMeterLoop();
  }

  function stopLocalMeter() {
    localAnalyser = null;
    localSpeaking = false;
  }

  function ensureRemoteMeter(peerId) {
    const entry = peers.get(peerId);
    if (!entry || !entry.stream) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (entry.analyser) return;
    try {
      const source = ctx.createMediaStreamSource(entry.stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      entry.analyser = analyser;
    } catch (e) {
      // ignore
    }
    startMeterLoop();
  }

  function rmsFromAnalyser(analyser) {
    if (!analyser) return 0;
    const buf = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / buf.length);
  }

  function startMeterLoop() {
    if (rafMeter) return;
    const tick = () => {
      rafMeter = requestAnimationFrame(tick);
      // local
      const localLevel = localAnalyser ? rmsFromAnalyser(localAnalyser) : 0;
      const speakingNow = !muted && !listenOnly && localLevel > 0.035;
      if (speakingNow !== localSpeaking) {
        localSpeaking = speakingNow;
        updateSelfSpeakingUI();
      }
      // remotes
      for (const [peerId, entry] of peers) {
        const level = entry.analyser ? rmsFromAnalyser(entry.analyser) : 0;
        const sp = level > 0.035;
        if (sp !== entry.speaking) {
          entry.speaking = sp;
          updatePeerSpeakingUI(peerId, sp);
        }
      }
    };
    rafMeter = requestAnimationFrame(tick);
  }

  function stopMeterLoop() {
    if (rafMeter) {
      cancelAnimationFrame(rafMeter);
      rafMeter = null;
    }
  }

  function updateSelfSpeakingUI() {
    const el = rosterList.querySelector('[data-peer-id="' + CSS.escape(String(selfId || '')) + '"]');
    if (el) {
      el.classList.toggle('is-speaking', localSpeaking);
      const bars = el.querySelector('.speaking-bars');
      if (bars) bars.classList.toggle('active', localSpeaking);
    }
  }

  function updatePeerSpeakingUI(peerId, speaking) {
    const el = rosterList.querySelector('[data-peer-id="' + CSS.escape(String(peerId)) + '"]');
    if (el) {
      el.classList.toggle('is-speaking', !!speaking);
      const bars = el.querySelector('.speaking-bars');
      if (bars) bars.classList.toggle('active', !!speaking);
    }
  }
  // ------------------------------------------------------------
  // Roster rendering
  // ------------------------------------------------------------
  function renderRoster() {
    peerMax.textContent = String(maxRoom || 8);
    const count = Array.isArray(roster) ? roster.length : 0;
    peerCount.textContent = String(count);

    rosterList.innerHTML = '';
    if (!count) {
      rosterEmpty.hidden = false;
      return;
    }
    rosterEmpty.hidden = true;

    for (const member of roster) {
      const id = member.id;
      const isSelf = id && id === selfId;
      const name = member.name || 'Anonim';
      const memberMuted = !!member.muted;
      const memberListening = !!member.listening;
      const speaking = isSelf ? localSpeaking : !!(peers.get(id) && peers.get(id).speaking);

      const li = document.createElement('li');
      li.className = 'roster-item' + (isSelf ? ' is-self' : '') + (speaking ? ' is-speaking' : '');
      li.dataset.peerId = id || '';

      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      avatar.textContent = (name.trim().charAt(0) || '?').toUpperCase();

      const main = document.createElement('div');
      main.className = 'roster-main';

      const nameEl = document.createElement('div');
      nameEl.className = 'roster-name';
      nameEl.textContent = name + (isSelf ? ' (kamu)' : '');

      const meta = document.createElement('div');
      meta.className = 'roster-meta';
      if (isSelf) {
        meta.textContent = listenOnly ? 'Mode dengar saja' : (muted ? 'Mikrofon dimatikan' : 'Mikrofon aktif');
      } else {
        meta.textContent = memberListening ? 'Hanya mendengar' : (memberMuted ? 'Sedang mute' : 'Siap bicara');
      }

      main.appendChild(nameEl);
      main.appendChild(meta);

      const badges = document.createElement('div');
      badges.className = 'roster-badges';

      // speaking bars
      const bars = document.createElement('div');
      bars.className = 'speaking-bars' + (speaking ? ' active' : '');
      bars.innerHTML = '<span></span><span></span><span></span><span></span>';
      bars.title = speaking ? 'Sedang bicara' : 'Diam';
      badges.appendChild(bars);

      if (isSelf) {
        const b = document.createElement('span');
        b.className = 'badge badge-self';
        b.textContent = 'YOU';
        badges.appendChild(b);
      }

      const b2 = document.createElement('span');
      if (memberListening) {
        b2.className = 'badge badge-listen';
        b2.textContent = 'DENGAR';
      } else if (memberMuted) {
        b2.className = 'badge badge-mute';
        b2.textContent = 'MUTE';
      } else {
        b2.className = 'badge badge-live';
        b2.textContent = 'ON';
      }
      badges.appendChild(b2);

      li.appendChild(avatar);
      li.appendChild(main);
      li.appendChild(badges);
      rosterList.appendChild(li);
    }
  }

  // ------------------------------------------------------------
  // Actions / events
  // ------------------------------------------------------------
  async function copyShareLink() {
    const url = currentShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      log('Link room disalin.', 'system');
      copyLinkBtn.textContent = 'TERSALIN';
      setTimeout(() => { copyLinkBtn.textContent = 'SALIN'; }, 1200);
    } catch (_) {
      shareLinkInput.focus();
      shareLinkInput.select();
      try {
        document.execCommand('copy');
        log('Link room disalin.', 'system');
      } catch (e) {
        log('Gagal menyalin link. Salin manual dari kolom.', 'error');
      }
    }
  }

  async function shareLink() {
    const url = currentShareUrl();
    const room = sanitizeRoom(roomInput.value || currentRoom || 'utama');
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'VOIP/LAN',
          text: 'Gabung room "' + room + '" di VOIP/LAN',
          url,
        });
        return;
      } catch (_) {
        // user cancelled or not supported; fall back
      }
    }
    await copyShareLink();
  }

  function downloadQr() {
    if (!qrCanvas) return;
    const room = sanitizeRoom(roomInput.value || currentRoom || 'utama');
    const link = document.createElement('a');
    link.download = 'voip-lan-' + room + '-qr.png';
    link.href = qrCanvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    log('QR code diunduh.', 'system');
  }

  function randomRoom() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    roomInput.value = out;
    updateShareUI();
    roomBadge.textContent = out;
  }

  function onListenOnlyToggle() {
    listenOnly = !!listenOnlyCheck.checked;
    if (listenOnly) {
      // no mic needed
      showMicWarning(false, isSecureForMic() ? '' : micWarningText.innerHTML);
      if (!isSecureForMic()) refreshMicWarning();
    } else {
      if (!isSecureForMic()) {
        // cannot uncheck on insecure context
        listenOnlyCheck.checked = true;
        listenOnly = true;
        refreshMicWarning();
        return;
      }
      showMicWarning(false, '');
    }
    updateMuteButton();
    updateModeBadge();
  }

  function bindEvents() {
    joinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      joinRoom();
    });

    randomRoomBtn.addEventListener('click', randomRoom);
    listenOnlyCheck.addEventListener('change', onListenOnlyToggle);

    muteBtn.addEventListener('click', () => {
      if (!currentRoom || listenOnly) return;
      setMuted(!muted);
    });

    upgradeBtn.addEventListener('click', () => {
      upgradeToSpeaker();
    });

    leaveBtn.addEventListener('click', () => {
      leaveRoom(true);
    });

    copyLinkBtn.addEventListener('click', copyShareLink);
    shareBtn.addEventListener('click', shareLink);
    if (downloadQrBtn) downloadQrBtn.addEventListener('click', downloadQr);

    clearLogBtn.addEventListener('click', () => {
      logList.innerHTML = '';
      log('Log dibersihkan.', 'system');
    });

    roomInput.addEventListener('input', () => {
      const v = sanitizeRoom(roomInput.value);
      roomBadge.textContent = roomInput.value.trim() ? v : '—';
      updateShareUI();
    });

    nameInput.addEventListener('input', () => {
      // keep it light
    });

    window.addEventListener('beforeunload', () => {
      try { wsSend({ type: 'leave' }); } catch (_) {}
      try { if (ws) ws.close(); } catch (_) {}
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && audioContext && audioContext.state === 'suspended') {
        audioContext.resume().catch(() => {});
      }
    });
  }

  // ------------------------------------------------------------
  // Init
  // ------------------------------------------------------------
  async function loadNetworkInfo() {
    // optional: use /api/network to show nice share link when opened as localhost
    try {
      const res = await fetch('/api/network', { cache: 'no-store' });
      if (!res.ok) return;
      const info = await res.json();
      // If we're on localhost but server knows LAN IP, show LAN link as hint
      if (info && info.origin && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        preferredOrigin = String(info.origin || '').replace(/\/$/, '');
        updateShareUI();
        shareNote.textContent = 'Kamu buka dari laptop. Bagikan link LAN ini ke perangkat lain di WiFi yang sama.';
      }
    } catch (_) {
      // ignore
    }
  }

  function init() {
    // Footer secure status
    footerSecure.textContent = isSecureForMic() ? 'SECURE CONTEXT (MIC OK)' : 'HTTP (MIC DIBLOKIR, DENGAR OK)';

    // Defaults
    const fromUrl = roomFromUrl();
    roomInput.value = fromUrl || 'utama';
    roomBadge.textContent = sanitizeRoom(roomInput.value);

    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) nameInput.value = saved;
    } catch (_) {}

    // Mic/secure context
    refreshMicWarning();
    listenOnly = !!listenOnlyCheck.checked || !isSecureForMic();
    updateMuteButton();
    updateModeBadge();
    updateShareUI();

    bindEvents();
    loadNetworkInfo();

    // Connect signaling early
    connectWS();

    // If opened with room in URL, focus name for quick join
    if (fromUrl) {
      nameInput.focus({ preventScroll: true });
      log('Room "' + sanitizeRoom(fromUrl) + '" siap. Isi nama lalu masuk.', 'system');
    } else {
      log('Siap. Isi nama, pilih room, lalu masuk.', 'system');
    }

    // expose small debug handle
    window.__voip = {
      get state() {
        return { selfId, currentRoom, listenOnly, muted, peers: peers.size, wsReady };
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
