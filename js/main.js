import { CONFIG } from './config.js';
import { Camera } from './camera.js';
import { GestureDetector } from './gesture-detector.js';
import { AnimationPlayer } from './animation-player.js';

const el = {
  stage: document.getElementById('stage'),
  gift: document.getElementById('gift'),
  final: document.getElementById('final'),
  scrub: document.getElementById('scrub'),
  scrubLabel: document.getElementById('scrubLabel'),
  climax: document.getElementById('climax'),
  caption: document.getElementById('stageCaption'),
  controls: document.getElementById('controls'),
  stopButton: document.getElementById('stopButton'),
  testButton: document.getElementById('testButton'),
  testFinalButton: document.getElementById('testFinalButton'),
  testScrubButton: document.getElementById('testScrubButton'),
  scrubControl: document.getElementById('scrubControl'),
  scrubSlider: document.getElementById('scrubSlider'),
  scrubValue: document.getElementById('scrubValue'),
  testClimaxButton: document.getElementById('testClimaxButton'),
  status: document.getElementById('status'),
  badge: document.getElementById('gestureBadge'),
  gestureLabel: document.getElementById('gestureLabel'),
  gestureRatio: document.getElementById('gestureRatio'),
  blowHint: document.getElementById('blowHint'),
  holdFill: document.getElementById('holdFill'),
  originHint: document.getElementById('originHint'),
  cameraPreview: document.getElementById('cameraPreview'),
  video: document.getElementById('camera'),
};

const CAPTIONS = {
  idle: '静候你的手势…',
  intro: '惊喜揭晓中…',
  loop: '循环播放中 ✦',
  finalIntro: '吹气成功，惊喜继续…',
  finalLoop: '第二段循环播放中 ✦',
  scrub: '移动捏合点，控制第三段动画…',
  climax: '距离已达上限，精彩继续…',
  endLoop: '第五段循环播放中 ✦',
};

const camera = new Camera(el.video, el.cameraPreview);
const detector = new GestureDetector(CONFIG.gesture);
const player = new AnimationPlayer(
  el.stage, el.gift, el.final, el.scrub, el.climax,
  (state) => { el.caption.textContent = CAPTIONS[state] || ''; },
  {
    scrubLabel: el.scrubLabel,
    scrubDurationMs: CONFIG.animation.scrubDurationMs,
    rewindDurationMs: CONFIG.animation.rewindDurationMs,
  },
).init(CONFIG);

// 每个关键节点只触发一次
let hasUnpinched = false;
let hasBlown = false;
let trackingEnabled = false; // 松开捏合后暂停距离跟踪，直到重新捏合设定新原点
let hasBeyondMax = false;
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

/** 按 T 显示/隐藏调试面板、状态栏与摄像头小窗 */
function applyDebugVisibility() {
  el.controls.hidden = !debugVisible;
  el.cameraPreview.hidden = !debugVisible || !camera.stream;
  el.stopButton.hidden = !camera.stream;
}

function showBlowHint(show) {
  el.blowHint.hidden = !show;
  if (show) el.holdFill.style.width = '0%';
}

function showOriginHint(show) {
  el.originHint.hidden = !show;
}

function showScrubControl(show) {
  el.scrubControl.hidden = !show;
  if (show) {
    el.scrubSlider.value = '0';
    el.scrubValue.textContent = '0%';
  }
}

function handleGestureStatus(info) {
  if (info.mode === 'origin') {
    if (!info.handDetected) {
      setBadge('idle', '未检测到手', trackingEnabled ? '距离保持' : '');
    } else if (hasBeyondMax || info.state === 'beyondMax') {
      setBadge('unpinched', '已超过最大距离 ✦');
    } else if (info.state === 'originReleased') {
      setBadge('idle', '已松开 · 等待重新捏合');
    } else if (!info.ready) {
      setBadge('hand', '请松开后再捏合，设定原点');
    } else if (info.state === 'originReady' || info.progress < 0.01) {
      setBadge('pinched', '原点已记录 · 现在移动捏合点', '距离 0%');
    } else {
      const percent = Math.round(info.progress * 100);
      setBadge('tracking', '正在驱动第三段动画', '距离 ' + percent + '%');
    }
    return;
  }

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
      setBadge('hand', '请做筒状：拇指食指捏合，四指卷曲');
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

/** 页面加载即自动请求摄像头权限并开始识别，无需点击按钮 */
async function startSession() {
  hasUnpinched = false;
  hasBlown = false;
  trackingEnabled = false;
  hasBeyondMax = false;
  showBlowHint(false);
  showOriginHint(false);
  showScrubControl(false);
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
      onUnpinch: () => {
        if (hasUnpinched) return;
        hasUnpinched = true;
        player.playOnce();
        // 继续识别，切换到“吹屏幕”代理手势：单手筒状
        detector.setMode('tube');
        showBlowHint(true);
        setStatus('请对着屏幕吹气：拇指与食指捏合成筒口，四指卷曲围成筒，保持 3 秒');
      },
      onTube: () => {
        if (hasBlown) return;
        hasBlown = true;
        player.playFinal();
        showBlowHint(false);
        // 第二阶段不再关闭摄像头：第三阶段仍需要识别捏合点与距离
        showOriginHint(true);
        detector.setMode('origin');
        setBadge('hand', '请松开后再捏合，设定原点');
        setStatus('请捏合拇指与食指设定原点，然后移动捏合点控制第三段动画');
      },
      onOrigin: () => {
        if (hasBeyondMax) return;
        trackingEnabled = true;
        showOriginHint(false);
        // 重新捏合会以新位置为原点，因此这里会重置进度并取消可能的倒退动画
        player.startScrub();
        setStatus('原点已记录：移动捏合点，离原点越远动画越往后');
      },
      onOriginRelease: () => {
        if (hasBeyondMax) return;
        trackingEnabled = false;
        player.rewindScrub();
        el.caption.textContent = '已松开，动画倒退到起点…';
        setBadge('idle', '已松开 · 等待重新捏合');
        setStatus('已松开捏合：动画倒退到首帧，请重新捏合以新位置设定原点');
      },
      onTrack: (progress) => {
        if (!trackingEnabled || hasBeyondMax) return;
        player.setScrubProgress(progress);
      },
      onBeyondMax: () => {
        if (hasBeyondMax) return;
        hasBeyondMax = true;
        player.playClimax();
        detector.stop();
        if (CONFIG.gesture.stopCameraAfterBeyondMax) camera.stop();
        applyDebugVisibility();
        setBadge('unpinched', '已超过最大距离 · 识别已关闭');
        setStatus('已超过最大距离，正在播放第四段动画');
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
  showBlowHint(false);
  showOriginHint(false);
  showScrubControl(false);
  setBadge('idle', '未检测到手');
  setStatus('摄像头已关闭');
  applyDebugVisibility();
});

// 无摄像头时也能验证五段动画流程（先按 T 打开调试面板）
el.testButton.addEventListener('click', () => {
  if (player.playOnce()) setStatus('手动测试：第一段动画已启动');
});
el.testFinalButton.addEventListener('click', () => {
  if (player.playFinal()) {
    showBlowHint(false);
    showOriginHint(false);
    showScrubControl(false);
    setStatus('手动测试：第二段动画已启动');
  }
});
el.testScrubButton.addEventListener('click', () => {
  if (player.startScrub()) {
    showBlowHint(false);
    showOriginHint(false);
    showScrubControl(true);
    setStatus('手动测试：拖动滑块以线性控制第三段动画进度');
  }
});
el.scrubSlider.addEventListener('input', () => {
  const progress = Number(el.scrubSlider.value) / 100;
  if (!player.setScrubProgress(progress)) return;
  el.scrubValue.textContent = el.scrubSlider.value + '%';
});
el.testClimaxButton.addEventListener('click', () => {
  if (player.playClimax()) {
    showBlowHint(false);
    showOriginHint(false);
    showScrubControl(false);
    setStatus('手动测试：第四段播放一次后进入第五段循环');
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
