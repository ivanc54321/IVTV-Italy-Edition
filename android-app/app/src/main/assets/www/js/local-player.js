/* ==========================================================================
   IVTV 2.0 — LOCAL MEDIA THEATER CINEMA CONTROLS ENGINE
   Full cinema controls inside Theater Mode:
   - Scrubbable timeline + hover preview + buffered bar + elapsed/remaining time
   - Skip -10s / +10s / +30s (buttons + ArrowLeft/Right + J/L)
   - Prev / Next file in folder ([ / ] / PageUp / PageDown + center zap buttons)
   - Playback Speed (0.5x – 2x)
   - Subtitles (CC: sidecar .srt/.vtt, embedded tracks via /api/local/subtitle, + custom upload)
   - Audio Track switcher + automatic ffmpeg transcode fallback (/api/local/transcode)
   - Shuffle & Repeat (Off / All / One) + auto-play next file
   - Auto-Resume position persistence (ivtv_resume_<id>)
   ========================================================================== */

(function () {
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

  class IVTVLocalPlayer {
    constructor() {
      this.active = false;
      this.currentItem = null;
      this.folderLabel = '';
      this.mediaInfo = null;
      this.knownDuration = 0;
      this.usingTranscode = false;
      this.transcodeOffset = 0;
      this.audioTrackIndex = 0;
      this.activeSubKey = 'off';
      this.customSubUrl = null;
      this.customSubLabel = '';
      this.speed = 1;
      this.shuffle = localStorage.getItem('ivtv_local_shuffle') === '1';
      this.repeat = localStorage.getItem('ivtv_local_repeat') || 'all'; // 'off' | 'all' | 'one'
      this.showRemaining = true;
      this.isScrubbing = false;
      this.scrubSec = 0;
      this.lastSavedAt = 0;
      this.skipHudTimer = null;
      this.uiMounted = false;
    }

    formatTime(sec) {
      if (!isFinite(sec) || sec < 0) sec = 0;
      const total = Math.floor(sec);
      const h = Math.floor(total / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      if (h > 0) {
        return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      }
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }

    escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    ensureUI() {
      if (this.uiMounted) return;
      const bottomOverlay = document.getElementById('theater-bottom-overlay');
      const controlsBar = document.getElementById('theater-controls-bar');
      const controlsLeft = controlsBar?.querySelector('.theater-controls-left');
      const screenArea = document.getElementById('theater-screen-area');
      const video = document.getElementById('theater-video');
      if (!bottomOverlay || !controlsBar || !controlsLeft || !screenArea || !video) return;

      this.uiMounted = true;
      this.video = video;

      // 1. Center Skip / Speed HUD Pill
      const skipHud = document.createElement('div');
      skipHud.id = 'local-skip-hud';
      skipHud.className = 'local-skip-hud';
      screenArea.appendChild(skipHud);
      this.skipHud = skipHud;

      // 2. Scrubbable Seek Bar Row (inserted right before .theater-controls-bar)
      const seekRow = document.createElement('div');
      seekRow.id = 'theater-local-seek-row';
      seekRow.className = 'local-theater-seek-row';
      seekRow.innerHTML = `
        <div class="local-seek-meta-line">
          <div class="local-seek-title-group">
            <span class="local-seek-badge" id="local-seek-ext-badge">LOCAL</span>
            <span class="local-seek-title" id="local-seek-title">Local Media</span>
            <span class="local-seek-tech-info" id="local-seek-tech-info"></span>
          </div>
          <div class="local-seek-right-meta">
            <button type="button" class="local-restart-btn" id="local-restart-btn" title="Restart from beginning (0)">↺ Start Over</button>
            <span class="local-queue-pos" id="local-queue-pos"></span>
          </div>
        </div>
        <div class="local-seek-bar-row">
          <span class="local-time-label" id="local-time-elapsed">00:00</span>
          <div class="local-seek-track" id="local-seek-track" role="slider" tabindex="0" title="Click or drag to seek" aria-label="Seek timeline" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div class="local-seek-buffered" id="local-seek-buffered"></div>
            <div class="local-seek-fill" id="local-seek-fill"></div>
            <div class="local-seek-thumb" id="local-seek-thumb"></div>
            <div class="local-seek-tooltip" id="local-seek-tooltip">00:00</div>
          </div>
          <button type="button" class="local-time-label local-time-total-btn" id="local-time-total" title="Click to toggle remaining vs total duration">00:00</button>
        </div>
      `;
      bottomOverlay.insertBefore(seekRow, controlsBar);

      // 3. Transport & Track Buttons inside .theater-controls-left (right after volume wrapper)
      const toolsGroup = document.createElement('div');
      toolsGroup.id = 'theater-local-controls-group';
      toolsGroup.className = 'local-theater-tools-group';
      toolsGroup.innerHTML = `
        <button type="button" class="local-ctrl-btn" id="local-prev-file-btn" title="Previous File ([ or PageDown)" aria-label="Previous File">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="19 20 9 12 19 4 19 20"/><rect x="5" y="4" width="2.4" height="16" rx="1"/></svg>
        </button>
        <button type="button" class="local-ctrl-btn" id="local-skip-back-btn" title="Rewind 10 seconds (← or J)" aria-label="Skip back 10 seconds">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
          <span>-10s</span>
        </button>
        <button type="button" class="local-ctrl-btn" id="local-skip-fwd-btn" title="Skip forward 10 seconds (→ or L)" aria-label="Skip forward 10 seconds">
          <span>+10s</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
        </button>
        <button type="button" class="local-ctrl-btn" id="local-skip-30-btn" title="Skip forward 30 seconds (Shift+→)" aria-label="Skip forward 30 seconds">
          <span>+30s</span>
        </button>
        <button type="button" class="local-ctrl-btn" id="local-next-file-btn" title="Next File (] or PageUp)" aria-label="Next File">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 4 15 12 5 20 5 4"/><rect x="16.6" y="4" width="2.4" height="16" rx="1"/></svg>
        </button>

        <!-- Speed Popover -->
        <div class="local-pop-wrap" id="local-speed-wrap">
          <button type="button" class="local-ctrl-btn" id="local-speed-btn" title="Playback Speed" aria-haspopup="true">
            <span id="local-speed-label">1×</span>
          </button>
          <div class="local-pop-menu" id="local-speed-menu" role="menu"></div>
        </div>

        <!-- Subtitles (CC) Popover -->
        <div class="local-pop-wrap" id="local-subs-wrap">
          <button type="button" class="local-ctrl-btn" id="local-subs-btn" title="Subtitles / Captions" aria-haspopup="true">
            <span>CC</span>
          </button>
          <div class="local-pop-menu" id="local-subs-menu" role="menu"></div>
          <input type="file" id="local-sub-file-input" accept=".srt,.vtt" style="display:none" />
        </div>

        <!-- Audio Track Popover -->
        <div class="local-pop-wrap" id="local-audio-wrap" style="display:none;">
          <button type="button" class="local-ctrl-btn" id="local-audio-btn" title="Audio Track" aria-haspopup="true">
            <span>🎧 Audio</span>
          </button>
          <div class="local-pop-menu" id="local-audio-menu" role="menu"></div>
        </div>

        <!-- Shuffle & Repeat -->
        <button type="button" class="local-ctrl-btn ${this.shuffle ? 'is-active' : ''}" id="local-shuffle-btn" title="Shuffle Folder" aria-label="Shuffle">
          <span>🔀</span>
        </button>
        <button type="button" class="local-ctrl-btn ${this.repeat !== 'off' ? 'is-active' : ''}" id="local-repeat-btn" title="Repeat Mode" aria-label="Repeat">
          <span id="local-repeat-label">${this.repeat === 'one' ? '🔂 1' : '🔁'}</span>
        </button>
      `;

      const volWrapper = controlsLeft.querySelector('.theater-vol-wrapper');
      if (volWrapper && volWrapper.nextSibling) {
        controlsLeft.insertBefore(toolsGroup, volWrapper.nextSibling);
      } else {
        controlsLeft.appendChild(toolsGroup);
      }

      this.bindEvents();
      this.renderSpeedMenu();
      this.updateRepeatUI();
    }

    flashHud(text) {
      if (!this.skipHud) return;
      this.skipHud.textContent = text;
      this.skipHud.classList.add('visible');
      if (this.skipHudTimer) clearTimeout(this.skipHudTimer);
      this.skipHudTimer = setTimeout(() => {
        this.skipHud?.classList.remove('visible');
      }, 850);
    }

    getDuration() {
      const vd = this.video?.duration;
      if (vd && isFinite(vd) && vd > 0) {
        if (!this.usingTranscode) return vd;
        return Math.max(this.knownDuration || 0, this.transcodeOffset + vd);
      }
      return this.knownDuration || 0;
    }

    getCurrentTime() {
      if (!this.video) return 0;
      return (this.usingTranscode ? this.transcodeOffset : 0) + (this.video.currentTime || 0);
    }

    seekTo(targetSec, showToastHud = false) {
      if (!this.active || !this.video || !this.currentItem) return;
      const dur = this.getDuration();
      const clamped = dur > 0 ? Math.max(0, Math.min(dur - 0.25, targetSec)) : Math.max(0, targetSec);

      if (this.usingTranscode) {
        this.startTranscodeStream(clamped, this.audioTrackIndex);
      } else {
        try {
          this.video.currentTime = clamped;
        } catch (e) {}
      }

      this.updateTimelineUI(clamped);
      this.saveResume(clamped, true);
      if (showToastHud) {
        this.flashHud(`⏱ ${this.formatTime(clamped)}`);
      }
      window.ivtvPlayer?.resetControlsTimer?.(3500);
    }

    skip(deltaSec) {
      if (!this.active || !this.video) return;
      const next = this.getCurrentTime() + deltaSec;
      this.seekTo(next, false);
      const sign = deltaSec > 0 ? '+' : '';
      this.flashHud(`${deltaSec < 0 ? '⏪' : '⏩'} ${sign}${deltaSec}s • ${this.formatTime(this.getCurrentTime())}`);
    }

    stepTrack(delta, opts = {}) {
      if (!this.active || !window.ivtvLocalMedia) return false;
      this.saveResume(this.getCurrentTime(), true);
      return window.ivtvLocalMedia.stepMedia(delta, {
        shuffle: opts.shuffle !== undefined ? opts.shuffle : this.shuffle,
        wrap: opts.wrap !== undefined ? opts.wrap : true
      });
    }

    setSpeed(rate) {
      this.speed = SPEEDS.includes(rate) ? rate : 1;
      if (this.video) {
        this.video.playbackRate = this.speed;
      }
      const lbl = document.getElementById('local-speed-label');
      const btn = document.getElementById('local-speed-btn');
      if (lbl) lbl.textContent = `${this.speed}×`;
      if (btn) btn.classList.toggle('is-active', this.speed !== 1);
      this.renderSpeedMenu();
      this.closeAllPopovers();
      this.flashHud(`⚡ Speed ${this.speed}×`);
    }

    renderSpeedMenu() {
      const menu = document.getElementById('local-speed-menu');
      if (!menu) return;
      menu.innerHTML = `<div class="local-pop-header">Playback Speed</div>` +
        SPEEDS.map(s => `
          <button type="button" class="local-pop-item ${this.speed === s ? 'selected' : ''}" data-speed="${s}">
            <span>${s === 1 ? '1× (Normal)' : `${s}×`}</span>
            ${this.speed === s ? '<span>✓</span>' : ''}
          </button>
        `).join('');
    }

    updateRepeatUI() {
      const btn = document.getElementById('local-repeat-btn');
      const lbl = document.getElementById('local-repeat-label');
      if (btn) {
        btn.classList.toggle('is-active', this.repeat !== 'off');
        const map = { off: 'Repeat: Off', all: 'Repeat: Folder', one: 'Repeat: One File' };
        btn.title = map[this.repeat] || 'Repeat';
      }
      if (lbl) {
        lbl.textContent = this.repeat === 'one' ? '🔂 1' : (this.repeat === 'off' ? '🔁 Off' : '🔁');
      }
    }

    closeAllPopovers() {
      document.querySelectorAll('.local-pop-wrap.open').forEach(el => el.classList.remove('open'));
    }

    clearSubtitleTracks() {
      if (!this.video) return;
      [...this.video.querySelectorAll('track[data-local-sub="1"]')].forEach(t => t.remove());
    }

    getAvailableSubtitles() {
      const list = [];
      const sidecars = Array.isArray(this.currentItem?.subtitles) ? this.currentItem.subtitles : [];
      sidecars.forEach((s, i) => {
        list.push({
          key: `sidecar:${s.id || i}`,
          label: s.label || `External ${i + 1}`,
          baseSrc: s.src,
          sid: s.id
        });
      });
      const embedded = Array.isArray(this.mediaInfo?.embeddedSubtitles) ? this.mediaInfo.embeddedSubtitles : [];
      embedded.forEach((s) => {
        const parts = [s.title, s.lang ? s.lang.toUpperCase() : '', `Track ${s.index + 1}`].filter(Boolean);
        list.push({
          key: `embed:${s.index}`,
          label: parts.slice(0, 2).join(' • ') || `Subtitle ${s.index + 1}`,
          baseSrc: s.src,
          trackIdx: s.index
        });
      });
      if (this.customSubUrl) {
        list.push({
          key: 'custom:file',
          label: this.customSubLabel || 'Uploaded Subtitle',
          baseSrc: this.customSubUrl,
          isBlob: true
        });
      }
      return list;
    }

    applySubtitle(subKey) {
      this.activeSubKey = subKey || 'off';
      this.clearSubtitleTracks();
      const subsBtn = document.getElementById('local-subs-btn');
      if (subsBtn) subsBtn.classList.toggle('is-active', this.activeSubKey !== 'off');

      if (this.activeSubKey !== 'off' && this.video) {
        const subs = this.getAvailableSubtitles();
        const chosen = subs.find(s => s.key === this.activeSubKey);
        if (chosen) {
          const trackEl = document.createElement('track');
          trackEl.kind = 'subtitles';
          trackEl.label = chosen.label;
          trackEl.srclang = 'en';
          trackEl.default = true;
          trackEl.dataset.localSub = '1';
          let src = chosen.baseSrc;
          if (!chosen.isBlob && this.usingTranscode && this.transcodeOffset > 0) {
            src += (src.includes('?') ? '&' : '?') + `offset=${this.transcodeOffset.toFixed(3)}`;
          }
          trackEl.src = src;
          this.video.appendChild(trackEl);
          setTimeout(() => {
            try {
              for (let i = 0; i < this.video.textTracks.length; i++) {
                this.video.textTracks[i].mode = 'showing';
              }
            } catch (e) {}
          }, 80);
        }
      }
      this.renderSubtitlesMenu();
      this.closeAllPopovers();
    }

    renderSubtitlesMenu() {
      const menu = document.getElementById('local-subs-menu');
      if (!menu) return;
      const subs = this.getAvailableSubtitles();
      menu.innerHTML =
        `<div class="local-pop-header">Subtitles &amp; Captions</div>` +
        `<button type="button" class="local-pop-item ${this.activeSubKey === 'off' ? 'selected' : ''}" data-sub-key="off">
          <span>Off</span>${this.activeSubKey === 'off' ? '<span>✓</span>' : ''}
        </button>` +
        subs.map(s => `
          <button type="button" class="local-pop-item ${this.activeSubKey === s.key ? 'selected' : ''}" data-sub-key="${this.escapeHtml(s.key)}">
            <span>${this.escapeHtml(s.label)}</span>
            ${this.activeSubKey === s.key ? '<span>✓</span>' : ''}
          </button>
        `).join('') +
        `<button type="button" class="local-pop-item" data-sub-upload="1" style="border-top:1px solid rgba(255,255,255,0.08);margin-top:0.2rem;">
          <span>+ Load .srt / .vtt file…</span>
        </button>`;
    }

    renderAudioMenu() {
      const wrap = document.getElementById('local-audio-wrap');
      const menu = document.getElementById('local-audio-menu');
      const tracks = Array.isArray(this.mediaInfo?.audio) ? this.mediaInfo.audio : [];
      if (!wrap || !menu) return;
      if (tracks.length <= 1 || !this.mediaInfo?.canTranscode) {
        wrap.style.display = 'none';
        return;
      }
      wrap.style.display = 'inline-flex';
      menu.innerHTML =
        `<div class="local-pop-header">Audio Track</div>` +
        tracks.map(a => {
          const label = [
            a.title || `Track ${a.index + 1}`,
            a.lang ? a.lang.toUpperCase() : '',
            a.codec ? a.codec.toUpperCase() : '',
            a.channels ? `${a.channels}ch` : ''
          ].filter(Boolean).join(' • ');
          return `
            <button type="button" class="local-pop-item ${this.audioTrackIndex === a.index ? 'selected' : ''}" data-audio-idx="${a.index}">
              <span>${this.escapeHtml(label)}</span>
              ${this.audioTrackIndex === a.index ? '<span>✓</span>' : ''}
            </button>
          `;
        }).join('');
    }

    startTranscodeStream(startSec = 0, audioIdx = 0) {
      if (!this.currentItem || !this.video) return;
      this.usingTranscode = true;
      this.transcodeOffset = Math.max(0, Number(startSec) || 0);
      this.audioTrackIndex = Math.max(0, Number(audioIdx) || 0);
      const url = `/api/local/transcode?id=${encodeURIComponent(this.currentItem.id)}&t=${this.transcodeOffset.toFixed(3)}&a=${this.audioTrackIndex}`;
      this.video.src = url;
      this.video.playbackRate = this.speed;
      this.video.play().catch(() => {});
      if (this.activeSubKey !== 'off') {
        this.applySubtitle(this.activeSubKey);
      }
      this.renderAudioMenu();
    }

    async srtToVttBlobUrl(file) {
      const text = await file.text();
      let vtt = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/^\uFEFF/, '');
      if (!vtt.trim().startsWith('WEBVTT')) {
        vtt = 'WEBVTT\n\n' + vtt.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
      }
      const blob = new Blob([vtt], { type: 'text/vtt' });
      return URL.createObjectURL(blob);
    }

    saveResume(curSec, force = false) {
      if (!this.currentItem?.id) return;
      const now = Date.now();
      if (!force && now - this.lastSavedAt < 2800) return;
      this.lastSavedAt = now;

      const dur = this.getDuration();
      try {
        if (dur > 20 && curSec >= dur - 6) {
          localStorage.removeItem(`ivtv_resume_${this.currentItem.id}`);
        } else if (curSec >= 5) {
          localStorage.setItem(`ivtv_resume_${this.currentItem.id}`, String(Math.floor(curSec)));
        }
      } catch (e) {}
    }

    updateTimelineUI(overrideSec = null) {
      if (!this.active) return;
      const dur = this.getDuration();
      const cur = overrideSec !== null ? overrideSec : (this.isScrubbing ? this.scrubSec : this.getCurrentTime());
      const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;

      const fill = document.getElementById('local-seek-fill');
      const thumb = document.getElementById('local-seek-thumb');
      const bufEl = document.getElementById('local-seek-buffered');
      const elapsedEl = document.getElementById('local-time-elapsed');
      const totalEl = document.getElementById('local-time-total');
      const trackEl = document.getElementById('local-seek-track');

      if (fill) fill.style.width = `${pct}%`;
      if (thumb) thumb.style.left = `${pct}%`;
      if (trackEl) trackEl.setAttribute('aria-valuenow', String(Math.round(pct)));
      if (elapsedEl) elapsedEl.textContent = this.formatTime(cur);

      if (totalEl) {
        if (dur > 0) {
          const rem = Math.max(0, dur - cur);
          totalEl.textContent = this.showRemaining
            ? `-${this.formatTime(rem)} / ${this.formatTime(dur)}`
            : this.formatTime(dur);
        } else {
          totalEl.textContent = '--:--';
        }
      }

      if (bufEl && this.video && dur > 0) {
        try {
          const b = this.video.buffered;
          if (b && b.length > 0) {
            const bufEnd = (this.usingTranscode ? this.transcodeOffset : 0) + b.end(b.length - 1);
            bufEl.style.width = `${Math.max(0, Math.min(100, (bufEnd / dur) * 100))}%`;
          }
        } catch (e) {}
      }
    }

    bindEvents() {
      const seekTrack = document.getElementById('local-seek-track');
      const tooltip = document.getElementById('local-seek-tooltip');

      if (seekTrack) {
        const calcSecFromEvent = (e) => {
          const rect = seekTrack.getBoundingClientRect();
          const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0;
          if (tooltip) {
            tooltip.style.left = `${ratio * 100}%`;
            tooltip.textContent = this.formatTime(ratio * this.getDuration());
          }
          return ratio * this.getDuration();
        };

        seekTrack.addEventListener('pointermove', (e) => {
          const sec = calcSecFromEvent(e);
          if (this.isScrubbing) {
            this.scrubSec = sec;
            this.updateTimelineUI(sec);
          }
        });

        seekTrack.addEventListener('pointerdown', (e) => {
          if (this.getDuration() <= 0) return;
          e.preventDefault();
          e.stopPropagation();
          this.isScrubbing = true;
          seekTrack.classList.add('is-scrubbing');
          try { seekTrack.setPointerCapture(e.pointerId); } catch (err) {}
          this.scrubSec = calcSecFromEvent(e);
          this.updateTimelineUI(this.scrubSec);
        });

        const endScrub = (e) => {
          if (!this.isScrubbing) return;
          this.isScrubbing = false;
          seekTrack.classList.remove('is-scrubbing');
          try { seekTrack.releasePointerCapture(e.pointerId); } catch (err) {}
          this.seekTo(this.scrubSec, false);
        };

        seekTrack.addEventListener('pointerup', endScrub);
        seekTrack.addEventListener('pointercancel', endScrub);
        seekTrack.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.skip(-10); }
          if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); this.skip(10); }
        });
      }

      document.getElementById('local-time-total')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.showRemaining = !this.showRemaining;
        this.updateTimelineUI();
      });

      document.getElementById('local-restart-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.seekTo(0, true);
      });

      document.getElementById('local-prev-file-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.stepTrack(-1);
      });
      document.getElementById('local-next-file-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.stepTrack(1);
      });
      document.getElementById('local-skip-back-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.skip(-10);
      });
      document.getElementById('local-skip-fwd-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.skip(10);
      });
      document.getElementById('local-skip-30-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.skip(30);
      });

      // Popover toggles
      const bindPopToggle = (btnId, wrapId) => {
        const btn = document.getElementById(btnId);
        const wrap = document.getElementById(wrapId);
        if (!btn || !wrap) return;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const wasOpen = wrap.classList.contains('open');
          this.closeAllPopovers();
          if (!wasOpen) wrap.classList.add('open');
        });
      };
      bindPopToggle('local-speed-btn', 'local-speed-wrap');
      bindPopToggle('local-subs-btn', 'local-subs-wrap');
      bindPopToggle('local-audio-btn', 'local-audio-wrap');

      document.getElementById('local-speed-menu')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const item = e.target.closest('[data-speed]');
        if (item) this.setSpeed(Number(item.dataset.speed));
      });

      document.getElementById('local-subs-menu')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.target.closest('[data-sub-upload]')) {
          document.getElementById('local-sub-file-input')?.click();
          return;
        }
        const item = e.target.closest('[data-sub-key]');
        if (item) this.applySubtitle(item.dataset.subKey);
      });

      document.getElementById('local-sub-file-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          if (this.customSubUrl) URL.revokeObjectURL(this.customSubUrl);
          this.customSubUrl = await this.srtToVttBlobUrl(file);
          this.customSubLabel = file.name.replace(/\.[^/.]+$/, '');
          this.applySubtitle('custom:file');
          window.showToast?.(`Loaded subtitle: ${file.name}`, 'success');
        } catch (err) {
          window.showToast?.('Could not load subtitle file', 'error');
        }
        e.target.value = '';
      });

      document.getElementById('local-audio-menu')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const item = e.target.closest('[data-audio-idx]');
        if (!item) return;
        const idx = Number(item.dataset.audioIdx);
        const cur = this.getCurrentTime();
        this.startTranscodeStream(cur, idx);
        this.closeAllPopovers();
        this.flashHud(`🎧 Audio Track ${idx + 1}`);
      });

      document.getElementById('local-shuffle-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.shuffle = !this.shuffle;
        try { localStorage.setItem('ivtv_local_shuffle', this.shuffle ? '1' : '0'); } catch (err) {}
        e.currentTarget.classList.toggle('is-active', this.shuffle);
        this.flashHud(this.shuffle ? '🔀 Shuffle ON' : '🔀 Shuffle OFF');
      });

      document.getElementById('local-repeat-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const order = ['all', 'one', 'off'];
        this.repeat = order[(order.indexOf(this.repeat) + 1) % order.length];
        try { localStorage.setItem('ivtv_local_repeat', this.repeat); } catch (err) {}
        this.updateRepeatUI();
        const labels = { all: '🔁 Repeat Folder', one: '🔂 Repeat One', off: '🔁 Repeat Off' };
        this.flashHud(labels[this.repeat]);
      });

      document.addEventListener('click', () => this.closeAllPopovers());

      // Video element timeupdate / duration / ended / error listeners
      if (this.video) {
        this.video.addEventListener('timeupdate', () => {
          if (!this.active) return;
          this.updateTimelineUI();
          if (!this.video.paused) {
            this.saveResume(this.getCurrentTime(), false);
          }
        });

        this.video.addEventListener('loadedmetadata', () => {
          if (!this.active) return;
          if (!this.usingTranscode && this.video.duration && isFinite(this.video.duration)) {
            this.knownDuration = Math.max(this.knownDuration, this.video.duration);
          }
          this.video.playbackRate = this.speed;
          this.updateTimelineUI();
        });

        this.video.addEventListener('ended', () => {
          if (!this.active || !this.currentItem) return;
          try { localStorage.removeItem(`ivtv_resume_${this.currentItem.id}`); } catch (e) {}
          window.ivtvLocalMedia?.render?.();
          if (this.repeat === 'one') {
            this.seekTo(0, false);
            this.video.play().catch(() => {});
            return;
          }
          if (this.repeat === 'off') {
            this.stepTrack(1, { wrap: false });
          } else {
            this.stepTrack(1, { wrap: true });
          }
        });

        this.video.addEventListener('error', () => {
          if (!this.active || this.usingTranscode || !this.currentItem) return;
          if (this.mediaInfo?.canTranscode) {
            window.showToast?.('Switching to live HD transcode for this file format…', 'info');
            this.startTranscodeStream(this.pendingResumeSec || 0, this.audioTrackIndex);
          } else {
            window.showToast?.('This file could not be played by the available local media tools.', 'info');
          }
        });
      }
    }

    async activate(item, folderLabel = '') {
      this.ensureUI();
      if (!item || !this.video) return;
      this.video.controls = true;

      // Save resume on previous local item if switching tracks
      if (this.active && this.currentItem && this.currentItem.id !== item.id) {
        this.saveResume(this.getCurrentTime(), true);
      }

      this.active = true;
      this.currentItem = item;
      this.folderLabel = folderLabel || '';
      this.mediaInfo = null;
      this.knownDuration = 0;
      this.usingTranscode = false;
      this.transcodeOffset = 0;
      this.audioTrackIndex = 0;
      this.activeSubKey = 'off';
      this.pendingResumeSec = 0;
      this.clearSubtitleTracks();

      const modalContainer = document.getElementById('theater-modal-container');
      if (modalContainer) {
        modalContainer.classList.add('has-local-media-active');
      }

      // Check saved resume position
      let savedResume = 0;
      try {
        savedResume = Number(localStorage.getItem(`ivtv_resume_${item.id}`) || 0);
      } catch (e) {}
      if (savedResume >= 5) {
        this.pendingResumeSec = savedResume;
      }

      // Populate Seek Header UI immediately
      const extBadge = document.getElementById('local-seek-ext-badge');
      const titleEl = document.getElementById('local-seek-title');
      const techEl = document.getElementById('local-seek-tech-info');
      const queueEl = document.getElementById('local-queue-pos');

      if (extBadge) extBadge.textContent = item.ext || (item.kind === 'audio' ? 'AUDIO' : 'VIDEO');
      if (titleEl) titleEl.textContent = item.name || item.filename || 'Local Media';
      if (techEl) techEl.textContent = '';

      const lm = window.ivtvLocalMedia;
      if (queueEl && lm && Array.isArray(lm.items) && lm.items.length > 0) {
        const idx = lm.items.findIndex(x => x.id === item.id);
        queueEl.textContent = idx >= 0 ? `${idx + 1} / ${lm.items.length}` : `${lm.items.length} files`;
      } else if (queueEl) {
        queueEl.textContent = '';
      }

      this.renderSubtitlesMenu();
      this.renderAudioMenu();
      this.updateTimelineUI(this.pendingResumeSec || 0);

      // Probe backend /api/local/info for exact duration, codec compatibility, audio & subtitle tracks
      let probeData = null;
      try {
        const res = await fetch(`/api/local/info?id=${encodeURIComponent(item.id)}`);
        if (res.ok) {
          probeData = await res.json();
        }
      } catch (e) {}

      // Abort if user already switched away while probe was in flight
      if (!this.active || !this.currentItem || this.currentItem.id !== item.id) return;

      if (probeData && probeData.success) {
        this.mediaInfo = probeData;
        if (probeData.duration > 0) {
          this.knownDuration = probeData.duration;
        }
        const techParts = [];
        if (probeData.height) techParts.push(`${probeData.height}p`);
        if (probeData.vcodec) techParts.push(String(probeData.vcodec).toUpperCase());
        if (probeData.audio?.[0]?.codec) techParts.push(String(probeData.audio[0].codec).toUpperCase());
        if (techEl) techEl.textContent = techParts.join(' • ');
      }

      // Clamp resume if near end of file
      if (this.pendingResumeSec > 0 && this.knownDuration > 0 && this.pendingResumeSec >= this.knownDuration - 8) {
        this.pendingResumeSec = 0;
      }

      // Choose direct HTTP 206 stream vs live ffmpeg transcode
      if (this.mediaInfo && this.mediaInfo.direct === false && this.mediaInfo.canTranscode) {
        this.startTranscodeStream(this.pendingResumeSec || 0, 0);
      } else {
        this.usingTranscode = false;
        this.transcodeOffset = 0;
        this.video.src = item.streamUrl;
        this.video.playbackRate = this.speed;
        if (this.pendingResumeSec > 0) {
          const targetResume = this.pendingResumeSec;
          const applyInitialSeek = () => {
            try { this.video.currentTime = targetResume; } catch (e) {}
          };
          if (this.video.readyState >= 1) applyInitialSeek();
          else this.video.addEventListener('loadedmetadata', applyInitialSeek, { once: true });
        }
        this.video.play().catch(() => {});
      }

      // Auto-select first sidecar subtitle if present
      if (Array.isArray(item.subtitles) && item.subtitles.length > 0) {
        this.renderSubtitlesMenu();
      } else {
        this.renderSubtitlesMenu();
      }
      this.renderAudioMenu();
      this.updateTimelineUI();

      if (this.pendingResumeSec >= 5) {
        window.showToast?.(`Resumed "${item.name}" at ${this.formatTime(this.pendingResumeSec)}`, 'info');
      }
    }

    deactivate() {
      if (!this.active) return;
      this.saveResume(this.getCurrentTime(), true);
      this.active = false;
      this.usingTranscode = false;
      this.transcodeOffset = 0;
      this.clearSubtitleTracks();
      this.closeAllPopovers();
      if (this.video) {
        this.video.playbackRate = 1;
        this.video.controls = false;
      }
      const modalContainer = document.getElementById('theater-modal-container');
      if (modalContainer) {
        modalContainer.classList.remove('has-local-media-active');
      }
      window.ivtvLocalMedia?.render?.();
    }

    handleKeyDown(e, drawersClosed) {
      if (!this.active) return false;
      const key = e.key;

      // J / L always skip -10s / +10s in Local Media mode (when not typing)
      if (key === 'j' || key === 'J' || key === 'MediaRewind') {
        e.preventDefault();
        this.skip(-10);
        return true;
      }
      if (key === 'l' || key === 'L' || key === 'MediaFastForward') {
        e.preventDefault();
        this.skip(e.shiftKey ? 30 : 10);
        return true;
      }
      if (key === '0' || key === 'Home') {
        e.preventDefault();
        this.seekTo(0, true);
        return true;
      }
      if (key === 'End') {
        const duration = this.getDuration();
        if (duration > 0) {
          e.preventDefault();
          this.seekTo(Math.max(0, duration - 0.25), true);
          return true;
        }
      }

      // Left / Right arrows skip -10s / +10s (+30s with Shift) when drawers/menus are closed and focus isn't stepping across buttons
      if (drawersClosed && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        const activeEl = document.activeElement;
        const inBottomBtn = activeEl && activeEl.closest && activeEl.closest('#theater-controls-bar') && activeEl.tagName === 'BUTTON';
        if (!inBottomBtn) {
          e.preventDefault();
          if (key === 'ArrowLeft') this.skip(e.shiftKey ? -30 : -10);
          else this.skip(e.shiftKey ? 30 : 10);
          return true;
        }
      }
      return false;
    }
  }

  window.ivtvLocalPlayer = new IVTVLocalPlayer();
})();
