import { CONFIG } from './config.js';
import { Camera } from './camera.js';
import { GestureDetector } from './gesture-detector.js';
import { AnimationPlayer } from './animation-player.js';

const el = {
  stage: document.getElementById('stage'),
  coverCanvas: document.getElementById('coverCanvas'),
  coverVideo: document.getElementById('coverVideo'),
  introVideo: document.getElementById('introVideo'),
  loopVideo: document.getElementById('loopVideo'),
  caption: document.getElementById('stageCaption'),
  controls: document.getElementById('controls'),
  stopButton: document.getElementById('stopButton'),
  testButton: document.getElementById('testButton'),
  debugToggle: document.getElementById('debugToggle'),
  status: document.getElementById('status'),
  badge: document.getElementById('gestureBadge'),
  gestureLabel: document.getElementById('gestureLabel'),
  gestureRatio: document.getElementById('gestureRatio'),
  cameraPreview: document.getElementById('cameraPreview'),
  video: document.getElementById('camera'),
  body: document.body,
  auido: document.getElementById('audio'),
};

const CAPTIONS = {
  idle: '缓慢在镜头前捏住手指然后快速松开',
  intro: '惊喜揭晓中…',
  loop: '循环播放中 ✦',
  returned: '捏住手指贴贴',
};

let userHasTapped = false;

function getCaption(state) {
  if (state === 'idle' && !userHasTapped) return '点击屏幕';
  return CAPTIONS[state] || '';
}

function syncCaption() {
  el.caption.textContent = getCaption(player.state);
}

const camera = new Camera(el.video, el.cameraPreview);
const detector = new GestureDetector(CONFIG.gesture);
const player = new AnimationPlayer(
  el.stage,
  { cover: el.coverVideo, coverCanvas: el.coverCanvas, intro: el.introVideo, loop: el.loopVideo },
  (state) => {
    el.caption.textContent = getCaption(state);
    if (state === 'returned') handleReturned();
  },
  (error, video) => {
    const name = (error && error.name) || 'Error';
    const msg = (error && error.message) || String(error);
    const which = video === el.introVideo ? 'intro' : (video === el.coverVideo ? 'cover' : 'video');
    setStatus(`视频播放失败(${which}): ${name}: ${msg}`, true);
  },
).init();

syncCaption();

let hasUnpinched = false;
let hasReachedFullPinch = false;
let introLocked = false;
let debugVisible = false;

function setStatus(text, isError) {
  el.status.textContent = text;
  el.status.classList.toggle('is-error', Boolean(isError));
}

function setBadge(state, text, suffix) {
  el.badge.dataset.state = state;
  el.gestureLabel.textContent = text;
  el.gestureRatio.textContent = suffix || '';
}

function applyDebugVisibility() {
  el.controls.hidden = !debugVisible;
  el.cameraPreview.hidden = !debugVisible || !camera.stream;
  el.stopButton.hidden = !camera.stream;
  el.debugToggle.setAttribute('aria-expanded', String(debugVisible));
  el.debugToggle.setAttribute('aria-label', debugVisible ? '关闭调试模式' : '打开调试模式');
  el.debugToggle.title = debugVisible ? '关闭调试模式' : '打开调试模式';
}

function toggleDebug() {
  debugVisible = !debugVisible;
  applyDebugVisibility();
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getCoverProgress(ratio) {
  const openRatio = CONFIG.gesture.coverOpenRatio ?? CONFIG.gesture.pinchExitRatio;
  const pinchRatio = CONFIG.gesture.coverPinchRatio ?? CONFIG.gesture.pinchEnterRatio;
  const range = openRatio - pinchRatio;
  if (!(range > 0)) return 0;
  return clamp((openRatio - ratio) / range, 0, 1);
}

function updateCoverScrub(info) {
  if (hasUnpinched) return;
  if (player.state !== 'idle' && player.state !== 'returned') return;
  if (!info.handDetected || info.ratio == null) return;
  const progress = getCoverProgress(info.ratio);
  player.setCoverProgress(progress);
  if (progress >= 1) hasReachedFullPinch = true;
}

function handleGestureStatus(info) {
  updateCoverScrub(info);

  if (!info.handDetected || info.ratio == null) {
    setBadge('idle', '未检测到手');
    return;
  }

  if (introLocked) {
    const progress = Math.round(getCoverProgress(info.ratio) * 100);
    setBadge(info.state, '已结束 · 仅预览手势', '比值 ' + info.ratio.toFixed(2) + ' / 进度 ' + progress + '%');
    return;
  }

  if (hasUnpinched) {
    setBadge('unpinched', '松开成功 ✦', '比值 ' + info.ratio.toFixed(2));
    return;
  }

  const progress = Math.round(getCoverProgress(info.ratio) * 100);
  const ratioText = '比值 ' + info.ratio.toFixed(2) + ' / 进度 ' + progress + '%';
  const labels = {
    searching: hasReachedFullPinch ? '已到最后一帧 · 松开进入动画' : '已检测到手 · 捏合控制进度',
    pinched: '已完全捏合 · 现在松开',
    unpinched: '松开成功 ✦',
  };
  setBadge(info.state, labels[info.state] || labels.searching, ratioText);
}

function turnOffLight() {
  el.body.classList.add('lights-out');
  el.body.style.background = 'black';
  el.introVideo.style.background = 'black';
  if (el.loopVideo) el.loopVideo.style.background = 'black';

  // 关灯后把文字切换为对应亮色，调试面板也一起切成暗色以保证可读性
  el.body.style.setProperty('--ink', '#f4f1e8');
  el.body.style.setProperty('--muted', 'rgba(244, 241, 232, 0.64)');
  el.body.style.setProperty('--hairline', 'rgba(244, 241, 232, 0.28)');
  el.body.style.setProperty('--panel-bg', 'rgba(0, 0, 0, 0.86)');
  el.body.style.setProperty('--badge-bg', 'rgba(255, 255, 255, 0.08)');
  el.body.style.setProperty('--dot-idle', '#777777');
  el.body.style.setProperty('--dot-hand', '#bbbbbb');
  el.body.style.setProperty('--dot-active', '#ffffff');
}
let videosPrimed = false;

async function primeVideos() {
  if (videosPrimed) return;
  videosPrimed = true;

  const videos = [el.coverVideo, el.introVideo, el.loopVideo].filter(Boolean);
  const started = [];

  // 在同一个用户手势 tick 内同步触发所有 play()，避免 await 后丢失手势上下文
  for (const video of videos) {
    if (!video.paused && !video.ended) continue;
    try {
      video.muted = true;
      const p = video.play();
      started.push({ media: video, p, kind: 'video' });
    } catch (_) {
      videosPrimed = false;
    }
  }

  // 同一手势里解锁音频（只用 mp3 这一条音频源）
  const audio = el.auido;
  if (audio && audio.paused) {
    try {
      const p = audio.play();
      started.push({ media: audio, p, kind: 'audio' });
    } catch (_) {
      videosPrimed = false;
    }
  }

  for (const { media, p, kind } of started) {
    try {
      if (p && typeof p.then === 'function') await p;
    } catch (_) {
      // 没有真实用户手势时 iOS 可能拒绝；下次交互再试
      videosPrimed = false;
    }

    try {
      if (kind === 'audio') {
        media.pause();
        try { media.currentTime = 0; } catch (_) {}
      } else if (media === el.coverVideo) {
        media.pause();
      } else if (player.state !== 'intro' && player.state !== 'loop') {
        media.pause();
        try { media.currentTime = 0; } catch (_) {}
      }
    } catch (_) {}
  }

  // prime 过程可能把封面时间推进，交还给 player 恢复到当前目标帧
  try { player.syncCoverFrame(); } catch (_) {}
}

function installVideoPrime() {
  const once = () => {
    if (!userHasTapped) {
      userHasTapped = true;
      syncCaption();
    }
    void primeVideos();
  };
  document.addEventListener('pointerdown', once, { passive: true });
  document.addEventListener('touchstart', once, { passive: true });
  document.addEventListener('keydown', once);
}

function playMusic() {
  const p = el.auido.play();
  if (p && typeof p.catch === 'function') {
    p.catch((error) => {
      if (error && error.name !== 'AbortError') {
        console.error('音频播放失败:', error);
        setStatus('音频播放失败: ' + ((error && error.name) || 'Error') + '（可再点一次屏幕解锁）', true);
      }
    });
  }
}

function stopMusic() {
  el.auido.pause();
  try { el.auido.currentTime = 0; } catch (_) {}
}

function turnOnLight() {
  el.body.classList.remove('lights-out');
  el.body.style.background = '';
  el.introVideo.style.background = '';
  if (el.loopVideo) el.loopVideo.style.background = '';

  ['--ink', '--muted', '--hairline', '--panel-bg', '--badge-bg', '--dot-idle', '--dot-hand', '--dot-active']
    .forEach((name) => el.body.style.removeProperty(name));
}

async function startPreviewAfterReturn() {
  detector.stop();
  camera.stop();
  try {
    await camera.start();
    void primeVideos();
    applyDebugVisibility();
    await detector.load();
    detector.start(camera.video, {
      mode: 'pinch',
      onPinch: () => {
        if (introLocked) return;
      },
      onUnpinch: () => {
        if (introLocked) return;
      },
      onStatus: handleGestureStatus,
      onError: (error) => {
        const text = (error && error.message) || String(error);
        setStatus('手势识别出现问题：' + text, true);
      },
    });
    setStatus('已回到初始状态：可以继续捏合预览，不会再进入动画');
    setBadge('idle', '已结束 · 仅预览手势');
  } catch (error) {
    console.error(error);
    setStatus('已回到初始状态（摄像头不可用）', true);
    setBadge('idle', '已结束');
  }
}

function handleReturned() {
  turnOnLight();
  stopMusic();
  introLocked = true;
  hasUnpinched = false;
  hasReachedFullPinch = false;
  setStatus('已回到初始状态');
  setBadge('idle', '已结束');
  void startPreviewAfterReturn();
}
async function startSession() {
  hasUnpinched = false;
  hasReachedFullPinch = false;
  introLocked = false;
  player.reset();
  applyDebugVisibility();
  setStatus('正在请求摄像头权限…');

  try {
    await camera.start();
    void primeVideos();
    applyDebugVisibility();
    setStatus('摄像头已开启，正在加载手势识别模型…');
    await detector.load();
    detector.start(camera.video, {
      mode: 'pinch',
      onPinch: () => {
        if (hasUnpinched || introLocked) return;
        hasReachedFullPinch = true;
        player.setCoverProgress(1);
        setStatus('已完全捏合：松开后进入动画');
      },
      onUnpinch: () => {
        if (hasUnpinched || introLocked) return;
        if (!hasReachedFullPinch) return;
        hasUnpinched = true;
        player.playOnce();
        turnOffLight();
        playMusic();
        setStatus('已识别松开手势，正在播放动画');
        if (CONFIG.gesture.stopCameraAfterTrigger) {
          detector.stop();
          camera.stop();
          applyDebugVisibility();
          setBadge('unpinched', '识别完成 · 摄像头已关闭');
        }
      },
      onStatus: handleGestureStatus,
      onError: (error) => {
        const text = (error && error.message) || String(error);
        setStatus('手势识别出现问题：' + text + '。若持续出现，请刷新页面。', true);
      },
    });

    setStatus('已就绪：先捏合拇指与食指，再松开即可触发动画');
    setBadge('idle', '未检测到手');
  } catch (error) {
    console.error(error);
    setStatus(Camera.describeError(error), true);
    setBadge('idle', '未检测到手');
    camera.stop();
    applyDebugVisibility();
  }
}

el.stopButton.addEventListener('click', () => {
  detector.stop();
  camera.stop();
  setBadge('idle', '未检测到手');
  setStatus('摄像头已关闭');
  applyDebugVisibility();
});

el.testButton.addEventListener('click', () => {
  if (player.state === 'returned') return;
  if (player.playOnce()) {
    hasUnpinched = true;
    turnOffLight();
    playMusic();
    setStatus('手动测试：动画已启动');
  }
});

el.debugToggle.addEventListener('click', toggleDebug);

window.addEventListener('keydown', (event) => {
  if (event.key !== 't' && event.key !== 'T') return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  toggleDebug();
});

window.addEventListener('pagehide', () => {
  detector.stop();
  camera.stop();
});

installVideoPrime();
startSession();
