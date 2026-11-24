import { CONFIG } from './config.js';
import { Camera } from './camera.js';
import { GestureDetector } from './gesture-detector.js';
import { AnimationPlayer } from './animation-player.js';

const el = {
  stage: document.getElementById('stage'),
  gift: document.getElementById('gift'),
  final: document.getElementById('final'),
  caption: document.getElementById('stageCaption'),
  startButton: document.getElementById('startButton'),
  stopButton: document.getElementById('stopButton'),
  testButton: document.getElementById('testButton'),
  testFinalButton: document.getElementById('testFinalButton'),
  status: document.getElementById('status'),
  badge: document.getElementById('gestureBadge'),
  gestureLabel: document.getElementById('gestureLabel'),
  gestureRatio: document.getElementById('gestureRatio'),
  blowHint: document.getElementById('blowHint'),
  holdFill: document.getElementById('holdFill'),
  cameraPreview: document.getElementById('cameraPreview'),
  video: document.getElementById('camera'),
};

const CAPTIONS = {
  idle: '静候你的手势…',
  intro: '惊喜揭晓中…',
  loop: '循环播放中 ✦',
  finalIntro: '吹气成功，惊喜继续…',
  finalLoop: '第二段循环播放中 ✦',
};

const camera = new Camera(el.video, el.cameraPreview);
const detector = new GestureDetector(CONFIG.gesture);
const player = new AnimationPlayer(el.stage, el.gift, el.final, (state) => {
  el.caption.textContent = CAPTIONS[state] || '';
}).init(CONFIG);

// 两阶段各只触发一次；重新点击“开启摄像头”会开启新一轮会话
let hasUnpinched = false;
let hasBlown = false;

function setStatus(text, isError) {
  el.status.textContent = text;
  el.status.classList.toggle('is-error', Boolean(isError));
}

function setBadge(state, text, suffix) {
  el.badge.dataset.state = state;
  el.gestureLabel.textContent = text;
  el.gestureRatio.textContent = suffix || '';
}

function setBusy(busy) {
  el.startButton.disabled = busy;
  el.startButton.textContent = busy ? '正在准备…' : (camera.stream ? '重新开启摄像头' : '开启摄像头');
  el.stopButton.hidden = !camera.stream;
}

function showBlowHint(show) {
  el.blowHint.hidden = !show;
  if (show) el.holdFill.style.width = '0%';
}

function handleGestureStatus(info) {
  if (info.mode === 'tube') {
    el.holdFill.style.width = Math.round(info.progress * 100) + '%';
    if (!info.handDetected) {
      setBadge('idle', '未检测到手');
    } else if (info.state === 'blown' || hasBlown) {
      setBadge('unpinched', '已识别吹气 ✦');
    } else if (info.state === 'holding') {
      const seconds = (info.progress * CONFIG.gesture.tubeHoldMs / 1000).toFixed(1);
      setBadge('hand', '保持筒状…', seconds + 's / 3s');
    } else {
      setBadge('hand', '请做筒状：食指拇指捏合，三指伸直并拢');
    }
    return;
  }

  if (!info.handDetected || info.ratio == null) {
    setBadge('idle', '未检测到手');
    return;
  }
  const labels = {
    searching: '已检测到手 · 请捏合',
    pinched: '已捏合 · 现在松开',
    unpinched: '松开成功 ✦',
  };
  setBadge(info.state, labels[info.state] || labels.searching, '距离比 ' + info.ratio.toFixed(2));
}

el.startButton.addEventListener('click', async () => {
  hasUnpinched = false;
  hasBlown = false;
  showBlowHint(false);
  player.reset();
  setBusy(true);
  setStatus('正在请求摄像头权限…');

  try {
    await camera.start();
    setStatus('摄像头已开启，正在加载手势识别模型…');
    await detector.load();

    detector.start(camera.video, {
      mode: 'pinch',
      onUnpinch: () => {
        if (hasUnpinched) return;
        hasUnpinched = true;
        player.playOnce();
        // 继续识别，切换到“吹屏幕”代理手势：单手筒状
        detector.setMode('tube');
        showBlowHint(true);
        setStatus('请对着屏幕吹气：食指与拇指捏合，其余三指伸直并拢，保持 3 秒');
        setBusy(false);
      },
      onTube: () => {
        if (hasBlown) return;
        hasBlown = true;
        player.playFinal();
        showBlowHint(false);
        detector.stop();
        if (CONFIG.gesture.stopCameraAfterBlow) camera.stop();
        setBadge('unpinched', '吹气已识别 · 识别已关闭');
        setStatus('已识别吹气，正在播放第二段动画');
        setBusy(false);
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
  } finally {
    setBusy(false);
  }
});

el.stopButton.addEventListener('click', () => {
  detector.stop();
  camera.stop();
  showBlowHint(false);
  setBadge('idle', '未检测到手');
  setStatus('摄像头已关闭');
  setBusy(false);
});

// 无摄像头时也能验证动画流程
el.testButton.addEventListener('click', () => {
  if (player.playOnce()) setStatus('手动测试：第一段动画已启动');
});
el.testFinalButton.addEventListener('click', () => {
  if (player.playFinal()) {
    showBlowHint(false);
    setStatus('手动测试：第二段动画已启动');
  }
});

window.addEventListener('pagehide', () => {
  detector.stop();
  camera.stop();
});
