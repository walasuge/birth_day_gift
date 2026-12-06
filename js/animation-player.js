/**
 * 动画状态机：
 *   idle  -> cover.mp4 停在首帧，由手势捏合程度控制进度
 *   intro -> 完全捏合后松开，播放 intro.mp4 一次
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
    this.coverProgress = 0;
    this.coverTargetProgress = 0;
    this.coverRaf = 0;
    this.coverLastTick = 0;
  }

  videos() {
    return [this.cover, this.intro, this.loop].filter(Boolean);
  }

  init() {
    this.intro.addEventListener('ended', () => {
      if (this.state === 'intro') this.returnToCover();
    });

    this.videos().forEach((video) => {
      video.addEventListener('error', () => {
        console.error('视频加载失败:', video.currentSrc || video.src, video.error);
      });
    });

    this.cover.addEventListener('loadedmetadata', () => {
      if (this.state === 'idle' || this.state === 'returned') {
        this.applyCoverTime(this.coverProgress);
      }
    });

    this.prepareCover();
    this.showOnly(this.cover);
    this.setState('idle');
    return this;
  }

  prepareCover() {
    this.cover.pause();
    this.cover.loop = false;
    this.coverProgress = 0;
    this.coverTargetProgress = 0;
    this.stopCoverAnimation();
    try { this.cover.currentTime = 0; } catch (_) {}
  }

  showOnly(activeMedia) {
    this.videos().forEach((media) => {
      const isActive = media === activeMedia;
      media.classList.toggle('is-active', isActive);
      if (!isActive) {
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

  /**
   * 按 0~1 进度定位 cover.mp4：0 = 第一帧（完全松开），1 = 最后一帧（完全捏合）。
   * 默认平滑过渡到目标进度，避免快速捏合时直接跳帧。
   */
  setCoverProgress(progress, options = {}) {
    if (this.state !== 'idle' && this.state !== 'returned') return false;
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    this.coverTargetProgress = p;

    if (options.immediate) {
      this.stopCoverAnimation();
      this.coverProgress = p;
      this.applyCoverTime(p);
      return true;
    }

    this.ensureCoverAnimation();
    return true;
  }

  ensureCoverAnimation() {
    if (this.coverRaf) return;
    this.coverLastTick = 0;
    const tick = (now) => {
      if (this.state !== 'idle' && this.state !== 'returned') {
        this.coverRaf = 0;
        this.coverLastTick = 0;
        return;
      }

      const duration = Number.isFinite(this.cover.duration) ? this.cover.duration : 0;
      if (duration <= 0) {
        this.coverRaf = requestAnimationFrame(tick);
        return;
      }

      if (!this.coverLastTick) this.coverLastTick = now;
      const dt = Math.min(0.05, (now - this.coverLastTick) / 1000);
      this.coverLastTick = now;

      const diff = this.coverTargetProgress - this.coverProgress;
      if (Math.abs(diff) <= 0.002) {
        this.coverProgress = this.coverTargetProgress;
        this.applyCoverTime(this.coverProgress);
        this.coverRaf = 0;
        this.coverLastTick = 0;
        return;
      }

      // 按视频时间匀速逼近目标：1 秒最多推进 1 秒视频时间（可感知到中间帧）
      const maxStep = dt * 1.0;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), maxStep);
      this.coverProgress = Math.max(0, Math.min(1, this.coverProgress + step));
      this.applyCoverTime(this.coverProgress);

      this.coverRaf = requestAnimationFrame(tick);
    };

    this.coverRaf = requestAnimationFrame(tick);
  }

  stopCoverAnimation() {
    if (this.coverRaf) cancelAnimationFrame(this.coverRaf);
    this.coverRaf = 0;
    this.coverLastTick = 0;
  }

  applyCoverTime(progress) {
    const video = this.cover;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    if (duration <= 0) return;
    const targetTime = Math.max(0, Math.min(duration, progress * duration));
    if (!Number.isFinite(video.currentTime) || Math.abs(video.currentTime - targetTime) > 0.01) {
      try {
        video.currentTime = targetTime;
      } catch (_) {
        // seek 失败时忽略，下一帧继续尝试
      }
    }
  }

  playOnce() {
    if (this.state === 'intro' || this.state === 'loop' || this.state === 'returned') return false;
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

  returnToCover() {
    [this.intro, this.loop].filter(Boolean).forEach((video) => {
      video.pause();
      try { video.currentTime = 0; } catch (_) {}
    });
    this.showOnly(this.cover);
    this.coverProgress = 0;
    this.coverTargetProgress = 0;
    this.stopCoverAnimation();
    this.cover.pause();
    try { this.cover.currentTime = 0; } catch (_) {}
    this.setState('returned');
  }

  reset() {
    this.videos().forEach((video) => {
      video.pause();
      try { video.currentTime = 0; } catch (_) {}
    });
    this.showOnly(this.cover);
    this.coverProgress = 0;
    this.coverTargetProgress = 0;
    this.stopCoverAnimation();
    this.setState('idle');
  }

  setState(next) {
    this.state = next;
    this.onStateChange(next);
  }
}
