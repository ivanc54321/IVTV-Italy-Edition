/**
 * IVTV 2.0 — UK Radio Studio & Real-Time 60fps Web Audio Spectrum Analyser
 * Supports UK Hip-Hop (Capital XTRA, Rinse FM, Reprezent, etc.) + multi-genre UK stations,
 * live ICY Now-Playing track titles, 4 canvas visualizer modes, and 5 studio EQ presets.
 */

class IVTVRadioController {
  constructor() {
    this.isOpen = false;
    this.isPlaying = false;
    this.isMuted = false;
    this.volume = parseFloat(localStorage.getItem('ivtv_radio_vol') || '0.85');
    this.currentGenre = 'hip-hop';
    this.searchQuery = '';
    this.stations = [];
    this.currentStation = null;
    const vizMigrationKey = 'ivtv_radio_viz_default_vu_v1';
    if (!localStorage.getItem(vizMigrationKey)) {
      try {
        localStorage.setItem('ivtv_radio_viz', 'vu');
        localStorage.setItem(vizMigrationKey, '1');
      } catch (e) {}
    }
    this.vizMode = localStorage.getItem('ivtv_radio_viz') || 'vu'; // 'vu' (Studio VU) | 'radial' (Luminous) | 'minimal' | 'bars' | 'wave'
    this.eqPreset = localStorage.getItem('ivtv_radio_eq') || 'hiphop'; // 'flat' | 'hiphop' | 'vocal' | 'club' | 'loud'
    this.favorites = this._loadFavorites();

    this.audio = null;
    this.hls = null;
    this.audioCtx = null;
    this.sourceNode = null;
    this.bassFilter = null;
    this.midFilter = null;
    this.trebleFilter = null;
    this.compressor = null;
    this.analyser = null;
    this.freqData = null;
    this.timeData = null;
    this.peakCaps = new Float32Array(96);
    this.smoothLevels = new Float32Array(96);
    this.rafId = null;
    this.nowPlayingTimer = null;
    this.searchUnlocked = false;
    this.searchDebounce = null;
    this.theatreIdleTimer = null;
    this.preTheatreVizMode = null;
    this.listenStartTime = null;
    this.listenElapsedMs = 0;
    this._lastTheatreTimerText = '';
    this._confettiParticles = null;
    this._innerStars = null;
  }

  _loadFavorites() {
    try {
      const raw = localStorage.getItem('ivtv_radio_favorites');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  _saveFavorites() {
    try {
      localStorage.setItem('ivtv_radio_favorites', JSON.stringify(this.favorites));
    } catch (e) {}
  }

  init() {
    this.modal = document.getElementById('radio-studio-modal');
    this.miniBar = document.getElementById('radio-mini-bar');
    this.canvas = document.getElementById('radio-spectrum-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.audio = document.getElementById('ivtv-radio-audio');

    if (!this.modal || !this.audio) return;

    this.audio.volume = this.volume;
    this.audio.crossOrigin = 'anonymous';

    this._bindEvents();
    this._syncVizPills();
    this._syncEqPills();
    this.loadStations('hip-hop', '', true);
  }

  _bindEvents() {
    document.getElementById('radio-close-btn')?.addEventListener('click', () => this.closeStudio(true));
    document.getElementById('radio-minimize-btn')?.addEventListener('click', () => this.closeStudio(false));
    document.getElementById('radio-fullscreen-btn')?.addEventListener('click', () => this.toggleFullscreen());
    document.getElementById('radio-play-btn')?.addEventListener('click', () => this.togglePlayPause());
    document.getElementById('radio-theatre-play-btn')?.addEventListener('click', () => this.togglePlayPause());
    document.getElementById('radio-prev-btn')?.addEventListener('click', () => this.stepStation(-1));
    document.getElementById('radio-next-btn')?.addEventListener('click', () => this.stepStation(1));
    document.getElementById('radio-mute-btn')?.addEventListener('click', () => this.toggleMute());

    // Mini bar controls
    document.getElementById('radio-mini-open')?.addEventListener('click', () => this.openStudio());
    document.getElementById('radio-mini-play-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.togglePlayPause();
    });
    document.getElementById('radio-mini-stop-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stopPlayback();
    });

    // Volume slider
    const volSlider = document.getElementById('radio-volume-slider');
    if (volSlider) {
      volSlider.value = String(this.volume);
      volSlider.addEventListener('input', (e) => {
        this.volume = parseFloat(e.target.value);
        this.isMuted = this.volume <= 0;
        if (this.audio) {
          this.audio.volume = this.volume;
          this.audio.muted = this.isMuted;
        }
        try { localStorage.setItem('ivtv_radio_vol', String(this.volume)); } catch (err) {}
      });
    }

    // Visualizer mode switcher
    document.querySelectorAll('.radio-viz-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.vizMode = btn.dataset.viz || 'bars';
        try { localStorage.setItem('ivtv_radio_viz', this.vizMode); } catch (e) {}
        this._syncVizPills();
      });
    });

    // EQ preset switcher
    document.querySelectorAll('.radio-eq-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.eqPreset = btn.dataset.eq || 'flat';
        try { localStorage.setItem('ivtv_radio_eq', this.eqPreset); } catch (e) {}
        this._syncEqPills();
        this._applyEqPreset();
      });
    });

    // Genre pills
    document.querySelectorAll('.radio-genre-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.dataset.genre || 'hip-hop';
        this.currentGenre = g;
        this.searchQuery = '';
        const searchEl = document.getElementById('radio-search-input');
        if (searchEl) {
          searchEl.value = '';
          searchEl.readOnly = true;
          this.searchUnlocked = false;
        }
        document.querySelectorAll('.radio-genre-pill').forEach((p) => p.classList.toggle('active', p === btn));
        if (g === 'favorites') {
          this._renderStationGrid(this.favorites);
        } else {
          this.loadStations(g, '');
        }
      });
    });

    // Autofill-hardened UK Radio search
    const searchInput = document.getElementById('radio-search-input');
    if (searchInput) {
      searchInput.value = '';
      searchInput.readOnly = true;
      const unlock = () => {
        this.searchUnlocked = true;
        searchInput.readOnly = false;
      };
      searchInput.addEventListener('pointerdown', unlock);
      searchInput.addEventListener('click', unlock);
      searchInput.addEventListener('blur', () => {
        if (!searchInput.value.trim()) {
          searchInput.value = '';
          searchInput.readOnly = true;
          this.searchUnlocked = false;
        }
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          searchInput.value = '';
          this.searchQuery = '';
          searchInput.readOnly = true;
          this.searchUnlocked = false;
          searchInput.blur();
          this.loadStations(this.currentGenre === 'favorites' ? 'hip-hop' : this.currentGenre, '');
          return;
        }
        e.stopPropagation();
      });
      searchInput.addEventListener('input', (e) => {
        if (!this.searchUnlocked) {
          searchInput.value = '';
          searchInput.readOnly = true;
          return;
        }
        const q = e.target.value.trim();
        this.searchQuery = q;
        clearTimeout(this.searchDebounce);
        this.searchDebounce = setTimeout(() => {
          this.loadStations(this.currentGenre === 'favorites' ? 'hip-hop' : this.currentGenre, q);
        }, 280);
      });
    }

    // Audio element events
    this.audio.addEventListener('playing', () => {
      this.isPlaying = true;
      if (!this.listenStartTime) this.listenStartTime = performance.now();
      this._updatePlayButtons();
      this._startVisualizerLoop();
      this._updateStatusText('LIVE ON AIR');
    });
    this.audio.addEventListener('pause', () => {
      if (this.listenStartTime) {
        this.listenElapsedMs += performance.now() - this.listenStartTime;
        this.listenStartTime = null;
      }
      this.isPlaying = false;
      this._updatePlayButtons();
    });
    this.audio.addEventListener('waiting', () => {
      this._updateStatusText('BUFFERING...');
    });
    this.audio.addEventListener('error', () => {
      this._updateStatusText('STREAM UNAVAILABLE — TRY NEXT');
      if (this.listenStartTime) {
        this.listenElapsedMs += performance.now() - this.listenStartTime;
        this.listenStartTime = null;
      }
      this.isPlaying = false;
      this._updatePlayButtons();
    });

    // Theatre mode auto-hide activity listeners
    const onTheatreActivity = () => this._pokeTheatreActivity();
    this.modal.addEventListener('mousemove', onTheatreActivity, { passive: true });
    this.modal.addEventListener('touchstart', onTheatreActivity, { passive: true });
    this.modal.addEventListener('focusin', onTheatreActivity);
    window.addEventListener('keydown', onTheatreActivity, { passive: true });
    document.addEventListener('fullscreenchange', () => {
      if (!this.modal) return;
      if (!document.fullscreenElement && this.modal.classList.contains('is-fullscreen')) {
        this._exitTheatreState();
      }
      setTimeout(() => this._resizeCanvas(), 80);
    });

    // Keyboard shortcuts while Radio Studio is open
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        this.togglePlayPause();
      } else if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        const modes = ['vu', 'radial', 'minimal', 'bars', 'wave'];
        this.vizMode = modes[(modes.indexOf(this.vizMode) + 1) % modes.length];
        try { localStorage.setItem('ivtv_radio_viz', this.vizMode); } catch (err) {}
        this._syncVizPills();
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        const eqs = ['flat', 'hiphop', 'vocal', 'club', 'loud'];
        this.eqPreset = eqs[(eqs.indexOf(this.eqPreset) + 1) % eqs.length];
        this._syncEqPills();
        this._applyEqPreset();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        this.toggleFullscreen();
      } else if (e.key === 'PageDown' || e.key === 'ChannelUp' || e.key === ']') {
        e.preventDefault();
        this.stepStation(1);
      } else if (e.key === 'PageUp' || e.key === 'ChannelDown' || e.key === '[') {
        e.preventDefault();
        this.stepStation(-1);
      }
    });

    // Resize canvas cleanly
    window.addEventListener('resize', () => {
      if (this.isOpen) this._resizeCanvas();
    });
  }

  async loadStations(genre = 'hip-hop', query = '', renderHomeRow = false) {
    const grid = document.getElementById('radio-station-grid');
    if (grid && !renderHomeRow) {
      grid.innerHTML = '<div style="grid-column:1/-1;padding:1.5rem;text-align:center;color:rgba(226,232,240,0.6);">Tuning UK Radio directory...</div>';
    }
    try {
      const qs = new URLSearchParams({ genre, q: query });
      const res = await fetch(`/api/radio/stations?${qs.toString()}`);
      const data = await res.json();
      if (data && (data.success || data.ok) && Array.isArray(data.stations)) {
        this.stations = data.stations;
        this._renderStationGrid(this.stations);
        if (renderHomeRow && genre === 'hip-hop') {
          this._renderHomeRadioRow(this.stations);
        }
      }
    } catch (e) {
      if (grid) {
        grid.innerHTML = '<div style="grid-column:1/-1;padding:1.5rem;text-align:center;color:#f87171;">Could not load UK Radio stations.</div>';
      }
    }
  }

  _getInitials(name) {
    return (name || 'UK')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');
  }

  _escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  _renderHomeRadioRow(stations) {
    const track = document.getElementById('radio-home-track');
    const counter = document.getElementById('radio-home-counter');
    if (!track) return;
    const featured = stations.slice(0, 5);
    const total = featured.length;
    if (counter) {
      counter.textContent = `${stations.length} UK Hip-Hop & Live Stations`;
    }

    const backdrops = [
      'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?w=1200&auto=format&fit=crop&q=80',
      'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=1200&auto=format&fit=crop&q=80',
      'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=1200&auto=format&fit=crop&q=80',
      'https://images.unsplash.com/photo-1461784121038-f088ca1e7714?w=1200&auto=format&fit=crop&q=80',
      'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=1200&auto=format&fit=crop&q=80',
    ];

    const arrowSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9" /></svg>';

    track.innerHTML = featured.map((st, idx) => {
      const initials = this._getInitials(st.name);
      const logoHtml = st.logo
        ? `<img src="${this._escapeHtml(st.logo)}" alt="${this._escapeHtml(st.name)}" onerror="var p=this.parentElement;this.remove();if(p)p.textContent='${initials}';">`
        : initials;
      const num = String(idx + 1).padStart(2, '0');
      const totalStr = String(total).padStart(2, '0');
      const bgUrl = backdrops[idx % backdrops.length];
      const subtitle = st.tagline || `${st.genreLabel || 'Live Radio'} • ${st.bitrate || 128}k`;
      return `
        <div class="cc-card${idx === 0 ? ' active' : ''}" data-radio-id="${this._escapeHtml(st.id)}" tabindex="0" role="button" aria-label="Listen to ${this._escapeHtml(st.name)}">
          <div class="cc-img" style="background-image: url('${bgUrl}')"></div>
          <div class="cc-v-title">${this._escapeHtml(st.name)}</div>
          <div class="cc-content">
            <div class="cc-top-row">
              <div class="cc-idx">
                <span>${num} / ${totalStr}</span>
                <span class="radio-live-pill"><span class="radio-live-dot"></span>LIVE</span>
              </div>
              <div class="cc-logo-badge">${logoHtml}</div>
            </div>
            <div class="cc-meta">
              <div class="cc-text-group">
                <div class="cc-title">${this._escapeHtml(st.name)}</div>
                <div class="cc-subtitle">${this._escapeHtml(subtitle)}</div>
              </div>
              <button type="button" class="cc-cta" data-radio-id="${this._escapeHtml(st.id)}">
                Listen ${arrowSvg}
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const cards = Array.from(track.querySelectorAll('.cc-card'));
    const setActive = (targetCard) => {
      cards.forEach((c) => c.classList.toggle('active', c === targetCard));
    };

    cards.forEach((card) => {
      const id = card.dataset.radioId;
      const st = featured.find((s) => s.id === id) || stations[0];

      card.addEventListener('mouseenter', () => setActive(card));
      card.addEventListener('focus', () => setActive(card));

      card.addEventListener('click', (e) => {
        const isCta = Boolean(e.target.closest('.cc-cta'));
        const isTouch = window.matchMedia && window.matchMedia('(hover: none)').matches;
        if (isTouch && !isCta && !card.classList.contains('active')) {
          setActive(card);
          return;
        }
        setActive(card);
        this.openStudio('hip-hop', st);
      });

      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.openStudio('hip-hop', st);
        }
      });
    });
  }

  _renderStationGrid(list) {
    const studioGrid = document.getElementById('radio-station-grid');
    const theatreGrid = document.getElementById('radio-theatre-station-grid');
    if (!studioGrid && !theatreGrid) return;

    this._lastStationList = Array.isArray(list) ? list : [];
    const total = this._lastStationList.length;

    if (total === 0) {
      const emptyHtml = '<div style="width:100%;padding:1.5rem;text-align:center;color:rgba(226,232,240,0.6);display:flex;align-items:center;justify-content:center;">No stations found. Try another genre or search term.</div>';
      if (studioGrid) studioGrid.innerHTML = emptyHtml;
      if (theatreGrid) theatreGrid.innerHTML = emptyHtml;
      const sp = document.getElementById('radio-studio-pager');
      const tp = document.getElementById('radio-theatre-pager');
      if (sp) sp.style.display = 'none';
      if (tp) tp.style.display = 'none';
      return;
    }

    const pageSize = 5;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (typeof this.stationPage !== 'number' || this.stationPage < 0) this.stationPage = 0;
    if (this.stationPage >= totalPages) this.stationPage = 0;

    const start = this.stationPage * pageSize;
    const slice = this._lastStationList.slice(start, start + pageSize);

    const renderInto = (container) => {
      if (!container) return;
      const backdrops = [
        'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?w=1200&auto=format&fit=crop&q=80',
        'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=1200&auto=format&fit=crop&q=80',
        'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=1200&auto=format&fit=crop&q=80',
        'https://images.unsplash.com/photo-1461784121038-f088ca1e7714?w=1200&auto=format&fit=crop&q=80',
        'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=1200&auto=format&fit=crop&q=80',
      ];
      const arrowSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9" /></svg>';
      const favIds = new Set(this.favorites.map((f) => f.id));
      const activeIdx = slice.findIndex((s) => this.currentStation && this.currentStation.id === s.id);
      const defaultExpanded = activeIdx >= 0 ? activeIdx : 0;

      container.innerHTML = slice.map((st, idx) => {
        const isPlaying = this.currentStation && this.currentStation.id === st.id;
        const isExpanded = idx === defaultExpanded;
        const isFav = favIds.has(st.id);
        const initials = this._getInitials(st.name);
        const logoHtml = st.logo
          ? `<img src="${this._escapeHtml(st.logo)}" alt="${this._escapeHtml(st.name)}" onerror="var p=this.parentElement;this.remove();if(p)p.textContent='${initials}';">`
          : initials;
        const starSvg = isFav
          ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>'
          : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
        const num = String(idx + 1).padStart(2, '0');
        const totalStr = String(slice.length).padStart(2, '0');
        const bgUrl = backdrops[(start + idx) % backdrops.length];
        const subtitle = st.tagline || `${st.genreLabel || 'Live Radio'} • ${st.bitrate || 128}k`;
        return `
          <div class="cc-card${isExpanded ? ' active' : ''}${isPlaying ? ' is-playing' : ''}" data-radio-id="${this._escapeHtml(st.id)}" tabindex="0" role="button" aria-label="Play ${this._escapeHtml(st.name)}">
            <div class="cc-img" style="background-image: url('${bgUrl}')"></div>
            <div class="cc-v-title">${this._escapeHtml(st.name)}</div>
            <div class="cc-content">
              <div class="cc-top-row">
                <div class="cc-idx">
                  <span>${num} / ${totalStr}</span>
                  <span class="radio-live-pill"><span class="radio-live-dot"></span>${isPlaying ? 'PLAYING' : 'LIVE'}</span>
                </div>
                <div class="cc-top-actions">
                  <button type="button" class="cc-fav-btn ${isFav ? 'active' : ''}" data-fav-id="${this._escapeHtml(st.id)}" title="${isFav ? 'Remove from Radio Favorites' : 'Add to Radio Favorites'}" aria-label="${isFav ? 'Remove from Radio Favorites' : 'Add to Radio Favorites'}">${starSvg}</button>
                  <div class="cc-logo-badge">${logoHtml}</div>
                </div>
              </div>
              <div class="cc-meta">
                <div class="cc-text-group">
                  <div class="cc-title">${this._escapeHtml(st.name)}</div>
                  <div class="cc-subtitle">${this._escapeHtml(subtitle)}</div>
                </div>
                <button type="button" class="cc-cta" data-radio-id="${this._escapeHtml(st.id)}">
                  ${isPlaying ? 'Playing' : 'Play'} ${arrowSvg}
                </button>
              </div>
            </div>
          </div>
        `;
      }).join('');

      const cards = Array.from(container.querySelectorAll('.cc-card'));
      const setActive = (targetCard) => {
        cards.forEach((c) => c.classList.toggle('active', c === targetCard));
      };

      cards.forEach((card) => {
        const id = card.dataset.radioId;
        const st = slice.find((s) => s.id === id);

        card.addEventListener('mouseenter', () => setActive(card));
        card.addEventListener('focus', () => setActive(card));

        card.addEventListener('click', (e) => {
          if (e.target.closest('.cc-fav-btn')) return;
          const isCta = Boolean(e.target.closest('.cc-cta'));
          const isTouch = window.matchMedia && window.matchMedia('(hover: none)').matches;
          if (isTouch && !isCta && !card.classList.contains('active')) {
            setActive(card);
            return;
          }
          setActive(card);
          if (st) this.playStation(st);
        });

        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (st) this.playStation(st);
          }
        });
      });

      container.querySelectorAll('.cc-fav-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.dataset.favId;
          const st = this._lastStationList.find((s) => s.id === id) || this.favorites.find((s) => s.id === id);
          if (!st) return;
          const idx = this.favorites.findIndex((f) => f.id === id);
          if (idx >= 0) {
            this.favorites.splice(idx, 1);
            window.showToast?.(`Removed ${st.name} from Radio Favorites`, 'info');
          } else {
            this.favorites.unshift(st);
            window.showToast?.(`Saved ${st.name} to Radio Favorites ★`, 'success');
          }
          this._saveFavorites();
          this._renderStationGrid(this.currentGenre === 'favorites' ? this.favorites : this.stations);
        });
      });
    };

    renderInto(studioGrid);
    renderInto(theatreGrid);

    const updatePager = (pagerId, prevId, nextId, infoId) => {
      const pager = document.getElementById(pagerId);
      const prevBtn = document.getElementById(prevId);
      const nextBtn = document.getElementById(nextId);
      const infoEl = document.getElementById(infoId);
      if (!pager) return;
      pager.style.display = total > pageSize ? 'flex' : 'none';
      if (infoEl) infoEl.textContent = `${start + 1}–${Math.min(start + pageSize, total)} of ${total}`;
      if (prevBtn) {
        prevBtn.disabled = this.stationPage <= 0;
        prevBtn.onclick = () => {
          if (this.stationPage > 0) {
            this.stationPage -= 1;
            this._renderStationGrid(this._lastStationList);
          }
        };
      }
      if (nextBtn) {
        nextBtn.disabled = this.stationPage >= totalPages - 1;
        nextBtn.onclick = () => {
          if (this.stationPage < totalPages - 1) {
            this.stationPage += 1;
            this._renderStationGrid(this._lastStationList);
          }
        };
      }
    };

    updatePager('radio-studio-pager', 'radio-studio-prev', 'radio-studio-next', 'radio-studio-page-info');
    updatePager('radio-theatre-pager', 'radio-theatre-prev', 'radio-theatre-next', 'radio-theatre-page-info');
  }

  openStudio(genre = null, autoStation = null) {
    if (!this.modal) return;
    // Pause Live TV if open so audio never overlaps
    if (window.ivtvPlayer && window.ivtvPlayer.isOpen) {
      window.ivtvPlayer.closePlayer();
    }

    this.isOpen = true;
    this.modal.classList.add('active');
    if (this.miniBar) this.miniBar.classList.remove('active');
    document.body.style.overflow = 'hidden';

    if (genre && genre !== this.currentGenre) {
      this.currentGenre = genre;
      document.querySelectorAll('.radio-genre-pill').forEach((p) => {
        p.classList.toggle('active', p.dataset.genre === genre);
      });
      this.loadStations(genre, '');
    }

    requestAnimationFrame(() => {
      this._resizeCanvas();
      this._startVisualizerLoop();
    });

    if (autoStation) {
      this.playStation(autoStation);
    } else if (!this.currentStation && this.stations.length > 0) {
      this.playStation(this.stations[0]);
    }
  }

  closeStudio(stopAudio = false) {
    if (!this.modal) return;
    this.isOpen = false;
    this._exitTheatreState();
    this.modal.classList.remove('active');
    document.body.style.overflow = '';

    if (document.fullscreenElement === this.modal) {
      try { document.exitFullscreen().catch(() => {}); } catch (e) {}
    }

    if (stopAudio) {
      this.stopPlayback();
    } else if (this.currentStation && this.isPlaying) {
      if (this.miniBar) this.miniBar.classList.add('active');
      this._stopVisualizerLoop();
    } else {
      this._stopVisualizerLoop();
    }
  }

  stopPlayback() {
    if (this.hls) {
      try { this.hls.destroy(); } catch (e) {}
      this.hls = null;
    }
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
      } catch (e) {}
    }
    this.isPlaying = false;
    this.listenStartTime = null;
    this.listenElapsedMs = 0;
    if (this.nowPlayingTimer) {
      clearInterval(this.nowPlayingTimer);
      this.nowPlayingTimer = null;
    }
    if (this.miniBar) this.miniBar.classList.remove('active');
    this._stopVisualizerLoop();
    this._updatePlayButtons();
  }

  toggleFullscreen() {
    if (!this.modal) return;
    const entering = !this.modal.classList.contains('is-fullscreen');
    if (entering) {
      this.modal.classList.add('is-fullscreen');
      this.preTheatreVizMode = this.vizMode;
      this.vizMode = 'radial';
      this._syncVizPills();
      this._pokeTheatreActivity();
      if (this.modal.requestFullscreen) {
        this.modal.requestFullscreen().catch(() => {});
      }
    } else {
      this._exitTheatreState();
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    }
    setTimeout(() => this._resizeCanvas(), 120);
  }

  _exitTheatreState() {
    if (!this.modal) return;
    this.modal.classList.remove('is-fullscreen', 'is-theatre-idle');
    if (this.theatreIdleTimer) {
      clearTimeout(this.theatreIdleTimer);
      this.theatreIdleTimer = null;
    }
    if (this.preTheatreVizMode) {
      this.vizMode = this.preTheatreVizMode;
      this.preTheatreVizMode = null;
      this._syncVizPills();
    }
  }

  _pokeTheatreActivity() {
    if (!this.modal || !this.modal.classList.contains('is-fullscreen')) return;
    this.modal.classList.remove('is-theatre-idle');
    if (this.theatreIdleTimer) clearTimeout(this.theatreIdleTimer);
    this.theatreIdleTimer = setTimeout(() => {
      if (this.modal && this.modal.classList.contains('is-fullscreen')) {
        this.modal.classList.add('is-theatre-idle');
      }
    }, 3200);
  }

  _initWebAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || !this.audio) return;

    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
      this.sourceNode = this.audioCtx.createMediaElementSource(this.audio);

      this.bassFilter = this.audioCtx.createBiquadFilter();
      this.bassFilter.type = 'lowshelf';
      this.bassFilter.frequency.value = 85;

      this.midFilter = this.audioCtx.createBiquadFilter();
      this.midFilter.type = 'peaking';
      this.midFilter.frequency.value = 1200;
      this.midFilter.Q.value = 1.0;

      this.trebleFilter = this.audioCtx.createBiquadFilter();
      this.trebleFilter.type = 'highshelf';
      this.trebleFilter.frequency.value = 9500;

      this.compressor = this.audioCtx.createDynamicsCompressor();
      this.compressor.threshold.value = -18;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.16;

      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.8;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Uint8Array(this.analyser.fftSize);

      this.sourceNode
        .connect(this.bassFilter)
        .connect(this.midFilter)
        .connect(this.trebleFilter)
        .connect(this.compressor)
        .connect(this.analyser)
        .connect(this.audioCtx.destination);

      this._applyEqPreset();
    }

    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  _applyEqPreset() {
    if (!this.audioCtx || !this.bassFilter) return;
    const now = this.audioCtx.currentTime;
    const presets = {
      flat:   { bass: 0, mid: 0, treble: 0 },
      hiphop: { bass: 7.5, mid: -1.5, treble: 3.0 },
      vocal:  { bass: -1.0, mid: 5.0, treble: 2.0 },
      club:   { bass: 9.0, mid: 1.0, treble: 5.5 },
      loud:   { bass: 5.5, mid: 3.0, treble: 4.5 },
    };
    const p = presets[this.eqPreset] || presets.flat;
    this.bassFilter.gain.setTargetAtTime(p.bass, now, 0.04);
    this.midFilter.gain.setTargetAtTime(p.mid, now, 0.04);
    this.trebleFilter.gain.setTargetAtTime(p.treble, now, 0.04);
  }

  playStation(station) {
    if (!station || !this.audio) return;
    this.currentStation = station;
    this.listenElapsedMs = 0;
    this.listenStartTime = null;
    this._lastTheatreTimerText = '';
    try { localStorage.setItem('ivtv_radio_last_station', station.id); } catch (e) {}

    // Ensure TV player is stopped
    if (window.ivtvPlayer && window.ivtvPlayer.isOpen) {
      window.ivtvPlayer.closePlayer();
    }

    this._initWebAudio();

    if (this.hls) {
      try { this.hls.destroy(); } catch (e) {}
      this.hls = null;
    }

    const isItalyMode = window.ivtvPlayer
      ? Boolean(window.ivtvPlayer.italyMode)
      : (localStorage.getItem('ivtv_italy_mode') !== 'false');
    const italyParam = isItalyMode ? '&italy=1' : '';
    const defaultProxyPath = station.isHls
      ? `/api/proxy/hls?url=${encodeURIComponent(station.streamUrl)}${italyParam}`
      : `/api/proxy/audio?url=${encodeURIComponent(station.streamUrl)}${italyParam}`;
    const playUrl = station.playUrl
      ? (isItalyMode && station.playUrl.startsWith('/api/proxy/') && !station.playUrl.includes('italy=')
          ? `${station.playUrl}${station.playUrl.includes('?') ? '&' : '?'}italy=1`
          : station.playUrl)
      : defaultProxyPath;
    this._updateStageMetadata(station, 'Connecting to live UK stream...');
    this._renderStationGrid(this.currentGenre === 'favorites' ? this.favorites : this.stations);

    if (station.isHls && window.Hls && window.Hls.isSupported()) {
      this.hls = new window.Hls({ lowLatencyMode: true });
      this.hls.loadSource(playUrl);
      this.hls.attachMedia(this.audio);
      this.hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        this.audio.play().catch(() => {});
      });
    } else {
      this.audio.src = playUrl;
      this.audio.play().catch(() => {});
    }

    this._startVisualizerLoop();
    this._startNowPlayingPolling(station);
  }

  togglePlayPause() {
    if (!this.audio) return;
    if (!this.currentStation && this.stations.length > 0) {
      this.playStation(this.stations[0]);
      return;
    }
    if (this.audio.paused) {
      this._initWebAudio();
      this.audio.play().catch(() => {});
    } else {
      this.audio.pause();
    }
  }

  toggleMute() {
    if (!this.audio) return;
    this.isMuted = !this.isMuted;
    this.audio.muted = this.isMuted;
    const muteBtn = document.getElementById('radio-mute-btn');
    if (muteBtn) muteBtn.classList.toggle('active', this.isMuted);
  }

  stepStation(dir) {
    const list = this.currentGenre === 'favorites' && this.favorites.length > 0 ? this.favorites : this.stations;
    if (!list || list.length === 0) return;
    const idx = this.currentStation ? list.findIndex((s) => s.id === this.currentStation.id) : -1;
    const nextIdx = idx === -1 ? (dir >= 0 ? 0 : list.length - 1) : (idx + dir + list.length) % list.length;
    this.playStation(list[nextIdx]);
  }

  _startNowPlayingPolling(station) {
    if (this.nowPlayingTimer) clearInterval(this.nowPlayingTimer);
    const poll = async () => {
      if (!this.currentStation || this.currentStation.id !== station.id) return;
      try {
        const res = await fetch(`/api/radio/nowplaying?url=${encodeURIComponent(station.streamUrl)}`);
        const data = await res.json();
        if (data && data.success && data.raw) {
          const display = data.artist && data.title ? `${data.artist} — ${data.title}` : data.raw;
          this._updateStageMetadata(station, display);
          this._updateMediaSession(station, data.title || data.raw, data.artist || station.name);
        } else {
          this._updateStageMetadata(station, station.tagline || 'Live UK Broadcast');
          this._updateMediaSession(station, station.name, station.genreLabel || 'UK Radio');
        }
      } catch (e) {}
    };
    poll();
    this.nowPlayingTimer = setInterval(poll, 20000);
  }

  _updateMediaSession(station, title, artist) {
    try {
      if ('mediaSession' in navigator && window.MediaMetadata) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: title || station.name,
          artist: artist || 'IVTV UK Radio',
          album: station.genreLabel || 'UK Radio',
          artwork: station.logo ? [{ src: station.logo, sizes: '150x150', type: 'image/png' }] : [],
        });
      }
    } catch (e) {}
  }

  _updateStageMetadata(station, trackText) {
    const nameEl = document.getElementById('radio-stage-station-name');
    const trackEl = document.getElementById('radio-stage-track');
    const techEl = document.getElementById('radio-stage-tech');
    const artEl = document.getElementById('radio-stage-art');
    const miniSt = document.getElementById('radio-mini-station');
    const miniTr = document.getElementById('radio-mini-track');

    if (nameEl) nameEl.textContent = station.name;
    if (trackEl) trackEl.textContent = trackText;
    if (techEl) techEl.textContent = `${station.genreLabel} • ${station.codec} ${station.bitrate || 128} kbps • ${station.city || 'UK'}`;
    if (artEl) {
      const initials = this._getInitials(station.name);
      artEl.innerHTML = station.logo
        ? `<img src="${this._escapeHtml(station.logo)}" alt="${this._escapeHtml(station.name)}" onerror="var p=this.parentElement;this.remove();if(p)p.textContent='${initials}';">`
        : initials;
    }
    if (miniSt) miniSt.textContent = station.name;
    if (miniTr) miniTr.textContent = trackText;

    const theatreTitle = document.getElementById('radio-theatre-title');
    const theatreSub = document.getElementById('radio-theatre-subtitle');
    if (theatreTitle) theatreTitle.textContent = station.name;
    if (theatreSub) theatreSub.textContent = trackText || `${station.genreLabel} • UK Radio`;
  }

  _updateStatusText(text) {
    const el = document.getElementById('radio-status-badge-text');
    if (el) el.textContent = text;
  }

  _updatePlayButtons() {
    const playIcon = this.isPlaying
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
    const theatreIcon = this.isPlaying
      ? '<svg width="42" height="42" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1.4"/><rect x="14" y="4" width="5" height="16" rx="1.4"/></svg>'
      : '<svg width="42" height="42" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
    const mainBtn = document.getElementById('radio-play-btn');
    const miniBtn = document.getElementById('radio-mini-play-btn');
    const theatreBtn = document.getElementById('radio-theatre-play-btn');
    if (mainBtn) mainBtn.innerHTML = playIcon;
    if (miniBtn) miniBtn.innerHTML = playIcon;
    if (theatreBtn) theatreBtn.innerHTML = theatreIcon;
  }

  _syncVizPills() {
    document.querySelectorAll('.radio-viz-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.viz === this.vizMode);
    });
  }

  _syncEqPills() {
    document.querySelectorAll('.radio-eq-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.eq === this.eqPreset);
    });
  }

  _resizeCanvas() {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(320, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(160, Math.floor(rect.height * dpr));
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  _startVisualizerLoop() {
    if (this.rafId) return;
    this._resizeCanvas();
    const loop = () => {
      if (!this.isOpen) {
        this.rafId = null;
        return;
      }
      this._renderSpectrumFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  _stopVisualizerLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _renderSpectrumFrame() {
    if (!this.ctx || !this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = this.canvas.width / dpr;
    const H = this.canvas.height / dpr;
    const ctx = this.ctx;

    ctx.clearRect(0, 0, W, H);

    // Get live FFT & waveform from AnalyserNode (or gentle idle pulse if paused)
    let bassEnergy = 0;
    if (this.analyser && this.freqData && this.timeData && this.isPlaying) {
      this.analyser.getByteFrequencyData(this.freqData);
      this.analyser.getByteTimeDomainData(this.timeData);
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += this.freqData[i];
      bassEnergy = sum / (12 * 255);
    } else if (this.freqData && this.timeData) {
      const t = performance.now() * 0.002;
      for (let i = 0; i < this.freqData.length; i++) {
        this.freqData[i] = Math.max(0, Math.floor((Math.sin(t + i * 0.25) * 0.5 + 0.5) * 28));
      }
      for (let i = 0; i < this.timeData.length; i++) {
        this.timeData[i] = 128 + Math.floor(Math.sin(t * 2 + i * 0.06) * 8);
      }
      bassEnergy = 0.08;
    }

    const isTheatre = Boolean(this.modal && this.modal.classList.contains('is-fullscreen'));
    const useLuminous = isTheatre || this.vizMode === 'radial';

    // Subtle bass-reactive studio atmosphere (Luminous Theatre aesthetic for Theatre & Radial)
    if (useLuminous) {
      this._drawTheatreAtmosphere(ctx, W, H, bassEnergy);
      if (isTheatre) this._updateTheatreHudMetrics(bassEnergy);
    } else {
      const glow = ctx.createRadialGradient(W * 0.5, H * 0.54, 12, W * 0.5, H * 0.54, W * 0.46);
      glow.addColorStop(0, `rgba(0, 255, 136, ${0.06 + bassEnergy * 0.16})`);
      glow.addColorStop(0.55, `rgba(56, 189, 248, ${0.02 + bassEnergy * 0.06})`);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
    }

    // Drive subtle live pulse on the hairline signal bar
    const sigFill = document.getElementById('radio-signal-fill');
    if (sigFill) {
      sigFill.style.opacity = String(0.45 + Math.min(0.55, bassEnergy * 0.9));
    }

    if (!this.freqData) return;

    if (this.vizMode === 'wave') {
      this._drawWaveform(ctx, W, H, bassEnergy);
    } else if (this.vizMode === 'radial') {
      this._drawRadial(ctx, W, H, bassEnergy, true);
    } else if (this.vizMode === 'vu') {
      this._drawStudioVU(ctx, W, H);
    } else if (this.vizMode === 'bars') {
      this._drawLedBars(ctx, W, H);
    } else {
      this._drawMinimalLines(ctx, W, H, bassEnergy);
    }
  }

  /**
   * Mixkit #611 ("Simple Lines Horizontal Audio Visualizer") faithful canvas engine:
   * Thin rounded-cap vertical frequency lines mirrored symmetrically across a luminous
   * horizontal center horizon, with white core + emerald/cyan outer glow and smooth easing.
   */
  _drawMinimalLines(ctx, W, H, bassEnergy) {
    const lineCount = Math.min(84, Math.max(44, Math.floor((W - 64) / 13)));
    const padX = Math.max(28, W * 0.045);
    const usableW = W - padX * 2;
    const step = usableW / Math.max(1, lineCount - 1);
    const centerY = H * 0.56;
    const maxHalfH = H * 0.30;
    const lineW = Math.max(2.2, Math.min(3.4, step * 0.28));

    ctx.save();
    // Hairline horizontal horizon (ADBE Mirror axis)
    const axisGrad = ctx.createLinearGradient(padX, centerY, W - padX, centerY);
    axisGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    axisGrad.addColorStop(0.15, 'rgba(0, 255, 136, 0.25)');
    axisGrad.addColorStop(0.5, `rgba(255, 255, 255, ${0.38 + bassEnergy * 0.25})`);
    axisGrad.addColorStop(0.85, 'rgba(56, 189, 248, 0.25)');
    axisGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.strokeStyle = axisGrad;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, centerY);
    ctx.lineTo(W - padX, centerY);
    ctx.stroke();

    ctx.lineCap = 'round';
    const half = (lineCount - 1) / 2;

    for (let i = 0; i < lineCount; i++) {
      // Symmetric center-weighted frequency mapping (low/bass in center, treble tapering out)
      const normDist = Math.abs(i - half) / Math.max(1, half);
      const bin = Math.min(this.freqData.length - 1, Math.floor(Math.pow(normDist, 1.25) * (this.freqData.length * 0.58)));
      // Gentle Hanning edge envelope so outer lines feather gracefully
      const edgeTaper = 0.28 + 0.72 * Math.cos(normDist * Math.PI * 0.46);
      const target = (this.freqData[bin] / 255) * edgeTaper;

      // Smooth exponential attack / release
      const prev = this.smoothLevels[i] || 0;
      const level = target > prev ? prev + (target - prev) * 0.45 : prev + (target - prev) * 0.18;
      this.smoothLevels[i] = level;

      const x = padX + i * step;
      const halfH = Math.max(2.5, level * maxHalfH);

      // Soft outer aura (ADBE Outer Glow)
      ctx.shadowColor = normDist < 0.45 ? 'rgba(0, 255, 136, 0.65)' : 'rgba(56, 189, 248, 0.55)';
      ctx.shadowBlur = 8 + level * 14;

      // Vertical mirrored gradient (white core -> emerald/cyan tips)
      const grad = ctx.createLinearGradient(x, centerY - halfH, x, centerY + halfH);
      const tipColor = normDist < 0.45 ? '#00ff88' : '#38bdf8';
      grad.addColorStop(0, tipColor);
      grad.addColorStop(0.38, '#e2fdf4');
      grad.addColorStop(0.5, '#ffffff');
      grad.addColorStop(0.62, '#e2fdf4');
      grad.addColorStop(1, tipColor);

      ctx.strokeStyle = grad;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(x, centerY - halfH);
      ctx.lineTo(x, centerY + halfH);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawLedBars(ctx, W, H) {
    const barCount = Math.min(64, Math.max(32, Math.floor(W / 16)));
    const padX = 20;
    const usableW = W - padX * 2;
    const gap = 4;
    const barW = Math.max(4, (usableW - gap * (barCount - 1)) / barCount);
    const maxH = H * 0.66;
    const baseY = H - 22;

    for (let i = 0; i < barCount; i++) {
      // Logarithmic-ish bin mapping so sub-bass & vocal ranges look balanced
      const bin = Math.min(this.freqData.length - 1, Math.floor(Math.pow(i / barCount, 1.35) * (this.freqData.length * 0.72)));
      const val = this.freqData[bin] / 255;
      const barH = Math.max(3, val * maxH);
      const x = padX + i * (barW + gap);
      const y = baseY - barH;

      // Peak hold with smooth gravity decay
      if (barH > this.peakCaps[i]) {
        this.peakCaps[i] = barH;
      } else {
        this.peakCaps[i] = Math.max(3, this.peakCaps[i] - 1.45);
      }

      const grad = ctx.createLinearGradient(x, baseY, x, baseY - maxH);
      grad.addColorStop(0, '#00ff88');
      grad.addColorStop(0.55, '#00e5ff');
      grad.addColorStop(0.85, '#facc15');
      grad.addColorStop(1, '#fb7185');

      ctx.fillStyle = grad;
      ctx.fillRect(x, y, barW, barH);

      // Subtle dark horizontal LED segment lines
      ctx.fillStyle = 'rgba(5, 9, 14, 0.42)';
      for (let sy = baseY - 6; sy > y; sy -= 6) {
        ctx.fillRect(x, sy, barW, 1.5);
      }

      // Floating Peak Hold Cap
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, baseY - this.peakCaps[i] - 3, barW, 2.5);

      // Subtle floor mirror reflection
      ctx.fillStyle = 'rgba(0, 255, 136, 0.14)';
      ctx.fillRect(x, baseY + 3, barW, Math.min(16, barH * 0.16));
    }
  }

  _drawWaveform(ctx, W, H, bassEnergy) {
    const midY = H * 0.62;
    const amp = H * 0.34;
    ctx.save();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#00ff88';
    ctx.shadowColor = '#00ff88';
    ctx.shadowBlur = 14 + bassEnergy * 18;
    ctx.beginPath();
    const len = this.timeData.length;
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * W;
      const v = (this.timeData[i] - 128) / 128;
      const y = midY + v * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Secondary cyan echo wave
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.55)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * W;
      const v = (this.timeData[i] - 128) / 128;
      const y = midY - v * amp * 0.55;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _getStationAccentRgb() {
    const hex = (this.currentStation && this.currentStation.accent) || '';
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!m) return [210, 224, 245];
    // Blend station accent toward luminous silver-white for high-contrast Theatre aesthetic
    const r = Math.round(parseInt(m[1], 16) * 0.45 + 255 * 0.55);
    const g = Math.round(parseInt(m[2], 16) * 0.45 + 255 * 0.55);
    const b = Math.round(parseInt(m[3], 16) * 0.45 + 255 * 0.55);
    return [r, g, b];
  }

  _updateTheatreHudMetrics(bassEnergy) {
    const timerEl = document.getElementById('radio-theatre-timer');
    if (timerEl) {
      const totalMs = this.listenElapsedMs + (this.listenStartTime ? performance.now() - this.listenStartTime : 0);
      const totalSec = Math.max(0, Math.floor(totalMs / 1000));
      const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const secs = String(totalSec % 60).padStart(2, '0');
      const formatted = `${mins}:${secs}`;
      if (formatted !== this._lastTheatreTimerText) {
        this._lastTheatreTimerText = formatted;
        timerEl.textContent = formatted;
      }
    }

    const levelEl = document.getElementById('radio-theatre-level-fill');
    if (levelEl) {
      const pct = this.isPlaying ? Math.min(96, Math.max(14, 18 + bassEnergy * 78)) : 12;
      levelEl.style.width = `${pct.toFixed(1)}%`;
    }
  }

  _drawTheatreAtmosphere(ctx, W, H, bassEnergy) {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const [ar, ag, ab] = this._getStationAccentRgb();
    const now = performance.now() * 0.001;

    // 1. Subtle volumetric spotlight halo behind the centerpiece
    const halo = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.62);
    halo.addColorStop(0, `rgba(255, 255, 255, ${0.09 + bassEnergy * 0.14})`);
    halo.addColorStop(0.32, `rgba(${ar}, ${ag}, ${ab}, ${0.05 + bassEnergy * 0.08})`);
    halo.addColorStop(0.7, 'rgba(15, 23, 42, 0.04)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);

    // 2. Soft volumetric stage beams fanning outward
    ctx.save();
    ctx.translate(cx, cy);
    const beamCount = 12;
    const maxBeamLen = Math.hypot(W, H) * 0.6;
    for (let i = 0; i < beamCount; i++) {
      const baseAngle = (i / beamCount) * Math.PI * 2 + now * 0.03;
      const spread = 0.055 + Math.sin(now * 0.6 + i) * 0.015;
      const beamAlpha = (0.018 + bassEnergy * 0.032) * (0.65 + 0.35 * Math.sin(now * 0.9 + i * 1.7));
      const grad = ctx.createRadialGradient(0, 0, Math.min(W, H) * 0.16, 0, 0, maxBeamLen);
      grad.addColorStop(0, `rgba(255, 255, 255, ${beamAlpha})`);
      grad.addColorStop(0.6, `rgba(${ar}, ${ag}, ${ab}, ${beamAlpha * 0.35})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, maxBeamLen, baseAngle - spread, baseAngle + spread);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 3. Drifting confetti / bokeh flecks in the background
    if (!this._confettiParticles) {
      this._confettiParticles = Array.from({ length: 75 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 0.9 + Math.random() * 2.1,
        vx: (Math.random() - 0.5) * 0.00025,
        vy: 0.00018 + Math.random() * 0.00045,
        alpha: 0.12 + Math.random() * 0.38,
        tilt: Math.random() * Math.PI
      }));
    }

    ctx.save();
    for (const p of this._confettiParticles) {
      const speedMult = this.isPlaying ? 1 + bassEnergy * 1.8 : 0.45;
      p.x += p.vx * speedMult;
      p.y += p.vy * speedMult;
      if (p.y > 1.03) { p.y = -0.03; p.x = Math.random(); }
      if (p.x < -0.02) p.x = 1.02;
      if (p.x > 1.02) p.x = -0.02;

      const px = p.x * W;
      const py = p.y * H;
      ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha * (0.7 + bassEnergy * 0.5)})`;
      ctx.beginPath();
      ctx.ellipse(px, py, p.r, p.r * 0.65, p.tilt + now * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 4. Deep cinematic edge vignette
    const vig = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.25, cx, cy, Math.max(W, H) * 0.72);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.72)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }

  _drawRadial(ctx, W, H, bassEnergy, isTheatre = false) {
    const cx = W * 0.5;
    const cy = H * (isTheatre ? 0.5 : 0.55);
    const minDim = Math.min(W, H);
    const baseR = minDim * (isTheatre ? 0.22 : 0.205) + bassEnergy * (isTheatre ? 15 : 12);
    const bars = 72;
    const maxLen = minDim * (isTheatre ? 0.27 : 0.26);
    const [ar, ag, ab] = this._getStationAccentRgb();
    const now = performance.now() * 0.001;

    ctx.save();

    // Inner starfield particles inside the circular ring
    if (!this._innerStars) {
      this._innerStars = Array.from({ length: 92 }, () => ({
        angle: Math.random() * Math.PI * 2,
        dist: Math.random(),
        size: 0.8 + Math.random() * 2.1,
        speed: 0.0012 + Math.random() * 0.0028,
        twinkle: Math.random() * Math.PI * 2
      }));
    }

    const innerLimit = Math.max(12, baseR - 10);
    for (const s of this._innerStars) {
      s.dist += s.speed * (this.isPlaying ? 1 + bassEnergy * 2.2 : 0.35);
      if (s.dist > 1) {
        s.dist = 0.04;
        s.angle = Math.random() * Math.PI * 2;
      }
      const rad = s.dist * innerLimit;
      const sx = cx + Math.cos(s.angle) * rad;
      const sy = cy + Math.sin(s.angle) * rad;
      const edgeFade = Math.sin(s.dist * Math.PI);
      const alpha = Math.min(0.95, edgeFade * (0.45 + 0.45 * Math.sin(now * 2.4 + s.twinkle) + bassEnergy * 0.35));

      ctx.fillStyle = isTheatre
        ? `rgba(255, 255, 255, ${alpha})`
        : `rgba(190, 255, 232, ${alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s.size * (0.85 + bassEnergy * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }

    // Radiating luminous light-beam bars + perimeter LED dots
    for (let i = 0; i < bars; i++) {
      const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
      const bin = Math.min(this.freqData.length - 1, Math.floor((i / bars) * (this.freqData.length * 0.65)));
      const target = this.freqData[bin] / 255;
      this.smoothLevels[i] = this.smoothLevels[i] * 0.72 + target * 0.28;
      const val = this.smoothLevels[i];
      const len = 8 + val * maxLen;

      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const x1 = cx + cos * (baseR + 5);
      const y1 = cy + sin * (baseR + 5);
      const x2 = cx + cos * (baseR + 5 + len);
      const y2 = cy + sin * (baseR + 5 + len);

      const beamGrad = ctx.createLinearGradient(x1, y1, x2, y2);
      if (isTheatre) {
        beamGrad.addColorStop(0, `rgba(255, 255, 255, ${0.42 + val * 0.55})`);
        beamGrad.addColorStop(0.35, `rgba(${ar}, ${ag}, ${ab}, ${0.26 + val * 0.45})`);
        beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      } else {
        beamGrad.addColorStop(0, `rgba(255, 255, 255, ${0.38 + val * 0.5})`);
        beamGrad.addColorStop(0.45, val > 0.65 ? 'rgba(250, 204, 21, 0.7)' : 'rgba(0, 229, 255, 0.65)');
        beamGrad.addColorStop(1, 'rgba(0, 255, 136, 0)');
      }

      ctx.strokeStyle = beamGrad;
      ctx.lineWidth = isTheatre ? 3.2 + val * 2.4 : 2.6 + val * 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Perimeter glowing dot
      const dx = cx + cos * baseR;
      const dy = cy + sin * baseR;
      ctx.fillStyle = isTheatre
        ? `rgba(255, 255, 255, ${0.65 + val * 0.35})`
        : (val > 0.7 ? '#facc15' : '#00ff88');
      ctx.beginPath();
      ctx.arc(dx, dy, isTheatre ? 2.1 + val * 1.1 : 1.8 + val * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle inner halo ring
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(8, baseR - 8), 0, Math.PI * 2);
    ctx.strokeStyle = isTheatre
      ? `rgba(255, 255, 255, ${0.22 + bassEnergy * 0.35})`
      : 'rgba(0, 255, 136, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.restore();
  }

  _drawStudioVU(ctx, W, H) {
    const avgRange = (start, end) => {
      let s = 0;
      const e = Math.min(end, this.freqData.length);
      for (let i = start; i < e; i++) s += this.freqData[i];
      return s / Math.max(1, (e - start) * 255);
    };
    const bands = [
      { label: 'SUB BASS', val: avgRange(0, 10), color: '#00ff88' },
      { label: 'PUNCH / LOW', val: avgRange(10, 28), color: '#22d3ee' },
      { label: 'VOCAL / MID', val: avgRange(28, 70), color: '#a855f7' },
      { label: 'AIR / TREBLE', val: avgRange(70, 140), color: '#facc15' },
    ];
    const padX = Math.max(36, W * 0.14);
    const trackW = W - padX * 2;
    const startY = H * 0.42;
    const rowH = Math.min(34, (H * 0.5) / bands.length);

    ctx.save();
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    bands.forEach((b, idx) => {
      const y = startY + idx * (rowH + 6);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
      ctx.fillText(b.label, padX, y - 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(padX, y, trackW, 12);
      ctx.fillStyle = b.color;
      ctx.fillRect(padX, y, Math.max(6, b.val * trackW), 12);
    });
    ctx.restore();
  }
}

window.ivtvRadio = new IVTVRadioController();
document.addEventListener('DOMContentLoaded', () => {
  window.ivtvRadio.init();
});
