/* ==========================================================================
   IVTV UI RENDERER & INTERACTION CONTROLLER
   ========================================================================== */

class UIController {
  constructor() {
    this.currentHeroIndex = 0;
    this.activeFilter = 'all';
    this.activeEPGCategory = 'all';
    this.searchQuery = '';
    this.heroTimer = null;
    this.videoEndedHandler = null;
    this.videoFallbackTimer = null;
    this.epgClockTimer = null;
    this.epgScrolled = false;

    // All UK Channels Directory State
    this.allChannelsCategory = 'all';
    this.allChannelsSort = 'lcn'; // 'lcn' | 'views' | 'name' | 'rating'
    this.allChannelsView = 'grid'; // 'grid' | 'carousel'
    this.allChannelsQuery = '';
    this.justDraggedLiveChannels = false;
  }

  init() {
    this.setupHeroActions();
    this.renderHero();
    this.renderTopRanked();
    this.renderUsTvDirectory();
    this.renderFreeviewSection();
    this.renderProvidersBar();
    this.renderCategorySections();
    this.renderEPG();
    this.setupEPGClock();
    this.setupHeroAutoSlide();
    this.setupEventListeners();

    // Expose global hero tuner for buttons and hotkeys
    window.tuneHeroChannel = () => this.tuneHeroChannel();
  }

  tuneHeroChannel() {
    const showcases = window.IVTV_DATA?.heroShowcases;
    if (!showcases || showcases.length === 0) return;
    const current = showcases[this.currentHeroIndex] || showcases[0];
    if (current && window.ivtvPlayer) {
      window.ivtvPlayer.openPlayer(current.channelId);
    }
  }

  // ==========================================================================
  // HERO SHOWCASE SECTION
  // ==========================================================================

  renderHero() {
    const showcases = window.IVTV_DATA.heroShowcases;
    const current = showcases[this.currentHeroIndex];
    if (!current) return;

    // Update Backdrop Media (Video & Image)
    const backdropImg = document.getElementById('hero-backdrop-img');
    const backdropVideo = document.getElementById('hero-backdrop-video');

    if (current.video && backdropVideo) {
      // Ensure completely silent
      backdropVideo.muted = true;
      backdropVideo.volume = 0;

      // Load source if changed
      if (!backdropVideo.currentSrc || !backdropVideo.currentSrc.includes('ivtv-intro')) {
        backdropVideo.src = current.video;
        backdropVideo.load();
      }
      backdropVideo.currentTime = 0;
      backdropVideo.style.opacity = '1';
      const playPromise = backdropVideo.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {});
      }
      if (backdropImg) {
        backdropImg.style.opacity = '0';
      }
    } else {
      if (backdropVideo) {
        backdropVideo.style.opacity = '0';
        backdropVideo.pause();
      }
      if (backdropImg) {
        backdropImg.style.opacity = '0';
        setTimeout(() => {
          backdropImg.src = current.image;
          backdropImg.style.opacity = '1';
        }, 200);
      }
    }

    // Update Hero Content
    const titleEl = document.getElementById('hero-title');
    const descEl = document.getElementById('hero-desc');
    const badgesEl = document.getElementById('hero-badges');
    const playBtn = document.getElementById('hero-play-btn');
    const favBtn = document.getElementById('hero-fav-btn');

    if (titleEl) titleEl.textContent = current.title;
    if (descEl) descEl.textContent = current.synopsis;

    if (badgesEl) {
      badgesEl.innerHTML = '';
    }

    // Render hero slide pagination
    this.renderHeroPagination();
  }

  setupHeroActions() {
    const playBtn = document.getElementById('hero-play-btn');
    const guideBtn = document.getElementById('hero-guide-btn');
    const browseBtn = document.getElementById('hero-browse-btn');

    if (playBtn) {
      this.updateHeroPlayButtonHint();
      playBtn.addEventListener('click', (e) => {
        e.preventDefault();
        const targetId = this.getPrimaryLiveChannel();
        if (window.ivtvPlayer) {
          window.ivtvPlayer.openPlayer(targetId);
          const ch = window.IVTV_DATA?.channels?.find(c => c.id === targetId);
          if (ch && window.showToast) {
            window.showToast(`Starting Live Broadcast: ${ch.name}`, 'success');
          }
        }
      });

      // Keep button hint and Last Watched row in sync if recent channels change
      window.addEventListener('ivtv:recent-changed', () => {
        this.updateHeroPlayButtonHint();
        this.renderLastWatchedRow();
      });
    }

    if (guideBtn) {
      guideBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.openTVGuide();
      });
    }

    const radioBtn = document.getElementById('hero-radio-btn');
    if (radioBtn) {
      radioBtn.addEventListener('click', (e) => {
        e.preventDefault();
        window.ivtvRadio?.openStudio('hip-hop');
      });
    }

    const heroMoviesBtn = document.getElementById('hero-movies-btn');
    if (heroMoviesBtn) {
      heroMoviesBtn.addEventListener('click', (e) => {
        e.preventDefault();
        document.getElementById('movies-hub-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setTimeout(() => document.getElementById('hydra-search-input')?.focus(), 350);
      });
    }

    // Homepage HydraHD Movies & Streaming Cinema Hub
    const hydraGrid = document.getElementById('hydra-results-grid');
    const hydraStatus = document.getElementById('hydra-results-status');
    const hydraBadge = document.getElementById('hydra-results-badge');
    const hydraSearchForm = document.getElementById('hydra-search-form');
    const hydraSearchInput = document.getElementById('hydra-search-input');
    const hydraSearchClear = document.getElementById('hydra-search-clear-btn');
    const hydraCatPills = document.getElementById('hydra-category-pills');
    const hydraShieldBtn = document.getElementById('hydra-hub-shield-toggle');
    const hydraShieldLabel = document.getElementById('hydra-hub-shield-label');

    const escHtml = (str) => String(str || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));

    const syncHubShieldUI = () => {
      const isOn = localStorage.getItem('ivtv_hydra_shield_v3') !== '0';
      if (hydraShieldBtn) hydraShieldBtn.classList.toggle('is-on', isOn);
      if (hydraShieldLabel) hydraShieldLabel.textContent = isOn ? '🛡 Ad-Shield: ON' : '🛡 Ad-Shield: OFF';
    };
    syncHubShieldUI();

    hydraShieldBtn?.addEventListener('click', () => {
      const next = localStorage.getItem('ivtv_hydra_shield_v3') === '0';
      try { localStorage.setItem('ivtv_hydra_shield_v3', next ? '1' : '0'); } catch (e) {}
      if (window.ivtvPlayer) {
        window.ivtvPlayer.hydraShieldEnabled = next;
        window.ivtvPlayer.updateHydraShieldUI?.();
      }
      syncHubShieldUI();
      window.showToast?.(next ? '🛡 Ad-Shield enabled for Cinema Theater' : 'Ad-Shield disabled', next ? 'success' : 'info');
    });

    const renderHydraSkeletons = (count = 6) => {
      if (!hydraGrid) return;
      hydraGrid.innerHTML = Array.from({ length: count }).map(() => '<div class="hydra-poster-skeleton"></div>').join('');
    };

    const renderHydraResults = (data, labelText) => {
      if (!hydraGrid) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      if (hydraStatus) {
        hydraStatus.textContent = items.length
          ? `${labelText} • ${items.length} ${items.length === 1 ? 'title' : 'titles'} ready to stream`
          : `No results found for "${data?.query || ''}"`;
      }
      if (hydraBadge) {
        hydraBadge.textContent = items.length ? `${items.length} Titles` : 'HydraHD On-Demand';
      }

      if (!items.length) {
        hydraGrid.innerHTML = `<div class="hydra-empty-state">No movies or series matched your search. Try another title or switch category.</div>`;
        return;
      }

      hydraGrid.innerHTML = items.map((item, idx) => {
        const title = escHtml(item.title);
        const typeLabel = item.type === 'series' ? 'SERIES' : 'MOVIE';
        const quality = escHtml(item.quality || 'HD');
        const year = escHtml(item.year || '');
        const rating = item.rating ? `★ ${escHtml(item.rating)}` : '';
        const mediaHtml = item.poster
          ? `<img class="hydra-poster-img" src="${escHtml(item.poster)}" alt="${title}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><div class="hydra-poster-fallback" style="display:none;">${title}</div>`
          : `<div class="hydra-poster-fallback">${title}</div>`;

        return `
          <button type="button" class="hydra-poster-card" data-hydra-idx="${idx}" title="Watch ${title} in Theater Mode">
            <div class="hydra-poster-media">
              <span class="hydra-poster-badge-tl">${quality}</span>
              ${rating ? `<span class="hydra-poster-badge-tr">${rating}</span>` : ''}
              ${mediaHtml}
              <div class="hydra-poster-play-overlay">
                <span class="hydra-poster-play-btn">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                </span>
              </div>
            </div>
            <div class="hydra-poster-info">
              <div class="hydra-poster-title">${title}</div>
              <div class="hydra-poster-sub">
                <span>${typeLabel}</span>
                <span>${year}</span>
              </div>
            </div>
          </button>
        `;
      }).join('');

      hydraGrid.querySelectorAll('.hydra-poster-card').forEach((card) => {
        card.addEventListener('click', () => {
          const item = items[Number(card.dataset.hydraIdx)];
          if (item) {
            window.ivtvPlayer?.openHydraTitle?.(item);
          }
        });
      });
    };

    const loadHydraBrowse = async (cat = 'trending', query = '') => {
      if (!hydraGrid) return;
      renderHydraSkeletons(6);
      if (hydraStatus) {
        hydraStatus.textContent = query ? `Searching HydraHD for "${query}"…` : `Loading ${cat} cinema…`;
      }
      try {
        const params = new URLSearchParams();
        params.set('cat', cat);
        if (query) params.set('q', query);
        const res = await fetch(`/api/hydra/browse?${params.toString()}`);
        const data = await res.json();
        const label = query
          ? `Search results for "${query}"`
          : ({ trending: 'Trending Now', movies: 'Popular Movies', series: 'TV Series', anime: 'Anime' }[cat] || 'Cinema');
        renderHydraResults(data, label);
      } catch (err) {
        if (hydraStatus) hydraStatus.textContent = 'Could not reach HydraHD right now.';
        hydraGrid.innerHTML = `<div class="hydra-empty-state">Unable to load HydraHD results. Please try again.</div>`;
      }
    };

    if (hydraSearchForm && hydraSearchInput) {
      hydraSearchInput.addEventListener('input', () => {
        if (hydraSearchClear) {
          hydraSearchClear.style.display = hydraSearchInput.value.trim() ? 'inline-flex' : 'none';
        }
      });
      hydraSearchClear?.addEventListener('click', () => {
        hydraSearchInput.value = '';
        hydraSearchClear.style.display = 'none';
        const activeCat = hydraCatPills?.querySelector('.hydra-cat-pill.active')?.dataset.hydraCat || 'trending';
        loadHydraBrowse(activeCat, '');
      });
      hydraSearchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = hydraSearchInput.value.trim();
        if (!val) {
          const activeCat = hydraCatPills?.querySelector('.hydra-cat-pill.active')?.dataset.hydraCat || 'trending';
          loadHydraBrowse(activeCat, '');
          return;
        }
        if (/^https?:\/\/(www\.)?hydrahd\.gd\/(movie|watchseries)\//i.test(val)) {
          window.ivtvPlayer?.openHydraTitle?.({ url: val, title: 'HydraHD Cinema' });
          return;
        }
        hydraCatPills?.querySelectorAll('.hydra-cat-pill').forEach(p => p.classList.remove('active'));
        loadHydraBrowse('search', val);
      });
    }

    hydraCatPills?.querySelectorAll('.hydra-cat-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        hydraCatPills.querySelectorAll('.hydra-cat-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        if (hydraSearchInput) hydraSearchInput.value = '';
        if (hydraSearchClear) hydraSearchClear.style.display = 'none';
        loadHydraBrowse(pill.dataset.hydraCat || 'trending', '');
      });
    });

    if (hydraGrid) {
      loadHydraBrowse('trending', '');
    }

    if (browseBtn) {
      browseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        const skySection = document.getElementById('sky-channels-section');
        if (skySection) {
          skySection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }


  }

  getPrimaryLiveChannel() {
    try {
      const channels = window.IVTV_DATA?.channels || [];
      // 1. Always prioritize the exact Last Channel Watched (including Sports, US TV, Freeview, Sky, or Plex)
      const last = window.ivtvStorage?.getLastChannel?.() || localStorage.getItem('ivtv_last_channel_v1');
      if (last) {
        const foundLast = channels.find(c => c.id === last);
        if (foundLast) return foundLast.id;
      }

      // 2. Fallback to most recent entry in watch history
      if (window.ivtvStorage) {
        const recent = window.ivtvStorage.getRecent();
        if (recent && recent.length > 0) {
          const foundRecent = channels.find(c => c.id === recent[0]);
          if (foundRecent) return foundRecent.id;
        }
      }

      // 3. Fallback to first favorited channel
      if (window.ivtvStorage) {
        const favs = window.ivtvStorage.getFavorites();
        if (favs && favs.length > 0) {
          const firstFav = channels.find(c => c.id === favs[0]);
          if (firstFav) return firstFav.id;
        }
      }
    } catch (e) {}
    // Rock-solid flagship verified live broadcast channel
    return 'sky-atlantic-uk';
  }

  updateHeroPlayButtonHint() {
    const hintEl = document.getElementById('hero-play-channel-hint');
    if (!hintEl) return;
    const targetId = this.getPrimaryLiveChannel();
    const ch = window.IVTV_DATA?.channels?.find(c => c.id === targetId);
    if (ch) {
      hintEl.textContent = ch.chNumber ? `CH ${ch.chNumber} • ${ch.name}` : ch.name;
    }
  }

  renderHeroPagination() {
    const showcases = window.IVTV_DATA.heroShowcases;
    const paginationContainer = document.getElementById('hero-pagination');

    if (paginationContainer) {
      paginationContainer.innerHTML = showcases.map((_, idx) => `
        <div class="hero-dot-bar ${idx === this.currentHeroIndex ? 'active' : ''}" data-index="${idx}"></div>
      `).join('');

      paginationContainer.querySelectorAll('.hero-dot-bar').forEach(dot => {
        dot.addEventListener('click', () => {
          this.setHeroSlide(parseInt(dot.dataset.index, 10));
        });
      });
    }

    this.initCarouselMouseNavigation();
  }

  setHeroSlide(index) {
    this.currentHeroIndex = index;
    this.renderHero();
    this.resetHeroTimer();
  }

  nextHeroSlide() {
    const total = window.IVTV_DATA.heroShowcases.length;
    this.currentHeroIndex = (this.currentHeroIndex + 1) % total;
    this.renderHero();
    this.resetHeroTimer();
  }

  prevHeroSlide() {
    const total = window.IVTV_DATA.heroShowcases.length;
    this.currentHeroIndex = (this.currentHeroIndex - 1 + total) % total;
    this.renderHero();
    this.resetHeroTimer();
  }

  setupHeroAutoSlide() {
    this.resetHeroTimer();
  }

  resetHeroTimer() {
    if (this.heroTimer) {
      clearInterval(this.heroTimer);
      this.heroTimer = null;
    }

    const backdropVideo = document.getElementById('hero-backdrop-video');
    if (this.videoEndedHandler && backdropVideo) {
      backdropVideo.removeEventListener('ended', this.videoEndedHandler);
      this.videoEndedHandler = null;
    }
    if (this.videoFallbackTimer) {
      clearTimeout(this.videoFallbackTimer);
      this.videoFallbackTimer = null;
    }

    const showcases = window.IVTV_DATA?.heroShowcases;
    const current = showcases ? showcases[this.currentHeroIndex] : null;

    if (current && current.video && backdropVideo) {
      // Intro video plays completely to the end before switching to the next slide
      this.videoEndedHandler = () => {
        this.nextHeroSlide();
      };
      backdropVideo.addEventListener('ended', this.videoEndedHandler, { once: true });

      // Fallback timer in case autoplay/ended event is delayed or interrupted
      const fallbackMs = (backdropVideo.duration && !isNaN(backdropVideo.duration) && backdropVideo.duration > 0)
        ? Math.ceil((backdropVideo.duration + 1) * 1000)
        : 11000;
      this.videoFallbackTimer = setTimeout(() => {
        this.nextHeroSlide();
      }, fallbackMs);
      return;
    }

    // Standard auto-slide interval for image slides
    this.heroTimer = setInterval(() => {
      this.nextHeroSlide();
    }, 7500);
  }

  // Helper for category and channel icon
  getChannelIcon(ch) {
    const name = ch.name;
    if (name.includes('F1') || name.includes('Racing')) return '🏎️';
    if (name.includes('Premier League') || name.includes('Football') || name.includes('LaLiga')) return '⚽';
    if (name.includes('Tennis')) return '🎾';
    if (name.includes('Golf')) return '⛳';
    if (name.includes('Cricket')) return '🏏';
    if (name.includes('Action')) return '💥';
    if (name.includes('Horror') || name.includes('Sci-Fi')) return '🛸';
    if (name.includes('Comedy')) return '🎭';
    if (name.includes('Crime')) return '🔍';
    if (name.includes('Drama') || name.includes('Atlantic')) return '🎬';
    if (name.includes('News')) return '📡';
    if (name.includes('Arts')) return '🎨';
    if (name.includes('History')) return '🏛️';
    if (ch.category === 'Cinema') return '🍿';
    return '📺';
  }

  isSportsChannel(c) {
    if (!c) return false;
    const cat = (c.category || '').toLowerCase();
    const name = (c.name || '').toLowerCase();
    const genre = (c.genre || '').toLowerCase();
    const id = (c.id || '').toLowerCase();
    return cat === 'sports' || 
           name.includes('sport') || 
           name.includes('premier league') || 
           name.includes('laliga') || 
           name.includes('tnt') || 
           name.includes('racing') || 
           name.includes('rally') || 
           name.includes('cricket') || 
           name.includes('golf') || 
           name.includes('tennis') || 
           id.includes('sport') ||
           id.includes('f1') ||
           id.includes('tnt') ||
           id.includes('racing') ||
           id.includes('rally') ||
           id.includes('cricket') ||
           id.includes('golf') ||
           id.includes('tennis') ||
           genre.includes('motorsport') ||
           genre.includes('football') ||
           genre.includes('racing') ||
           genre.includes('cricket') ||
           genre.includes('golf') ||
           genre.includes('tennis') ||
           genre.includes('sports');
  }

  getHomeChannels() {
    return (window.IVTV_DATA?.channels || []).filter(c => !this.isSportsChannel(c) && c.category !== 'US TV');
  }

  // ==========================================================================
  // CHANNEL CARD BACKDROP RESOLVER (RELEVANT CINEMATIC BROADCAST IMAGES)
  // ==========================================================================

  getChannelBackdrop(ch) {
    if (ch.backdrop) return ch.backdrop;
    const id = (ch.id || '').toLowerCase();
    const cat = (ch.category || '').toLowerCase();
    const genre = (ch.genre || '').toLowerCase();

    if (id.includes('f1') || id.includes('racing') || genre.includes('motorsport')) {
      return 'assets/images/cards/card-f1.jpg';
    }
    if (id.includes('premier-league') || id.includes('football') || id.includes('main-event') || id.includes('tnt') || genre.includes('football')) {
      return 'assets/images/cards/card-stadium.jpg';
    }
    if (cat === 'sports' || genre.includes('tennis') || genre.includes('golf') || genre.includes('cricket') || genre.includes('combat') || genre.includes('action')) {
      return 'assets/images/cards/card-sports.jpg';
    }
    if (id.includes('bloomberg') || genre.includes('financial') || genre.includes('market')) {
      return 'assets/images/cards/card-finance.jpg';
    }
    if (cat === 'news' || id.includes('cnn') || id.includes('sky-news') || id.includes('fox') || id.includes('msnbc') || id.includes('russia-today') || id.includes('rt') || genre.includes('news')) {
      return 'assets/images/cards/card-newsroom.jpg';
    }
    if (id.includes('nature') || id.includes('documentar') || id.includes('history') || genre.includes('nature') || genre.includes('wildlife') || genre.includes('factual')) {
      return 'assets/images/cards/card-nature.jpg';
    }
    if (id.includes('sci-fi') || id.includes('scifi') || genre.includes('sci-fi')) {
      return 'assets/images/cards/card-scifi.jpg';
    }
    if (id.includes('action') || genre.includes('action') || genre.includes('thriller')) {
      return 'assets/images/cards/card-action.jpg';
    }
    if (cat === 'cinema') {
      return 'assets/images/cards/card-cinema.jpg';
    }
    if (cat === 'entertainment' || id.includes('atlantic') || id.includes('showcase') || id.includes('max') || id.includes('hbo') || id.includes('channel')) {
      return 'assets/images/cards/card-drama.jpg';
    }
    return 'assets/images/cards/card-cinema.jpg';
  }

  // ==========================================================================
  // CHANNEL CARD BUILDER WITH ACCURATE LIVE BROADCAST METADATA
  // ==========================================================================

  buildChannelCardInner(ch, isFav, rank = null, isDraggable = false) {
    const icon = this.getChannelIcon(ch);
    const prog = window.ivtvEPG ? window.ivtvEPG.getCurrentProgram(ch.id) : null;
    const progTitle = prog ? prog.title : 'Live Television Broadcast';
    const progTime = prog ? `${prog.startTimeFormatted} - ${prog.endTimeFormatted}` : '24/7 Live HD';
    const progLeft = prog ? `${prog.minutesLeft}m left` : 'Live';
    const progPercent = prog ? (prog.progressPercent || 35) : 35;
    const chNum = ch.chNumber ? `CH ${ch.chNumber}` : '';
    const logoSrc = ch.logo || (ch.logoUrl || '');
    const fallbackLogoSrc = ch.logoUrl || '';
    const backdropSrc = this.getChannelBackdrop(ch);

    const liveBadge = rank
      ? `<span class="card-live-chip most-viewed-pill"><span class="live-pulse-dot" style="width:5px;height:5px;"></span> #${rank} MOST VIEWED</span>`
      : `<span class="card-live-chip"><span class="live-pulse-dot" style="width:5px;height:5px;"></span> LIVE</span>`;

    const dragBadge = isDraggable
      ? `<span class="card-drag-chip" title="Drag to rearrange position">
           <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="6" r="2.2"/><circle cx="16" cy="6" r="2.2"/><circle cx="8" cy="12" r="2.2"/><circle cx="16" cy="12" r="2.2"/><circle cx="8" cy="18" r="2.2"/><circle cx="16" cy="18" r="2.2"/></svg>
           <span>DRAG</span>
         </span>`
      : '';

    const viewsBadge = rank
      ? `<span class="card-views-count highlight-views">🔥 ${ch.views} viewers</span>`
      : `<span class="card-views-count">👁 ${ch.views}</span>`;

    return `
      <div class="card-media">
        <div class="card-media-bg card-media-logo-wrap">
          <img class="card-bg-backdrop-img" src="${backdropSrc}" alt="${ch.name} Broadcast" loading="lazy">
          <div class="card-backdrop-overlay"></div>
          <div class="card-logo-ambient-glow" style="background: ${ch.gradient};"></div>
          <div class="card-logo-emblem-plate">
            <img class="card-channel-logo-img" 
                 src="${logoSrc}" 
                 alt="${ch.name} Logo" 
                 loading="lazy"
                 onerror="if (this.dataset.fb !== '1' && '${fallbackLogoSrc}') { this.dataset.fb = '1'; this.src = '${fallbackLogoSrc}'; } else { this.style.display='none'; this.nextElementSibling.style.display='flex'; }">
            <div class="card-logo-fallback-badge" style="display: none;">
              <span style="font-size: 1.6rem; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.6));">${icon}</span>
              <span style="text-shadow: 0 2px 8px rgba(0,0,0,0.7);">${ch.name}</span>
            </div>
          </div>
        </div>
        <div class="card-media-overlay">
          <div class="card-play-icon">
            <svg width="18" height="18" viewBox="0 0 24 24"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          </div>
        </div>
        <div class="card-top-badges">
          <div class="card-top-badges-left">
            ${liveBadge}
            ${dragBadge}
          </div>
          <button class="card-fav-btn ${isFav ? 'active' : ''}" title="${isFav ? 'Remove from Watchlist' : 'Add to Watchlist'}" onclick="event.stopPropagation(); window.UIControllerInstance.handleFavClick('${ch.id}', this)">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          </button>
        </div>
      </div>
      <div class="card-body">
        <div class="card-header-line">
          <span class="card-title">${ch.name}</span>
          ${chNum ? `<span class="card-ch-num-badge">${chNum}</span>` : ''}
        </div>

        <!-- Real-Time Broadcast Programme Details -->
        <div class="card-live-now-block">
          <div class="card-now-playing-title" title="${progTitle}">
            <span class="card-now-pulse-dot"></span>
            <span class="card-now-text">${progTitle}</span>
          </div>
          <div class="card-prog-meta-row">
            <span class="card-prog-time">${progTime}</span>
            <span class="card-prog-remaining">${progLeft}</span>
          </div>
          <div class="card-prog-progress-wrap">
            <div class="card-prog-progress-fill" style="width: ${progPercent}%;"></div>
          </div>
        </div>

        <div class="card-subinfo">
          <span class="card-category-tag">${ch.genre || ch.category}</span>
          ${viewsBadge}
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // TOP RANKED CHANNELS WITH GIANT OUTLINED NUMERALS (1, 2, 3...)
  // ==========================================================================

  renderTopRanked() {
    const track = document.getElementById('ranked-channels-track');
    if (!track) return;

    // Strictly non-sports channels sorted by views descending
    const sorted = this.getHomeChannels()
      .sort((a, b) => (b.viewsNum || 0) - (a.viewsNum || 0))
      .slice(0, 10);

    track.innerHTML = sorted.map((ch, index) => {
      const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
      const rank = index + 1;
      return this.buildRankedPosterCard(ch, rank, isFav);
    }).join('');

    this.initCarouselMouseNavigation();
  }

  buildRankedPosterCard(ch, rank, isFav) {
    const icon = this.getChannelIcon(ch);
    const chNum = ch.chNumber ? `CH ${ch.chNumber}` : '';
    const logoSrc = ch.logo || (ch.logoUrl || '');
    const fallbackLogoSrc = ch.logoUrl || '';
    const backdropSrc = this.getChannelBackdrop(ch);

    return `
      <div class="ranked-card-wrapper" data-channel-id="${ch.id}">
        <div class="giant-rank-numeral rank-${rank}">${rank}</div>
        <div class="ranked-poster-item" onclick="window.ivtvPlayer.openPlayer('${ch.id}')">
          <div class="ranked-poster-media">
            <div class="card-media-bg card-media-logo-wrap">
              <img class="card-bg-backdrop-img" src="${backdropSrc}" alt="${ch.name} Broadcast" loading="lazy">
              <div class="card-backdrop-overlay"></div>
              <div class="card-logo-ambient-glow" style="background: ${ch.gradient};"></div>
              <div class="card-logo-emblem-plate">
                <img class="card-channel-logo-img" 
                     src="${logoSrc}" 
                     alt="${ch.name} Logo" 
                     loading="lazy"
                     onerror="if (this.dataset.fb !== '1' && '${fallbackLogoSrc}') { this.dataset.fb = '1'; this.src = '${fallbackLogoSrc}'; } else { this.style.display='none'; this.nextElementSibling.style.display='flex'; }">
                <div class="card-logo-fallback-badge" style="display: none;">
                  <span style="font-size: 1.6rem;">${icon}</span>
                  <span>${ch.name}</span>
                </div>
              </div>
            </div>
            <div class="card-media-overlay">
              <div class="card-play-icon">
                <svg width="20" height="20" viewBox="0 0 24 24"><polygon points="5 3 19 12 5 21 5 3"/></svg>
              </div>
            </div>
            <div class="ranked-badge-overlay">
              <span class="ranked-pill">#${rank}</span>
            </div>
            <button class="card-fav-btn ${isFav ? 'active' : ''}" title="${isFav ? 'Remove from Watchlist' : 'Add to Watchlist'}" onclick="event.stopPropagation(); window.UIControllerInstance.handleFavClick('${ch.id}', this)">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            </button>
          </div>
          <div class="ranked-poster-meta">
            <div class="ranked-poster-title">${ch.name}</div>
            <div class="ranked-poster-sub">
              <span class="ranked-cat">${ch.category}</span>
              ${chNum ? `<span class="ranked-chnum">${chNum}</span>` : ''}
              <span class="ranked-views">🔥 ${ch.views}</span>
              <span class="ranked-rating">★ ${ch.rating || 4.9}</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // STREAMING PROVIDERS / NETWORK PILLS BAR
  // ==========================================================================

  renderProvidersBar() {
    const bar = document.getElementById('providers-bar');
    if (!bar) return;

    bar.innerHTML = window.IVTV_DATA.networks.map(net => {
      const iconContent = net.icon 
        ? `<img src="${net.icon}" class="provider-logo-img" alt="${net.name}" onerror="this.outerHTML='${net.name.charAt(0)}'">` 
        : net.name.charAt(0);

      return `
        <button class="provider-badge-btn ${this.activeFilter === net.id ? 'active' : ''}" data-filter="${net.id}">
          <div class="provider-logo-circle ${net.badgeClass || ''}">${iconContent}</div>
          <span>${net.name}</span>
        </button>
      `;
    }).join('');

    bar.querySelectorAll('.provider-badge-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeFilter = btn.dataset.filter;
        this.renderProvidersBar();
        this.applyFilter();
      });
    });
  }

  // ==========================================================================
  // ==========================================================================
  // WATCH LIVE CHANNELS COMPLETE DIRECTORY CONTROLLER
  // ==========================================================================

  getDefaultLiveChannelsOrder() {
    return this.getHomeChannels().map(c => c.id);
  }

  getLiveChannelsOrder() {
    const defaultOrder = this.getDefaultLiveChannelsOrder();
    try {
      const saved = localStorage.getItem('ivtv_live_channels_order');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const list = parsed.filter(id => {
            const ch = window.IVTV_DATA?.channels?.find(c => c.id === id);
            return ch && !this.isSportsChannel(ch);
          });
          defaultOrder.forEach(id => {
            if (!list.includes(id)) list.push(id);
          });
          return list;
        }
      }
    } catch (e) {
      console.warn('Failed to parse saved live channels order:', e);
    }
    return defaultOrder;
  }

  saveLiveChannelsOrder(orderArray) {
    try {
      localStorage.setItem('ivtv_live_channels_order', JSON.stringify(orderArray));
    } catch (e) {
      console.warn('Failed to save live channels order:', e);
    }
  }

  resetLiveChannelsOrder() {
    try {
      localStorage.removeItem('ivtv_live_channels_order');
    } catch (e) {}
    this.renderAllUKChannels();
    if (window.showToast) {
      window.showToast('Watch Live Channels order reset to default', 'info');
    }
  }

  renderAllUKChannels() {
    const grid = document.getElementById('all-channels-grid');
    const track = document.getElementById('all-channels-track');
    const carouselWrapper = document.getElementById('all-channels-carousel-wrapper');
    const emptyState = document.getElementById('all-channels-empty');
    const statusText = document.getElementById('all-channels-status-text');
    const counterBadge = document.getElementById('all-uk-channels-counter');

    if (!grid) return;

    let channels = this.getHomeChannels();

    // Filter by Category
    if (this.allChannelsCategory === 'most-viewed') {
      channels.sort((a, b) => (b.viewsNum || 0) - (a.viewsNum || 0));
      channels = channels.slice(0, 10);
    } else if (this.allChannelsCategory === 'freeview') {
      const fvOrder = this.getFreeviewOrder();
      channels = fvOrder
        .map(id => window.IVTV_DATA?.channels?.find(c => c.id === id && !this.isSportsChannel(c)))
        .filter(Boolean);
    } else if (this.allChannelsCategory && this.allChannelsCategory !== 'all') {
      channels = channels.filter(ch => ch.category === this.allChannelsCategory && !this.isSportsChannel(ch));
    } else {
      // 'all' category: respect user's custom dragged order if saved
      const savedOrder = this.getLiveChannelsOrder();
      const map = new Map(channels.map(c => [c.id, c]));
      const ordered = [];
      savedOrder.forEach(id => {
        if (map.has(id)) {
          ordered.push(map.get(id));
          map.delete(id);
        }
      });
      for (const ch of map.values()) {
        ordered.push(ch);
      }
      channels = ordered;
    }

    // Filter by In-Section Search Query
    if (this.allChannelsQuery) {
      const q = this.allChannelsQuery.toLowerCase().trim();
      channels = channels.filter(ch => {
        return ch.name.toLowerCase().includes(q) ||
               (ch.chNumber && ch.chNumber.toString().includes(q)) ||
               (ch.genre && ch.genre.toLowerCase().includes(q)) ||
               (ch.category && ch.category.toLowerCase().includes(q)) ||
               (Array.isArray(ch.tags) && ch.tags.some(t => t.toLowerCase().includes(q)));
      });
    }

    // Sort Channels (apply when sort dropdown changed)
    if (this.allChannelsCategory === 'most-viewed') {
      channels.sort((a, b) => (b.viewsNum || 0) - (a.viewsNum || 0));
    } else if (this.allChannelsSort === 'views') {
      channels.sort((a, b) => (b.viewsNum || 0) - (a.viewsNum || 0));
    } else if (this.allChannelsSort === 'name') {
      channels.sort((a, b) => a.name.localeCompare(b.name));
    } else if (this.allChannelsSort === 'rating') {
      channels.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else if (this.allChannelsSort === 'lcn' && this.allChannelsCategory !== 'all') {
      channels.sort((a, b) => (a.chNumber || 999) - (b.chNumber || 999));
    }

    // Update Counts & Badges
    const totalCount = this.getHomeChannels().length;
    if (counterBadge) {
      counterBadge.textContent = `${totalCount} Live Channels`;
    }
    if (statusText) {
      statusText.textContent = `Showing ${channels.length} of ${totalCount} UK Channels`;
    }

    // Update Pill Count Badges
    const mostViewedCount = 10;
    const freeviewCount = this.getDefaultFreeviewOrder().length;
    const cinemaCount = this.getHomeChannels().filter(c => c.category === 'Cinema').length;
    const entCount = this.getHomeChannels().filter(c => c.category === 'Entertainment').length;
    const newsCount = this.getHomeChannels().filter(c => c.category === 'News').length;

    const countAll = document.getElementById('count-pill-all');
    const countMostViewed = document.getElementById('count-pill-most-viewed');
    const countFreeview = document.getElementById('count-pill-freeview');
    const countCinema = document.getElementById('count-pill-cinema');
    const countEnt = document.getElementById('count-pill-entertainment');
    const countNews = document.getElementById('count-pill-news');

    if (countAll) countAll.textContent = totalCount;
    if (countMostViewed) countMostViewed.textContent = mostViewedCount;
    if (countFreeview) countFreeview.textContent = freeviewCount;
    if (countCinema) countCinema.textContent = cinemaCount;
    if (countEnt) countEnt.textContent = entCount;
    if (countNews) countNews.textContent = newsCount;

    // Handle Empty State
    if (channels.length === 0) {
      if (grid) grid.style.display = 'none';
      if (carouselWrapper) carouselWrapper.style.display = 'none';
      if (emptyState) emptyState.style.display = 'block';
      return;
    }

    if (emptyState) emptyState.style.display = 'none';

    // Render Cards HTML (Draggable cards with drag indicator)
    const isSortingByViews = this.allChannelsSort === 'views' || this.allChannelsCategory === 'most-viewed';
    const cardsHtml = channels.map((ch, idx) => {
      const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
      const rank = isSortingByViews ? (idx + 1) : null;
      return `
        <div class="channel-card live-channels-draggable-card" 
             draggable="true" 
             data-channel-id="${ch.id}" 
             data-index="${idx}"
             title="Drag to rearrange position • Click to watch"
             onclick="if(!window.UIControllerInstance?.justDraggedLiveChannels) window.ivtvPlayer?.openPlayer('${ch.id}')">
          ${this.buildChannelCardInner(ch, isFav, rank, true)}
        </div>
      `;
    }).join('');

    // Update Layout Mode (Grid vs Carousel)
    if (this.allChannelsView === 'carousel') {
      if (grid) grid.style.display = 'none';
      if (carouselWrapper) {
        carouselWrapper.style.display = 'block';
        if (track) {
          track.classList.add('live-channels-drag-track');
          track.innerHTML = cardsHtml;
          this.setupLiveChannelsDragAndDrop(track);
        }
      }
    } else {
      if (carouselWrapper) carouselWrapper.style.display = 'none';
      if (grid) {
        grid.style.display = 'grid';
        grid.classList.add('live-channels-drag-track');
        grid.innerHTML = cardsHtml;
        this.setupLiveChannelsDragAndDrop(grid);
      }
    }

    this.initCarouselMouseNavigation();
  }

  setupLiveChannelsDragAndDrop(container) {
    if (!container) return;

    let draggedCard = null;
    let isDragging = false;
    let dragJustEnded = false;

    const cards = container.querySelectorAll('.live-channels-draggable-card');

    cards.forEach(card => {
      // Desktop HTML5 Drag Start
      card.addEventListener('dragstart', (e) => {
        draggedCard = card;
        isDragging = true;
        dragJustEnded = false;
        this.justDraggedLiveChannels = true;
        card.classList.add('is-dragging-card');
        container.classList.add('track-is-reordering');

        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try {
            e.dataTransfer.setData('text/plain', card.dataset.channelId || '');
          } catch (err) {}
        }

        setTimeout(() => {
          if (card.classList.contains('is-dragging-card')) {
            card.classList.add('drag-ghost');
          }
        }, 10);
      });

      // Drag End
      card.addEventListener('dragend', () => {
        if (draggedCard) {
          draggedCard.classList.remove('is-dragging-card', 'drag-ghost');
        }
        container.classList.remove('track-is-reordering');

        // Persist current DOM order
        const newOrder = [...container.querySelectorAll('.live-channels-draggable-card')].map(c => c.dataset.channelId).filter(Boolean);
        this.saveLiveChannelsOrder(newOrder);

        isDragging = false;
        dragJustEnded = true;
        draggedCard = null;

        setTimeout(() => {
          dragJustEnded = false;
          this.justDraggedLiveChannels = false;
        }, 250);
      });

      // Drag Over on card
      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'move';
        }

        if (!draggedCard || draggedCard === card) return;

        const rect = card.getBoundingClientRect();
        const midPoint = rect.left + rect.width / 2;

        if (e.clientX < midPoint) {
          if (card.previousElementSibling !== draggedCard) {
            container.insertBefore(draggedCard, card);
          }
        } else {
          if (card.nextElementSibling !== draggedCard) {
            container.insertBefore(draggedCard, card.nextElementSibling);
          }
        }
      });

      card.addEventListener('drop', (e) => {
        e.preventDefault();
        if (window.showToast) {
          window.showToast('Watch Live channel order updated', 'info');
        }
      });

      // Mobile Touch Drag Support
      let touchStartX = 0;
      let touchStartY = 0;
      let touchMoved = false;

      card.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1 || e.target.closest('.card-fav-btn')) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchMoved = false;
      }, { passive: true });

      card.addEventListener('touchmove', (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        const touch = e.touches[0];
        const dx = touch.clientX - touchStartX;
        const dy = touch.clientY - touchStartY;

        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
          touchMoved = true;
          this.justDraggedLiveChannels = true;
          card.classList.add('is-dragging-card');

          const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
          const targetCard = elemBelow ? elemBelow.closest('.live-channels-draggable-card') : null;
          if (targetCard && targetCard !== card && targetCard.parentElement === container) {
            const rect = targetCard.getBoundingClientRect();
            const midPoint = rect.left + rect.width / 2;
            if (touch.clientX < midPoint) {
              if (targetCard.previousElementSibling !== card) {
                container.insertBefore(card, targetCard);
              }
            } else {
              if (targetCard.nextElementSibling !== card) {
                container.insertBefore(card, targetCard.nextElementSibling);
              }
            }
          }
        }
      }, { passive: true });

      card.addEventListener('touchend', () => {
        if (touchMoved) {
          card.classList.remove('is-dragging-card');
          const newOrder = [...container.querySelectorAll('.live-channels-draggable-card')].map(c => c.dataset.channelId).filter(Boolean);
          this.saveLiveChannelsOrder(newOrder);
          setTimeout(() => {
            this.justDraggedLiveChannels = false;
          }, 250);
        }
        touchMoved = false;
      });
    });

    container.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'move';
      }
    });
  }

  setupAllChannelsEventListeners() {
    // Reset Order Button
    const resetOrderBtn = document.getElementById('live-channels-reset-order-btn');
    if (resetOrderBtn) {
      resetOrderBtn.addEventListener('click', () => {
        this.resetLiveChannelsOrder();
      });
    }

    // View Toggle Buttons (Grid vs Carousel)
    const btnGrid = document.getElementById('view-toggle-grid');
    const btnCarousel = document.getElementById('view-toggle-carousel');

    if (btnGrid) {
      btnGrid.addEventListener('click', () => {
        btnGrid.classList.add('active');
        btnCarousel?.classList.remove('active');
        this.allChannelsView = 'grid';
        this.renderAllUKChannels();
      });
    }

    if (btnCarousel) {
      btnCarousel.addEventListener('click', () => {
        btnCarousel.classList.add('active');
        btnGrid?.classList.remove('active');
        this.allChannelsView = 'carousel';
        this.renderAllUKChannels();
      });
    }

    // Sort Dropdown
    const sortSelect = document.getElementById('all-channels-sort-select');
    if (sortSelect) {
      sortSelect.addEventListener('change', (e) => {
        this.allChannelsSort = e.target.value;
        this.renderAllUKChannels();
      });
    }

    // Subfilter Category Pills
    const filterPills = document.querySelectorAll('#all-channels-filter-pills .filter-pill');
    filterPills.forEach(pill => {
      pill.addEventListener('click', () => {
        filterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        this.allChannelsCategory = pill.dataset.category;
        this.renderAllUKChannels();
      });
    });

    // In-Section Quick Search Input
    const quickInput = document.getElementById('all-channels-quick-input');
    const quickClear = document.getElementById('all-channels-quick-clear');

    if (quickInput) {
      quickInput.addEventListener('input', (e) => {
        this.allChannelsQuery = e.target.value;
        if (quickClear) {
          quickClear.style.display = this.allChannelsQuery ? 'flex' : 'none';
        }
        this.renderAllUKChannels();
      });
    }

    if (quickClear) {
      quickClear.addEventListener('click', () => {
        if (quickInput) quickInput.value = '';
        this.allChannelsQuery = '';
        quickClear.style.display = 'none';
        this.renderAllUKChannels();
      });
    }
  }

  resetAllChannelsFilters() {
    this.allChannelsCategory = 'all';
    this.allChannelsQuery = '';
    const quickInput = document.getElementById('all-channels-quick-input');
    const quickClear = document.getElementById('all-channels-quick-clear');
    if (quickInput) quickInput.value = '';
    if (quickClear) quickClear.style.display = 'none';

    document.querySelectorAll('#all-channels-filter-pills .filter-pill').forEach(p => {
      p.classList.toggle('active', p.dataset.category === 'all');
    });

    this.renderAllUKChannels();
  }

  // ==========================================================================
  // US TV DIRECTORY
  // ==========================================================================

  renderUsTvDirectory(query = '') {
    const railsContainer = document.getElementById('us-tv-rails');
    const count = document.getElementById('us-tv-channel-count');
    const empty = document.getElementById('us-tv-empty');
    if (!railsContainer) return;

    const channels = window.IVTV_US_TV_CHANNELS || [];
    const groups = window.IVTV_US_TV_GROUPS || [];
    const normalizedQuery = query.trim().toLowerCase();
    const filteredChannels = channels.filter(channel =>
      `${channel.name} ${channel.category}`.toLowerCase().includes(normalizedQuery)
    );
    const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[char]);

    if (count) {
      count.textContent = normalizedQuery
        ? `${filteredChannels.length} of ${channels.length} Channels`
        : `${channels.length} Channels`;
    }
    if (empty) empty.hidden = filteredChannels.length > 0;

    this._usTvPages = this._usTvPages || {};
    const arrowSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9" /></svg>';

    const renderGroupCards = (group, groupChannels, page) => {
      const pageSize = 5;
      const total = groupChannels.length;
      const start = page * pageSize;
      const slice = groupChannels.slice(start, start + pageSize);
      return slice.map((channel, idx) => {
        const logoUrl = channel.logoUrl.replace('/512px-', '/500px-');
        const fallbackDomain = window.IVTV_US_TV_LOGO_FALLBACK_DOMAINS?.[channel.slug];
        const fallbackUrl = fallbackDomain
          ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(fallbackDomain)}&sz=128`
          : '';
        const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(channel.slug);
        const liveProg = window.ivtvEPG ? window.ivtvEPG.getCurrentProgram(channel.slug) : null;
        const liveLabel = liveProg ? `NOW: ${escapeHtml(liveProg.title)}` : escapeHtml(channel.category);
        const num = String(idx + 1).padStart(2, '0');
        const totalStr = String(slice.length).padStart(2, '0');
        const initials = escapeHtml(channel.name.slice(0, 2).toUpperCase());
        return `
          <article class="cc-card${idx === 0 ? ' active' : ''}" role="button" tabindex="0" data-channel-id="${channel.slug}" onclick="window.ivtvPlayer?.openPlayer('${channel.slug}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.ivtvPlayer?.openPlayer('${channel.slug}')}" title="Watch ${escapeHtml(channel.name)} Live${liveProg ? ` - Now: ${escapeHtml(liveProg.title)}` : ''}">
            <div class="cc-img" style="background: radial-gradient(circle at 50% 40%, rgba(28, 36, 52, 0.95), rgba(10, 12, 18, 0.98));"></div>
            <div class="us-tv-cc-logo-wrap" aria-hidden="true">
              <span class="us-tv-cc-fallback" style="display:none;">${initials}</span>
              <img src="${escapeHtml(logoUrl)}" alt="" loading="lazy" decoding="async" data-fallback-src="${escapeHtml(fallbackUrl)}" onerror="if(this.dataset.fallbackSrc &amp;&amp; !this.dataset.fallback){this.dataset.fallback='1';this.src=this.dataset.fallbackSrc}else{if(this.previousElementSibling)this.previousElementSibling.style.display='';this.remove()}">
            </div>
            <div class="cc-v-title">${escapeHtml(channel.name)}</div>
            <div class="cc-content">
              <div class="cc-top-row">
                <div class="cc-idx">
                  <span>${num} / ${totalStr}</span>
                  <span class="radio-live-pill"><span class="radio-live-dot"></span>LIVE HD</span>
                </div>
                <div class="cc-top-actions">
                  <button type="button" class="cc-fav-btn ${isFav ? 'active' : ''}"
                          data-fav-id="${channel.slug}"
                          title="${isFav ? 'Remove from Favorites' : 'Add to Favorites'}"
                          aria-label="${isFav ? 'Remove from Favorites' : 'Add to Favorites'}"
                          onclick="event.stopPropagation(); window.UIControllerInstance.handleFavClick('${channel.slug}', this)">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                  </button>
                </div>
              </div>
              <div class="cc-meta">
                <div class="cc-text-group">
                  <div class="cc-title">${escapeHtml(channel.name)}</div>
                  <div class="cc-subtitle">${liveLabel}</div>
                </div>
                <span class="cc-cta">Watch ${arrowSvg}</span>
              </div>
            </div>
          </article>
        `;
      }).join('');
    };

    railsContainer.innerHTML = groups.map(group => {
      const groupChannels = filteredChannels.filter(channel => group.slugs.includes(channel.slug));
      if (groupChannels.length === 0) return '';

      const trackId = `us-tv-track-${group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const headingId = `${trackId}-heading`;
      const pageSize = 5;
      const totalPages = Math.max(1, Math.ceil(groupChannels.length / pageSize));
      const page = Math.min(this._usTvPages[trackId] || 0, totalPages - 1);
      this._usTvPages[trackId] = page;
      const start = page * pageSize;
      const cards = renderGroupCards(group, groupChannels, page);
      const pagerHtml = groupChannels.length > pageSize
        ? `
          <div class="radio-accordion-pager" data-ustv-pager="${trackId}">
            <button type="button" class="radio-pager-btn" data-ustv-prev="${trackId}" ${page <= 0 ? 'disabled' : ''}>‹ Prev</button>
            <span class="radio-pager-info">${start + 1}–${Math.min(start + pageSize, groupChannels.length)} of ${groupChannels.length}</span>
            <button type="button" class="radio-pager-btn" data-ustv-next="${trackId}" ${page >= totalPages - 1 ? 'disabled' : ''}>Next ›</button>
          </div>
        `
        : '';

      return `
        <section class="us-tv-category-row" aria-labelledby="${headingId}">
          <div class="us-tv-category-heading">
            <h3 id="${headingId}">${escapeHtml(group.name)}</h3>
            <span class="us-tv-category-count">${groupChannels.length}</span>
          </div>
          <div class="cc-cards us-tv-cc-cards" id="${trackId}" role="list" aria-labelledby="${headingId}">
            ${cards}
          </div>
          ${pagerHtml}
        </section>
      `;
    }).join('');

    railsContainer.querySelectorAll('.us-tv-cc-cards').forEach((track) => {
      const cards = Array.from(track.querySelectorAll('.cc-card'));
      const setActive = (target) => cards.forEach((c) => c.classList.toggle('active', c === target));
      cards.forEach((card) => {
        card.addEventListener('mouseenter', () => setActive(card));
        card.addEventListener('focus', () => setActive(card));
      });
    });

    railsContainer.querySelectorAll('[data-ustv-prev], [data-ustv-next]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const trackId = btn.dataset.ustvPrev || btn.dataset.ustvNext;
        const delta = btn.dataset.ustvPrev ? -1 : 1;
        this._usTvPages[trackId] = Math.max(0, (this._usTvPages[trackId] || 0) + delta);
        this.renderUsTvDirectory(query);
      });
    });

    this.initCarouselMouseNavigation();
  }

  // ==========================================================================
  // CATEGORY CAROUSEL ROWS
  // ==========================================================================

  renderCategorySections() {
    this.renderFreeviewSection();
    this.renderSkyChannels(this.skySubfilter || 'all');
    this.renderNewsSection();
    this.renderLastWatchedRow();
    this.renderFavoritesRow();
    this.initPlexSourcesUI();
    this.loadExternalPlexChannels(false);
    this.initCarouselMouseNavigation();
  }

  // ==========================================================================
  // UK FREEVIEW & TERRESTRIAL SECTION (DRAGGABLE & REORDERABLE)
  // Default Order: BBC 1, ITV1, Channel 4, Channel 5, then other BBC channels,
  // followed by ITV2, ITV3, ITV4, Film4, Sky News, GB News.
  // ==========================================================================

  getDefaultFreeviewOrder() {
    return [
      'bbc-one-uk',
      'itv1-uk',
      'channel4',
      'channel5',
      'e4-uk',
      'more4-uk',
      'film4-uk',
      '4seven-uk',
      'e4-extra-uk',
      'talktv-uk',
      'bbc-two-uk',
      'bbc-three-uk',
      'bbc-news-uk',
      'itv2-uk',
      'itv3-uk',
      'itv4-uk',
      'sky-news',
      'gb-news'
    ];
  }

  getFreeviewOrder() {
    const defaultOrder = this.getDefaultFreeviewOrder();
    try {
      const saved = localStorage.getItem('ivtv_freeview_order');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const list = [...parsed];
          defaultOrder.forEach(id => {
            if (!list.includes(id)) list.push(id);
          });
          return list;
        }
      }
    } catch (e) {
      console.warn('Failed to parse saved Freeview order:', e);
    }
    return defaultOrder;
  }

  saveFreeviewOrder(orderArray) {
    try {
      localStorage.setItem('ivtv_freeview_order', JSON.stringify(orderArray));
    } catch (e) {
      console.warn('Failed to save Freeview order:', e);
    }
  }

  resetFreeviewOrder() {
    try {
      localStorage.removeItem('ivtv_freeview_order');
    } catch (e) {}
    this.renderFreeviewSection();
    if (window.showToast) {
      window.showToast('Freeview order reset to default (BBC 1, ITV1, Channel 4, Channel 5...)', 'info');
    }
  }

  renderFreeviewSection() {
    const track = document.getElementById('freeview-track');
    if (!track) return;

    const order = this.getFreeviewOrder();
    const channels = order
      .map(id => window.IVTV_DATA?.channels?.find(c => c.id === id && !this.isSportsChannel(c)))
      .filter(Boolean);

    const counter = document.getElementById('freeview-channels-counter');
    if (counter) counter.textContent = `${channels.length} Channels`;

    track.innerHTML = channels.map((ch, idx) => {
      const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
      return `
        <div class="channel-card freeview-draggable-card" 
             draggable="true" 
             data-channel-id="${ch.id}" 
             data-index="${idx}"
             title="Drag to rearrange position • Click to watch">
          ${this.buildChannelCardInner(ch, isFav, null, true)}
        </div>
      `;
    }).join('');

    this.setupFreeviewDragAndDrop(track);
    this.initCarouselMouseNavigation();
  }

  setupFreeviewDragAndDrop(track) {
    if (!track) return;

    let draggedCard = null;
    let isDragging = false;
    let dragJustEnded = false;

    const cards = track.querySelectorAll('.freeview-draggable-card');

    cards.forEach(card => {
      // Click handling on card: ONLY open player if NOT dragged!
      card.addEventListener('click', (e) => {
        if (dragJustEnded || isDragging || this.justDraggedFreeview) {
          e.stopImmediatePropagation();
          e.preventDefault();
          return;
        }
        if (e.target.closest('.card-fav-btn')) return;
        const chId = card.dataset.channelId;
        if (chId && window.ivtvPlayer) {
          window.ivtvPlayer.openPlayer(chId);
        }
      });

      // Desktop HTML5 Drag Start
      card.addEventListener('dragstart', (e) => {
        draggedCard = card;
        isDragging = true;
        dragJustEnded = false;
        this.justDraggedFreeview = true;
        card.classList.add('is-dragging-card');
        track.classList.add('track-is-reordering');

        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', card.dataset.channelId);

        setTimeout(() => {
          if (card.classList.contains('is-dragging-card')) {
            card.classList.add('drag-ghost');
          }
        }, 10);
      });

      // Drag End
      card.addEventListener('dragend', () => {
        if (draggedCard) {
          draggedCard.classList.remove('is-dragging-card', 'drag-ghost');
        }
        track.classList.remove('track-is-reordering');

        // Persist current DOM order
        const newOrder = [...track.querySelectorAll('.freeview-draggable-card')].map(c => c.dataset.channelId);
        this.saveFreeviewOrder(newOrder);

        isDragging = false;
        dragJustEnded = true;
        this.justDraggedFreeview = true;
        draggedCard = null;

        setTimeout(() => {
          dragJustEnded = false;
          this.justDraggedFreeview = false;
        }, 200);
      });

      // Drag Over on card
      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';

        if (!draggedCard || draggedCard === card) return;

        const rect = card.getBoundingClientRect();
        const midPoint = rect.left + rect.width / 2;

        if (e.clientX < midPoint) {
          if (card.previousElementSibling !== draggedCard) {
            track.insertBefore(draggedCard, card);
          }
        } else {
          if (card.nextElementSibling !== draggedCard) {
            track.insertBefore(draggedCard, card.nextElementSibling);
          }
        }
      });

      card.addEventListener('drop', (e) => {
        e.preventDefault();
        if (window.showToast) {
          window.showToast('Freeview channel order updated', 'info');
        }
      });

      // Mobile Touch Drag Support
      let touchStartX = 0;
      let touchStartY = 0;
      let touchMoved = false;

      card.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1 || e.target.closest('.card-fav-btn')) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchMoved = false;
      }, { passive: true });

      card.addEventListener('touchmove', (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        const touch = e.touches[0];
        const dx = touch.clientX - touchStartX;
        const dy = touch.clientY - touchStartY;

        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
          touchMoved = true;
          this.justDraggedFreeview = true;
          card.classList.add('is-dragging-card');

          const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
          const targetCard = elemBelow ? elemBelow.closest('.freeview-draggable-card') : null;
          if (targetCard && targetCard !== card && targetCard.parentElement === track) {
            const rect = targetCard.getBoundingClientRect();
            const midPoint = rect.left + rect.width / 2;
            if (touch.clientX < midPoint) {
              if (targetCard.previousElementSibling !== card) {
                track.insertBefore(card, targetCard);
              }
            } else {
              if (targetCard.nextElementSibling !== card) {
                track.insertBefore(card, targetCard.nextElementSibling);
              }
            }
          }
        }
      }, { passive: true });

      card.addEventListener('touchend', () => {
        if (touchMoved) {
          card.classList.remove('is-dragging-card');
          const newOrder = [...track.querySelectorAll('.freeview-draggable-card')].map(c => c.dataset.channelId);
          this.saveFreeviewOrder(newOrder);
          setTimeout(() => {
            this.justDraggedFreeview = false;
          }, 250);
        }
        touchMoved = false;
      });
    });

    track.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
  }

  renderSkyChannels(subfilter = 'all') {
    this.skySubfilter = subfilter;
    const track = document.getElementById('sky-channels-track');
    if (!track) return;

    let skyChannels = this.getHomeChannels().filter(c => {
      const name = c.name.toLowerCase();
      const id = c.id.toLowerCase();
      return name.includes('sky') || id.includes('sky');
    });

    if (subfilter === 'Cinema') {
      skyChannels = skyChannels.filter(c => c.category === 'Cinema' || c.name.toLowerCase().includes('cinema'));
    } else if (subfilter === 'Entertainment') {
      skyChannels = skyChannels.filter(c => c.category === 'Entertainment' || c.name.includes('Atlantic') || c.name.includes('Showcase') || c.name.includes('Max') || c.name.includes('Comedy') || c.name.includes('Arts'));
    }

    const counter = document.getElementById('sky-channels-counter');
    if (counter) counter.textContent = `${skyChannels.length} Channels`;

    track.innerHTML = skyChannels.map(ch => {
      const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
      return `
        <div class="channel-card" data-channel-id="${ch.id}" onclick="window.ivtvPlayer.openPlayer('${ch.id}')">
          ${this.buildChannelCardInner(ch, isFav)}
        </div>
      `;
    }).join('');

    this.initCarouselMouseNavigation();
  }

  renderSportsSection(subfilter = 'all') {
    this.sportsSubfilter = subfilter;
    const track = document.getElementById('sports-track');
    if (!track) return;

    let sports = window.IVTV_DATA.channels.filter(c => c.category === 'Sports' || c.name.toLowerCase().includes('sport'));

    if (subfilter === 'Football') {
      sports = sports.filter(c => c.name.toLowerCase().includes('premier') || c.name.toLowerCase().includes('football') || c.name.toLowerCase().includes('laliga'));
    } else if (subfilter === 'F1') {
      sports = sports.filter(c => c.name.toLowerCase().includes('f1') || c.name.toLowerCase().includes('racing') || c.name.toLowerCase().includes('rally'));
    } else if (subfilter === 'Tennis') {
      sports = sports.filter(c => c.name.toLowerCase().includes('tennis'));
    } else if (subfilter === 'Action') {
      sports = sports.filter(c => c.name.toLowerCase().includes('action') || c.name.toLowerCase().includes('wwe') || c.name.toLowerCase().includes('extreme'));
    }

    const counter = document.getElementById('sports-channels-counter');
    if (counter) counter.textContent = `${sports.length} Channels`;

    track.innerHTML = sports.map(ch => {
      const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
      return `
        <div class="channel-card" data-channel-id="${ch.id}" onclick="window.ivtvPlayer.openPlayer('${ch.id}')">
          ${this.buildChannelCardInner(ch, isFav)}
        </div>
      `;
    }).join('');

    this.initCarouselMouseNavigation();
  }

  renderNewsSection() {
    const track = document.getElementById('news-track');
    if (!track) return;

    const news = this.getHomeChannels().filter(c => c.category === 'News' || c.name.toLowerCase().includes('news') || c.name.toLowerCase().includes('bloomberg') || c.name.toLowerCase().includes('cnbc') || c.name.toLowerCase().includes('cnn'));

    const counter = document.getElementById('news-channels-counter');
    if (counter) counter.textContent = `${news.length} Channels`;

    track.innerHTML = news.map(ch => {
      const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
      return `
        <div class="channel-card" data-channel-id="${ch.id}" onclick="window.ivtvPlayer.openPlayer('${ch.id}')">
          ${this.buildChannelCardInner(ch, isFav)}
        </div>
      `;
    }).join('');

    this.initCarouselMouseNavigation();
  }

  renderRow(containerId, filterFn) {
    const track = document.getElementById(containerId);
    if (!track) return;

    const channels = this.getHomeChannels().filter(filterFn);

    track.innerHTML = channels.map(ch => {
      const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
      return `
        <div class="channel-card" data-channel-id="${ch.id}" onclick="window.ivtvPlayer.openPlayer('${ch.id}')">
          ${this.buildChannelCardInner(ch, isFav)}
        </div>
      `;
    }).join('');
  }

  initPlexSourcesUI() {
    if (this._plexUiBound) return;
    this._plexUiBound = true;

    const pinBtn = document.getElementById('btn-plex-pin-connect');
    const discBtn = document.getElementById('btn-plex-disconnect');
    const pinBox = document.getElementById('plex-pin-box');
    const pinCodeEl = document.getElementById('plex-pin-code');
    const pinStatusEl = document.getElementById('plex-pin-status');
    const tokenInput = document.getElementById('plex-manual-token');
    const saveTokenBtn = document.getElementById('btn-plex-save-token');
    const m3uInput = document.getElementById('custom-m3u-url');
    const epgInput = document.getElementById('custom-epg-url');
    const saveM3uBtn = document.getElementById('btn-save-m3u');
    const refreshBtn = document.getElementById('plex-refresh-btn');

    const updateBadge = (cfg) => {
      const badge = document.getElementById('plex-status-badge');
      if (!cfg) return;
      if (m3uInput && !m3uInput.value && cfg.m3uUrl) m3uInput.value = cfg.m3uUrl;
      if (epgInput && !epgInput.value && cfg.epgUrl) epgInput.value = cfg.epgUrl;
      if (discBtn) discBtn.style.display = cfg.plexConnected ? 'inline-flex' : 'none';
      if (badge) {
        if (cfg.plexConnected) {
          badge.textContent = 'Plex Connected ✓';
          badge.style.background = 'transparent';
          badge.style.color = '#00ff88';
        } else if (cfg.m3uUrl) {
          badge.textContent = 'Custom M3U Active';
          badge.style.background = 'transparent';
          badge.style.color = '#38bdf8';
        } else {
          badge.textContent = 'Not Connected';
          badge.style.background = 'transparent';
          badge.style.color = 'var(--text-muted)';
        }
      }
    };
    this._updatePlexBadge = updateBadge;

    fetch('/api/sources').then(r => r.json()).then(d => {
      if (d && d.success) updateBadge(d.config);
    }).catch(() => {});

    if (pinBtn) {
      pinBtn.addEventListener('click', async () => {
        try {
          pinBtn.disabled = true;
          const res = await fetch('/api/plex/pin', { method: 'POST' });
          const data = await res.json();
          if (!data.success || !data.code) throw new Error(data.error || 'Could not generate Plex PIN');
          if (pinBox) pinBox.style.display = 'block';
          if (pinCodeEl) pinCodeEl.textContent = data.code;
          if (pinStatusEl) pinStatusEl.textContent = 'Waiting for plex.tv/link authorization...';
          window.open(data.linkUrl || 'https://plex.tv/link', '_blank', 'noopener,noreferrer');

          if (this._plexPinPollTimer) clearInterval(this._plexPinPollTimer);
          let tries = 0;
          this._plexPinPollTimer = setInterval(async () => {
            tries++;
            if (tries > 60) {
              clearInterval(this._plexPinPollTimer);
              if (pinStatusEl) pinStatusEl.textContent = 'PIN expired — click Link Plex again.';
              return;
            }
            try {
              const pRes = await fetch(`/api/plex/pin?id=${encodeURIComponent(data.id)}`);
              const pData = await pRes.json();
              if (pData.authorized) {
                clearInterval(this._plexPinPollTimer);
                if (pinBox) pinBox.style.display = 'none';
                updateBadge(pData.config);
                window.showToast?.('Plex Live TV Connected! Loading channels...', 'success');
                this.loadExternalPlexChannels(true);
              }
            } catch (e) {}
          }, 3000);
        } catch (err) {
          window.showToast?.(`Plex PIN error: ${err.message}`, 'error');
        } finally {
          pinBtn.disabled = false;
        }
      });
    }

    if (saveTokenBtn && tokenInput) {
      saveTokenBtn.addEventListener('click', async () => {
        const tok = tokenInput.value.trim();
        if (!tok) return;
        const res = await fetch('/api/plex/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: tok })
        });
        const data = await res.json();
        if (data.success) {
          tokenInput.value = '';
          updateBadge(data.config);
          window.showToast?.('Plex token saved! Syncing live channels...', 'success');
          this.loadExternalPlexChannels(true);
        }
      });
    }

    if (discBtn) {
      discBtn.addEventListener('click', async () => {
        const res = await fetch('/api/plex/disconnect', { method: 'POST' });
        const data = await res.json();
        if (data.success) {
          updateBadge(data.config);
          window.showToast?.('Disconnected Plex Live TV', 'info');
          this.loadExternalPlexChannels(true);
        }
      });
    }

    if (saveM3uBtn && m3uInput) {
      saveM3uBtn.addEventListener('click', async () => {
        const res = await fetch('/api/sources/m3u', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            m3uUrl: m3uInput.value.trim(),
            epgUrl: epgInput ? epgInput.value.trim() : ''
          })
        });
        const data = await res.json();
        if (data.success) {
          updateBadge(data.config);
          window.showToast?.('Custom M3U saved! Importing channels...', 'success');
          this.loadExternalPlexChannels(true);
        }
      });
    }

    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        window.showToast?.('Refreshing Plex & Custom M3U channels...', 'info');
        this.loadExternalPlexChannels(true);
      });
    }
  }

  async loadExternalPlexChannels(forceRefresh = false) {
    try {
      const res = await fetch(`/api/plex/channels${forceRefresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.success) return;

      if (this._updatePlexBadge && data.config) {
        this._updatePlexBadge(data.config);
      }

      const incoming = Array.isArray(data.channels) ? data.channels : [];
      if (window.IVTV_DATA && Array.isArray(window.IVTV_DATA.channels)) {
        // Remove previous external Plex/M3U entries and append fresh ones
        window.IVTV_DATA.channels = window.IVTV_DATA.channels.filter(c => c.category !== 'Plex');
        incoming.forEach(ch => window.IVTV_DATA.channels.push(ch));
      }

      this.renderPlexRow(incoming);
      this.renderLastWatchedRow();
      this.renderFavoritesRow();

      // If the user's last-watched channel on launch was an external Plex/M3U channel, tune to it now!
      const pendingLastId = window.__ivtvPendingLastChannelId;
      if (pendingLastId && incoming.some(c => c.id === pendingLastId)) {
        window.__ivtvPendingLastChannelId = null;
        if (window.ivtvPlayer && window.ivtvPlayer.isOpen) {
          window.ivtvPlayer.openPlayer(pendingLastId);
        }
      } else if (window.ivtvPlayer && window.ivtvPlayer.isOpen) {
        window.ivtvPlayer.renderInPlayerSurfList(window.ivtvPlayer.currentChannel?.category, window.ivtvPlayer.currentChannel?.id);
      }
    } catch (e) {}
  }

  renderPlexRow(channels = []) {
    const section = document.getElementById('plex-section');
    const track = document.getElementById('plex-track');
    const counter = document.getElementById('plex-channels-counter');
    const surfPill = document.getElementById('surf-cat-plex');
    if (!section || !track) return;

    if (!channels || channels.length === 0) {
      section.style.display = 'none';
      if (surfPill) surfPill.style.display = 'none';
      track.innerHTML = '';
      return;
    }

    section.style.display = 'block';
    if (surfPill) surfPill.style.display = 'inline-flex';
    if (counter) {
      counter.textContent = `${channels.length} ${channels.length === 1 ? 'Channel' : 'Channels'}`;
    }

    track.innerHTML = channels.map((ch) => {
      const isFav = window.ivtvStorage ? window.ivtvStorage.isFavorite(ch.id) : false;
      return `
        <div class="channel-card" data-channel-id="${ch.id}" title="${ch.name}" onclick="window.ivtvPlayer.openPlayer('${ch.id}')">
          ${this.buildChannelCardInner(ch, isFav, null, false)}
        </div>
      `;
    }).join('');

    this.initCarouselMouseNavigation();
  }

  renderLastWatchedRow() {
    const container = document.getElementById('last-watched-section');
    const track = document.getElementById('last-watched-track');
    const counterBadge = document.getElementById('last-watched-counter-badge');
    if (!container || !track) return;

    const recentIds = window.ivtvStorage ? window.ivtvStorage.getRecent() : [];
    const allChannels = window.IVTV_DATA?.channels || [];
    const recentChannels = recentIds
      .map(id => allChannels.find(c => c.id === id && !this.isSportsChannel(c)))
      .filter(Boolean);

    if (recentChannels.length === 0) {
      container.style.display = 'none';
      track.innerHTML = '';
      return;
    }

    container.style.display = 'block';
    if (counterBadge) {
      counterBadge.textContent = `${recentChannels.length} Recent`;
    }

    track.innerHTML = recentChannels.map((ch) => {
      const isFav = window.ivtvStorage ? window.ivtvStorage.isFavorite(ch.id) : false;
      return `
        <div class="channel-card" data-channel-id="${ch.id}" title="${ch.name}" onclick="window.UIControllerInstance.openCardChannel('${ch.id}')">
          ${this.buildChannelCardInner(ch, isFav, null, false)}
        </div>
      `;
    }).join('');

    this.initCarouselMouseNavigation();
  }

  renderFavoritesRow() {
    const container = document.getElementById('favorites-section');
    const track = document.getElementById('favorites-track');
    const emptyState = document.getElementById('favorites-empty-state');
    const counterBadge = document.getElementById('favorites-counter-badge');
    const trackWrapper = container ? container.querySelector('.carousel-track-wrapper') : null;
    if (!container || !track) return;

    const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];
    const allChannels = window.IVTV_DATA?.channels || [];
    // Strictly preserve user's custom favorite order (front of the line)
    const favChannels = favIds.map(id => allChannels.find(c => c.id === id)).filter(Boolean);

    container.style.display = 'block';

    if (favChannels.length === 0) {
      track.innerHTML = '';
      if (trackWrapper) trackWrapper.style.display = 'none';
      if (emptyState) emptyState.style.display = 'block';
      if (counterBadge) counterBadge.textContent = '0 Saved';
      return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (trackWrapper) trackWrapper.style.display = 'block';
    if (counterBadge) {
      counterBadge.textContent = `${favChannels.length} ${favChannels.length === 1 ? 'Channel' : 'Channels'}`;
    }

    const isEditing = Boolean(this.isEditingHomeFavorites);
    track.classList.toggle('is-editing-favorites', isEditing);

    track.innerHTML = favChannels.map((ch, idx) => `
      <div class="channel-card ${isEditing ? 'home-fav-draggable-card' : ''}" 
           draggable="${isEditing ? 'true' : 'false'}"
           data-channel-id="${ch.id}" 
           data-index="${idx}"
           title="${isEditing ? 'Drag to rearrange favorite order' : ch.name}">
        ${this.buildChannelCardInner(ch, true, null, isEditing)}
      </div>
    `).join('');

    this.setupHomeFavoritesDragAndDrop(track);
    this.initCarouselMouseNavigation();
  }

  toggleHomeFavoritesEdit(forceState) {
    this.isEditingHomeFavorites = forceState !== undefined ? Boolean(forceState) : !this.isEditingHomeFavorites;
    const editBtn = document.getElementById('home-favorites-edit-btn');
    const editLabel = document.getElementById('home-favorites-edit-label');
    const dragHint = document.getElementById('home-fav-drag-hint');

    if (editBtn) editBtn.classList.toggle('active', this.isEditingHomeFavorites);
    if (editLabel) editLabel.textContent = this.isEditingHomeFavorites ? 'Done' : 'Edit';
    if (dragHint) dragHint.style.display = this.isEditingHomeFavorites ? 'inline-flex' : 'none';

    this.renderLastWatchedRow();
    this.renderFavoritesRow();
    this.initPlexSourcesUI();
    this.loadExternalPlexChannels(false);
    if (window.showToast) {
      window.showToast(
        this.isEditingHomeFavorites ? 'Edit Mode: Drag favorite channels to reorder' : 'Favorite channels order saved ★',
        this.isEditingHomeFavorites ? 'info' : 'success'
      );
    }
  }

  setupHomeFavoritesDragAndDrop(track) {
    if (!track) return;
    let draggedCard = null;
    let dragJustEnded = false;

    const cards = track.querySelectorAll('.channel-card');
    cards.forEach(card => {
      card.addEventListener('click', (e) => {
        if (dragJustEnded || this.isEditingHomeFavorites) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (e.target.closest('.card-fav-btn')) return;
        const chId = card.dataset.channelId;
        if (chId && window.ivtvPlayer) {
          window.ivtvPlayer.openPlayer(chId);
        }
      });

      if (!this.isEditingHomeFavorites) return;

      card.addEventListener('dragstart', (e) => {
        draggedCard = card;
        dragJustEnded = false;
        card.classList.add('is-dragging-card');
        track.classList.add('track-is-reordering');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('text/plain', card.dataset.channelId || ''); } catch (err) {}
        }
      });

      card.addEventListener('dragend', () => {
        if (draggedCard) draggedCard.classList.remove('is-dragging-card');
        track.classList.remove('track-is-reordering');
        const newOrder = [...track.querySelectorAll('.channel-card')].map(c => c.dataset.channelId).filter(Boolean);
        if (window.ivtvStorage && typeof window.ivtvStorage.reorderFavorites === 'function') {
          window.ivtvStorage.reorderFavorites(newOrder);
        }
        dragJustEnded = true;
        draggedCard = null;
        setTimeout(() => { dragJustEnded = false; }, 200);
      });

      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        if (!draggedCard || draggedCard === card) return;
        const rect = card.getBoundingClientRect();
        const midPoint = rect.left + rect.width / 2;
        if (e.clientX < midPoint) {
          if (card.previousElementSibling !== draggedCard) track.insertBefore(draggedCard, card);
        } else {
          if (card.nextElementSibling !== draggedCard) track.insertBefore(draggedCard, card.nextElementSibling);
        }
      });

      card.addEventListener('drop', (e) => {
        e.preventDefault();
        if (window.showToast) window.showToast('Favorite channel order updated ★', 'info');
      });
    });
  }

  // ==========================================================================
  // SEARCH & FILTERING LOGIC
  // ==========================================================================

  handleSearch(query) {
    this.searchQuery = query.toLowerCase().trim();
    const searchSection = document.getElementById('search-results-section');
    const searchGrid = document.getElementById('search-results-grid');
    const mainSections = document.getElementById('main-content-flow');

    if (!this.searchQuery) {
      if (searchSection) searchSection.classList.remove('active');
      if (mainSections) mainSections.style.display = 'block';
      return;
    }

    if (mainSections) mainSections.style.display = 'none';
    if (searchSection) searchSection.classList.add('active');

    const matches = this.getHomeChannels().filter(ch => {
      const q = this.searchQuery;
      return ch.name.toLowerCase().includes(q) ||
             (ch.chNumber && ch.chNumber.toString().includes(q)) ||
             ch.category.toLowerCase().includes(q) ||
             (ch.genre && ch.genre.toLowerCase().includes(q)) ||
             (Array.isArray(ch.tags) && ch.tags.some(t => t.toLowerCase().includes(q)));
    });

    const titleEl = document.getElementById('search-results-title');
    if (titleEl) {
      titleEl.textContent = `Search results for "${query}" (${matches.length})`;
    }

    if (searchGrid) {
      if (matches.length === 0) {
        searchGrid.innerHTML = `
          <div class="empty-state" style="grid-column: 1 / -1;">
            <div class="empty-state-icon">🔍</div>
            <div class="empty-state-title">No channels found</div>
            <div class="empty-state-desc">Try searching for "BBC", "ITV", "Sky Cinema", "Sky Atlantic", or channel numbers like "101"</div>
          </div>
        `;
      } else {
        searchGrid.innerHTML = matches.map(ch => {
          const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
          return `
            <div class="channel-card" style="flex: auto;" data-channel-id="${ch.id}" onclick="window.ivtvPlayer.openPlayer('${ch.id}')">
              ${this.buildChannelCardInner(ch, isFav)}
            </div>
          `;
        }).join('');
      }
    }
  }

  applyFilter() {
    const filter = this.activeFilter;
    const skySection = document.getElementById('sky-channels-section');
    const freeviewSection = document.getElementById('freeview-section');
    const newsSection = document.getElementById('news-section');

    if (filter === 'all') {
      if (newsSection) newsSection.style.display = 'block';
    } else if (filter === 'sky-cinema' || filter === 'film4' || filter === 'Cinema') {
      if (skySection) {
        this.renderSkyChannels('cinema');
        skySection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else if (filter === 'news-network' || filter === 'News' || filter === 'sky-news') {
      if (newsSection) {
        newsSection.style.display = 'block';
        newsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      if (freeviewSection) {
        freeviewSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  handleFavClick(channelId, btn) {
    const added = window.ivtvStorage.toggleFavorite(channelId);
    this.syncFavButtonsForChannel(channelId, added);
    this.renderLastWatchedRow();
    this.renderFavoritesRow();
    this.initPlexSourcesUI();
    this.loadExternalPlexChannels(false);
    window.showToast(added ? 'Added to Favorites' : 'Removed from Favorites', added ? 'success' : 'info');
  }

  syncFavButtonsForChannel(channelId, isFav) {
    document.querySelectorAll(`.card-fav-btn[data-fav-id="${channelId}"], .us-tv-card[data-channel-id="${channelId}"] .card-fav-btn, .channel-card[data-channel-id="${channelId}"] .card-fav-btn`).forEach(b => {
      b.classList.toggle('active', isFav);
      b.title = isFav ? 'Remove from Favorites' : 'Add to Favorites';
      b.setAttribute('aria-label', isFav ? 'Remove from Favorites' : 'Add to Favorites');
      const svg = b.querySelector('svg');
      if (svg) svg.setAttribute('fill', isFav ? 'currentColor' : 'none');
    });
  }

  // ==========================================================================
  // LIVE TV GUIDE (EPG) RENDERING & TIMELINE CONTROLLER
  // ==========================================================================

  renderEPG() {
    const gridLayout = document.getElementById('epg-grid-layout');
    if (!gridLayout || !window.ivtvEPG) return;

    const now = new Date();
    // Dynamically start timeline 1 hour prior to current hour for immediate live visibility
    const windowStart = new Date(now);
    windowStart.setHours(Math.max(0, now.getHours() - 1), 0, 0, 0);

    const windowHours = 6;
    const windowDurationMinutes = windowHours * 60;
    const pixelsPerHour = 220;
    const totalTimelineWidth = windowHours * pixelsPerHour;

    // Time slots
    const slots = window.ivtvEPG.getTimeSlots(windowStart, windowHours);

    // Channels to show: Combine UK and US Channels
    const ukChannels = (window.IVTV_DATA && window.IVTV_DATA.channels) ? [...window.IVTV_DATA.channels] : [];
    const usChannels = (window.IVTV_US_TV_CHANNELS || []).map(us => ({
      id: us.slug,
      name: us.name,
      category: 'US-TV',
      subCategory: us.category,
      chNumber: null,
      logo: us.logoUrl,
      logoUrl: us.logoUrl,
      isUS: true
    }));

    const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];
    const favCountEl = document.getElementById('epg-fav-count');
    if (favCountEl) favCountEl.textContent = favIds.length;

    let channels;
    const dedupMap = new Map();
    [...ukChannels, ...usChannels].forEach(c => {
      if (c && c.id && !dedupMap.has(c.id)) dedupMap.set(c.id, c);
    });
    const combinedAll = [...dedupMap.values()];

    if (this.activeEPGCategory === 'Favorites') {
      channels = favIds.map(id => dedupMap.get(id)).filter(Boolean);
    } else if (this.activeEPGCategory === 'US-TV') {
      channels = usChannels;
    } else if (this.activeEPGCategory && this.activeEPGCategory !== 'all') {
      channels = ukChannels.filter(c => c.category === this.activeEPGCategory);
    } else {
      channels = combinedAll;
    }

    // Helper to identify sports channels (UK sports, US sports rails, etc.)
    const isSportsChannel = (c) => {
      const cat = (c.category || '').toLowerCase();
      const sub = (c.subCategory || '').toLowerCase();
      const genre = (c.genre || '').toLowerCase();
      const name = (c.name || '').toLowerCase();
      return cat === 'sports' || sub.includes('sport') || genre.includes('sport') || name.includes('sports');
    };

    // Put favorited channels at the front of the line in custom order, and sports channels on the bottom
    if (this.activeEPGCategory !== 'Favorites') {
      const favChs = favIds.map(id => channels.find(c => c.id === id)).filter(Boolean);
      const rest = channels.filter(c => !favIds.includes(c.id));
      if (this.activeEPGCategory !== 'Sports') {
        const nonSports = rest.filter(c => !isSportsChannel(c));
        const sports = rest.filter(c => isSportsChannel(c));
        channels = [...favChs, ...nonSports, ...sports];
      } else {
        channels = [...favChs, ...rest];
      }
    }

    // Calculate NOW line offset (240px channel column + minute progress)
    const nowMinutes = (now.getTime() - windowStart.getTime()) / (60 * 1000);
    const nowLeftPx = 240 + Math.round(nowMinutes * (pixelsPerHour / 60));

    let html = `
      <!-- Time Header Row -->
      <div class="epg-time-header-row">
        <div class="epg-channel-header-spacer">CHANNELS (${channels.length})</div>
        <div class="epg-time-slots-container">
          ${slots.map(s => `
            <div class="epg-time-slot" style="flex: 0 0 ${pixelsPerHour}px; width: ${pixelsPerHour}px;">
              <span>🕒</span>
              <span>${s.label}</span>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Red Vertical NOW Marker Line -->
      <div class="epg-now-marker-line" id="epg-now-marker" style="left: ${nowLeftPx}px;"></div>
    `;

    if (channels.length === 0 && this.activeEPGCategory === 'Favorites') {
      html += `
        <div class="epg-empty-favorites">
          <div style="font-size: 2.2rem; margin-bottom: 0.65rem; color: #ffcc00;">★</div>
          <h3 style="color: #ffffff; font-size: 1.25rem; font-weight: 700; margin-bottom: 0.45rem;">No Favorite Channels Saved</h3>
          <p style="font-size: 0.85rem; color: var(--text-muted); max-width: 440px; margin: 0 auto 1.5rem auto; line-height: 1.5;">Click the star icon (★) in the channel column or on homepage cards to build your personalized TV Guide schedule.</p>
          <button class="theater-action-btn" onclick="window.UIControllerInstance.filterEPG('all')" style="margin: 0 auto; padding: 0.5rem 1.25rem; border-radius: 9999px; background: rgba(0, 240, 118, 0.15); border: 1px solid rgba(0, 240, 118, 0.4); color: var(--accent-neon, #00ff88); cursor: pointer;">Browse All Channels</button>
        </div>
      `;
    }

    html += channels.map(ch => {
      const icon = this.getChannelIcon(ch);
      const programs = window.ivtvEPG.getProgramsInWindow(ch.id, windowStart, windowDurationMinutes, pixelsPerHour);
      const logoSrc = ch.logo || (ch.logoUrl || '');
      const fallbackLogo = ch.logoUrl || '';
      const logoHtml = logoSrc 
        ? `<img src="${logoSrc}" class="epg-channel-logo-img" alt="${ch.name}" loading="lazy" onerror="if(this.dataset.fb!=='1'&&'${fallbackLogo}'){this.dataset.fb='1';this.src='${fallbackLogo}';}else{this.outerHTML='<span class=\\'epg-channel-icon\\'>${icon}</span>';}">`
        : `<span class="epg-channel-icon">${icon}</span>`;

      const categoryLabel = ch.isUS ? (ch.subCategory || 'US Network') : `${ch.category}${ch.chNumber ? ` • CH ${ch.chNumber}` : ''}`;
      const isFav = favIds.includes(ch.id);

      return `
        <div class="epg-channel-row" data-channel-id="${ch.id}">
          <div class="epg-channel-col">
            <div class="epg-channel-meta">
              ${logoHtml}
              <div class="epg-channel-name-group">
                <span class="epg-channel-name" title="${ch.name}">${ch.name}</span>
                <span class="epg-channel-cat">${categoryLabel}</span>
              </div>
            </div>
            <div class="epg-channel-actions">
              <button class="epg-channel-fav-btn ${isFav ? 'is-fav' : ''}" data-channel-id="${ch.id}" title="${isFav ? 'Remove from Favorites' : 'Add to Favorites'}" aria-label="Toggle Favorite">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="${isFav ? '#ffcc00' : 'none'}" stroke="currentColor" stroke-width="2.2">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
              </button>
              <button class="epg-channel-play-btn" title="Watch ${ch.name} Live" onclick="window.ivtvPlayer.openPlayer('${ch.id}')">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
              </button>
            </div>
          </div>

          <div class="epg-programs-track">
            ${programs.map(prog => `
              <div class="epg-program-block ${prog.isLive ? 'is-live' : ''}" 
                   style="width: ${prog.widthPx}px; --progress: ${prog.progressPercent}%;"
                   data-channel-id="${ch.id}"
                   onclick="window.UIControllerInstance.handleProgramClick('${ch.id}', '${prog.id}')">
                <div class="epg-program-header">
                  <span class="epg-program-time">${prog.startTimeFormatted} - ${prog.endTimeFormatted}</span>
                  ${prog.isLive ? '<span class="epg-program-badge live-tag">LIVE</span>' : (prog.tag ? `<span class="epg-program-badge">${prog.tag}</span>` : '')}
                </div>
                <div class="epg-program-title">${prog.title}</div>
                <div class="epg-program-desc">${prog.desc}</div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }).join('');

    gridLayout.innerHTML = html;
    gridLayout.style.minWidth = `${240 + totalTimelineWidth}px`;

    // Horizontal scroll gently on initial load to place the NOW marker in comfortable view
    if (!this.epgScrolled) {
      this.epgScrolled = true;
      const scrollWindow = document.getElementById('epg-scroll-window');
      if (scrollWindow && nowMinutes > 20) {
        setTimeout(() => {
          scrollWindow.scrollTo({ left: Math.max(0, nowLeftPx - 240 - 100), behavior: 'smooth' });
        }, 150);
      }
    }
  }

  handleProgramClick(channelId, progId) {
    let channel = window.IVTV_DATA.channels.find(c => c.id === channelId);
    if (!channel && window.IVTV_US_TV_CHANNELS) {
      const us = window.IVTV_US_TV_CHANNELS.find(c => c.slug === channelId || c.slug === channelId.replace('-usa', ''));
      if (us) {
        channel = {
          id: us.slug,
          name: us.name,
          category: us.category,
          logo: us.logoUrl,
          logoUrl: us.logoUrl
        };
      }
    }
    if (!channel || !window.ivtvEPG) return;

    const schedule = window.ivtvEPG.getScheduleForChannel(channelId);
    const prog = schedule.find(p => p.id === progId) || window.ivtvEPG.getCurrentProgram(channelId);
    if (!prog) return;

    const modal = document.getElementById('epg-details-modal');
    if (!modal) return;

    const tagEl = document.getElementById('epg-modal-tag');
    const titleEl = document.getElementById('epg-modal-title');
    const chEl = document.getElementById('epg-modal-channel');
    const timeEl = document.getElementById('epg-modal-time');
    const descEl = document.getElementById('epg-modal-desc');
    const watchBtn = document.getElementById('epg-modal-watch-btn');
    const actionText = document.getElementById('epg-modal-action-text');

    const now = Date.now();
    const isLive = now >= prog.startTime.getTime() && now < prog.endTime.getTime();

    if (tagEl) {
      tagEl.textContent = isLive ? 'NOW LIVE' : (prog.tag || 'UPCOMING');
      tagEl.className = `epg-program-badge ${isLive ? 'live-tag' : ''}`;
    }
    if (titleEl) titleEl.textContent = prog.title;
    if (chEl) chEl.textContent = `${channel.name} • ${prog.source || 'Official Guide'}`;
    if (timeEl) timeEl.textContent = `${prog.startTimeFormatted} - ${prog.endTimeFormatted} (${prog.durationMinutes} mins)`;
    if (descEl) descEl.textContent = prog.desc;
    if (actionText) actionText.textContent = isLive ? 'Watch Live Now' : 'Tune in to Channel';

    if (watchBtn) {
      watchBtn.onclick = () => {
        this.hideProgramDetails();
        this.closeTVGuide();
        window.ivtvPlayer.openPlayer(channelId);
      };
    }

    this.activeDetailProgId = progId;
    this.activeDetailChannelId = channelId;
    modal.classList.add('active');
  }

  hideProgramDetails() {
    this.activeDetailProgId = null;
    this.activeDetailChannelId = null;
    const modal = document.getElementById('epg-details-modal');
    if (modal) modal.classList.remove('active');
  }

  // ==========================================================================
  // DEDICATED TV GUIDE MODAL CONTROLLERS & REAL-TIME REFRESH
  // ==========================================================================

  async refreshTVGuide(silent = false) {
    if (!window.ivtvEPG) return;

    const syncBtn = document.getElementById('epg-sync-btn');
    const syncIcon = document.getElementById('epg-sync-icon');
    const syncText = document.getElementById('epg-sync-text');

    const sideGuideBtn = document.getElementById('theater-side-guide-refresh-btn');
    const sideGuideIcon = document.getElementById('theater-side-guide-refresh-icon');

    const modalRefreshBtn = document.getElementById('epg-modal-refresh-btn');
    const modalRefreshIcon = document.getElementById('epg-modal-refresh-icon');
    const modalRefreshText = document.getElementById('epg-modal-refresh-text');

    const burgerRefreshIcon = document.getElementById('burger-refresh-guide-icon');
    const syncBadgeText = document.getElementById('epg-last-sync-text');

    if (syncIcon) syncIcon.classList.add('rotating');
    if (sideGuideIcon) sideGuideIcon.classList.add('rotating');
    if (modalRefreshIcon) modalRefreshIcon.classList.add('rotating');
    if (burgerRefreshIcon) burgerRefreshIcon.classList.add('rotating');

    if (syncText) syncText.textContent = 'Updating...';
    if (modalRefreshText) modalRefreshText.textContent = 'Updating...';
    if (syncBadgeText) syncBadgeText.textContent = 'Fetching fresh broadcast schedules...';

    if (syncBtn) syncBtn.disabled = true;
    if (sideGuideBtn) sideGuideBtn.disabled = true;
    if (modalRefreshBtn) modalRefreshBtn.disabled = true;

    try {
      const res = await window.ivtvEPG.refreshLiveEPG();
      const count = (res && res.count) || 106;
      const timeStr = (res && res.formattedTime) || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      if (syncText) syncText.textContent = 'Updated ✓';
      if (modalRefreshText) modalRefreshText.textContent = 'Updated ✓';
      if (syncBadgeText) syncBadgeText.textContent = `Updated ${timeStr} (${count} Channels Live)`;

      if (!silent) {
        this.showToast(`TV Guide updated: ${count} channels refreshed from Freeview & Sky`, 'success');
      }

      // Re-render Guide modal if open
      const guideModal = document.getElementById('tv-guide-modal');
      if (guideModal && guideModal.classList.contains('active')) {
        this.renderEPG();
      }

      // Re-render Side Guide if open
      if (window.ivtvPlayer && window.ivtvPlayer.isSideGuideOpen) {
        window.ivtvPlayer.renderSideGuideList();
      }

      // Update Player Ticker if channel active
      if (window.ivtvPlayer && window.ivtvPlayer.currentChannel) {
        window.ivtvPlayer.updatePlayerEPGTicker(window.ivtvPlayer.currentChannel.id);
      }

      // Update program details popup if currently open
      if (this.activeDetailChannelId) {
        this.showProgramDetails(this.activeDetailProgId, this.activeDetailChannelId);
      }

      this.renderTopRanked();
      this.renderCategorySections();
    } catch (err) {
      console.error('[IVTV UI] Refresh EPG error:', err);
      if (syncText) syncText.textContent = 'Refresh Failed';
      if (modalRefreshText) modalRefreshText.textContent = 'Refresh Failed';
      if (syncBadgeText) syncBadgeText.textContent = 'Sync issue (using saved guide)';
      if (!silent) {
        this.showToast('Could not reach live broadcast servers. Using saved schedule.', 'error');
      }
    } finally {
      setTimeout(() => {
        if (syncIcon) syncIcon.classList.remove('rotating');
        if (sideGuideIcon) sideGuideIcon.classList.remove('rotating');
        if (modalRefreshIcon) modalRefreshIcon.classList.remove('rotating');
        if (burgerRefreshIcon) burgerRefreshIcon.classList.remove('rotating');

        if (syncText) syncText.textContent = 'Refresh Guide';
        if (modalRefreshText) modalRefreshText.textContent = 'Refresh Guide';

        if (syncBtn) syncBtn.disabled = false;
        if (sideGuideBtn) sideGuideBtn.disabled = false;
        if (modalRefreshBtn) modalRefreshBtn.disabled = false;
      }, 2000);
    }
  }

  openTVGuide() {
    const modal = document.getElementById('tv-guide-modal');
    if (modal) {
      modal.classList.add('active');
      document.body.style.overflow = 'hidden';
      this.renderEPG();
      setTimeout(() => {
        const marker = document.getElementById('epg-now-marker');
        const scrollWin = document.getElementById('epg-scroll-window');
        if (marker && scrollWin) {
          const markerLeft = parseInt(marker.style.left, 10) || 240;
          scrollWin.scrollTo({ left: Math.max(0, markerLeft - 360), behavior: 'smooth' });
        }
      }, 120);
    }
  }

  closeTVGuide() {
    const modal = document.getElementById('tv-guide-modal');
    if (modal) {
      modal.classList.remove('active');
      if (!window.ivtvPlayer || !window.ivtvPlayer.isOpen) {
        document.body.style.overflow = '';
      }
    }
  }

  toggleTVGuide() {
    const modal = document.getElementById('tv-guide-modal');
    if (modal && modal.classList.contains('active')) {
      this.closeTVGuide();
    } else {
      this.openTVGuide();
    }
  }

  filterEPG(category) {
    this.activeEPGCategory = category;
    document.querySelectorAll('.epg-filter-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.category === category);
    });
    this.renderEPG();
  }

  setupEPGClock() {
    const update = () => {
      const now = new Date();
      const clockDigits = document.getElementById('epg-clock-digits');
      if (clockDigits) {
        const h = now.getHours().toString().padStart(2, '0');
        const m = now.getMinutes().toString().padStart(2, '0');
        const s = now.getSeconds().toString().padStart(2, '0');
        clockDigits.textContent = `${h}:${m}:${s}`;
      }

      // Update position of red NOW marker line exactly aligned with renderEPG()
      const marker = document.getElementById('epg-now-marker');
      if (marker) {
        const windowStart = new Date(now);
        windowStart.setHours(Math.max(0, now.getHours() - 1), 0, 0, 0);
        const nowMinutes = (now.getTime() - windowStart.getTime()) / (60 * 1000);
        const nowLeftPx = 240 + Math.round(nowMinutes * (220 / 60));
        marker.style.left = `${nowLeftPx}px`;
      }

      // Re-render EPG on the hour to advance time slots smoothly if guide is open
      if (now.getMinutes() === 0 && now.getSeconds() === 0) {
        const guideModal = document.getElementById('tv-guide-modal');
        if (guideModal && guideModal.classList.contains('active')) {
          this.renderEPG();
        }
      }
    };

    update();
    if (this.epgClockTimer) clearInterval(this.epgClockTimer);
    this.epgClockTimer = setInterval(update, 1000);
  }

  // ==========================================================================
  // EVENT LISTENERS & HORIZONTAL SCROLL BUTTONS
  // ==========================================================================

  setupEventListeners() {
    const usTvSearchInput = document.getElementById('us-tv-search-input');
    if (usTvSearchInput) {
      usTvSearchInput.addEventListener('input', () => {
        this.renderUsTvDirectory(usTvSearchInput.value);
      });
    }
    // Remote Live EPG Sync Listener
    window.addEventListener('ivtv:epg-updated', () => {
      this.renderTopRanked();
      this.renderCategorySections();
      if (this.searchQuery) {
        this.handleSearch(this.searchQuery);
      }
      const modal = document.getElementById('tv-guide-modal');
      if (modal && modal.classList.contains('active')) {
        this.renderEPG();
      }
    });

    // Real-Time Views & Watch Tracking Listener
    window.addEventListener('ivtv:views-updated', () => {
      this.renderTopRanked();
    });

    // Hero Nav Buttons
    const heroPrev = document.getElementById('hero-prev-btn');
    const heroNext = document.getElementById('hero-next-btn');
    if (heroPrev) heroPrev.onclick = () => this.prevHeroSlide();
    if (heroNext) heroNext.onclick = () => this.nextHeroSlide();

    // Nav Category Pills
    // Brand Logo Home Link
    const brandLink = document.getElementById('brand-home-link');
    if (brandLink) {
      brandLink.addEventListener('click', (e) => {
        e.preventDefault();
        const searchInput = document.getElementById('nav-search-input');
        if (searchInput) searchInput.value = '';
        this.handleSearch('');
        this.closeTVGuide();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        this.activeFilter = 'all';
        document.querySelectorAll('.nav-pill-btn, .nav-burger-item').forEach(b => b.classList.remove('active'));
        const homeBurgerItem = document.querySelector('.nav-burger-item[data-nav="home"]');
        if (homeBurgerItem) homeBurgerItem.classList.add('active');
        const burgerBtn = document.getElementById('nav-burger-btn');
        if (burgerBtn) burgerBtn.classList.add('active');
        const navbarGlass = document.getElementById('navbar-glass');
        if (navbarGlass && !navbarGlass.classList.contains('minimized')) {
          navbarGlass.classList.add('minimized');
          const navExpandBtn = document.getElementById('nav-expand-btn');
          if (navExpandBtn) navExpandBtn.setAttribute('aria-expanded', 'false');
          const burgerWrapper = document.getElementById('nav-burger-wrapper');
          if (burgerWrapper) burgerWrapper.classList.remove('open');
          if (burgerBtn) burgerBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    // Navbar Minimize & Expand on Click Controller (Half-width, aligned right)
    const navbarGlass = document.getElementById('navbar-glass');
    const navExpandBtn = document.getElementById('nav-expand-btn');
    const navMinimizeBtn = document.getElementById('nav-minimize-btn');
    const burgerWrapper = document.getElementById('nav-burger-wrapper');
    const burgerBtn = document.getElementById('nav-burger-btn');

    if (navbarGlass) {
      const expandNavbar = () => {
        navbarGlass.classList.remove('minimized');
        if (navExpandBtn) navExpandBtn.setAttribute('aria-expanded', 'true');
      };

      const minimizeNavbar = () => {
        navbarGlass.classList.add('minimized');
        if (navExpandBtn) navExpandBtn.setAttribute('aria-expanded', 'false');
        if (burgerWrapper) {
          burgerWrapper.classList.remove('open');
          if (burgerBtn) burgerBtn.setAttribute('aria-expanded', 'false');
        }
      };

      // Clicking anywhere on minimized navbar expands it
      navbarGlass.addEventListener('click', (e) => {
        if (navbarGlass.classList.contains('minimized')) {
          e.preventDefault();
          e.stopPropagation();
          expandNavbar();
          if (burgerWrapper) {
            burgerWrapper.classList.add('open');
            if (burgerBtn) burgerBtn.setAttribute('aria-expanded', 'true');
          }
        }
      });

      if (navExpandBtn) {
        navExpandBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          expandNavbar();
          if (burgerWrapper) {
            burgerWrapper.classList.add('open');
            if (burgerBtn) burgerBtn.setAttribute('aria-expanded', 'true');
          }
        });
      }

      if (navMinimizeBtn) {
        navMinimizeBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          minimizeNavbar();
        });
      }

      // Clicking outside the navbar minimizes it
      document.addEventListener('click', (e) => {
        if (!navbarGlass.classList.contains('minimized') && !navbarGlass.contains(e.target)) {
          minimizeNavbar();
        }
      });

      // Escape key minimizes navbar
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !navbarGlass.classList.contains('minimized')) {
          minimizeNavbar();
        }
        // "/" shortcut opens search and expands navbar if minimized
        if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && (!window.ivtvPlayer || !window.ivtvPlayer.isOpen)) {
          e.preventDefault();
          expandNavbar();
          const searchInput = document.getElementById('nav-search-input');
          if (searchInput) {
            setTimeout(() => searchInput.focus(), 120);
          }
        }
      });
    }

    // Burger Menu Trigger & Dropdown Handler
    if (burgerBtn && burgerWrapper) {
      burgerBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (navbarGlass && navbarGlass.classList.contains('minimized')) {
          navbarGlass.classList.remove('minimized');
          if (navExpandBtn) navExpandBtn.setAttribute('aria-expanded', 'true');
        }
        const isOpen = burgerWrapper.classList.toggle('open');
        burgerBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });

      // Close burger dropdown when clicking outside
      document.addEventListener('click', (e) => {
        if (!burgerWrapper.contains(e.target) && (!navExpandBtn || !navExpandBtn.contains(e.target))) {
          burgerWrapper.classList.remove('open');
          burgerBtn.setAttribute('aria-expanded', 'false');
        }
      });

      // Close on Escape key
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && burgerWrapper.classList.contains('open')) {
          burgerWrapper.classList.remove('open');
          burgerBtn.setAttribute('aria-expanded', 'false');
          burgerBtn.focus();
        }
      });
    }

    // Nav Category Pills & Burger Navigation Items
    document.querySelectorAll('.nav-pill-btn, .nav-burger-item').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const filter = btn.dataset.nav;
        if (!filter) return; // Ignore non-nav buttons like account modal & download desktop app

        e.preventDefault();

        // Close burger dropdown
        if (burgerWrapper) {
          burgerWrapper.classList.remove('open');
          if (burgerBtn) burgerBtn.setAttribute('aria-expanded', 'false');
        }

        document.querySelectorAll('.nav-pill-btn, .nav-burger-item').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        if (filter === 'home') {
          // Clear any active search query and restore main showcase view
          const searchInput = document.getElementById('nav-search-input');
          if (searchInput) searchInput.value = '';
          this.handleSearch('');

          // Close any open modals
          this.closeTVGuide();

          // Scroll to top of homepage showcase smoothly
          window.scrollTo({ top: 0, behavior: 'smooth' });

          this.activeFilter = 'all';
          if (burgerBtn) burgerBtn.classList.add('active');
          const homeBurger = document.querySelector('.nav-burger-item[data-nav="home"]');
          if (homeBurger) homeBurger.classList.add('active');

          if (navbarGlass && !navbarGlass.classList.contains('minimized')) {
            setTimeout(() => {
              navbarGlass.classList.add('minimized');
              if (navExpandBtn) navExpandBtn.setAttribute('aria-expanded', 'false');
            }, 180);
          }
          return;
        }

        // If not home, remove active highlight from burger button
        if (burgerBtn) burgerBtn.classList.remove('active');

        // Minimize navbar if destination was picked from inside burger dropdown
        if (btn.classList.contains('nav-burger-item')) {
          if (navbarGlass && !navbarGlass.classList.contains('minimized')) {
            setTimeout(() => {
              navbarGlass.classList.add('minimized');
              if (navExpandBtn) navExpandBtn.setAttribute('aria-expanded', 'false');
            }, 250);
          }
        }

        if (filter === 'movies') {
          if (window.ivtvPlayer?.openHydraHD) {
            window.ivtvPlayer.openHydraHD('https://hydrahd.gd/');
          } else {
            document.getElementById('movies-hub-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }

        if (filter === 'radio') {
          if (window.ivtvRadio) {
            window.ivtvRadio.openStudio('hip-hop');
          }
          return;
        }

        if (filter === 'guide') {
          this.openTVGuide();
          return;
        }

        if (filter === 'favorites') {
          const favSection = document.getElementById('favorites-section');
          if (favSection) {
            this.renderLastWatchedRow();
    this.renderFavoritesRow();
    this.initPlexSourcesUI();
    this.loadExternalPlexChannels(false);
            favSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }

        if (filter === 'most-viewed') {
          const topSec = document.getElementById('top-ranked-section');
          if (topSec) topSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }

        if (filter === 'freeview') {
          const fvSec = document.getElementById('freeview-section');
          if (fvSec) fvSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }

        if (filter === 'us-tv') {
          const usTvSection = document.getElementById('us-tv-section');
          if (usTvSection) usTvSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }

        if (filter === 'sky') {
          const skySec = document.getElementById('sky-channels-section');
          if (skySec) skySec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }

        this.activeFilter = filter;
        const secMap = {
          'News': 'news-section'
        };
        const targetId = secMap[filter];
        const sec = targetId ? document.getElementById(targetId) : null;
        if (sec) {
          sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    // Reset Freeview Order Action
    const resetFreeviewBtn = document.getElementById('freeview-reset-order-btn');
    if (resetFreeviewBtn) {
      resetFreeviewBtn.addEventListener('click', () => {
        this.resetFreeviewOrder();
      });
    }

    // Home Favorites Edit Order Button
    const homeFavEditBtn = document.getElementById('home-favorites-edit-btn');
    if (homeFavEditBtn) {
      homeFavEditBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.toggleHomeFavoritesEdit();
      });
    }

    // Automatic Navbar ScrollSpy to keep active button in sync with scroll position
    let scrollSpyTimer = null;
    window.addEventListener('scroll', () => {
      if (scrollSpyTimer) return;
      scrollSpyTimer = setTimeout(() => {
        scrollSpyTimer = null;
        const scrollY = window.scrollY;
        if (scrollY < 450) {
          document.querySelectorAll('.nav-pill-btn, .nav-burger-item').forEach(b => b.classList.remove('active'));
          const homeBurger = document.querySelector('.nav-burger-item[data-nav="home"]');
          if (homeBurger) homeBurger.classList.add('active');
          const burgerBtnEl = document.getElementById('nav-burger-btn');
          if (burgerBtnEl) burgerBtnEl.classList.add('active');
          return;
        }

        const burgerBtnEl = document.getElementById('nav-burger-btn');
        if (burgerBtnEl) burgerBtnEl.classList.remove('active');

        const sections = [
          { id: 'news-section', nav: 'News' },
          { id: 'sky-channels-section', nav: 'sky' },
          { id: 'us-tv-section', nav: 'us-tv' },
          { id: 'freeview-section', nav: 'freeview' },
          { id: 'top-ranked-section', nav: 'most-viewed' },
          { id: 'favorites-section', nav: 'favorites' }
        ];

        for (const secInfo of sections) {
          const el = document.getElementById(secInfo.id);
          if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.top <= 200 && rect.bottom > 120) {
              document.querySelectorAll('.nav-pill-btn, .nav-burger-item').forEach(b => b.classList.remove('active'));
              const targetBtn = document.querySelector(`.nav-pill-btn[data-nav="${secInfo.nav}"]`);
              if (targetBtn) targetBtn.classList.add('active');
              break;
            }
          }
        }
      }, 100);
    }, { passive: true });

    // Sky Channels Subcategory Pills
    document.querySelectorAll('#sky-subpills .subpill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#sky-subpills .subpill-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.renderSkyChannels(btn.dataset.skyFilter);
      });
    });

    // Sports Arena Subcategory Pills
    document.querySelectorAll('#sports-subpills .subpill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#sports-subpills .subpill-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.renderSportsSection(btn.dataset.sportsFilter);
      });
    });

    // Dedicated TV Guide Modal Close Trigger
    const guideCloseBtn = document.getElementById('tv-guide-modal-close-btn');
    const guideModal = document.getElementById('tv-guide-modal');
    if (guideCloseBtn) guideCloseBtn.addEventListener('click', () => this.closeTVGuide());
    if (guideModal) {
      guideModal.addEventListener('click', (e) => {
        if (e.target === guideModal) this.closeTVGuide();
      });
    }

    // TV Guide On-Demand Live Refresh Buttons (Main Guide, Side Guide, Details Modal, Burger Menu)
    const epgSyncBtn = document.getElementById('epg-sync-btn');
    if (epgSyncBtn) {
      epgSyncBtn.addEventListener('click', () => this.refreshTVGuide());
    }

    const sideGuideRefreshBtn = document.getElementById('theater-side-guide-refresh-btn');
    if (sideGuideRefreshBtn) {
      sideGuideRefreshBtn.addEventListener('click', () => this.refreshTVGuide());
    }

    const modalRefreshBtn = document.getElementById('epg-modal-refresh-btn');
    if (modalRefreshBtn) {
      modalRefreshBtn.addEventListener('click', () => this.refreshTVGuide());
    }

    const burgerRefreshBtn = document.getElementById('burger-refresh-guide-btn');
    if (burgerRefreshBtn) {
      burgerRefreshBtn.addEventListener('click', () => {
        this.closeBurgerMenu();
        this.refreshTVGuide();
      });
    }

    // Keyboard shortcuts for TV Guide & Listings Refresh
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'g' || e.key === 'G') && document.activeElement.tagName !== 'INPUT' && (!window.ivtvPlayer || !window.ivtvPlayer.isOpen)) {
        this.toggleTVGuide();
      }
      if (e.key === 'Escape' && guideModal && guideModal.classList.contains('active')) {
        this.closeTVGuide();
      }
      // Press 'R' when TV Guide, Side Guide, or Program Details is open to force refresh
      if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && document.activeElement.tagName !== 'INPUT') {
        const isGuideActive = guideModal && guideModal.classList.contains('active');
        const isSideGuideActive = window.ivtvPlayer && window.ivtvPlayer.isSideGuideOpen;
        const isDetailsActive = document.getElementById('epg-details-modal')?.classList.contains('active');
        if (isGuideActive || isSideGuideActive || isDetailsActive) {
          e.preventDefault();
          this.refreshTVGuide();
        }
      }
    });

    // EPG Category Filters
    document.querySelectorAll('.epg-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.epg-filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeEPGCategory = btn.dataset.category;
        this.renderEPG();
      });
    });

    // EPG Details Modal Close Handlers
    const modalClose = document.getElementById('epg-modal-close-btn');
    const modalDismiss = document.getElementById('epg-modal-dismiss-btn');
    const modalOverlay = document.getElementById('epg-details-modal');
    if (modalClose) modalClose.addEventListener('click', () => this.hideProgramDetails());
    if (modalDismiss) modalDismiss.addEventListener('click', () => this.hideProgramDetails());
    if (modalOverlay) {
      modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) this.hideProgramDetails();
      });
    }

    // Search Input
    const searchInput = document.getElementById('nav-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => this.handleSearch(e.target.value));
    }

    // Carousel Scroll Nav Buttons (Robust event delegation across all carousels)
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.carousel-nav-btn');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const targetId = btn.dataset.target;
      const track = targetId ? document.getElementById(targetId) : null;
      if (track) {
        const scrollAmount = Math.max(320, track.clientWidth * 0.75);
        track.scrollBy({
          left: btn.classList.contains('prev') ? -scrollAmount : scrollAmount,
          behavior: 'smooth'
        });
      }
    });

    // Unified Homepage Channel Card Click & Keyboard Activation (covers Last Watched, Smart Channels, Favorites, Freeview, Sky, News, US TV, Top 10 & Search)
    const activateHomepageCard = (e) => {
      const root = e.target.closest('#main-content-flow, #search-results-section');
      if (!root) return;
      if (e.target.closest('.card-fav-btn, .smart-tab-del, .carousel-nav-btn, button, a, input, select, label')) return;
      const card = e.target.closest('.channel-card[data-channel-id], .ranked-card-wrapper[data-channel-id], .us-tv-card[data-channel-id]');
      if (!card) return;
      if (
        card.classList.contains('is-dragging-card') ||
        this.justDraggedFreeview ||
        this.justDraggedLiveChannels ||
        (this.isEditingHomeFavorites && card.closest('#favorites-track'))
      ) {
        return;
      }
      const parentTrack = card.closest('.carousel-track, .ranked-channels-track');
      if (parentTrack && parentTrack.classList.contains('is-dragging')) return;

      const chId = card.dataset.channelId;
      if (chId) {
        this.openCardChannel(chId);
      }
    };

    document.addEventListener('click', activateHomepageCard);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) return;
      const card = e.target.closest?.('.channel-card[data-channel-id], .ranked-card-wrapper[data-channel-id], .us-tv-card[data-channel-id]');
      if (card && card.closest('#main-content-flow, #search-results-section')) {
        e.preventDefault();
        activateHomepageCard(e);
      }
    });

    // Burger Menu Shortcuts
    const burgerFavGuideBtn = document.getElementById('burger-fav-guide-btn');
    if (burgerFavGuideBtn) {
      burgerFavGuideBtn.addEventListener('click', () => {
        this.closeBurgerMenu();
        this.openTVGuide();
        this.filterEPG('Favorites');
      });
    }

    // Interactive Star Favorite toggles inside TV Guide Grid
    const epgGrid = document.getElementById('epg-grid-layout');
    if (epgGrid) {
      epgGrid.addEventListener('click', (e) => {
        const favBtn = e.target.closest('.epg-channel-fav-btn');
        if (favBtn) {
          e.stopPropagation();
          const chId = favBtn.getAttribute('data-channel-id');
          if (chId && window.ivtvStorage) {
            const isNowFav = window.ivtvStorage.toggleFavorite(chId);
            favBtn.classList.toggle('is-fav', isNowFav);
            favBtn.title = isNowFav ? 'Remove from Favorites' : 'Add to Favorites';
            const svg = favBtn.querySelector('svg');
            if (svg) svg.setAttribute('fill', isNowFav ? '#ffcc00' : 'none');
            const favCountEl = document.getElementById('epg-fav-count');
            if (favCountEl) favCountEl.textContent = window.ivtvStorage.getFavorites().length;
            if (this.activeEPGCategory === 'Favorites') {
              this.renderEPG();
            }
          }
        }
      });
    }

    // Listen to storage changes
    window.addEventListener('ivtv:favorites-changed', () => {
      this.renderLastWatchedRow();
    this.renderFavoritesRow();
    this.initPlexSourcesUI();
    this.loadExternalPlexChannels(false);
      this.renderTopRanked();
      const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];
      const favCountEl = document.getElementById('epg-fav-count');
      if (favCountEl) favCountEl.textContent = favIds.length;

      const guideModal = document.getElementById('tv-guide-modal');
      if (guideModal && guideModal.classList.contains('active') && this.activeEPGCategory === 'Favorites') {
        this.renderEPG();
      }

      document.querySelectorAll('.us-tv-card').forEach(card => {
        const id = card.getAttribute('data-channel-id');
        const b = card.querySelector('.us-tv-fav-btn');
        if (b && id) {
          const isFav = favIds.includes(id);
          b.classList.toggle('active', isFav);
          b.title = isFav ? 'Remove from Favorites' : 'Add to Favorites';
          b.setAttribute('aria-label', isFav ? 'Remove from Favorites' : 'Add to Favorites');
          const svg = b.querySelector('svg');
          if (svg) svg.setAttribute('fill', isFav ? 'currentColor' : 'none');
        }
      });
    });

    // Initialize Mouse Wheel & Drag-to-Scroll on all carousels
    this.initCarouselMouseNavigation();
  }

  // ==========================================================================
  // CAROUSEL MOUSE WHEEL & DRAG-TO-SCROLL ENGINE
  // ==========================================================================

  initCarouselMouseNavigation() {
    // Select all horizontal tracks across home, hero, categories, and player
    const tracks = document.querySelectorAll(
      '.carousel-track, .ranked-channels-track, #theater-surf-list, #header-nav-pills, .surf-channel-list, .us-tv-rail-track, #side-guide-categories'
    );
    tracks.forEach(track => this.enableHorizontalScrollAndDrag(track));
  }

  enableHorizontalScrollAndDrag(track) {
    if (!track || track._hasScrollDragInit) return;
    track._hasScrollDragInit = true;

    const isInsidePlayer = Boolean(track.closest('#theater-modal'));
    const isTheaterSurf = track.id === 'theater-surf-list' || track.id === 'theater-surf-cats' || track.classList.contains('surf-channel-list');

    // 1. Mouse Wheel Scroll -> Responsive, Silk-Smooth Horizontal Scroll
    // Note: Theater Quick Surf drawer uses the unified drawer wheel controller in player.js to avoid event conflicts
    if (!isTheaterSurf) {
      const onWheel = (e) => {
        const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (!delta) return;

        if (isInsidePlayer) {
          // ALWAYS isolate wheel events inside player modal so they never leak to background volume
          e.stopPropagation();
        }

        const canScrollLeft = track.scrollLeft > 0;
        const canScrollRight = track.scrollLeft < (track.scrollWidth - track.clientWidth - 2);

        if ((delta < 0 && canScrollLeft) || (delta > 0 && canScrollRight)) {
          e.preventDefault();
          e.stopPropagation();

          // Temporarily suspend CSS scroll-snap and smooth behavior to prevent animation conflict & stutter
          if (!track._isWheelScrolling) {
            track._isWheelScrolling = true;
            track._origScrollSnap = track.style.scrollSnapType;
            track._origScrollBehavior = track.style.scrollBehavior;
            track.style.scrollSnapType = 'none';
            track.style.scrollBehavior = 'auto';
          }

          // Apply scroll delta directly for immediate 60/120fps response
          track.scrollLeft += delta * 1.25;

          // Restore CSS scroll snap when user stops scrolling
          clearTimeout(track._wheelSnapTimeout);
          track._wheelSnapTimeout = setTimeout(() => {
            track._isWheelScrolling = false;
            track.style.scrollSnapType = track._origScrollSnap || '';
            track.style.scrollBehavior = track._origScrollBehavior || '';
          }, 160);
        }
      };

      track.addEventListener('wheel', onWheel, { passive: false });

      // Also support wheeling on parent track wrapper (covers gaps, padding, and nav buttons)
      const wrapper = track.closest('.carousel-track-wrapper, .surf-carousel-wrapper');
      if (wrapper && !wrapper._hasWheelInit) {
        wrapper._hasWheelInit = true;
        wrapper.addEventListener('wheel', onWheel, { passive: false });
      }
    }

    // Freeview cards have dedicated drag-and-drop to rearrange
    if (track.id === 'freeview-track') {
      return;
    }

    // 2. Mouse Click-and-Drag (Kinetic Grab-to-Scroll)
    let isDown = false;
    let startX = 0;
    let startScrollLeft = 0;
    let hasDragged = false;
    let velocity = 0;
    let lastX = 0;
    let lastTime = 0;

    track.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      // Do not initiate track grab-to-scroll when editing/dragging favorite channels or clicking interactive controls
      if (track.classList.contains('is-editing-favorites') ||
          window.ivtvPlayer?.isEditingFavorites ||
          e.target.closest('[draggable="true"]') ||
          e.target.closest('input') || 
          e.target.closest('.card-fav-btn') || 
          e.target.closest('.surf-card-fav-btn') || 
          e.target.closest('.surf-move-btn') || 
          e.target.closest('.theater-action-btn') || 
          e.target.closest('.surf-nav-btn') || 
          e.target.closest('.carousel-nav-btn')) return;

      isDown = true;
      hasDragged = false;
      startX = e.pageX;
      startScrollLeft = track.scrollLeft;
      lastX = e.pageX;
      lastTime = Date.now();
      velocity = 0;
    });

    // Prevent native HTML5 image dragging inside non-reorderable cards from swallowing mouseup & locking .is-dragging
    track.addEventListener('dragstart', (e) => {
      if (!e.target.closest('[draggable="true"]')) {
        e.preventDefault();
      }
    });

    const onMouseMove = (e) => {
      if (!isDown) return;
      if (typeof e.buttons === 'number' && (e.buttons & 1) === 0) {
        isDown = false;
        hasDragged = false;
        track.classList.remove('is-dragging');
        return;
      }
      const x = e.pageX;
      const walk = x - startX;
      if (Math.abs(walk) > 12) {
        hasDragged = true;
        track.classList.add('is-dragging');
      }
      if (hasDragged) {
        e.preventDefault();
        track.scrollLeft = startScrollLeft - walk;
        const now = Date.now();
        const dt = now - lastTime;
        if (dt > 0) {
          velocity = (x - lastX) / dt;
        }
        lastX = x;
        lastTime = now;
      }
    };

    const onMouseUp = () => {
      if (!isDown) return;
      isDown = false;
      track.classList.remove('is-dragging');

      if (hasDragged && Math.abs(velocity) > 0.2) {
        const momentumScroll = -velocity * 220;
        track.scrollBy({
          left: momentumScroll,
          behavior: 'smooth'
        });
      }

      if (hasDragged) {
        const captureClick = (ev) => {
          ev.stopImmediatePropagation();
          ev.preventDefault();
        };
        track.addEventListener('click', captureClick, { capture: true, once: true });
        setTimeout(() => {
          track.removeEventListener('click', captureClick, { capture: true });
        }, 120);
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('dragend', () => {
      isDown = false;
      hasDragged = false;
      track.classList.remove('is-dragging');
    });
  }

  openCardChannel(channelId) {
    if (!channelId || !window.ivtvPlayer) return;
    const now = Date.now();
    if (this._lastCardOpenId === channelId && (now - (this._lastCardOpenAt || 0)) < 220) {
      return;
    }
    this._lastCardOpenId = channelId;
    this._lastCardOpenAt = now;
    window.ivtvPlayer.openPlayer(channelId);
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.style.cssText = `
      background: rgba(14, 24, 18, 0.95);
      border: 1px solid ${type === 'success' ? '#00f076' : type === 'error' ? '#ff5252' : '#38bdf8'};
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.7);
      backdrop-filter: blur(16px);
      color: #ffffff;
      padding: 0.85rem 1.25rem;
      border-radius: 12px;
      margin-bottom: 0.75rem;
      font-size: 0.88rem;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 0.65rem;
      animation: toastIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
      pointer-events: auto;
    `;
    const icon = type === 'success' ? '✓' : type === 'error' ? '⚠' : 'ℹ';
    toast.innerHTML = `<span style="color:${type === 'success' ? '#00f076' : type === 'error' ? '#ff5252' : '#38bdf8'}; font-weight:800; font-size:1.1rem;">${icon}</span> <span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }
}

// Global UI controller instance
window.UIControllerInstance = new UIController();
window.enableHorizontalScrollAndDrag = (el) => window.UIControllerInstance.enableHorizontalScrollAndDrag(el);
