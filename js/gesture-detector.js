import { CONFIG } from './config.js';

// 指向内置在仓库中的 MediaPipe 资源（相对本模块解析，适配 GitHub Pages 子路径）
const VENDOR_URL = new URL('../vendor/mediapipe/', import.meta.url).href;

function distance3(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z || 0) - (b.z || 0);
  return Math.hypot(dx, dy, dz);
}

/**
 * 手势识别模块：只关心“捏合 → 松开”这一事件。
 * 对外接口：load() / start(video, handlers) / stop() / close()
 */
export class GestureDetector {
  constructor(config) {
    this.config = config || CONFIG.gesture;
    this.landmarker = null;
    this.video = null;
    this.rafId = 0;
    this.lastVideoTime = -1;
    this.lastTimestamp = 0;
    this.lastUiUpdate = 0;
    this.state = 'searching'; // searching | pinched | unpinched
    this.pinchFrames = 0;
    this.releaseFrames = 0;
    this.lastTriggerAt = 0;
    this.onUnpinch = function () {};
    this.onStatus = function () {};
    this.tick = this.tick.bind(this);
  }

  async load() {
    if (this.landmarker) return;

    // 动态 import：只有用户点击“开启摄像头”后才加载约 20MB 的 wasm/模型
    const mediapipe = await import(VENDOR_URL + 'vision_bundle.mjs');
    const fileset = await mediapipe.FilesetResolver.forVisionTasks(VENDOR_URL + 'wasm');

    const makeOptions = (delegate) => ({
      baseOptions: {
        modelAssetPath: VENDOR_URL + 'models/hand_landmarker.task',
        delegate: delegate,
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

    try {
      this.landmarker = await mediapipe.HandLandmarker.createFromOptions(fileset, makeOptions('GPU'));
    } catch (error) {
      console.warn('[gesture] GPU 不可用，回退到 CPU。', error);
      this.landmarker = await mediapipe.HandLandmarker.createFromOptions(fileset, makeOptions('CPU'));
    }
  }

  start(video, handlers) {
    this.stop();
    this.video = video;
    if (handlers) {
      if (handlers.onUnpinch) this.onUnpinch = handlers.onUnpinch;
      if (handlers.onStatus) this.onStatus = handlers.onStatus;
    }
    this.resetState();
    this.lastTimestamp = 0;
    this.tick();
  }

  stop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.video = null;
    this.resetState();
  }

  close() {
    this.stop();
    if (this.landmarker) this.landmarker.close();
    this.landmarker = null;
  }

  resetState() {
    this.state = 'searching';
    this.pinchFrames = 0;
    this.releaseFrames = 0;
    this.lastVideoTime = -1;
    this.lastUiUpdate = 0;
  }

  tick() {
    this.rafId = requestAnimationFrame(this.tick);

    const video = this.video;
    if (!video || !this.landmarker || video.readyState < 2 || !video.videoWidth) return;
    // 同一个视频帧不重复推理
    if (video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = video.currentTime;

    const now = performance.now();
    // detectForVideo 要求时间戳严格递增
    const timestamp = Math.max(this.lastTimestamp + 1, Math.round(now));
    this.lastTimestamp = timestamp;

    let result;
    try {
      result = this.landmarker.detectForVideo(video, timestamp);
    } catch (error) {
      console.error('[gesture] 推理失败', error);
      return;
    }

    const landmarks = result && result.landmarks && result.landmarks[0];
    if (!landmarks) {
      this.state = 'searching';
      this.pinchFrames = 0;
      this.releaseFrames = 0;
      this.emitStatus(false, null);
      return;
    }

    const thumb = landmarks[4];
    const index = landmarks[8];
    const wrist = landmarks[0];
    const middleMcp = landmarks[9];
    const handSize = distance3(wrist, middleMcp);
    if (handSize < 1e-4) return;

    // 用手掌尺寸归一化，远近不同也能保持同一阈值
    const ratio = distance3(thumb, index) / handSize;
    this.updateState(ratio, now);

    if (now - this.lastUiUpdate >= 100) {
      this.lastUiUpdate = now;
      this.emitStatus(true, ratio);
    }
  }

  updateState(ratio, now) {
    const c = this.config;
    if (ratio <= c.pinchEnterRatio) {
      this.pinchFrames += 1;
      this.releaseFrames = 0;
      if (this.state !== 'pinched' && this.pinchFrames >= c.stableFrames) {
        this.state = 'pinched';
      }
    } else if (ratio >= c.pinchExitRatio) {
      this.releaseFrames += 1;
      this.pinchFrames = 0;
      const cooledDown = now - this.lastTriggerAt >= c.cooldownMs;
      if (this.state === 'pinched' && this.releaseFrames >= c.stableFrames && cooledDown) {
        this.state = 'unpinched';
        this.releaseFrames = 0;
        this.lastTriggerAt = now;
        this.onUnpinch();
      }
    } else {
      // 迟滞区间：保持当前状态，但不累计帧数
      this.pinchFrames = 0;
      this.releaseFrames = 0;
    }
  }

  emitStatus(handDetected, ratio) {
    if (CONFIG.debug && handDetected) {
      console.debug('[gesture] ratio=', ratio.toFixed(3), 'state=', this.state);
    }
    this.onStatus({ handDetected: handDetected, ratio: ratio, state: this.state });
  }
}
