/**
 * 动画状态机：静止 → 播放一次 → 循环最后一段。
 * 具体视觉由 css/style.css 的 keyframes 负责，替换动画时无需改动这里。
 */
export class AnimationPlayer {
  constructor(stage, giftElement, onStateChange) {
    this.stage = stage;
    this.gift = giftElement;
    this.onStateChange = onStateChange || function () {};
    this.state = 'idle'; // idle | intro | loop
  }

  init(config) {
    this.stage.style.setProperty('--intro-duration', config.animation.introDurationMs + 'ms');
    this.stage.style.setProperty('--tail-duration', config.animation.tailDurationMs + 'ms');

    // 只监听礼物盒自身的 intro 动画结束事件（星光是兄弟节点，不会冒泡到这里）
    this.gift.addEventListener('animationend', (event) => {
      if (event.target === this.gift && event.animationName === 'gift-intro' && this.state === 'intro') {
        this.enterLoop();
      }
    });
    return this;
  }

  playOnce() {
    if (this.state === 'intro') return false; // 正在首次播放时不重复触发
    this.stage.classList.remove('is-intro', 'is-loop');
    // 强制重排，确保连续触发时 CSS 动画从头开始
    void this.stage.offsetWidth;
    this.stage.classList.add('is-intro');
    this.setState('intro');
    return true;
  }

  enterLoop() {
    this.stage.classList.remove('is-intro');
    this.stage.classList.add('is-loop');
    this.setState('loop');
  }

  reset() {
    this.stage.classList.remove('is-intro', 'is-loop');
    this.setState('idle');
  }

  setState(next) {
    this.state = next;
    this.onStateChange(next);
  }
}
