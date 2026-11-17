import { CONFIG } from './config.js';
import { Camera } from './camera.js';
import { GestureDetector } from './gesture-detector.js';
import { AnimationPlayer } from './animation-player.js';

const el = {
  stage: document.getElementById('stage'),
  gift: document.getElementById('gift'),
  caption: document.getElementById('stageCaption'),
  startButton: document.getElementById('startButton'),
  stopButton: document.getElementById('stopButton'),
  testButton: document.getElementById('testButton'),
  status: document.getElementById('status'),
  badge: document.getElementById('gestureBadge'),
  gestureLabel: document.getElementById('gestureLabel'),
  gestureRatio: document.getElementById('gestureRatio'),
  cameraPreview: document.getElementById('cameraPreview'),
  video: document.getElementById('camera'),
};

const CAPTIONS = {
  idle: '静候你的手势…',
  intro: '惊喜揭晓中…',
  loop: '循环播放中 ✦',
};

const camera = new Camera(el.video, el.cameraPreview);
const detector = new GestureDetector(CONFIG.gesture);
const player = new AnimationPlayer(el.stage, el.gift, (state) => {
  el.caption.textContent = CAPTIONS[state];
}).init(CONFIG);

function setStatus(text, isError) {
  el.status.textContent = text;
  el.status.classList.toggle('is-error', Boolean(isError));
}

function setBadge(state, ratio) {
  el.badge.dataset.state = state;
  if (!ratio && ratio !== 0) {
    el.gestureLabel.textContent = '未检测到手';
    el.gestureRatio.textContent = '';
    return;
  }
  const labels = {
    searching: '已检测到手 · 请捏合',
    pinched: '已捏合 · 现在松开',
    unpinched: '松开成功 ✦',
  };
  el.gestureLabel.textContent = labels[state] || labels.searching;
  el.gestureRatio.textContent = '距离比 ' + ratio.toFixed(2);
}

function setBusy(busy) {
  el.startButton.disabled = busy;
  el.startButton.textContent = busy ? '正在准备…' : (camera.stream ? '重新开启摄像头' : '开启摄像头');
  el.stopButton.hidden = !camera.stream;
}

el.startButton.addEventListener('click', async () => {
  setBusy(true);
  setStatus('正在请求摄像头权限…');

  try {
    await camera.start();
    setStatus('摄像头已开启，正在加载手势识别模型…');
    await detector.load();

    detector.start(camera.video, {
      onUnpinch: () => {
        player.playOnce();
        setStatus('识别到“松开”手势，动画已启动！');
      },
      onStatus: (info) => {
        setBadge(info.state, info.ratio);
      },
      onError: (error) => {
        const text = (error && error.message) || String(error);
        setStatus('手势识别出现问题：' + text + '。若持续出现，请刷新页面。', true);
      },
    });

    setStatus('已就绪：先捏合拇指与食指，再松开即可触发动画');
    setBadge('searching', null);
  } catch (error) {
    console.error(error);
    setStatus(Camera.describeError(error), true);
    setBadge('idle', null);
    camera.stop();
  } finally {
    setBusy(false);
  }
});

el.stopButton.addEventListener('click', () => {
  detector.stop();
  camera.stop();
  setBadge('idle', null);
  setStatus('摄像头已关闭');
  setBusy(false);
});

// 无摄像头时也能验证动画流程（静态预览下非常有用）
el.testButton.addEventListener('click', () => {
  if (player.playOnce()) setStatus('手动测试：动画已启动');
});

window.addEventListener('pagehide', () => {
  detector.stop();
  camera.stop();
});
