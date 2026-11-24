/**
 * 动画状态机（两段）：
 *   idle → intro → loop  （第一次 unpinch 后）
 *        → finalIntro → finalLoop  （吹气/单手筒状保持 3 秒后）
 * 具体视觉由 css/style.css 的 keyframes 负责，替换动画时无需改动这里。
 */
export class AnimationPlayer {
  constructor(stage, giftElement, finalElement, onStateChange) {
    this.stage = stage;
    this.gift = giftElement;
    this.final = finalElement;
    this.onStateChange = onStateChange || function () {};
    this.state = 'idle'; // idle | intro | loop | finalIntro | finalLoop
  }

  init(config) {
    const a = config.animation;
    this.stage.style.setProperty('--intro-duration', a.introDurationMs + 'ms');
    this.stage.style.setProperty('--tail-duration', a.tailDurationMs + 'ms');
    this.stage.style.setProperty('--final-duration', a.finalDurationMs + 'ms');
    this.stage.style.setProperty('--final-tail-duration', a.finalTailDurationMs + 'ms');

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
    return this;
  }

  clearClasses() {
    this.stage.classList.remove('is-intro', 'is-loop', 'is-final-intro', 'is-final-loop');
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

  reset() {
    this.clearClasses();
    this.setState('idle');
  }

  setState(next) {
    this.state = next;
    this.onStateChange(next);
  }
}
