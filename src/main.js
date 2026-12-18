import './styles/tokens.css';
import './styles/base.css';
import './styles/app.css';

import { isFirebaseConfigured } from './core/firebase.js';
import { sound } from './core/sound.js';
import { CaroController } from './games/caro/caroController.js';

const lobbyView = document.getElementById('lobby-view');
const caroView = document.getElementById('caro-view');
const playCaroBtn = document.getElementById('play-caro-btn');
const heroPlayBtn = document.getElementById('hero-play-btn');
const backToLobbyBtn = document.getElementById('back-to-lobby-btn');
const brandHomeBtn = document.getElementById('brand-home-btn');
const soundToggleBtn = document.getElementById('sound-toggle-btn');
const onlineStatusPill = document.getElementById('online-status-pill');
const toastContainer = document.getElementById('toast-container');

function showToast(message) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 2600);
}

function updateTopbarStatus() {
  const ready = isFirebaseConfigured();
  onlineStatusPill.classList.toggle('status-pill--online', ready);
  onlineStatusPill.classList.toggle('status-pill--offline', !ready);
  onlineStatusPill.querySelector('.status-label').textContent = ready ? 'Online sẵn sàng' : 'Chế độ Offline';
}

const caroController = new CaroController({ onToast: showToast });

function showLobby() {
  caroController.leaveOnlineRoom(true);
  document.body.classList.remove('is-playing-game');
  caroView.hidden = true;
  lobbyView.hidden = false;
  window.scrollTo({ top: 0 });
}

function showCaro() {
  document.body.classList.add('is-playing-game');
  lobbyView.hidden = true;
  caroView.hidden = false;
  window.scrollTo({ top: 0 });
}

[playCaroBtn, heroPlayBtn].forEach((btn) => {
  btn?.addEventListener('click', () => {
    sound.playUiTap();
    showCaro();
  });
});

backToLobbyBtn.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

brandHomeBtn.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

soundToggleBtn.addEventListener('click', () => {
  const nextMuted = !sound.isMuted();
  sound.setMuted(nextMuted);
  soundToggleBtn.setAttribute('aria-pressed', String(nextMuted));
  soundToggleBtn.setAttribute('aria-label', nextMuted ? 'Bật âm thanh' : 'Tắt âm thanh');
  soundToggleBtn.querySelector('.icon-sound-on').hidden = nextMuted;
  soundToggleBtn.querySelector('.icon-sound-off').hidden = !nextMuted;
  if (!nextMuted) sound.playUiTap();
});

updateTopbarStatus();

// Auto-join room if opened via ?room=CODE invite link
const params = new URLSearchParams(window.location.search);
const inviteRoom = params.get('room');
if (inviteRoom) {
  showCaro();
  caroController.joinRoomFromUrl(inviteRoom);
}
