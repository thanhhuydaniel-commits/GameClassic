import './styles/tokens.css';
import './styles/base.css';
import './styles/app.css';

import { isFirebaseConfigured } from './core/firebase.js';
import { sound } from './core/sound.js';
import { CaroController } from './games/caro/caroController.js';
import { ShooterController } from './games/shooter/shooterController.js';

const lobbyView = document.getElementById('lobby-view');
const caroView = document.getElementById('caro-view');
const shooterView = document.getElementById('shooter-view');

const playCaroBtn = document.getElementById('play-caro-btn');
const heroPlayBtn = document.getElementById('hero-play-btn');
const backToLobbyBtn = document.getElementById('back-to-lobby-btn');

const playShooterBtn = document.getElementById('play-shooter-btn');
const shooterBackToLobbyBtn = document.getElementById('shooter-back-to-lobby-btn');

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
const shooterController = new ShooterController({ onToast: showToast });

function showLobby() {
  caroController.leaveOnlineRoom(true);
  shooterController.leaveOnlineRoom(true);
  document.body.classList.remove('is-playing-game');
  caroView.hidden = true;
  shooterView.hidden = true;
  lobbyView.hidden = false;
  window.scrollTo({ top: 0 });
}

function showCaro() {
  shooterController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  shooterView.hidden = true;
  caroView.hidden = false;
  caroController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

function showShooter() {
  caroController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  caroView.hidden = true;
  shooterView.hidden = false;
  shooterController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

[playCaroBtn, heroPlayBtn].forEach((btn) => {
  btn?.addEventListener('click', () => {
    sound.playUiTap();
    showCaro();
  });
});

playShooterBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showShooter();
});

backToLobbyBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

shooterBackToLobbyBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

brandHomeBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

soundToggleBtn?.addEventListener('click', () => {
  const nextMuted = !sound.isMuted();
  sound.setMuted(nextMuted);
  soundToggleBtn.setAttribute('aria-pressed', String(nextMuted));
  soundToggleBtn.setAttribute('aria-label', nextMuted ? 'Bật âm thanh' : 'Tắt âm thanh');
  soundToggleBtn.querySelector('.icon-sound-on').hidden = nextMuted;
  soundToggleBtn.querySelector('.icon-sound-off').hidden = !nextMuted;
  if (!nextMuted) sound.playUiTap();
});

updateTopbarStatus();

// Deep-link invite support for both Caro (?room=CODE) and Shooter (?game=shooter&room=CODE)
const params = new URLSearchParams(window.location.search);
const inviteRoom = params.get('room');
const inviteGame = params.get('game');
if (inviteRoom) {
  if (inviteGame === 'shooter') {
    showShooter();
    shooterController.joinRoomFromUrl(inviteRoom);
  } else {
    showCaro();
    caroController.joinRoomFromUrl(inviteRoom);
  }
}
