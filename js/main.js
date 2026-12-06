import { CONFIG } from './config.js';
import { Camera } from './camera.js';
import { GestureDetector } from './gesture-detector.js';
import { AnimationPlayer } from './animation-player.js';

const el = {
  stage: document.getElementById('stage'),
  coverVideo: document.getElementById('coverVideo'),
  introVideo: document.getElementById('introVideo'),
  caption: document.getElementById('stageCaption'),
  controls: document.getElementById('controls'),
  stopButton: document.getElementById('stopButton'),
  testButton: document.getElementById('testButton'),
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
};

let idleCaption = CAPTIONS.idle;
let hasCompletedIntro = false;

const camera = new Camera(el.video, el.cameraPreview);
const detector = new GestureDetector(CONFIG.gesture);
const player = new AnimationPlayer(
  el.stage,
  { cover: el.coverVideo, intro: el.introVideo },
  (state) => {
    if (state === 'idle' && hasUnpinched && !hasCompletedIntro) {
      hasCompletedIntro = true;
      idleCaption = '捏住手指贴贴';
    }
    el.caption.textContent = state === 'idle' ? idleCaption : (CAPTIONS[state] || '');
    if (state === 'idle') restoreStartState();
  },
).init();

let hasUnpinched = false;
let hasReachedFullPinch = false;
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
  if (hasUnpinched || player.state !== 'idle') return;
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
function playMusic() {
  el.auido.play();
}

function restoreVisualState() {
  el.body.classList.remove('lights-out');
  el.body.style.background = '';
  el.introVideo.style.background = '';

  ['--ink', '--muted', '--hairline', '--panel-bg', '--badge-bg', '--dot-idle', '--dot-hand', '--dot-active']
    .forEach((name) => el.body.style.removeProperty(name));
}

async function restoreStartState() {
  restoreVisualState();
  hasUnpinched = false;
  hasReachedFullPinch = false;

  // 首次初始化时由 startSession() 负责启动；仅在 intro 播放完成后才回到开头并重新启用手势
  if (!hasCompletedIntro) return;

  idleCaption = '捏住手指贴贴';
  el.caption.textContent = idleCaption;

  detector.stop();
  camera.stop();
  applyDebugVisibility();
  setStatus('已回到开头：捏合手指控制封面，完全捏合后松开再次播放');

  try {
    await camera.start();
    applyDebugVisibility();
    setStatus('摄像头已开启，正在加载手势识别模型…');
    await detector.load();
    detector.start(camera.video, {
      mode: 'pinch',
      onPinch: () => {
        if (hasUnpinched) return;
        hasReachedFullPinch = true;
        player.setCoverProgress(1);
        setStatus('已完全捏合：松开后进入动画');
      },
      onUnpinch: () => {
        if (hasUnpinched) return;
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
    setStatus('已就绪：捏合手指控制封面，完全捏合后松开播放动画');
    setBadge('idle', '未检测到手');
  } catch (error) {
    console.error(error);
    setStatus(Camera.describeError(error), true);
    setBadge('idle', '未检测到手');
    camera.stop();
    applyDebugVisibility();
  }
}
async function startSession() {
  hasUnpinched = false;
  hasReachedFullPinch = false;
  player.reset();
  applyDebugVisibility();
  setStatus('正在请求摄像头权限…');

  try {
    await camera.start();
    applyDebugVisibility();
    setStatus('摄像头已开启，正在加载手势识别模型…');
    await detector.load();
    detector.start(camera.video, {
      mode: 'pinch',
      onPinch: () => {
        if (hasUnpinched) return;
        hasReachedFullPinch = true;
        player.setCoverProgress(1);
        setStatus('已完全捏合：松开后进入动画');
      },
      onUnpinch: () => {
        if (hasUnpinched) return;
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
  if (player.playOnce()) {
    hasUnpinched = true;
    turnOffLight();
    playMusic();
    setStatus('手动测试：动画已启动');
  }
});

window.addEventListener('keydown', (event) => {
  if (event.key !== 't' && event.key !== 'T') return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  debugVisible = !debugVisible;
  applyDebugVisibility();
});

window.addEventListener('pagehide', () => {
  detector.stop();
  camera.stop();
});

startSession();
