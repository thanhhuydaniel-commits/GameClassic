import './styles/tokens.css';
import './styles/base.css';
import './styles/app.css';

import { isFirebaseConfigured } from './core/firebase.js';
import { sound } from './core/sound.js';
import { CaroController } from './games/caro/caroController.js';
import { ShooterController } from './games/shooter/shooterController.js';
import { ChessController } from './games/chess/chessController.js';
import { BomberController } from './games/bomber/bomberController.js';
import { BattleshipController } from './games/battleship/battleshipController.js';
import { GolfController } from './games/golf/golfController.js';
import { ParkController } from './games/park/parkController.js';

const lobbyView = document.getElementById('lobby-view');
const caroView = document.getElementById('caro-view');
const shooterView = document.getElementById('shooter-view');
const chessView = document.getElementById('chess-view');
const bomberView = document.getElementById('bomber-view');
const battleshipView = document.getElementById('battleship-view');
const golfView = document.getElementById('golf-view');
const parkView = document.getElementById('park-view');

const playCaroBtn = document.getElementById('play-caro-btn');
const heroPlayBtn = document.getElementById('hero-play-btn');
const backToLobbyBtn = document.getElementById('back-to-lobby-btn');

const playShooterBtn = document.getElementById('play-shooter-btn');
const shooterBackToLobbyBtn = document.getElementById('shooter-back-to-lobby-btn');

const playChessBtn = document.getElementById('play-chess-btn');
const chessBackToLobbyBtn = document.getElementById('chess-back-to-lobby-btn');

const playBomberBtn = document.getElementById('play-bomber-btn');
const bomberBackToLobbyBtn = document.getElementById('bomber-back-to-lobby-btn');

const playBattleshipBtn = document.getElementById('play-battleship-btn');
const bsBackToLobbyBtn = document.getElementById('bs-back-to-lobby-btn');

const playGolfBtn = document.getElementById('play-golf-btn');
const golfBackToLobbyBtn = document.getElementById('golf-back-to-lobby-btn');

const playParkBtn = document.getElementById('play-park-btn');
const parkBackToLobbyBtn = document.getElementById('park-back-to-lobby-btn');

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
const chessController = new ChessController({ onToast: showToast });
const bomberController = new BomberController({ onToast: showToast });
const battleshipController = new BattleshipController({ onToast: showToast });
const golfController = new GolfController({ onToast: showToast });
const parkController = new ParkController({ onToast: showToast });

function showLobby() {
  caroController.leaveOnlineRoom(true);
  shooterController.leaveOnlineRoom(true);
  chessController.leaveOnlineRoom(true);
  bomberController.leaveOnlineRoom(true);
  battleshipController.leaveOnlineRoom(true);
  golfController.leaveOnlineRoom(true);
  parkController.leaveOnlineRoom(true);
  document.body.classList.remove('is-playing-game');
  caroView.hidden = true;
  shooterView.hidden = true;
  chessView.hidden = true;
  bomberView.hidden = true;
  battleshipView.hidden = true;
  golfView.hidden = true;
  parkView.hidden = true;
  lobbyView.hidden = false;
  window.scrollTo({ top: 0 });
}

function showCaro() {
  shooterController.leaveOnlineRoom(true);
  chessController.leaveOnlineRoom(true);
  bomberController.leaveOnlineRoom(true);
  battleshipController.leaveOnlineRoom(true);
  golfController.leaveOnlineRoom(true);
  parkController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  shooterView.hidden = true;
  chessView.hidden = true;
  bomberView.hidden = true;
  battleshipView.hidden = true;
  golfView.hidden = true;
  parkView.hidden = true;
  caroView.hidden = false;
  caroController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

function showShooter() {
  caroController.leaveOnlineRoom(true);
  chessController.leaveOnlineRoom(true);
  bomberController.leaveOnlineRoom(true);
  battleshipController.leaveOnlineRoom(true);
  golfController.leaveOnlineRoom(true);
  parkController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  caroView.hidden = true;
  chessView.hidden = true;
  bomberView.hidden = true;
  battleshipView.hidden = true;
  golfView.hidden = true;
  parkView.hidden = true;
  shooterView.hidden = false;
  shooterController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

function showChess() {
  caroController.leaveOnlineRoom(true);
  shooterController.leaveOnlineRoom(true);
  bomberController.leaveOnlineRoom(true);
  battleshipController.leaveOnlineRoom(true);
  golfController.leaveOnlineRoom(true);
  parkController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  caroView.hidden = true;
  shooterView.hidden = true;
  bomberView.hidden = true;
  battleshipView.hidden = true;
  golfView.hidden = true;
  parkView.hidden = true;
  chessView.hidden = false;
  chessController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

function showBomber() {
  caroController.leaveOnlineRoom(true);
  shooterController.leaveOnlineRoom(true);
  chessController.leaveOnlineRoom(true);
  battleshipController.leaveOnlineRoom(true);
  golfController.leaveOnlineRoom(true);
  parkController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  caroView.hidden = true;
  shooterView.hidden = true;
  chessView.hidden = true;
  battleshipView.hidden = true;
  golfView.hidden = true;
  parkView.hidden = true;
  bomberView.hidden = false;
  bomberController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

function showBattleship() {
  caroController.leaveOnlineRoom(true);
  shooterController.leaveOnlineRoom(true);
  chessController.leaveOnlineRoom(true);
  bomberController.leaveOnlineRoom(true);
  golfController.leaveOnlineRoom(true);
  parkController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  caroView.hidden = true;
  shooterView.hidden = true;
  chessView.hidden = true;
  bomberView.hidden = true;
  golfView.hidden = true;
  parkView.hidden = true;
  battleshipView.hidden = false;
  battleshipController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

function showGolf() {
  caroController.leaveOnlineRoom(true);
  shooterController.leaveOnlineRoom(true);
  chessController.leaveOnlineRoom(true);
  bomberController.leaveOnlineRoom(true);
  battleshipController.leaveOnlineRoom(true);
  parkController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  caroView.hidden = true;
  shooterView.hidden = true;
  chessView.hidden = true;
  bomberView.hidden = true;
  battleshipView.hidden = true;
  parkView.hidden = true;
  golfView.hidden = false;
  golfController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

function showPark() {
  caroController.leaveOnlineRoom(true);
  shooterController.leaveOnlineRoom(true);
  chessController.leaveOnlineRoom(true);
  bomberController.leaveOnlineRoom(true);
  battleshipController.leaveOnlineRoom(true);
  golfController.leaveOnlineRoom(true);
  lobbyView.hidden = true;
  caroView.hidden = true;
  shooterView.hidden = true;
  chessView.hidden = true;
  bomberView.hidden = true;
  battleshipView.hidden = true;
  golfView.hidden = true;
  parkView.hidden = false;
  parkController.openSetupScreen();
  window.scrollTo({ top: 0 });
}

playCaroBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showCaro();
});

heroPlayBtn?.addEventListener('click', () => {
  sound.playUiTap();
  const openers = [showCaro, showShooter, showChess, showBomber, showBattleship, showGolf, showPark];
  openers[Math.floor(Math.random() * openers.length)]();
});

playShooterBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showShooter();
});

playChessBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showChess();
});

playBomberBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showBomber();
});

playBattleshipBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showBattleship();
});

playGolfBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showGolf();
});

playParkBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showPark();
});

backToLobbyBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

shooterBackToLobbyBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

chessBackToLobbyBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

bomberBackToLobbyBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

bsBackToLobbyBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

golfBackToLobbyBtn?.addEventListener('click', () => {
  sound.playUiTap();
  showLobby();
});

parkBackToLobbyBtn?.addEventListener('click', () => {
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

// Deep-link invite support for Caro, Shooter, Chess, Bomber, Battleship, and Golf (?game=golf&room=CODE)
const params = new URLSearchParams(window.location.search);
const inviteRoom = params.get('room');
const inviteGame = params.get('game');
if (inviteRoom) {
  if (inviteGame === 'shooter') {
    showShooter();
    shooterController.joinRoomFromUrl(inviteRoom);
  } else if (inviteGame === 'chess') {
    showChess();
    chessController.joinRoomFromUrl(inviteRoom);
  } else if (inviteGame === 'bomber') {
    showBomber();
    bomberController.joinRoomFromUrl(inviteRoom);
  } else if (inviteGame === 'battleship') {
    showBattleship();
    battleshipController.joinRoomFromUrl(inviteRoom);
  } else if (inviteGame === 'golf') {
    showGolf();
    golfController.joinRoomFromUrl(inviteRoom);
  } else if (inviteGame === 'park') {
    showPark();
    parkController.joinRoomFromUrl(inviteRoom);
  } else {
    showCaro();
    caroController.joinRoomFromUrl(inviteRoom);
  }
}
