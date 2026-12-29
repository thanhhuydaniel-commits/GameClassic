import {
  ref,
  set,
  push,
  remove,
  onValue,
  onChildAdded,
  onDisconnect,
} from 'firebase/database';

function buildIceServers() {
  const servers = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];
  const env = typeof import.meta !== 'undefined' ? import.meta.env : null;
  const rawTurn = env?.VITE_TURN_URL?.trim();
  if (rawTurn) {
    const urls = rawTurn
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      const turnEntry = { urls };
      if (env?.VITE_TURN_USERNAME?.trim()) turnEntry.username = env.VITE_TURN_USERNAME.trim();
      if (env?.VITE_TURN_CREDENTIAL?.trim()) turnEntry.credential = env.VITE_TURN_CREDENTIAL.trim();
      servers.push(turnEntry);
    }
  }
  return servers;
}

export const RTC_ICE_SERVERS = buildIceServers();

const DATA_CHANNEL_LABEL = 'game-fast';
const DATA_CHANNEL_OPTIONS = {
  ordered: false,
  maxRetransmits: 0,
};
const RELIABLE_CHANNEL_LABEL = 'game-reliable';
const RELIABLE_CHANNEL_OPTIONS = {
  ordered: true,
};
const MAX_FAST_BUFFERED_BYTES = 65536;
const MAX_RETRY_MS = 30000;

function isOpen(peer) {
  return peer?.state === 'open' && peer.channel?.readyState === 'open';
}

function createFirebaseSignalAdapter(db) {
  return {
    set(path, value) {
      return set(ref(db, path), value).catch(() => {});
    },
    push(path, value) {
      return push(ref(db, path), value).catch(() => {});
    },
    remove(path) {
      return remove(ref(db, path)).catch(() => {});
    },
    onValue(path, cb) {
      return onValue(ref(db, path), (snap) => cb(snap.exists() ? snap.val() : null));
    },
    onChildAdded(path, cb) {
      return onChildAdded(ref(db, path), (snap) => {
        if (snap.exists()) cb(snap.val(), snap.key);
      });
    },
    onDisconnectRemove(path) {
      const dRef = onDisconnect(ref(db, path));
      dRef.remove().catch(() => {});
      return dRef;
    },
  };
}

/**
 * RtcStarMesh — Star-Topology WebRTC DataChannel manager (Host <-> each Guest, 2–6 players).
 * Uses Firebase Realtime Database solely for SDP/ICE signaling under `${rtcBasePath}/$guestUid`,
 * provides unreliable low-latency DataChannel (`ordered: false, maxRetransmits: 0`),
 * periodic RTT ping/pong measurement, and graceful auto-fallback to Firebase RTDB.
 */
export class RtcStarMesh {
  constructor({
    db = null,
    signalAdapter = null,
    rtcBasePath,
    myUid,
    isHost = false,
    hostUid = null,
    onMessage = null,
    onStatusChange = null,
    onPeerOpen = null,
    connectTimeoutMs = 7000,
    pingIntervalMs = 2000,
    PeerConnectionImpl = typeof globalThis !== 'undefined' ? globalThis.RTCPeerConnection : undefined,
  }) {
    this.signal = signalAdapter || (db ? createFirebaseSignalAdapter(db) : null);
    this.rtcBasePath = rtcBasePath;
    this.myUid = myUid;
    this.isHost = Boolean(isHost);
    this.hostUid = hostUid;
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
    this.onPeerOpen = onPeerOpen;
    this.connectTimeoutMs = connectTimeoutMs;
    this.pingIntervalMs = pingIntervalMs;
    this.PeerConnectionImpl = PeerConnectionImpl;

    this.supported = typeof this.PeerConnectionImpl === 'function' && Boolean(this.signal);
    this.destroyed = false;
    this.started = false;

    /** @type {Map<string, any>} keyed by remoteUid (guestUid on Host, hostUid on Guest) */
    this.peers = new Map();
    this._pingTimer = null;
    this._lastStatusKey = '';
  }

  start() {
    if (this.destroyed || this.started) return;
    this.started = true;

    if (!this.supported) {
      this._emitStatus();
      return;
    }

    if (!this.isHost && this.myUid) {
      this._startGuestPeer();
    }

    if (this.pingIntervalMs > 0) {
      this._pingTimer = setInterval(() => this._sendPings(), this.pingIntervalMs);
    }

    this._emitStatus();
  }

  /**
   * Host-only: synchronize connected peer slots with the current list of guest UIDs.
   */
  syncPeers(guestUids = []) {
    if (this.destroyed || !this.isHost) return;
    if (!this.started) this.start();
    if (!this.supported) return;

    const desired = new Set(guestUids.filter((uid) => uid && uid !== this.myUid));

    // Close removed guests
    for (const [uid] of this.peers) {
      if (!desired.has(uid)) {
        this._closePeer(uid, true);
      }
    }

    // Open connections to new guests
    for (const uid of desired) {
      if (!this.peers.has(uid)) {
        this._startHostPeer(uid);
      }
    }

    this._emitStatus();
  }

  _startHostPeer(guestUid, attempt = 0) {
    const peerPath = `${this.rtcBasePath}/${guestUid}`;
    const pc = new this.PeerConnectionImpl({
      iceServers: RTC_ICE_SERVERS,
      iceCandidatePoolSize: 4,
    });
    const channel = pc.createDataChannel(DATA_CHANNEL_LABEL, DATA_CHANNEL_OPTIONS);
    const reliableChannel = pc.createDataChannel(RELIABLE_CHANNEL_LABEL, RELIABLE_CHANNEL_OPTIONS);
    const offerTs = Date.now();

    const peer = {
      uid: guestUid,
      pc,
      channel,
      reliableChannel,
      state: 'connecting',
      attempt,
      offerTs,
      remoteDescSet: false,
      pendingIce: [],
      unsubs: [],
      disconnectRef: null,
      timeoutId: null,
      retryTimerId: null,
      rttMs: null,
    };

    this.peers.set(guestUid, peer);
    this._wireDataChannel(peer, channel, false);
    this._wireDataChannel(peer, reliableChannel, true);
    this._wirePeerLifecycle(peer);

    pc.onicecandidate = (event) => {
      if (this.destroyed || this.peers.get(guestUid) !== peer || !event?.candidate?.candidate) return;
      this.signal.push(`${peerPath}/hostIce`, {
        candidate: String(event.candidate.candidate).slice(0, 1024),
        sdpMid: String(event.candidate.sdpMid || '').slice(0, 64),
        sdpMLineIndex: Number.isInteger(event.candidate.sdpMLineIndex)
          ? Math.max(0, Math.min(16, event.candidate.sdpMLineIndex))
          : 0,
      });
    };

    // Listen for Guest answer matching this offer attempt
    const unsubAnswer = this.signal.onValue(`${peerPath}/answer`, async (answer) => {
      if (this.destroyed || this.peers.get(guestUid) !== peer || !answer?.sdp || peer.remoteDescSet) return;
      if (answer.ts !== peer.offerTs) return;
      try {
        await pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
        peer.remoteDescSet = true;
        await this._flushPendingIce(peer);
      } catch {
        // Ignore stale answer errors
      }
    });
    peer.unsubs.push(unsubAnswer);

    // Listen for Guest ICE candidates
    const unsubIce = this.signal.onChildAdded(`${peerPath}/guestIce`, (cand) => {
      if (this.peers.get(guestUid) !== peer) return;
      this._handleRemoteIce(peer, cand);
    });
    peer.unsubs.push(unsubIce);

    // Clear stale signaling (on retry) then create & publish fresh offer
    Promise.resolve()
      .then(() => (attempt > 0 ? this.signal.remove(peerPath) : null))
      .then(() => pc.createOffer())
      .then((offer) => pc.setLocalDescription(offer).then(() => offer))
      .then((offer) => {
        if (this.destroyed || this.peers.get(guestUid) !== peer) return;
        this.signal.set(`${peerPath}/offer`, {
          sdp: String(offer.sdp || '').slice(0, 8192),
          ts: peer.offerTs,
        });
      })
      .catch(() => {
        if (this.peers.get(guestUid) !== peer) return;
        peer.state = 'failed';
        this._emitStatus();
        this._scheduleHostRetry(peer);
      });
  }

  _scheduleHostRetry(peer) {
    if (this.destroyed || !this.isHost) return;
    if (this.peers.get(peer.uid) !== peer || peer.retryTimerId) return;
    const guestUid = peer.uid;
    const nextAttempt = peer.attempt + 1;
    peer.retryTimerId = setTimeout(() => {
      if (this.destroyed || this.peers.get(guestUid) !== peer) return;
      peer.retryTimerId = null;
      if (isOpen(peer)) return;
      this._closePeer(guestUid, false);
      this._startHostPeer(guestUid, nextAttempt);
      this._emitStatus();
    }, Math.min(MAX_RETRY_MS, 1200 * 2 ** peer.attempt));
  }

  _startGuestPeer() {
    const peerPath = `${this.rtcBasePath}/${this.myUid}`;
    const createGuestPc = () =>
      new this.PeerConnectionImpl({
        iceServers: RTC_ICE_SERVERS,
        iceCandidatePoolSize: 4,
      });

    const peer = {
      uid: this.hostUid || 'host',
      pc: createGuestPc(),
      channel: null,
      reliableChannel: null,
      state: 'connecting',
      remoteDescSet: false,
      lastOfferTs: 0,
      pendingIce: [],
      unsubs: [],
      disconnectRef: this.signal.onDisconnectRemove ? this.signal.onDisconnectRemove(peerPath) : null,
      timeoutId: null,
      retryTimerId: null,
      rttMs: null,
    };

    const bindGuestPc = (pc) => {
      peer.pc = pc;
      peer.rttMs = peer.clockOffsetMs = null;
      peer.channel = null;
      peer.reliableChannel = null;
      peer.remoteDescSet = false;
      peer.pendingIce = [];
      peer.state = 'connecting';
      this._wirePeerLifecycle(peer);

      pc.ondatachannel = (event) => {
        if (this.destroyed || peer.pc !== pc || !event?.channel) return;
        if (event.channel.label === RELIABLE_CHANNEL_LABEL) {
          peer.reliableChannel = event.channel;
          this._wireDataChannel(peer, event.channel, true);
        } else {
          peer.channel = event.channel;
          this._wireDataChannel(peer, event.channel, false);
        }
      };

      pc.onicecandidate = (event) => {
        if (this.destroyed || peer.pc !== pc || !event?.candidate?.candidate) return;
        this.signal.push(`${peerPath}/guestIce`, {
          candidate: String(event.candidate.candidate).slice(0, 1024),
          sdpMid: String(event.candidate.sdpMid || '').slice(0, 64),
          sdpMLineIndex: Number.isInteger(event.candidate.sdpMLineIndex)
            ? Math.max(0, Math.min(16, event.candidate.sdpMLineIndex))
            : 0,
        });
      };
    };

    this.peers.set(peer.uid, peer);
    bindGuestPc(peer.pc);

    // Listen for Host offer (also seamlessly accepts fresh retry offers with newer ts)
    const unsubOffer = this.signal.onValue(`${peerPath}/offer`, async (offer) => {
      if (this.destroyed || !offer?.sdp) return;
      const incomingTs = Number(offer.ts) || Date.now();
      if (peer.lastOfferTs && incomingTs <= peer.lastOfferTs) return;

      // If Host issued a fresh retry offer, reset local PeerConnection cleanly
      if (peer.lastOfferTs) {
        try { peer.channel?.close(); } catch { /* ignore */ }
        try { peer.reliableChannel?.close(); } catch { /* ignore */ }
        try { peer.pc?.close(); } catch { /* ignore */ }
        if (peer.timeoutId) {
          clearTimeout(peer.timeoutId);
          peer.timeoutId = null;
        }
        bindGuestPc(createGuestPc());
      }

      peer.lastOfferTs = incomingTs;
      const activePc = peer.pc;
      try {
        await activePc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
        if (peer.pc !== activePc || this.destroyed) return;
        peer.remoteDescSet = true;
        await this._flushPendingIce(peer);
        const answer = await activePc.createAnswer();
        await activePc.setLocalDescription(answer);
        if (!this.destroyed && peer.pc === activePc) {
          this.signal.set(`${peerPath}/answer`, {
            sdp: String(answer.sdp || '').slice(0, 8192),
            ts: incomingTs, // echo the offer, independent of Guest wall clock
          });
        }
      } catch {
        if (peer.pc !== activePc || this.destroyed) return;
        peer.state = 'failed';
        this._emitStatus();
      }
    });
    peer.unsubs.push(unsubOffer);

    // Listen for Host ICE candidates
    const unsubIce = this.signal.onChildAdded(`${peerPath}/hostIce`, (cand) => {
      this._handleRemoteIce(peer, cand);
    });
    peer.unsubs.push(unsubIce);
  }

  _wirePeerLifecycle(peer) {
    const { pc } = peer;

    if (this.connectTimeoutMs > 0) {
      peer.timeoutId = setTimeout(() => {
        if (this.destroyed) return;
        if (!peer.channel || peer.channel.readyState !== 'open') {
          peer.state = 'timeout';
          this._emitStatus();
          this._scheduleHostRetry(peer);
        }
      }, this.connectTimeoutMs);
    }

    const onConnChange = () => {
      if (this.destroyed || peer.pc !== pc || this.peers.get(peer.uid) !== peer) return;
      const st = pc.connectionState || pc.iceConnectionState;
      if (st === 'failed' || st === 'disconnected' || st === 'closed') {
        peer.state = 'failed';
        this._emitStatus();
        this._scheduleHostRetry(peer);
      } else if ((st === 'connected' || st === 'completed') &&
                 peer.channel?.readyState === 'open' && !isOpen(peer)) {
        this._markOpen(peer);
      }
    };

    pc.onconnectionstatechange = onConnChange;
    pc.oniceconnectionstatechange = onConnChange;
  }

  _markOpen(peer) {
    clearTimeout(peer.timeoutId);
    clearTimeout(peer.retryTimerId);
    peer.timeoutId = peer.retryTimerId = null;
    peer.attempt = 0;
    peer.state = 'open';
    peer.lastPong = Date.now();
    this.onPeerOpen?.(peer.uid);
    this._emitStatus();
    this._sendPingToPeer(peer);
  }

  _wireDataChannel(peer, channel, isReliable = false) {
    channel.binaryType = 'arraybuffer';
    const current = () => !this.destroyed && this.peers.get(peer.uid) === peer &&
      channel === (isReliable ? peer.reliableChannel : peer.channel);
    channel.onopen = () => {
      if (!current()) return;
      if (!isReliable) this._markOpen(peer);
      else if (isOpen(peer)) this.onPeerOpen?.(peer.uid);
    };
    channel.onclose = channel.onerror = () => {
      if (!current()) return;
      peer.state = 'failed';
      this._emitStatus();
      this._scheduleHostRetry(peer);
    };

    channel.onmessage = (event) => {
      if (!current() || !event?.data) return;
      if (event.data instanceof ArrayBuffer) {
        this.onMessage?.(peer.uid, event.data);
        return;
      }
      let msg = null;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      // Handle internal RTT ping/pong
      if (msg.__rtc === 'ping') {
        this._rawSend(peer, { __rtc: 'pong', t: msg.t, remoteTime: Date.now() });
        return;
      }
      if (msg.__rtc === 'pong' && typeof msg.t === 'number') {
        const now = Date.now();
        const sample = now - msg.t;
        if (sample < 0 || sample > 2000) return;
        peer.lastPong = now;
        if (Number.isFinite(msg.remoteTime)) {
          const offset = msg.remoteTime - (msg.t + now) / 2;
          peer.clockOffsetMs = peer.clockOffsetMs == null ? offset : 0.8 * peer.clockOffsetMs + 0.2 * offset;
        }
        peer.rttMs = peer.rttMs === null ? sample : Math.round(peer.rttMs * 0.65 + sample * 0.35);
        this._emitStatus();
        return;
      }

      if (this.onMessage) {
        this.onMessage(peer.uid, msg);
      }
    };
  }

  async _handleRemoteIce(peer, cand) {
    if (this.destroyed || !cand?.candidate) return;
    const iceObj = {
      candidate: cand.candidate,
      sdpMid: cand.sdpMid || '',
      sdpMLineIndex: Number.isInteger(cand.sdpMLineIndex) ? cand.sdpMLineIndex : 0,
    };

    if (!peer.remoteDescSet) {
      peer.pendingIce.push(iceObj);
      return;
    }

    try {
      await peer.pc.addIceCandidate(iceObj);
    } catch {
      // Ignore late/invalid ICE candidates
    }
  }

  async _flushPendingIce(peer) {
    const queued = peer.pendingIce.splice(0, peer.pendingIce.length);
    for (let i = 0; i < queued.length; i += 1) {
      if (this.destroyed) return;
      try {
        await peer.pc.addIceCandidate(queued[i]);
      } catch {
        // Ignore
      }
    }
  }

  _sendPings() {
    if (this.destroyed) return;
    for (const [, peer] of this.peers) {
      if (isOpen(peer) && Date.now() - peer.lastPong > 4 * this.pingIntervalMs) {
        peer.state = 'failed';
        this._emitStatus();
        this._scheduleHostRetry(peer);
      }
      this._sendPingToPeer(peer);
    }
  }

  _sendPingToPeer(peer) {
    if (isOpen(peer)) {
      this._rawSend(peer, { __rtc: 'ping', t: Date.now() });
    }
  }

  _rawSend(peer, payload, { reliable = false } = {}) {
    if (!isOpen(peer)) return false;
    const ch = reliable ? peer.reliableChannel : peer.channel;
    if (!ch || ch.readyState !== 'open') return false;
    // Skip unreliable snapshot sends if the link buffer is backing up
    if (!reliable && ch.bufferedAmount > MAX_FAST_BUFFERED_BYTES) return false;
    try {
      ch.send(payload instanceof ArrayBuffer ? payload : JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  sendToHost(payload, options) {
    if (this.destroyed || this.isHost) return false;
    for (const [, peer] of this.peers) {
      return this._rawSend(peer, payload, options);
    }
    return false;
  }

  sendToPeer(guestUid, payload, options) {
    if (this.destroyed || !this.isHost) return false;
    const peer = this.peers.get(guestUid);
    return this._rawSend(peer, payload, options);
  }

  broadcast(payload, { reliable = false } = {}) {
    const totalPeers = this.peers.size;
    if (this.destroyed || !this.isHost || totalPeers === 0) {
      return { sentCount: 0, totalPeers, allSent: false };
    }

    let encoded = null;
    let sentCount = 0;
    for (const [, peer] of this.peers) {
      if (!isOpen(peer)) continue;
      const ch = reliable ? peer.reliableChannel : peer.channel;
      if (ch && ch.readyState === 'open') {
        if (!reliable && ch.bufferedAmount > MAX_FAST_BUFFERED_BYTES) continue;
        if (encoded === null) {
          encoded = JSON.stringify(payload);
        }
        try {
          ch.send(encoded);
          sentCount += 1;
        } catch {
          // Skip broken channel
        }
      }
    }

    return {
      sentCount,
      totalPeers,
      allSent: totalPeers > 0 && sentCount === totalPeers,
    };
  }

  isPeerOpen(uid) {
    const peer = this.peers.get(uid);
    return Boolean(isOpen(peer));
  }

  isP2PReady() {
    if (this.destroyed) return false;
    for (const [, peer] of this.peers) {
      if (isOpen(peer)) return true;
    }
    return false;
  }

  getStatus() {
    if (!this.supported || this.destroyed) {
      return {
        mode: 'firebase',
        connectedPeers: 0,
        totalPeers: 0,
        rttMs: null,
        allPeersP2P: false,
      };
    }

    const totalPeers = this.peers.size;
    let connectedPeers = 0;
    let hasConnecting = false;
    let rttSum = 0;
    let rttCount = 0;

    for (const [, peer] of this.peers) {
      if (isOpen(peer)) {
        connectedPeers += 1;
        if (typeof peer.rttMs === 'number') {
          rttSum += peer.rttMs;
          rttCount += 1;
        }
      } else if (peer.state === 'connecting') {
        hasConnecting = true;
      }
    }

    let mode = 'firebase';
    if (connectedPeers > 0) {
      mode = 'p2p';
    } else if (hasConnecting) {
      mode = 'connecting';
    }

    return {
      mode,
      connectedPeers,
      totalPeers,
      clockOffsetMs: this.isHost ? null : this.peers.values().next().value?.clockOffsetMs ?? null,
      rttMs: rttCount > 0 ? Math.round(rttSum / rttCount) : null,
      allPeersP2P: totalPeers > 0 && connectedPeers === totalPeers,
    };
  }

  _emitStatus() {
    if (!this.onStatusChange) return;
    const status = this.getStatus();
    const key = `${status.mode}|${status.connectedPeers}/${status.totalPeers}|${status.rttMs}`;
    if (key === this._lastStatusKey) return;
    this._lastStatusKey = key;
    this.onStatusChange(status);
  }

  _closePeer(uid, removeSignal = false) {
    const peer = this.peers.get(uid);
    if (!peer) return;
    this.peers.delete(uid);

    if (peer.timeoutId) {
      clearTimeout(peer.timeoutId);
      peer.timeoutId = null;
    }
    if (peer.retryTimerId) {
      clearTimeout(peer.retryTimerId);
      peer.retryTimerId = null;
    }
    peer.unsubs.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // Ignore
      }
    });
    if (peer.disconnectRef) {
      try {
        peer.disconnectRef.cancel();
      } catch {
        // Ignore
      }
    }
    try {
      if (peer.channel) peer.channel.close();
    } catch {
      // Ignore
    }
    try {
      if (peer.reliableChannel) peer.reliableChannel.close();
    } catch {
      // Ignore
    }
    try {
      if (peer.pc) peer.pc.close();
    } catch {
      // Ignore
    }
    if (removeSignal && this.signal && this.rtcBasePath) {
      const targetUid = this.isHost ? uid : this.myUid;
      if (targetUid) {
        this.signal.remove(`${this.rtcBasePath}/${targetUid}`);
      }
    }
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    for (const uid of Array.from(this.peers.keys())) {
      this._closePeer(uid, true);
    }
    if (this.isHost && this.signal && this.rtcBasePath) {
      this.signal.remove(this.rtcBasePath);
    }
  }
}
