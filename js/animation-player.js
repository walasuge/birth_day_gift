/**
 * 简化动画状态机：
 *   idle  -> 显示静态封面 JPG
 *   intro -> 捏合后松开，播放 intro.mp4 一次
 *   loop  -> intro 结束后，循环播放 loop.mp4
 */
export class AnimationPlayer {
  constructor(stage, elements, onStateChange) {
    this.stage = stage;
    this.cover = elements.cover;
    this.intro = elements.intro;
    this.loop = elements.loop;
    this.onStateChange = onStateChange || function () {};
    this.state = 'idle';
  }

  init() {
    this.intro.addEventListener('ended', () => {
      if (this.state === 'intro') this.enterLoop();
    });

    // 视频加载失败时给出可见提示，但不抛出未捕获异常
    [this.intro, this.loop].forEach((video) => {
      video.addEventListener('error', () => {
        console.error('视频加载失败:', video.currentSrc || video.src, video.error);
      });
    });

    this.showOnly(this.cover);
    this.setState('idle');
    return this;
  }

  showOnly(activeMedia) {
    [this.cover, this.intro, this.loop].forEach((media) => {
      const isActive = media === activeMedia;
      media.classList.toggle('is-active', isActive);
      if (media.tagName === 'VIDEO' && !isActive) {
        media.pause();
      }
    });
  }

  async playVideo(video, { loop = false } = {}) {
    video.loop = loop;
    try {
      video.currentTime = 0;
    } catch (_) {
      // 元数据未加载时设置 currentTime 可能失败，忽略并继续播放
    }
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      try {
        await playPromise;
      } catch (error) {
        if (error && error.name !== 'AbortError') {
          console.error('视频播放失败:', error);
        }
      }
    }
  }

  playOnce() {
    if (this.state === 'intro' || this.state === 'loop') return false;
    this.showOnly(this.intro);
    this.setState('intro');
    void this.playVideo(this.intro, { loop: false });
    return true;
  }

  enterLoop() {
    this.showOnly(this.loop);
    this.setState('loop');
    void this.playVideo(this.loop, { loop: true });
  }

  reset() {
    [this.intro, this.loop].forEach((video) => {
      video.pause();
      try { video.currentTime = 0; } catch (_) {}
    });
    this.showOnly(this.cover);
    this.setState('idle');
  }

  setState(next) {
    this.state = next;
    this.onStateChange(next);
  }
}
