/**
 * 动画状态机（五段）：
 *   idle → intro → loop              （第一次 unpinch 后）
 *        → finalIntro → finalLoop    （吹气/单手筒状保持 3 秒后）
 *        → scrub                     （重新捏合设定原点，距离线性驱动第三段）
 *        → climax → endLoop          （距离超过最大值后播放一次，再进入循环）
 *
 * 第三段的“进度 → 帧”由 CSS 暂停动画 + 负 animation-delay 实现：
 * 进度 0 → 0ms（第一帧），0.5 → 半程（中间帧），1 → 总时长（最后一帧），呈线性关系。
 * 动画时长只决定时间轴映射，不改变手势侧的最大距离（由 config 固定）。
 * 具体视觉由 css/style.css 的 keyframes 负责，替换动画时无需改动这里。
 */
export class AnimationPlayer {
  constructor(stage, giftElement, finalElement, scrubElement, climaxElement, onStateChange, options) {
    this.stage = stage;
    this.gift = giftElement;
    this.final = finalElement;
    this.scrub = scrubElement;
    this.climax = climaxElement;
    this.scrubLabel = (options && options.scrubLabel) || null;
    this.onStateChange = onStateChange || function () {};
    this.scrubDurationMs = (options && options.scrubDurationMs) || 3000;
    this.rewindDurationMs = (options && options.rewindDurationMs) || 320;
    this.scrubProgress = 0;
    this.rewindTimer = 0;
    this.state = 'idle'; // idle | intro | loop | finalIntro | finalLoop | scrub | climax | endLoop
  }

  init(config) {
    const a = config.animation;
    this.stage.style.setProperty('--intro-duration', a.introDurationMs + 'ms');
    this.stage.style.setProperty('--tail-duration', a.tailDurationMs + 'ms');
    this.stage.style.setProperty('--final-duration', a.finalDurationMs + 'ms');
    this.stage.style.setProperty('--final-tail-duration', a.finalTailDurationMs + 'ms');
    this.stage.style.setProperty('--scrub-duration', a.scrubDurationMs + 'ms');
    this.stage.style.setProperty('--climax-duration', a.climaxDurationMs + 'ms');
    this.stage.style.setProperty('--endloop-duration', a.endLoopDurationMs + 'ms');
    this.scrubDurationMs = a.scrubDurationMs;

    // 只监听各自主元素的 intro 动画结束事件，星光是兄弟节点不会冒泡到这里
    this.gift.addEventListener('animationend', (event) => {
      if (event.target === this.gift && event.animationName === 'gift-intro' && this.state === 'intro') {
        this.enterLoop();
      }
    });
    this.final.addEventListener('animationend', (event) => {
      if (event.target === this.final && event.animationName === 'final-enter' && this.state === 'finalIntro') {
        this.enterFinalLoop();
      }
    });
    this.climax.addEventListener('animationend', (event) => {
      if (event.target === this.climax && event.animationName === 'climax-enter' && this.state === 'climax') {
        this.enterEndLoop();
      }
    });
    return this;
  }

  clearClasses() {
    this.stage.classList.remove(
      'is-intro', 'is-loop', 'is-final-intro', 'is-final-loop',
      'is-scrub', 'is-climax', 'is-end-loop',
    );
    void this.stage.offsetWidth; // 强制重排，确保连续触发时动画从头开始
  }

  playOnce() {
    if (this.state === 'intro' || this.state === 'finalIntro' || this.state === 'finalLoop') return false;
    this.clearClasses();
    this.stage.classList.add('is-intro');
    this.setState('intro');
    return true;
  }

  enterLoop() {
    this.stage.classList.remove('is-intro');
    this.stage.classList.add('is-loop');
    this.setState('loop');
  }

  playFinal() {
    if (this.state === 'finalIntro' || this.state === 'finalLoop') return false;
    this.clearClasses();
    this.stage.classList.add('is-final-intro');
    this.setState('finalIntro');
    return true;
  }

  enterFinalLoop() {
    this.stage.classList.remove('is-final-intro');
    this.stage.classList.add('is-final-loop');
    this.setState('finalLoop');
  }

  cancelRewind() {
    if (this.rewindTimer) clearTimeout(this.rewindTimer);
    this.rewindTimer = 0;
  }

  /** 进入第三段：动画暂停在第一帧，等待距离驱动 */
  startScrub() {
    this.cancelRewind();
    this.clearClasses();
    this.stage.classList.add('is-scrub');
    this.setScrubProgress(0);
    this.setState('scrub');
    return true;
  }

  /**
   * 把进度 0~1 线性映射到第三段动画的时间轴：
   *   delay = -progress * duration，动画处于 paused 状态，因此精确停在对应帧。
   * 距离上限由手势检测固定；这里只关心已经归一化好的 0~1 进度。
   */
  setScrubProgress(progress) {
    if (this.state !== 'scrub') return false;
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    this.scrub.style.animationDelay = (-p * this.scrubDurationMs) + 'ms';
    this.scrubProgress = p;
    const percent = Math.round(p * 100);
    if (this.scrubLabel) this.scrubLabel.textContent = '第三段动画 · 距离 ' + percent + '%';
    return true;
  }

  /**
   * 松开捏合：把第三段动画快速倒退到第一帧。
   * 仍保持 state='scrub'（场景不变），只是进度在 rewindDurationMs 内平滑回到 0。
   * 若期间重新捏合，startScrub() 会取消倒退并从新原点开始。
   */
  rewindScrub() {
    if (this.state !== 'scrub') return false;
    this.cancelRewind();
    const from = this.scrubProgress;
    if (from <= 0) {
      this.setScrubProgress(0);
      return true;
    }
    const start = performance.now();
    const duration = Math.max(1, this.rewindDurationMs);
    // 用 setTimeout 而非 rAF：后台标签页/部分 WebView 会抑制 rAF，导致倒退卡住
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3); // 先快后慢
      this.setScrubProgress(from * (1 - eased));
      if (t < 1 && this.state === 'scrub') {
        this.rewindTimer = setTimeout(step, 16);
      } else {
        this.rewindTimer = 0;
      }
    };
    this.rewindTimer = setTimeout(step, 16);
    return true;
  }

  /** 超过最大距离：第三段停止，第四段播放一次 */
  playClimax() {
    if (this.state === 'climax' || this.state === 'endLoop') return false;
    this.cancelRewind();
    this.clearClasses();
    this.stage.classList.add('is-climax');
    this.setState('climax');
    return true;
  }

  /** 第四段 animationend 后进入第五段循环 */
  enterEndLoop() {
    this.stage.classList.remove('is-climax');
    this.stage.classList.add('is-end-loop');
    this.setState('endLoop');
  }

  reset() {
    this.cancelRewind();
    this.clearClasses();
    this.scrubProgress = 0;
    if (this.scrub) this.scrub.style.animationDelay = '0ms';
    this.setState('idle');
  }

  setState(next) {
    this.state = next;
    this.onStateChange(next);
  }
}
