/* ==========================================================================
   IVTV AD-FREE CINEMA THEATER PLAYER CONTROLLER
   Pure HTML5 Video + HLS.js with Crystal-Clear Audio Controls
   ========================================================================== */

class PlayerController {
  constructor() {
    this.modal = null;
    this.modalContainer = null;
    this.screenArea = null;
    this.video = null;
    this.youtubeIframe = null;
    this.loader = null;
    this.unmuteBadge = null;
    this.errorOverlay = null;
    this.engineBtn = null;
    this.engineIcon = null;
    this.engineLabel = null;
    this.volumeBtn = null;
    this.volumeSlider = null;
    this.volIcon = null;
    this.savedVolume = parseFloat(localStorage.getItem('ivtv_player_volume') || '0.85');
    this.isUserMuted = localStorage.getItem('ivtv_player_muted') === 'true';
    this.isAutoplayMuted = false;
    this.volumeHud = null;
    this.volumeHudFill = null;
    this.volumeHudText = null;
    this.volumeHudIcon = null;
    this.volumeHudTimer = null;
    this.currentChannel = null;
    this.hls = null;
    this.isOpen = false;
    this.refreshTimer = null;
    this.watchdogTimer = null;
    this.watchTimeTicker = null;
    this.consecutiveStallCount = 0;
    this.lastStallTime = 0;
    const ytmBtn = document.getElementById('theater-ytm-live-btn');
    if (ytmBtn) ytmBtn.style.display = 'none';

    this.engineMode = 'direct'; // 'direct' | 'mirror' | 'youtube'
    this.fallbackEmbedUrl = '';
    this.streamCache = new Map();
    this.streamFetchController = null;
    this.streamRequestSeq = 0;
    this._onRenderSuccessBound = null;
    this.italyMode = localStorage.getItem('ivtv_italy_mode') !== 'false';
    this.aspectRatioMode = localStorage.getItem('ivtv_player_aspect') || 'stretch'; // Default 'stretch' ('stretch' | 'fit' | 'fill')
    this.theaterTheme = localStorage.getItem('ivtv_theater_theme') || 'hulu'; // 'hulu' | 'apple' | 'classic'
    this.surfQuery = '';
    this.surfCategory = 'all';
    this.activeZapCategory = 'all';
    this.osdTimer = null;
    this.controlsHideTimer = null;
    this.isHoveringBottomSection = false;
    this.isSideGuideOpen = false;
    this.sideGuideCategory = 'all';
    this.sideGuideQuery = '';
    this.sideGuideClockTimer = null;
    this.justDraggedSideGuide = false;
    this.sideGuideExpandedIds = new Set();
    this.isProgramDescOpen = false;
    this.isEditingFavorites = false;
    this.justDraggedSurfFav = false;
  }

  init() {
    this.modal = document.getElementById('theater-modal');
    this.modalContainer = document.getElementById('theater-modal-container');
    this.screenArea = document.getElementById('theater-screen-area');
    this.video = document.getElementById('theater-video');
    this.youtubeIframe = document.getElementById('theater-youtube-iframe');
    this.loader = document.getElementById('theater-loader');
    this.unmuteBadge = document.getElementById('theater-unmute-badge');
    this.errorOverlay = document.getElementById('theater-error-overlay');
    this.engineBtn = document.getElementById('theater-engine-btn');
    this.engineIcon = document.getElementById('theater-engine-icon');
    this.engineLabel = document.getElementById('theater-engine-label');
    this.volumeBtn = document.getElementById('theater-volume-btn');
    this.volumeSlider = document.getElementById('theater-volume-slider');
    this.boostBtn = document.getElementById('theater-boost-btn');
    this.boostLabel = document.getElementById('theater-boost-label');
    this.volIcon = document.getElementById('theater-vol-icon');
    this.volumeHud = document.getElementById('theater-volume-hud');
    this.volumeHudFill = document.getElementById('theater-volume-hud-fill');
    this.volumeHudText = document.getElementById('theater-volume-hud-text');
    this.volumeHudIcon = document.getElementById('theater-volume-hud-icon');

    // Web Audio API Volume Booster & Broadcast Clarity Chain (1x / 1.5x / 2x / 3x)
    this.audioBoostLevels = [1, 1.5, 2, 3];
    this.audioBoost = 1.5;
    try {
      const savedBoost = parseFloat(localStorage.getItem('ivtv_audio_boost'));
      if (this.audioBoostLevels.includes(savedBoost)) {
        this.audioBoost = savedBoost;
      }
    } catch (e) { }
    this.audioCtx = null;
    this.audioSource = null;
    this.audioBassFilter = null;
    this.audioVoiceFilter = null;
    this.audioGainNode = null;
    this.audioCompressor = null;
    this.updateBoostUI();

    // Close button
    const closeBtn = document.getElementById('theater-close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => this.closePlayer());
    }

    // Modal background click
    if (this.modal) {
      this.modal.addEventListener('click', (e) => {
        if (e.target === this.modal) {
          this.closePlayer();
        }
      });
    }

    // Click screen area to dismiss Quick Surf if open
    if (this.screenArea) {
      this.screenArea.addEventListener('click', (e) => {
        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('a')) return;
        const surfDrawer = document.getElementById('theater-surf-drawer');
        if (surfDrawer && !surfDrawer.classList.contains('collapsed')) {
          this.toggleSurfDrawer(false);
        }
      });
    }

    // Double-click screen area to toggle fullscreen
    if (this.screenArea) {
      this.screenArea.addEventListener('dblclick', (e) => {
        if (e.target.closest('button') || e.target.closest('input')) return;
        this.toggleFullscreen();
      });
    }

    // Fullscreen change events to update button state & CSS classes across all browser engines
    const onNativeFsChange = () => {
      const isNativeFs = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
      );
      if (isNativeFs) {
        this._wasNativeFullscreen = true;
        this.handleFullscreenChange(true);
      } else if (this._wasNativeFullscreen) {
        this._wasNativeFullscreen = false;
        this.handleFullscreenChange(false);
      }
    };
    document.addEventListener('fullscreenchange', onNativeFsChange);
    document.addEventListener('webkitfullscreenchange', onNativeFsChange);
    document.addEventListener('mozfullscreenchange', onNativeFsChange);
    document.addEventListener('MSFullscreenChange', onNativeFsChange);

    // Ensure HydraHD Theater Menu & Header Toolbar buttons are bound on startup
    this.ensureHydraControlsBound();

    // Unmute badge click
    if (this.unmuteBadge) {
      this.unmuteBadge.addEventListener('click', () => this.unmute());
    }

    // Video events for smooth playback tracking
    if (this.video) {
      this.video.addEventListener('click', () => {
        if (this.video.muted) {
          this.unmute();
        }
      });

      this.video.addEventListener('volumechange', () => {
        this.updateVolumeUI();
      });

      this.video.addEventListener('playing', () => {
        if (this.loader) this.loader.classList.add('hidden');
        if (this.errorOverlay) this.errorOverlay.classList.add('hidden');
        if (this.watchdogTimer) {
          clearTimeout(this.watchdogTimer);
          this.watchdogTimer = null;
        }
        const osd = document.getElementById('theater-channel-osd');
        if (osd && !osd.classList.contains('hidden') && this.osdTimer) {
          clearTimeout(this.osdTimer);
          this.osdTimer = setTimeout(() => {
            osd.classList.add('hidden');
          }, 3200);
        }
      });

      // Synchronize player ticker and active overlay whenever live EPG updates
      window.addEventListener('ivtv:epg-updated', () => {
        if (this.currentChannel) {
          this.updatePlayerEPGTicker(this.currentChannel.id);
          const osd = document.getElementById('theater-channel-osd');
          if (osd && !osd.classList.contains('hidden')) {
            this.showChannelOSD(this.currentChannel);
          }
        }
        if (this.isSideGuideOpen) {
          this.renderSideGuideList();
        }
      });

      this.video.addEventListener('timeupdate', () => {
        if (this.video.currentTime > 0) {
          if (this.loader && !this.loader.classList.contains('hidden')) {
            this.loader.classList.add('hidden');
          }
          if (this.watchdogTimer) {
            clearTimeout(this.watchdogTimer);
            this.watchdogTimer = null;
          }
        }
      });

      this.video.addEventListener('playing', () => {
        this.mediaErrorRecoveries = 0;
        this.stallCount = 0;
        this.fatalErrorCount = 0;
        if (this.loader && !this.loader.classList.contains('hidden')) {
          this.loader.classList.add('hidden');
        }
        if (this.watchdogTimer) {
          clearTimeout(this.watchdogTimer);
          this.watchdogTimer = null;
        }
      });

      // Video stalled or waiting: nudge forward into live buffer window
      this.video.addEventListener('waiting', () => {
        if (this.hls && this.video.buffered && this.video.buffered.length > 0) {
          const bufStart = this.video.buffered.start(0);
          if (this.video.currentTime < bufStart) {
            console.log(`[IVTV Player] Stalled behind buffer, nudging to live start: ${bufStart + 0.1}`);
            this.video.currentTime = bufStart + 0.1;
          }
        }
      });

      // Picture-in-Picture event listeners for seamless sync
      this.video.addEventListener('enterpictureinpicture', () => {
        this.onEnterPiP();
      });

      this.video.addEventListener('leavepictureinpicture', () => {
        this.onLeavePiP();
      });
    }

    // Stream Engine Toggle Button
    if (this.engineBtn) {
      this.engineBtn.addEventListener('click', () => this.toggleEngine());
    }

    // Italy Mode Toggle Buttons (Theater More Menu + Main Burger Menu)
    const theaterItalyBtn = document.getElementById('theater-italy-mode-btn');
    if (theaterItalyBtn) {
      theaterItalyBtn.addEventListener('click', () => this.setItalyMode(!this.italyMode));
    }
    const burgerItalyBtn = document.getElementById('burger-italy-mode-btn');
    if (burgerItalyBtn) {
      burgerItalyBtn.addEventListener('click', () => this.setItalyMode(!this.italyMode));
    }
    this.updateItalyModeUI();
    this.syncItalyModeFromServer();

    // Error Overlay Buttons
    const errSwitchBtn = document.getElementById('theater-error-switch-btn');
    if (errSwitchBtn) {
      errSwitchBtn.addEventListener('click', () => this.switchToEmbedMirror());
    }

    const errRetryBtn = document.getElementById('theater-error-retry-btn');
    if (errRetryBtn) {
      errRetryBtn.addEventListener('click', () => {
        if (this.errorOverlay) this.errorOverlay.classList.add('hidden');
        this.reloadStream();
      });
    }

    const errExtBtn = document.getElementById('theater-error-external-btn');
    if (errExtBtn) {
      errExtBtn.addEventListener('click', () => {
        if (this.fallbackEmbedUrl) {
          window.open(this.fallbackEmbedUrl, '_blank', 'noopener,noreferrer');
        }
      });
    }

    // Dedicated Mute/Unmute button
    if (this.volumeBtn) {
      this.volumeBtn.addEventListener('click', () => this.toggleMute());
    }

    // Dedicated Volume Slider
    if (this.volumeSlider) {
      this.volumeSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.setVolume(val);
      });
    }

    // Audio Volume Booster & Cinema Clarity Cycle Button (1x -> 1.5x -> 2x -> 3x)
    if (this.boostBtn) {
      this.boostBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleAudioBoost();
      });
    }

    // Lazily hook Web Audio booster when playback starts or user interacts
    if (this.video) {
      this.video.addEventListener('play', () => {
        this.ensureAudioBooster();
        this.disableVideoSubtitles();
      });
      this.video.addEventListener('loadedmetadata', () => this.disableVideoSubtitles());
      if (this.video.textTracks) {
        this.video.textTracks.addEventListener('addtrack', () => this.disableVideoSubtitles());
        this.video.textTracks.addEventListener('change', () => this.disableVideoSubtitles());
      }
      this.disableVideoSubtitles();
    }
    document.addEventListener('pointerdown', () => {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
    }, { passive: true });

    // Mouse wheel volume control on video screen area
    // Mouse wheel volume control on video screen area (isolated from drawers and overlays)
    if (this.screenArea) {
      this.screenArea.addEventListener('wheel', (e) => {
        if (!this.isOpen || this.isPlayingHydraHD) return;
        // Never trigger volume changes when scrolling over bottom controls, drawer, surf list, guide, or header
        if (e.target.closest('#theater-bottom-overlay') || 
            e.target.closest('#theater-surf-drawer') || 
            e.target.closest('#theater-surf-list') || 
            e.target.closest('#theater-side-guide') || 
            e.target.closest('.theater-header') ||
            e.target.closest('.theater-controls-bar')) {
          return;
        }
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.05 : -0.05;
        this.adjustVolume(delta);
      }, { passive: false });
    }

    // Reload stream button
    const reloadBtn = document.getElementById('theater-reload-btn');
    if (reloadBtn) {
      reloadBtn.addEventListener('click', () => this.reloadStream());
    }

    // Fullscreen button
    const fsBtn = document.getElementById('theater-fs-btn');
    if (fsBtn) {
      fsBtn.addEventListener('click', () => this.toggleFullscreen());
    }

    // Floating exit fullscreen pill (edge-to-edge pure screen mode)
    const fsExitPill = document.getElementById('theater-fullscreen-exit-pill');
    if (fsExitPill) {
      fsExitPill.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleFullscreen();
      });
    }

    // Floating small Quick Surf pill in Fullscreen mode
    const fsQuickSurfPill = document.getElementById('theater-fullscreen-quicksurf-pill');
    if (fsQuickSurfPill) {
      fsQuickSurfPill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleSurfDrawer();
      });
    }

    // Pop-out Menu Dropdown Trigger & Outside Click
    const popmenuWrapper = document.getElementById('theater-popmenu-wrapper');
    const popmenuTrigger = document.getElementById('theater-popmenu-trigger');
    if (popmenuTrigger && popmenuWrapper) {
      popmenuTrigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = popmenuWrapper.classList.toggle('open');
        popmenuTrigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });

      // Close popmenu when clicking outside
      document.addEventListener('click', (e) => {
        if (!popmenuWrapper.contains(e.target)) {
          popmenuWrapper.classList.remove('open');
          popmenuTrigger.setAttribute('aria-expanded', 'false');
        }
      });
    }

    // Theater More Menu Popover Trigger & Outside Click
    const moreMenuWrapper = document.getElementById('theater-more-menu-wrapper');
    const moreMenuBtn = document.getElementById('theater-more-menu-btn');
    if (moreMenuBtn && moreMenuWrapper) {
      moreMenuBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isOpen = moreMenuWrapper.classList.toggle('open');
        moreMenuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });

      // Close menu on outside click
      document.addEventListener('click', (e) => {
        if (!moreMenuWrapper.contains(e.target)) {
          moreMenuWrapper.classList.remove('open');
          moreMenuBtn.setAttribute('aria-expanded', 'false');
        }
      });

      // Close menu after navigation/one-shot actions
      ['theater-home-btn', 'theater-radio-btn', 'theater-youtube-btn', 'theater-ytmusic-btn', 'theater-local-btn', 'theater-desc-btn', 'theater-hide-controls-btn', 'theater-pip-btn', 'theater-popout-btn', 'theater-reload-btn'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('click', () => {
            moreMenuWrapper.classList.remove('open');
            moreMenuBtn.setAttribute('aria-expanded', 'false');
          });
        }
      });

      // UK Radio Studio button inside Watch Live Theater Menu & Quick Surf Bar
      [document.getElementById('theater-radio-btn'), document.getElementById('theater-surf-radio-btn')].forEach((btn) => {
        if (!btn) return;
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.closePlayer();
          if (window.ivtvRadio && typeof window.ivtvRadio.openStudio === 'function') {
            window.ivtvRadio.openStudio('hip-hop');
          }
        });
      });
    }

      const theaterYtMusicBtn = document.getElementById('theater-ytmusic-btn');
      if (theaterYtMusicBtn) {
        theaterYtMusicBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.closePlayer();
          document.getElementById('youtube-music-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }

      // Compact Search Toggle inside ITVX Side TV Guide
    const sideGuideSearchToggle = document.getElementById('side-guide-search-toggle-btn');
    if (sideGuideSearchToggle) {
      sideGuideSearchToggle.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const drawer = document.getElementById('theater-side-guide');
        const input = document.getElementById('side-guide-search-input');
        if (!drawer) return;
        const isOpen = drawer.classList.toggle('search-open');
        sideGuideSearchToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (isOpen && input) {
          input.readOnly = false;
          setTimeout(() => input.focus(), 40);
        }
      });
    }

    // Popout external button (inside popmenu)
    const popoutBtn = document.getElementById('theater-popout-btn');
    if (popoutBtn) {
      popoutBtn.addEventListener('click', () => {
        if (popmenuWrapper) {
          popmenuWrapper.classList.remove('open');
          if (popmenuTrigger) popmenuTrigger.setAttribute('aria-expanded', 'false');
        }
        this.openInNewWindow();
      });
    }

    // Dedicated Picture-in-Picture Button on Controls Bar
    const directPipBtn = document.getElementById('theater-direct-pip-btn');
    if (directPipBtn) {
      directPipBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.togglePiP();
      });
    }

    // Header Picture-in-Picture Button (next to Close button)
    const headerPipBtn = document.getElementById('theater-header-pip-btn');
    if (headerPipBtn) {
      headerPipBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.togglePiP();
      });
    }

    // Picture-in-Picture Button (inside popmenu)
    const pipBtn = document.getElementById('theater-pip-btn');
    if (pipBtn) {
      pipBtn.addEventListener('click', () => {
        if (popmenuWrapper) {
          popmenuWrapper.classList.remove('open');
          if (popmenuTrigger) popmenuTrigger.setAttribute('aria-expanded', 'false');
        }
        this.togglePiP();
      });
    }

    // Floating PiP Restore Pill Click (restores player modal)
    const pipRestorePill = document.getElementById('theater-pip-restore-pill');
    if (pipRestorePill) {
      pipRestorePill.addEventListener('click', () => this.restoreFromPiP());
    }

    // Favorite toggle button inside player
    const favBtn = document.getElementById('theater-fav-btn');
    if (favBtn) {
      favBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.togglePlayerFavorite();
      });
    }

    // Home Page Buttons & IVTV Brand Logo in Theater Bottom Section
    const homeBtns = [
      document.getElementById('theater-home-btn'),
      document.getElementById('theater-bottom-logo'),
      document.getElementById('theater-surf-home-btn'),
      document.getElementById('theater-surf-logo')
    ];
    homeBtns.forEach(btn => {
      if (btn) {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.goToHomePage();
        });
      }
    });

    // Edit Favorited Channels Order Buttons in Theater View
    const surfEditBtn = document.getElementById('theater-surf-edit-favs-btn');
    if (surfEditBtn) {
      surfEditBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleEditFavorites();
      });
    }

    const bottomEditBtn = document.getElementById('theater-bottom-edit-favs-btn');
    if (bottomEditBtn) {
      bottomEditBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const surfDrawer = document.getElementById('theater-surf-drawer');
        const isSurfCollapsed = !surfDrawer || surfDrawer.classList.contains('collapsed');
        if (isSurfCollapsed && !this.isSideGuideOpen) {
          this.toggleSurfDrawer(true);
          this.toggleEditFavorites(true);
        } else {
          this.toggleEditFavorites();
        }
      });
    }

    const sideGuideEditBtn = document.getElementById('side-guide-edit-favs-btn');
    if (sideGuideEditBtn) {
      sideGuideEditBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleEditFavorites();
      });
    }

    // Play / Pause Toggle Button
    const playPauseBtn = document.getElementById('theater-play-pause-btn');
    if (playPauseBtn) {
      playPauseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.togglePlayPause();
      });
    }

    if (this.video) {
      this.video.addEventListener('click', (e) => {
        if (e.target !== this.video) return;
        e.stopPropagation();
        this.togglePlayPause();
      });
      this.video.addEventListener('play', () => this.updatePlayPauseUI(true));
      this.video.addEventListener('pause', () => this.updatePlayPauseUI(false));
    }

    // Prev / Next Channel Zapper Buttons
    const prevChBtn = document.getElementById('theater-prev-ch-btn');
    if (prevChBtn) {
      prevChBtn.addEventListener('click', () => this.zapChannel(-1));
    }
    const nextChBtn = document.getElementById('theater-next-ch-btn');
    if (nextChBtn) {
      nextChBtn.addEventListener('click', () => this.zapChannel(1));
    }

    // Slide-Up Quick Surf Prev / Next Channel Zappers & Exit Fullscreen Icon
    const surfPrevChBtn = document.getElementById('theater-surf-prev-ch-btn');
    if (surfPrevChBtn) {
      surfPrevChBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.zapChannel(-1);
      });
    }
    const surfNextChBtn = document.getElementById('theater-surf-next-ch-btn');
    if (surfNextChBtn) {
      surfNextChBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.zapChannel(1);
      });
    }
    const surfExitFsBtn = document.getElementById('theater-surf-exit-fs-btn');
    if (surfExitFsBtn) {
      surfExitFsBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleFullscreen();
      });
    }

    // Aspect Ratio Toggler Button
    const aspectBtn = document.getElementById('theater-aspect-btn');
    if (aspectBtn) {
      aspectBtn.addEventListener('click', () => this.toggleAspectRatio());
    }
    // Initialize aspect ratio mode
    this.applyAspectRatio(this.aspectRatioMode, false);

    // Theater Theme Switcher Button (Hulu Broadcast / Apple Cinema Glass / IVTV Classic)
    const themeBtn = document.getElementById('theater-theme-btn');
    if (themeBtn) {
      themeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.cycleTheaterTheme();
      });
    }
    this.applyTheaterTheme(this.theaterTheme, false);

    // Channel Surf Drawer Category Filter Pills (Event Delegation for 100% Reliability)
    const surfCats = document.getElementById('theater-surf-cats');
    if (surfCats) {
      surfCats.addEventListener('click', (e) => {
        const pill = e.target.closest('.surf-cat-pill');
        if (!pill) return;
        e.preventDefault();
        e.stopPropagation();
        surfCats.querySelectorAll('.surf-cat-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        this.surfCategory = pill.dataset.category || 'all';
        this.activeZapCategory = this.surfCategory;
        const list = document.getElementById('theater-surf-list');
        if (list) {
          list.scrollLeft = 0;
          if (typeof list.scrollTo === 'function') {
            try { list.scrollTo({ left: 0, behavior: 'instant' }); } catch (err) { list.scrollLeft = 0; }
          }
        }
        this.renderInPlayerSurfList(this.currentChannel?.category, this.currentChannel?.id);
      });
    }

    // Channel Surf Drawer Real-time Expandable Search (hardened against browser password/username autofill)
    const surfSearchWrap = document.getElementById('theater-surf-search-wrap');
    const surfSearchToggle = document.getElementById('theater-surf-search-toggle');
    const surfSearch = document.getElementById('theater-surf-search');
    this.surfSearchUnlocked = false;

    const unlockSurfSearch = () => {
      if (!surfSearch) return;
      this.surfSearchUnlocked = true;
      surfSearch.readOnly = false;
      if (surfSearchWrap) surfSearchWrap.classList.add('expanded');
    };

    const lockSurfSearchIfEmpty = () => {
      if (!surfSearch) return;
      if (!surfSearch.value.trim()) {
        surfSearch.value = '';
        this.surfQuery = '';
        this.surfSearchUnlocked = false;
        surfSearch.readOnly = true;
        if (surfSearchWrap) surfSearchWrap.classList.remove('expanded');
      }
    };

    if (surfSearch) {
      // Immediately clear any value autofilled by the browser before JS initialized
      surfSearch.value = '';
      surfSearch.readOnly = true;
      this.surfQuery = '';
      if (surfSearchWrap) surfSearchWrap.classList.remove('expanded');
    }

    if (surfSearchToggle && surfSearchWrap && surfSearch) {
      surfSearchToggle.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        unlockSurfSearch();
        surfSearch.focus();
      });
    }
    if (surfSearch) {
      surfSearch.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        unlockSurfSearch();
      });
      surfSearch.addEventListener('click', (e) => {
        e.stopPropagation();
        unlockSurfSearch();
      });
      surfSearch.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          surfSearch.value = '';
          this.surfQuery = '';
          this.surfSearchUnlocked = false;
          surfSearch.readOnly = true;
          if (surfSearchWrap) surfSearchWrap.classList.remove('expanded');
          surfSearch.blur();
          this.renderInPlayerSurfList(this.currentChannel?.category, this.currentChannel?.id);
          return;
        }
        e.stopPropagation();
      });
      surfSearch.addEventListener('focus', () => {
        if (this.surfSearchUnlocked && surfSearchWrap) {
          surfSearchWrap.classList.add('expanded');
        }
      });
      surfSearch.addEventListener('blur', () => {
        lockSurfSearchIfEmpty();
      });
      surfSearch.addEventListener('input', (e) => {
        e.stopPropagation();
        // Reject browser password/username autofill that fires without explicit user interaction
        if (!this.surfSearchUnlocked) {
          surfSearch.value = '';
          this.surfQuery = '';
          surfSearch.readOnly = true;
          if (surfSearchWrap) surfSearchWrap.classList.remove('expanded');
          return;
        }
        if (surfSearchWrap && e.target.value.trim()) {
          surfSearchWrap.classList.add('expanded');
        }
        this.surfQuery = e.target.value.toLowerCase().trim();
        const list = document.getElementById('theater-surf-list');
        if (list) {
          list.scrollLeft = 0;
          if (typeof list.scrollTo === 'function') {
            try { list.scrollTo({ left: 0, behavior: 'instant' }); } catch (err) { list.scrollLeft = 0; }
          }
        }
        this.renderInPlayerSurfList(this.currentChannel?.category, this.currentChannel?.id);
      });
    }

    // Channel Surf Drawer Toggle Button
    const surfToggleBtn = document.getElementById('theater-surf-toggle-btn');
    if (surfToggleBtn) {
      surfToggleBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleSurfDrawer();
      });
    }

    // Channel Surf Drawer Close Button
    const surfCloseBtn = document.getElementById('theater-surf-close-btn');
    if (surfCloseBtn) {
      surfCloseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleSurfDrawer();
      });
    }

    // Channel Surf Drawer Carousel Navigation Buttons (‹ and ›)
    const surfPrevBtn = document.getElementById('theater-surf-prev-btn');
    if (surfPrevBtn) {
      surfPrevBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const list = document.getElementById('theater-surf-list');
        if (list) {
          list.scrollBy({ left: -480, behavior: 'smooth' });
        }
      });
    }

    const surfNextBtn = document.getElementById('theater-surf-next-btn');
    if (surfNextBtn) {
      surfNextBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const list = document.getElementById('theater-surf-list');
        if (list) {
          list.scrollBy({ left: 480, behavior: 'smooth' });
        }
      });
    }

    // Dedicated Mouse Wheel Handler on Channel Surf Drawer (Capture Phase for 100% Reliability)
    const surfDrawer = document.getElementById('theater-surf-drawer');
    if (surfDrawer && !surfDrawer._hasWheelInit) {
      surfDrawer._hasWheelInit = true;
      surfDrawer.addEventListener('wheel', (e) => {
        const surfList = document.getElementById('theater-surf-list');
        if (!surfList) return;

        let rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (!rawDelta) return;

        // Normalize delta across mouse wheel modes (DOM_DELTA_LINE = 1, DOM_DELTA_PAGE = 2)
        if (e.deltaMode === 1) {
          rawDelta *= 40;
        } else if (e.deltaMode === 2) {
          rawDelta *= 320;
        }

        // Always isolate wheel events within surf drawer so they never change player volume or page scroll
        e.preventDefault();
        e.stopPropagation();

        // If cursor is directly over category pills and pills overflow, scroll pills horizontally
        const catsEl = document.getElementById('theater-surf-cats');
        if (e.target.closest('#theater-surf-cats') && catsEl && (catsEl.scrollWidth > catsEl.clientWidth + 2)) {
          catsEl.style.scrollBehavior = 'auto';
          catsEl.scrollLeft += rawDelta * 1.2;
          return;
        }

        // Scroll channel cards list directly with zero animation fighting
        surfList.style.scrollBehavior = 'auto';
        surfList.scrollLeft += rawDelta * 1.35;
      }, { passive: false, capture: true });
    }

    // In-Player Pop-from-Left TV Guide Drawer Toggle Button
    const sideGuideBtn = document.getElementById('theater-guide-toggle-btn');
    if (sideGuideBtn) {
      sideGuideBtn.addEventListener('click', () => this.toggleSideGuide());
    }

    // Program Description Toggle Button & Close Button
    const descBtn = document.getElementById('theater-desc-btn');
    if (descBtn) {
      descBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleProgramDesc();
      });
    }

    // Bottom Playing Channel Pill, Top-Left Large Channel Logo & Quick Surf Playing Pill -> Toggle Info HUD on click
    const bottomPlayingPill = document.getElementById('theater-bottom-playing-channel');
    if (bottomPlayingPill) {
      bottomPlayingPill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleProgramDesc();
      });
    }

    const topLeftHudLogo = document.getElementById('broadcast-hud-logo');
    if (topLeftHudLogo) {
      topLeftHudLogo.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleProgramDesc();
      });
    }

    const surfPlayingPill = document.getElementById('theater-surf-playing-pill');
    if (surfPlayingPill) {
      surfPlayingPill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleSurfDrawer(false);
        this.toggleProgramDesc(true);
      });
    }

    const descCloseBtn = document.getElementById('theater-desc-close-btn');
    if (descCloseBtn) {
      descCloseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleProgramDesc(false);
      });
    }

    // Side TV Guide Close Button & Right-Edge Slide-Out Handle
    const sideGuideCloseBtn = document.getElementById('theater-side-guide-close-btn');
    if (sideGuideCloseBtn) {
      sideGuideCloseBtn.addEventListener('click', () => this.toggleSideGuide(false));
    }
    const sideGuideEdgeTab = document.getElementById('side-guide-edge-close-tab');
    if (sideGuideEdgeTab) {
      sideGuideEdgeTab.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleSideGuide(false);
      });
    }

    // Side TV Guide Refresh Button (Force real-time broadcast listings sync)
    const sideGuideRefreshBtn = document.getElementById('theater-side-guide-refresh-btn');
    if (sideGuideRefreshBtn) {
      sideGuideRefreshBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (window.UIControllerInstance && typeof window.UIControllerInstance.refreshTVGuide === 'function') {
          window.UIControllerInstance.refreshTVGuide();
        } else if (window.ivtvEPG && typeof window.ivtvEPG.refreshLiveEPG === 'function') {
          window.ivtvEPG.refreshLiveEPG();
        }
      });
    }

    // Side TV Guide Category Filter Pills
    const sideGuideCats = document.getElementById('side-guide-categories');
    if (sideGuideCats) {
      sideGuideCats.querySelectorAll('.side-guide-cat-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          sideGuideCats.querySelectorAll('.side-guide-cat-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          this.sideGuideCategory = btn.dataset.category || 'all';
          this.activeZapCategory = this.sideGuideCategory;
          this.renderSideGuideList();
        });
      });
    }

    // Side TV Guide Live Search Input (hardened against browser autofill)
    const sideGuideSearch = document.getElementById('side-guide-search-input');
    this.sideGuideSearchUnlocked = false;
    if (sideGuideSearch) {
      sideGuideSearch.value = '';
      sideGuideSearch.readOnly = true;
      this.sideGuideQuery = '';
      const unlockSideSearch = () => {
        this.sideGuideSearchUnlocked = true;
        sideGuideSearch.readOnly = false;
      };
      sideGuideSearch.addEventListener('pointerdown', unlockSideSearch);
      sideGuideSearch.addEventListener('click', unlockSideSearch);
      sideGuideSearch.addEventListener('blur', () => {
        if (!sideGuideSearch.value.trim()) {
          sideGuideSearch.value = '';
          this.sideGuideQuery = '';
          this.sideGuideSearchUnlocked = false;
          sideGuideSearch.readOnly = true;
        }
      });
      sideGuideSearch.addEventListener('input', (e) => {
        if (!this.sideGuideSearchUnlocked) {
          sideGuideSearch.value = '';
          this.sideGuideQuery = '';
          sideGuideSearch.readOnly = true;
          return;
        }
        this.sideGuideQuery = e.target.value.toLowerCase().trim();
        this.renderSideGuideList();
      });
    }

    // Initialize TV Guide slide out mouse scrolling & grab-to-scroll engine
    this.initSideGuideMouseNavigation();

    // Side Guide Clock Timer
    setInterval(() => {
      if (this.isOpen && this.isSideGuideOpen) {
        this.updateSideGuideClock();
      }
    }, 1000);

    // Auto-hide controls when user is not hovering on the bottom section during playback
    const resetControlsTimer = (delay = 3000) => {
      if (!this.isOpen || !this.modalContainer) return;
      this.modalContainer.classList.remove('controls-hidden');
      if (this.controlsHideTimer) clearTimeout(this.controlsHideTimer);

      this.controlsHideTimer = setTimeout(() => {
        if (!this.isOpen || !this.modalContainer) return;

        // Never auto-hide while mouse is hovering directly on the bottom section
        if (this.isHoveringBottomSection) return;

        const isFullscreen = !!(
          this.modalContainer.classList.contains('is-fullscreen') ||
          this.modal?.classList.contains('is-fullscreen')
        );

        const bottomEl = document.getElementById('theater-bottom-overlay');
        if (!isFullscreen && bottomEl && bottomEl.matches(':hover')) {
          this.isHoveringBottomSection = true;
          return;
        }

        const fsPillsBar = document.getElementById('theater-fullscreen-pills-bar');
        if (isFullscreen && fsPillsBar && fsPillsBar.matches(':hover')) {
          return;
        }

        const searchInput = document.getElementById('theater-surf-search');
        const isSearchFocused = searchInput && document.activeElement === searchInput;
        const popmenu = document.getElementById('theater-popmenu-wrapper');
        const isPopmenuOpen = popmenu && popmenu.classList.contains('open');
        const moreMenu = document.getElementById('theater-more-menu-wrapper');
        const isMoreMenuOpen = moreMenu && moreMenu.classList.contains('open');
        const isSideGuideOpen = this.isSideGuideOpen;
        const surfDrawer = document.getElementById('theater-surf-drawer');
        const isSurfOpen = surfDrawer && !surfDrawer.classList.contains('collapsed');

        if (isSearchFocused || isPopmenuOpen || isMoreMenuOpen || isSideGuideOpen || isSurfOpen || this.isEditingFavorites) {
          return;
        }

        // Never auto-hide controls during live TV iframe / mirror playback (e.g. Channel 5) unless in fullscreen;
        // HydraHD streaming mode intentionally auto-hides IVTV's bottom bar so HydraHD's own player controls aren't covered.
        const isIframeActive = !this.isPlayingHydraHD && (
                               this.modalContainer.classList.contains('has-iframe-active') ||
                               (this.youtubeIframe && this.youtubeIframe.style.display !== 'none') ||
                               this.engineMode === 'mirror' || 
                               this.engineMode === 'embed');

        if (isIframeActive && !isFullscreen) {
          this.modalContainer.classList.remove('controls-hidden');
          return;
        }

        this.modalContainer.classList.add('controls-hidden');
      }, delay);
    };
    this.resetControlsTimer = resetControlsTimer;

    this._surfOpenedByEdge = false;
    this._surfEdgeCloseTimer = null;
    this._surfEdgeCooldownUntil = 0;

    if (this.modalContainer) {
      this.modalContainer.addEventListener('pointermove', (e) => {
        const isFs = !!(
          this.modalContainer.classList.contains('is-fullscreen') ||
          this.modal?.classList.contains('is-fullscreen')
        );

        if (isFs && this.isOpen) {
          const surfDrawer = document.getElementById('theater-surf-drawer');
          const isSurfOpen = surfDrawer && !surfDrawer.classList.contains('collapsed');
          const distFromBottom = window.innerHeight - e.clientY;

          if (!isSurfOpen && distFromBottom <= 28 && Date.now() > (this._surfEdgeCooldownUntil || 0)) {
            if (this._surfEdgeCloseTimer) {
              clearTimeout(this._surfEdgeCloseTimer);
              this._surfEdgeCloseTimer = null;
            }
            this._surfOpenedByEdge = true;
            this.toggleSurfDrawer(true);
          } else if (isSurfOpen && this._surfOpenedByEdge && surfDrawer) {
            const drawerRect = surfDrawer.getBoundingClientRect();
            const searchInput = document.getElementById('theater-surf-search');
            const isSearchFocused = searchInput && document.activeElement === searchInput;

            if (e.clientY < drawerRect.top - 32 && !isSearchFocused && !this.isEditingFavorites) {
              if (!this._surfEdgeCloseTimer) {
                this._surfEdgeCloseTimer = setTimeout(() => {
                  this._surfEdgeCloseTimer = null;
                  if (this._surfOpenedByEdge) {
                    this._surfOpenedByEdge = false;
                    this.toggleSurfDrawer(false, { fromEdge: true });
                  }
                }, 400);
              }
            } else if (this._surfEdgeCloseTimer) {
              clearTimeout(this._surfEdgeCloseTimer);
              this._surfEdgeCloseTimer = null;
            }
          }
        }

        if (this.isHoveringBottomSection && !isFs) {
          this.modalContainer.classList.remove('controls-hidden');
          return;
        }
        resetControlsTimer(3000);
      });
      this.modalContainer.addEventListener('pointerdown', () => resetControlsTimer(3000));
      this.modalContainer.addEventListener('pointerleave', () => {
        if (!this.isHoveringBottomSection) {
          resetControlsTimer(1000);
        }
      });
    }

    const fsPillsBar = document.getElementById('theater-fullscreen-pills-bar');
    if (fsPillsBar) {
      fsPillsBar.addEventListener('pointerenter', () => {
        if (!this.isOpen || !this.modalContainer) return;
        this.modalContainer.classList.remove('controls-hidden');
        if (this.controlsHideTimer) clearTimeout(this.controlsHideTimer);
      });
      fsPillsBar.addEventListener('pointerleave', () => resetControlsTimer(3000));
    }

    const bottomOverlay = document.getElementById('theater-bottom-overlay') || document.getElementById('theater-controls-bar');
    if (bottomOverlay) {
      bottomOverlay.addEventListener('pointerenter', () => {
        if (!this.isOpen || !this.modalContainer) return;
        this.isHoveringBottomSection = true;
        this.modalContainer.classList.remove('controls-hidden');
        if (this.controlsHideTimer) clearTimeout(this.controlsHideTimer);
      });
      bottomOverlay.addEventListener('pointermove', () => {
        this.isHoveringBottomSection = true;
        if (this.modalContainer) this.modalContainer.classList.remove('controls-hidden');
        if (this.controlsHideTimer) clearTimeout(this.controlsHideTimer);
      });
      bottomOverlay.addEventListener('pointerleave', () => {
        this.isHoveringBottomSection = false;
        resetControlsTimer(2500);
      });
    }

    const header = this.modalContainer ? this.modalContainer.querySelector('.theater-header') : null;
    if (header) {
      header.addEventListener('pointerenter', () => {
        if (!this.isOpen || !this.modalContainer) return;
        this.modalContainer.classList.remove('controls-hidden');
        if (this.controlsHideTimer) clearTimeout(this.controlsHideTimer);
      });
      header.addEventListener('pointerleave', () => resetControlsTimer(3000));
    }

    const hideControlsBtn = document.getElementById('theater-hide-controls-btn');
    if (hideControlsBtn && this.modalContainer) {
      hideControlsBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.isHoveringBottomSection = false;
        if (this.controlsHideTimer) clearTimeout(this.controlsHideTimer);
        this.modalContainer.classList.add('controls-hidden');
      });
    }

    // Push a history sentinel so hardware BrowserBack remotes trigger popstate instead of leaving the app
    try {
      if (window.history && window.history.pushState) {
        window.history.pushState({ ivtvBackTrap: true }, '', window.location.href);
        window.addEventListener('popstate', () => {
          this.handleRemoteBack();
          try {
            window.history.pushState({ ivtvBackTrap: true }, '', window.location.href);
          } catch (err) {}
        });
      }
    } catch (e) {}

    // Air-mouse / USB remote Back button (often mapped to Mouse Button 3 / XButton1)
    window.addEventListener('mouseup', (e) => {
      if (e.button === 3) {
        e.preventDefault();
        e.stopPropagation();
        this.handleRemoteBack();
      }
    }, true);

    // Windows / Bluetooth remote Play button routed via OS Media Session
    try {
      if ('mediaSession' in navigator && typeof navigator.mediaSession.setActionHandler === 'function') {
        navigator.mediaSession.setActionHandler('play', () => {
          if (!this.isOpen) {
            this.handleRemotePlay();
          } else if (this.video && this.video.paused) {
            this.togglePlayPause();
          }
        });
      }
    } catch (e) {}

    // Keyboard & Remote controls
    window.addEventListener('keydown', (e) => {
      const isTyping = document.activeElement && (
        (document.activeElement.tagName === 'INPUT' && !document.activeElement.readOnly) ||
        document.activeElement.tagName === 'TEXTAREA' ||
        document.activeElement.isContentEditable
      );

      if (this.isOpen && !isTyping) {
        resetControlsTimer(3000);
      }

      // Universal Remote Back button (BrowserBack, GoBack, Escape, Alt+Left — physical 🏠↩ tap)
      const isRemoteBackKey =
        e.key === 'BrowserBack' ||
        e.key === 'GoBack' ||
        e.key === 'XF86Back' ||
        e.keyCode === 166 ||
        (e.altKey && e.key === 'ArrowLeft') ||
        e.key === 'Escape';

      if (isRemoteBackKey) {
        e.preventDefault();
        this.handleRemoteBack();
        return;
      }

      // Dedicated G10S DEL Button (Backspace when not typing) -> Last-Watched Channel Recall
      if (e.key === 'Backspace' && !isTyping) {
        e.preventDefault();
        this.recallPreviousChannel();
        return;
      }

      // Universal Remote Home button (BrowserHome, Home, GoHome, ACHome, H) — toggles Home <-> Live TV
      const isRemoteHomeKey =
        e.key === 'BrowserHome' ||
        e.key === 'GoHome' ||
        e.key === 'ACHome' ||
        e.keyCode === 172 ||
        ((e.key === 'Home' || e.keyCode === 36) && !isTyping) ||
        ((e.key === 'h' || e.key === 'H') && !isTyping && !e.ctrlKey && !e.metaKey);

      if (isRemoteHomeKey) {
        e.preventDefault();
        this.handleRemoteHome();
        return;
      }

      if (e.key === 'b' || e.key === 'B') {
        if (this.isOpen && !isTyping) {
          e.preventDefault();
          this.cycleAudioBoost();
          return;
        }
      }
      if ((e.key === 'g' || e.key === 'G' || e.key === 'Guide') && this.isOpen && document.activeElement.tagName !== 'INPUT') {
        e.preventDefault();
        this.toggleSideGuide();
      }
      if ((e.key === 'r' || e.key === 'R') && this.isOpen && this.isSideGuideOpen && document.activeElement.tagName !== 'INPUT' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (window.UIControllerInstance && typeof window.UIControllerInstance.refreshTVGuide === 'function') {
          window.UIControllerInstance.refreshTVGuide();
        }
      }
      if ((e.key === 'i' || e.key === 'I' || e.key === 'Info' || e.key === 'F1') && this.isOpen && document.activeElement.tagName !== 'INPUT') {
        e.preventDefault();
        this.toggleProgramDesc();
      }
      // Universal Remote Play button (MediaPlay, MediaPlayPause, Play, VK_MEDIA_PLAY_PAUSE 179, VK_PLAY 250, CEA Play 415)
      const isRemotePlayKey =
        e.key === 'MediaPlay' ||
        e.key === 'MediaPlayPause' ||
        e.key === 'Play' ||
        e.code === 'MediaPlay' ||
        e.code === 'MediaPlayPause' ||
        e.keyCode === 179 ||
        e.keyCode === 250 ||
        e.keyCode === 415;

      if (isRemotePlayKey) {
        e.preventDefault();
        if (!this.isOpen) {
          this.handleRemotePlay();
        } else {
          this.togglePlayPause();
        }
        return;
      }
      if (e.key === 'MediaPause' && this.isOpen) {
        e.preventDefault();
        this.togglePlayPause();
        return;
      }
      if ((e.key === ' ' || e.key === 'k' || e.key === 'K') && this.isOpen) {
        if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'BUTTON' || document.activeElement.classList.contains('surf-channel-item'))) {
          // Do not hijack spacebar if user is interacting with an input, button, or focused surf card
          return;
        }
        e.preventDefault();
        this.togglePlayPause();
      }
      if ((e.key === 'f' || e.key === 'F') && this.isOpen && document.activeElement.tagName !== 'INPUT') {
        this.toggleFullscreen();
      }
      if ((e.key === 't' || e.key === 'T') && this.isOpen && !isTyping && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        this.cycleTheaterTheme();
      }
      if ((e.key === 'm' || e.key === 'M') && this.isOpen && document.activeElement.tagName !== 'INPUT') {
        this.toggleMute();
      }
      if ((e.key === 'w' || e.key === 'W') && this.isOpen && document.activeElement.tagName !== 'INPUT') {
        this.toggleFullscreen();
      }
      if ((e.key === 'c' || e.key === 'C') && this.isOpen && !isTyping) {
        e.preventDefault();
        this.toggleSurfDrawer();
      }
      // G10S Physical Menu Button (☰ / ContextMenu) -> Toggle Theater Menu Popover
      if ((e.key === 'ContextMenu' || e.keyCode === 93) && this.isOpen && !isTyping) {
        e.preventDefault();
        const moreWrapper = document.getElementById('theater-more-menu-wrapper');
        const moreBtn = document.getElementById('theater-more-menu-btn');
        if (moreWrapper) {
          const nextOpen = !moreWrapper.classList.contains('open');
          moreWrapper.classList.toggle('open', nextOpen);
          if (moreBtn) moreBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
          if (nextOpen) {
            resetControlsTimer(6000);
            setTimeout(() => {
              const firstItem = moreWrapper.querySelector('.more-menu-item');
              window.ivtvRemoteNav?.focusAndReveal?.(firstItem);
            }, 40);
          } else if (moreBtn) {
            window.ivtvRemoteNav?.focusAndReveal?.(moreBtn);
          }
        }
        return;
      }
      if ((e.key === 'e' || e.key === 'E') && this.isOpen && !isTyping) {
        this.toggleEngine();
      }
      if ((e.key === 'a' || e.key === 'A') && this.isOpen && !isTyping) {
        this.toggleAspectRatio();
      }
      if ((e.key === 'p' || e.key === 'P') && this.isOpen && !isTyping) {
        this.togglePiP();
      }

      // Smart TV Hub 5-Way D-Pad Ring in Watch Live (when drawers/menus are closed)
      const surfDrawerEl = document.getElementById('theater-surf-drawer');
      const isSurfDrawerOpen = surfDrawerEl && !surfDrawerEl.classList.contains('collapsed');
      const moreMenuEl = document.getElementById('theater-more-menu-wrapper');
      const isMoreMenuOpen = moreMenuEl && moreMenuEl.classList.contains('open');
      const drawersClosed = this.isOpen && !isSurfDrawerOpen && !this.isSideGuideOpen && !isMoreMenuOpen && !isTyping;

      if (drawersClosed && (e.key === 'Enter' || e.key === 'NumpadEnter')) {
        const active = document.activeElement;
        if (!active || active === document.body || active === this.video || active === this.modalContainer) {
          e.preventDefault();
          const wasHidden = this.modalContainer?.classList.contains('controls-hidden');
          resetControlsTimer(4500);
          if (wasHidden) {
            const surfBtn = document.getElementById('theater-surf-toggle-btn');
            window.ivtvRemoteNav?.focusAndReveal?.(surfBtn);
          } else {
            this.toggleSurfDrawer(true);
            setTimeout(() => {
              const activeCard = document.querySelector('#theater-surf-list .surf-channel-item.active') ||
                                 document.querySelector('#theater-surf-list .surf-channel-item');
              window.ivtvRemoteNav?.focusAndReveal?.(activeCard, 'center');
            }, 60);
          }
          return;
        }
      }

      // Local Media cinema shortcuts: J/L, 0/Home, and Left/Right skip -10s/+10s when drawers/menus are closed
      if (this.isPlayingLocalMedia && !isTyping && window.ivtvLocalPlayer?.handleKeyDown?.(e, drawersClosed)) {
        return;
      }

      if (drawersClosed && e.key === 'ArrowUp') {
        e.preventDefault();
        this.toggleSurfDrawer(true);
        setTimeout(() => {
          const activeCard = document.querySelector('#theater-surf-list .surf-channel-item.active') ||
                             document.querySelector('#theater-surf-list .surf-channel-item');
          window.ivtvRemoteNav?.focusAndReveal?.(activeCard, 'center');
        }, 60);
        return;
      }

      if (drawersClosed && e.key === 'ArrowRight') {
        e.preventDefault();
        this.toggleSideGuide(true);
        setTimeout(() => {
          const activeRow = document.querySelector('#theater-side-guide .side-guide-card.is-active') ||
                            document.querySelector('#theater-side-guide .side-guide-card');
          window.ivtvRemoteNav?.focusAndReveal?.(activeRow);
        }, 90);
        return;
      }

      if (drawersClosed && e.key === 'ArrowDown') {
        e.preventDefault();
        resetControlsTimer(5000);
        this.toggleProgramDesc(true);
        const playBtn = document.getElementById('theater-play-pause-btn');
        window.ivtvRemoteNav?.focusAndReveal?.(playBtn);
        return;
      }

      if (drawersClosed && e.key === 'ArrowLeft') {
        e.preventDefault();
        this.zapChannel(-1);
        return;
      }

      // Dedicated G10S PAGE ^ (Channel Up) & PAGE v (Channel Down)
      if ((e.key === 'PageUp' || e.key === ']' || e.key === 'ChannelUp' || e.key === 'MediaTrackNext') && this.isOpen && !isTyping) {
        e.preventDefault();
        this.zapChannel(1);
      }
      if ((e.key === 'PageDown' || e.key === '[' || e.key === 'ChannelDown' || e.key === 'MediaTrackPrevious') && this.isOpen && !isTyping) {
        e.preventDefault();
        this.zapChannel(-1);
      }
    });

    // Listen to favorite change events
    window.addEventListener('ivtv:favorites-changed', () => {
      if (this.currentChannel) {
        this.updatePlayerFavState();
      }
      if (this.isOpen && !this.justDraggedSurfFav) {
        this.renderInPlayerSurfList(this.currentChannel?.category, this.currentChannel?.id);
        if (this.isSideGuideOpen) {
          this.renderSideGuideList();
        }
      }
    });

    // Auto-resume stream on network restore
    window.addEventListener('online', () => {
      if (this.isOpen && this.currentChannel) {
        console.log('[IVTV Player] Network restored, resetting error state and reloading stream...');
        this.resetErrorOverlayUI();
        if (this.errorOverlay) this.errorOverlay.classList.add('hidden');
        this.reloadStream();
      }
    });

    // Auto-pause and show offline guidance if connection drops
    window.addEventListener('offline', () => {
      if (this.isOpen) {
        this.showOfflineOverlay();
      }
    });
  }

  toggleCinemaWide() {
    this.toggleFullscreen();
  }

  toggleSurfDrawer(forceState, options = {}) {
    const drawer = document.getElementById('theater-surf-drawer');
    const toggleBtn = document.getElementById('theater-surf-toggle-btn');
    const closeBtn = document.getElementById('theater-surf-close-btn');
    if (!drawer) return;

    if (forceState !== undefined) {
      if (forceState) {
        drawer.classList.remove('collapsed');
      } else {
        drawer.classList.add('collapsed');
      }
    } else {
      drawer.classList.toggle('collapsed');
    }

    const isVisible = !drawer.classList.contains('collapsed');
    if (!isVisible) {
      if (this._surfEdgeCloseTimer) {
        clearTimeout(this._surfEdgeCloseTimer);
        this._surfEdgeCloseTimer = null;
      }
      this._surfOpenedByEdge = false;
      if (!options.fromEdge) {
        this._surfEdgeCooldownUntil = Date.now() + 1200;
      }
      if (typeof this.resetControlsTimer === 'function') {
        this.resetControlsTimer(3000);
      }
    }
    if (toggleBtn) toggleBtn.classList.toggle('active', isVisible);
    const fsQuickSurfPill = document.getElementById('theater-fullscreen-quicksurf-pill');
    if (fsQuickSurfPill) fsQuickSurfPill.classList.toggle('active', isVisible);
    if (this.modalContainer) this.modalContainer.classList.toggle('has-surf-open', isVisible);

    // If opening Quick Surf, close Side Guide to prevent overlap
    if (isVisible && this.isSideGuideOpen) {
      this.toggleSideGuide(false);
    }

    // Keep scroll at the front of the line (where favorited channels live) when opening drawer
    if (isVisible) {
      requestAnimationFrame(() => {
        const surfList = document.getElementById('theater-surf-list');
        if (surfList) {
          surfList.style.scrollBehavior = 'auto';
          surfList.scrollLeft = 0;
        }
      });
    }
  }

  handleRemoteBack() {
    const remoteGuide = document.getElementById('remote-guide-modal');
    if (remoteGuide && remoteGuide.classList.contains('active')) {
      window.ivtvRemoteNav?.closeRemoteGuide?.();
      return;
    }
    const voiceHud = document.getElementById('theater-voice-hud');
    if (voiceHud && !voiceHud.classList.contains('hidden')) {
      window.ivtvGeminiVoice?.stopRecognition?.();
      window.ivtvGeminiVoice?.hideHudImmediate?.();
      return;
    }
    if (window.ivtvRadio && window.ivtvRadio.isOpen) {
      window.ivtvRadio.closeStudio(false);
      return;
    }
    // 1. Close any open top-level modals first
    const accountOverlay = document.getElementById('account-modal-overlay');
    if (accountOverlay && accountOverlay.classList.contains('active')) {
      document.getElementById('account-modal-close-btn')?.click();
      return;
    }
    const epgDetails = document.getElementById('epg-details-modal');
    if (epgDetails && epgDetails.classList.contains('active')) {
      document.getElementById('epg-modal-close-btn')?.click();
      return;
    }
    const tvGuideModal = document.getElementById('tv-guide-modal');
    if (tvGuideModal && tvGuideModal.classList.contains('active')) {
      document.getElementById('tv-guide-modal-close-btn')?.click();
      return;
    }

    // 2. If in Theater Mode, unwind open overlays -> exit Fullscreen -> return to Home Page
    if (this.isOpen) {
      const moreMenuWrapper = document.getElementById('theater-more-menu-wrapper');
      if (moreMenuWrapper && moreMenuWrapper.classList.contains('open')) {
        moreMenuWrapper.classList.remove('open');
        document.getElementById('theater-more-menu-btn')?.setAttribute('aria-expanded', 'false');
        return;
      }
      const surfDrawer = document.getElementById('theater-surf-drawer');
      if (surfDrawer && !surfDrawer.classList.contains('collapsed')) {
        this.toggleSurfDrawer(false);
        return;
      }
      if (this.isProgramDescOpen) {
        this.toggleProgramDesc(false);
        return;
      }
      if (this.isSideGuideOpen) {
        this.toggleSideGuide(false);
        return;
      }
      const popmenuWrapper = document.getElementById('theater-popmenu-wrapper');
      if (popmenuWrapper && popmenuWrapper.classList.contains('open')) {
        popmenuWrapper.classList.remove('open');
        const popmenuTrigger = document.getElementById('theater-popmenu-trigger');
        if (popmenuTrigger) popmenuTrigger.setAttribute('aria-expanded', 'false');
        return;
      }

      const isFs = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        this.modalContainer?.classList.contains('is-fullscreen') ||
        this.modal?.classList.contains('is-fullscreen')
      );
      if (isFs) {
        this.toggleFullscreen();
        return;
      }

      this.goToHomePage();
      return;
    }

    // 3. On Home Page: close expanded navbar if open, otherwise scroll smoothly to top (never close app)
    const navbarGlass = document.getElementById('navbar-glass');
    if (navbarGlass && !navbarGlass.classList.contains('minimized')) {
      document.getElementById('nav-minimize-btn')?.click();
      return;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  handleRemoteHome() {
    if (window.ivtvRadio && window.ivtvRadio.isOpen) {
      window.ivtvRadio.closeStudio(false);
      return;
    }
    // Close any open modals cleanly
    const accountOverlay = document.getElementById('account-modal-overlay');
    if (accountOverlay && accountOverlay.classList.contains('active')) {
      document.getElementById('account-modal-close-btn')?.click();
    }
    const tvGuideModal = document.getElementById('tv-guide-modal');
    if (tvGuideModal && tvGuideModal.classList.contains('active')) {
      document.getElementById('tv-guide-modal-close-btn')?.click();
    }

    // Toggle between Theater Mode and Home Page
    if (this.isOpen) {
      const isFs = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        this.modalContainer?.classList.contains('is-fullscreen') ||
        this.modal?.classList.contains('is-fullscreen')
      );
      if (isFs) {
        this.toggleFullscreen();
      }
      this.goToHomePage();
    } else {
      // Jump back into Live Theater Mode on the last watched channel
      const recent = window.ivtvStorage ? window.ivtvStorage.getRecent() : [];
      const fallbackId = (recent && recent[0]) || this.currentChannel?.id || 'sky-atlantic-uk';
      this.openPlayer(fallbackId);
    }
  }

  handleRemotePlay() {
    // Close any open modals cleanly before switching to Watch Live
    const accountOverlay = document.getElementById('account-modal-overlay');
    if (accountOverlay && accountOverlay.classList.contains('active')) {
      document.getElementById('account-modal-close-btn')?.click();
    }
    const tvGuideModal = document.getElementById('tv-guide-modal');
    if (tvGuideModal && tvGuideModal.classList.contains('active')) {
      document.getElementById('tv-guide-modal-close-btn')?.click();
    }

    // If a channel card is currently focused, tune to it; otherwise resume last watched channel
    const focusedCard = document.activeElement?.closest?.('[data-channel-id]');
    const focusedId = focusedCard?.getAttribute?.('data-channel-id');
    const recent = window.ivtvStorage ? window.ivtvStorage.getRecent() : [];
    const targetId = focusedId || (recent && recent[0]) || this.currentChannel?.id || 'sky-atlantic-uk';
    this.openPlayer(targetId);
  }

  goToHomePage() {
    this.closePlayer();
    try {
      if (window.location.search.includes('theater=1') && window.history && window.history.replaceState) {
        const url = new URL(window.location.href);
        url.searchParams.delete('theater');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (window.showToast) {
      window.showToast('IVTV Home Page', 'info');
    }
  }

  toggleEditFavorites(forceState) {
    const nextState = forceState !== undefined ? Boolean(forceState) : !this.isEditingFavorites;
    this.isEditingFavorites = nextState;

    const surfDrawer = document.getElementById('theater-surf-drawer');
    const surfList = document.getElementById('theater-surf-list');
    const sideGuideList = document.getElementById('theater-side-guide-list');
    const surfEditBtn = document.getElementById('theater-surf-edit-favs-btn');
    const surfEditLabel = document.getElementById('theater-surf-edit-favs-label');
    const bottomEditBtn = document.getElementById('theater-bottom-edit-favs-btn');
    const bottomEditLabel = document.getElementById('theater-bottom-edit-favs-label');
    const sideGuideEditBtn = document.getElementById('side-guide-edit-favs-btn');
    const sideGuideEditLabel = document.getElementById('side-guide-edit-favs-label');
    const editHint = document.getElementById('theater-surf-edit-hint');

    if (surfDrawer) surfDrawer.classList.toggle('is-editing-favorites', nextState);
    if (surfList) surfList.classList.toggle('is-editing-favorites', nextState);
    if (sideGuideList) sideGuideList.classList.toggle('is-editing-favorites', nextState);

    [surfEditBtn, bottomEditBtn, sideGuideEditBtn].forEach(btn => {
      if (btn) {
        btn.classList.toggle('active', nextState);
        btn.setAttribute('aria-pressed', nextState ? 'true' : 'false');
      }
    });

    if (bottomEditBtn) {
      bottomEditBtn.title = nextState ? 'Done Editing Favorites' : 'Edit & Drag Favorited Channels to Reorder';
      bottomEditBtn.setAttribute('aria-label', nextState ? 'Done Editing Favorites' : 'Edit Favorites');
    }
    if (surfEditBtn) {
      surfEditBtn.title = nextState ? 'Done Editing Favorites' : 'Edit & drag favorited channels to position them in the order you want';
      surfEditBtn.setAttribute('aria-label', nextState ? 'Done Editing Favorites' : 'Edit Favorites');
    }
    if (surfEditLabel) surfEditLabel.textContent = nextState ? 'Done' : 'Edit';
    if (bottomEditLabel) bottomEditLabel.textContent = nextState ? 'Done Editing' : 'Edit Favorites';
    if (sideGuideEditLabel) sideGuideEditLabel.textContent = nextState ? 'Done' : 'Edit';
    if (editHint) editHint.style.display = nextState ? 'inline-flex' : 'none';

    // Ensure favorited channels are visible at the front of the line when entering Edit Mode
    if (nextState) {
      if (this.surfCategory !== 'all' && this.surfCategory !== 'Favorites') {
        this.surfCategory = 'all';
        const surfCats = document.getElementById('theater-surf-cats');
        if (surfCats) {
          surfCats.querySelectorAll('.surf-cat-pill').forEach(p => {
            p.classList.toggle('active', p.dataset.category === 'all');
          });
        }
      }
      if (this.sideGuideCategory !== 'all' && this.sideGuideCategory !== 'Favorites') {
        this.sideGuideCategory = 'all';
        const sideCats = document.getElementById('side-guide-categories');
        if (sideCats) {
          sideCats.querySelectorAll('.side-guide-cat-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.category === 'all');
          });
        }
      }
    }

    this.renderInPlayerSurfList(this.currentChannel?.category, this.currentChannel?.id);
    if (this.isSideGuideOpen) {
      this.renderSideGuideList();
    }

    if (window.showToast) {
      if (nextState) {
        window.showToast('Edit Mode: Drag ★ favorited channels to position them in your order', 'info');
      } else {
        window.showToast('Favorite channels order saved ★', 'success');
      }
    }
  }

  isSkyChannel(channel) {
    return Boolean(channel && (
      (channel.id || '').toLowerCase().startsWith('sky') ||
      (channel.name || '').toLowerCase().includes('sky')
    ));
  }


  toggleSideGuide(forceState) {
    const drawer = document.getElementById('theater-side-guide');
    const toggleBtn = document.getElementById('theater-guide-toggle-btn');
    if (!drawer) return;

    const nextState = forceState !== undefined ? forceState : !drawer.classList.contains('open');
    this.isSideGuideOpen = nextState;

    drawer.classList.toggle('open', nextState);
    if (this.modalContainer) this.modalContainer.classList.toggle('has-side-guide-open', nextState);
    if (toggleBtn) toggleBtn.classList.toggle('active', nextState);

    if (nextState) {
      this.initSideGuideMouseNavigation();
      this.renderSideGuideList();
      this.updateSideGuideClock();
      // Ensure controls stay visible while side guide is open
      if (this.modalContainer) {
        this.modalContainer.classList.remove('controls-hidden');
      }
      // If bottom surf drawer is open, collapse it
      this.toggleSurfDrawer(false);
      // Auto-scroll active card into view
      setTimeout(() => {
        const activeCard = drawer.querySelector('.side-guide-card.is-active');
        if (activeCard) {
          activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 120);
    }
  }

  toggleProgramDesc(forceState) {
    if (!this.isOpen) return;
    const descHud = document.getElementById('theater-program-desc-hud');
    const descBtn = document.getElementById('theater-desc-btn');
    if (!descHud) return;

    const nextState = (forceState !== undefined) ? forceState : !this.isProgramDescOpen;
    this.isProgramDescOpen = nextState;

    if (descBtn) {
      descBtn.classList.toggle('active', nextState);
      descBtn.setAttribute('aria-expanded', nextState ? 'true' : 'false');
    }

    if (nextState) {
      const osd = document.getElementById('theater-channel-osd');
      if (osd) osd.classList.add('hidden');
      this.updateProgramDescUI(this.currentChannel?.id);
      descHud.classList.remove('hidden');
    } else {
      descHud.classList.add('hidden');
    }
  }

  updateBottomPlayingChannelUI(channel) {
    if (!channel) return;
    const logoSrc = channel.logo || (channel.slug ? `assets/logos/${channel.slug}.png` : '') || channel.logoUrl || '';
    const fallbackDomain = window.IVTV_US_TV_LOGO_FALLBACK_DOMAINS?.[channel.id || channel.slug];
    const fallbackUrl = fallbackDomain
      ? `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=http://${fallbackDomain}&size=128`
      : '';

    const bottomLogoWrap = document.getElementById('theater-bottom-channel-logo');
    const bottomChNum = document.getElementById('theater-bottom-channel-num');
    const bottomChName = document.getElementById('theater-bottom-channel-name');
    const hudLogo = document.getElementById('broadcast-hud-logo');
    const hudTime = document.getElementById('broadcast-hud-time');
    const hudTitle = document.getElementById('broadcast-hud-title');
    const hudSub = document.getElementById('broadcast-hud-sub');

    if (bottomLogoWrap) {
      bottomLogoWrap.innerHTML = '';
      bottomLogoWrap.style.display = 'none';
    }
    if (bottomChNum) {
      bottomChNum.textContent = channel.chNumber ? `CH ${channel.chNumber}` : (channel.category || 'LIVE HD');
    }
    if (bottomChName) {
      bottomChName.textContent = channel.name;
    }

    if (hudLogo) {
      const safeAlt = String(channel.name || 'TV').replace(/"/g, '&quot;');
      const safeText = String(channel.name || 'TV').replace(/</g, '&lt;');
      hudLogo.innerHTML = logoSrc
        ? `<img src="${logoSrc}" alt="${safeAlt}" data-fallback-src="${fallbackUrl}" onerror="if(this.dataset.fallbackSrc && !this.dataset.fallback){this.dataset.fallback='1';this.src=this.dataset.fallbackSrc;}else{var p=this.parentElement;this.remove();if(p)p.innerHTML='<span class=\\'broadcast-hud-logo-fallback\\'>${safeText}</span>';}">`
        : `<span class="broadcast-hud-logo-fallback">${safeText}</span>`;
    }
    if (hudTime) hudTime.textContent = channel.chNumber ? `CH ${channel.chNumber} • LIVE` : 'LIVE HD';
    if (hudTitle) hudTitle.textContent = channel.name || 'Live Broadcast';
    if (hudSub) hudSub.textContent = channel.genre || channel.category || 'IVTV Live HD Stream';

    const surfPlayingLogo = document.getElementById('theater-surf-playing-logo');
    const surfPlayingName = document.getElementById('theater-surf-playing-name');
    if (surfPlayingLogo) {
      surfPlayingLogo.innerHTML = logoSrc
        ? `<img src="${logoSrc}" class="surf-playing-logo-img" alt="${channel.name}" data-fallback-src="${fallbackUrl}" onerror="if(this.dataset.fallbackSrc && !this.dataset.fallback){this.dataset.fallback='1';this.src=this.dataset.fallbackSrc;}else{this.style.display='none';}">`
        : '';
    }
    if (surfPlayingName) {
      surfPlayingName.textContent = channel.chNumber ? `CH ${channel.chNumber} • ${channel.name}` : channel.name;
    }
  }

  handleRemoteHorizontalKey(step) {
    const surfDrawer = document.getElementById('theater-surf-drawer');
    const isSurfOpen = surfDrawer && !surfDrawer.classList.contains('collapsed');

    if (isSurfOpen) {
      const activeEl = document.activeElement;
      if (activeEl && activeEl.classList.contains('surf-cat-pill')) {
        const pills = [...surfDrawer.querySelectorAll('.surf-cat-pill')];
        const idx = pills.indexOf(activeEl);
        const nextIdx = Math.max(0, Math.min(pills.length - 1, idx + step));
        if (pills[nextIdx]) {
          pills[nextIdx].focus();
          pills[nextIdx].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
        return true;
      }

      const cards = [...surfDrawer.querySelectorAll('.surf-channel-item')];
      if (cards.length === 0) return false;
      let idx = cards.indexOf(activeEl);
      if (idx === -1) {
        idx = cards.findIndex(c => c.classList.contains('active'));
        if (idx === -1) idx = 0;
      } else {
        idx = Math.max(0, Math.min(cards.length - 1, idx + step));
      }
      const targetCard = cards[idx];
      if (targetCard) {
        targetCard.focus();
        targetCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
      return true;
    }

    // When Quick Surf and Side Guide are closed, ArrowLeft/ArrowRight navigates bottom control bar buttons
    if (!this.isSideGuideOpen) {
      const bottomBar = document.getElementById('theater-bottom-overlay');
      if (!bottomBar) return false;
      const focusables = [...bottomBar.querySelectorAll('button:not([disabled]), a[href]')].filter(el => el.offsetParent !== null);
      if (focusables.length === 0) return false;
      const activeEl = document.activeElement;
      let idx = focusables.indexOf(activeEl);
      if (idx === -1) {
        idx = step > 0 ? 0 : focusables.length - 1;
      } else {
        idx = (idx + step + focusables.length) % focusables.length;
      }
      focusables[idx].focus();
      return true;
    }

    return false;
  }

  buildLargeChannelLogoHtml(channel) {
    if (!channel) return '';
    const logoSrc = channel.logo || (channel.slug ? `assets/logos/${channel.slug}.png` : '') || channel.logoUrl || '';
    const fallbackDomain = window.IVTV_US_TV_LOGO_FALLBACK_DOMAINS?.[channel.id || channel.slug];
    const fallbackUrl = fallbackDomain
      ? `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=http://${fallbackDomain}&size=128`
      : '';
    if (!logoSrc) {
      return `<span class="theater-osd-large-logo-fallback">${channel.name}</span>`;
    }
    return `<img src="${logoSrc}" class="theater-osd-large-logo" alt="${channel.name}" data-fallback-src="${fallbackUrl}" onerror="if(this.dataset.fallbackSrc && !this.dataset.fallback){this.dataset.fallback='1';this.src=this.dataset.fallbackSrc;}else{this.outerHTML='<span class=\\'theater-osd-large-logo-fallback\\'>${(channel.name || '').replace(/'/g, '')}</span>';}">`;
  }

  buildRichChannelDescription(channel, prog) {
    if (!channel) return 'Streaming live in crystal-clear high definition.';
    const chSynopsis = (channel.synopsis || channel.description || '').trim();
    const genreLabel = (channel.genre || channel.subCategory || channel.category || 'Live HD').trim();
    let progDesc = (prog && prog.desc) ? prog.desc.trim() : '';
    const progSub = (prog && (prog.subtitle || prog.tag)) ? (prog.subtitle || prog.tag).trim() : '';

    const isGeneric = !progDesc ||
                      progDesc === progSub ||
                      progDesc.toLowerCase() === 'live television broadcast.' ||
                      progDesc.toLowerCase() === 'live broadcast stream in high definition.';

    if (!isGeneric && chSynopsis && !progDesc.includes(channel.name)) {
      return `${progDesc} • ${chSynopsis}`;
    }
    if (!isGeneric) {
      return progDesc;
    }
    if (chSynopsis) {
      return progSub
        ? `${progSub} — ${chSynopsis}`
        : `${chSynopsis} (${genreLabel} • 1080p HD Broadcast).`;
    }
    return `Now broadcasting live on ${channel.name} (${genreLabel} • Crystal-Clear HD Stream).`;
  }

  updateProgramDescUI(channelId) {
    const descHud = document.getElementById('theater-program-desc-hud');
    if (!descHud) return;

    const ch = this.currentChannel;
    if (!ch) return;

    const logoWrap = document.getElementById('theater-desc-logo-wrap');
    const chNameElem = document.getElementById('theater-desc-channel-name');
    const timeElem = document.getElementById('theater-desc-time');
    const minsLeftElem = document.getElementById('theater-desc-mins-left');
    const titleElem = document.getElementById('theater-desc-title');
    const subtitleElem = document.getElementById('theater-desc-subtitle');
    const textElem = document.getElementById('theater-desc-text');
    const progressWrap = document.getElementById('theater-desc-progress-wrap');
    const progressFill = document.getElementById('theater-desc-progress-fill');
    const nextRowElem = document.getElementById('theater-desc-next-row');
    const nextTitleElem = document.getElementById('theater-desc-next-title');

    if (logoWrap) {
      logoWrap.innerHTML = this.buildLargeChannelLogoHtml(ch);
    }

    if (chNameElem) {
      const catBadge = ch.genre || ch.category || 'HD';
      chNameElem.textContent = ch.chNumber ? `CH ${ch.chNumber} • ${ch.name} • ${catBadge}` : `${ch.name} • ${catBadge}`;
    }

    let title = `${ch.name} Live`;
    let subtitle = ch.genre || ch.category || '';
    let timeFormatted = 'Live 24/7';
    let minsLeft = 'LIVE HD';
    let progressPercent = null;
    let nextShow = null;
    let prog = null;

    if (window.ivtvEPG) {
      prog = window.ivtvEPG.getCurrentProgram(channelId || ch.id);
      if (prog) {
        title = prog.title || title;
        subtitle = prog.subtitle || prog.tag || subtitle;
        if (prog.startTimeFormatted && prog.endTimeFormatted) {
          timeFormatted = `${prog.startTimeFormatted} – ${prog.endTimeFormatted}`;
        }
        if (prog.minutesLeft) {
          minsLeft = `${prog.minutesLeft}m left`;
        }
        if (typeof prog.progressPercent === 'number') {
          progressPercent = Math.min(100, Math.max(0, prog.progressPercent));
        }
        nextShow = prog.next;
      }
    }

    const desc = this.buildRichChannelDescription(ch, prog);

    if (titleElem) titleElem.textContent = title;

    if (subtitleElem) {
      if (subtitle) {
        subtitleElem.textContent = subtitle;
        subtitleElem.style.display = 'block';
      } else {
        subtitleElem.style.display = 'none';
      }
    }

    if (progressWrap && progressFill) {
      if (progressPercent !== null && progressPercent >= 0) {
        progressFill.style.width = `${progressPercent}%`;
        progressWrap.style.display = 'block';
      } else {
        progressWrap.style.display = 'none';
      }
    }

    if (textElem) textElem.textContent = desc;
    if (timeElem) timeElem.textContent = timeFormatted;
    if (minsLeftElem) minsLeftElem.textContent = minsLeft;

    if (nextRowElem && nextTitleElem) {
      if (nextShow && nextShow.title) {
        nextTitleElem.textContent = `${nextShow.title} ${nextShow.startTimeFormatted ? `(${nextShow.startTimeFormatted})` : ''}`;
        nextRowElem.style.display = 'flex';
      } else {
        nextRowElem.style.display = 'none';
      }
    }
  }

  // ==========================================================================
  // TV GUIDE SLIDE-OUT MOUSE SCROLL & DRAG ENGINE
  // ==========================================================================
  initSideGuideMouseNavigation() {
    const drawer = document.getElementById('theater-side-guide');
    const listWrap = document.getElementById('side-guide-list-wrap');
    const catsEl = document.getElementById('side-guide-categories');

    // 1. Isolate wheel events within entire drawer so they never leak to background or trigger volume changes
    if (drawer && !drawer._hasMouseScrollInit) {
      drawer._hasMouseScrollInit = true;
      drawer.addEventListener('wheel', (e) => {
        e.stopPropagation();
      }, { passive: false });
    }

    // 2. Mouse Wheel on Category Filter Pills (Translate vertical wheel to horizontal scroll)
    if (catsEl && !catsEl._hasWheelInit) {
      catsEl._hasWheelInit = true;
      catsEl.addEventListener('wheel', (e) => {
        e.stopPropagation();
        const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (!delta) return;

        const canScrollLeft = catsEl.scrollLeft > 0;
        const canScrollRight = catsEl.scrollLeft < (catsEl.scrollWidth - catsEl.clientWidth - 1);

        if ((delta < 0 && canScrollLeft) || (delta > 0 && canScrollRight)) {
          e.preventDefault();
          catsEl.scrollLeft += delta * 1.15;
        }
      }, { passive: false });
    }

    // 3. Mouse Wheel and Kinetic Click-and-Drag (Grab-to-Scroll) on Listings
    if (listWrap && !listWrap._hasMouseScrollInit) {
      listWrap._hasMouseScrollInit = true;

      // Mouse Wheel -> Smooth vertical scroll through channel listings
      listWrap.addEventListener('wheel', (e) => {
        e.stopPropagation();
        const delta = e.deltaY;
        if (!delta) return;

        const canScrollUp = listWrap.scrollTop > 0;
        const canScrollDown = listWrap.scrollTop < (listWrap.scrollHeight - listWrap.clientHeight - 1);

        if ((delta < 0 && canScrollUp) || (delta > 0 && canScrollDown)) {
          e.preventDefault();
          listWrap.scrollTop += delta * 1.1;
        }
      }, { passive: false });

      // Kinetic Click-and-Drag (Grab-to-Scroll)
      let isDown = false;
      let startY = 0;
      let startScrollTop = 0;
      let hasDragged = false;
      let velocity = 0;
      let lastY = 0;
      let lastTime = 0;

      listWrap.addEventListener('mousedown', (e) => {
        if (this.isEditingFavorites || e.target.closest('button') || e.target.closest('input') || e.target.closest('[draggable="true"]') || e.button !== 0) return;
        isDown = true;
        hasDragged = false;
        startY = e.pageY;
        startScrollTop = listWrap.scrollTop;
        lastY = e.pageY;
        lastTime = Date.now();
        velocity = 0;
      });

      const onMouseMove = (e) => {
        if (!isDown) return;
        const y = e.pageY;
        const walk = y - startY;
        if (Math.abs(walk) > 5) {
          hasDragged = true;
          this.justDraggedSideGuide = true;
          listWrap.classList.add('is-dragging');
        }
        if (hasDragged) {
          e.preventDefault();
          listWrap.scrollTop = startScrollTop - walk;
          const now = Date.now();
          const dt = now - lastTime;
          if (dt > 0) {
            velocity = (y - lastY) / dt;
          }
          lastY = y;
          lastTime = now;
        }
      };

      const onMouseUp = () => {
        if (!isDown) return;
        isDown = false;
        listWrap.classList.remove('is-dragging');

        if (hasDragged && Math.abs(velocity) > 0.2) {
          const momentum = -velocity * 180;
          listWrap.scrollBy({
            top: momentum,
            behavior: 'smooth'
          });
        }

        if (hasDragged) {
          setTimeout(() => {
            this.justDraggedSideGuide = false;
          }, 140);
        }
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    }
  }

  updateSideGuideClock() {
    const clockEl = document.getElementById('side-guide-clock');
    if (!clockEl) return;
    const now = new Date();
    const h = now.getHours().toString().padStart(2, '0');
    const m = now.getMinutes().toString().padStart(2, '0');
    const s = now.getSeconds().toString().padStart(2, '0');
    clockEl.textContent = `${h}:${m}:${s}`;
  }

  renderSideGuideList() {
    const listEl = document.getElementById('theater-side-guide-list');
    const counterEl = document.getElementById('side-guide-counter');
    if (!listEl) return;

    if (!window.IVTV_DATA?.channels) {
      listEl.innerHTML = '<div class="side-guide-empty">No channels loaded</div>';
      return;
    }

    let channels = [...window.IVTV_DATA.channels];
    const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];

    // Filter by Category
    if (this.sideGuideCategory === 'smart-for-you' && window.ivtvSmartAI) {
      channels = window.ivtvSmartAI.getForYouChannels(30);
    } else if (this.sideGuideCategory === 'Favorites') {
      channels = favIds.map(id => channels.find(c => c.id === id)).filter(Boolean);
    } else if (this.sideGuideCategory && this.sideGuideCategory !== 'all') {
      channels = channels.filter(c => c.category === this.sideGuideCategory);
    }

    // Filter by Search Query
    if (this.sideGuideQuery) {
      channels = channels.filter(c => {
        const nameMatch = c.name.toLowerCase().includes(this.sideGuideQuery);
        const numMatch = c.chNumber && c.chNumber.toString().includes(this.sideGuideQuery);
        const catMatch = c.category && c.category.toLowerCase().includes(this.sideGuideQuery);
        let progMatch = false;
        if (window.ivtvEPG) {
          const prog = window.ivtvEPG.getCurrentProgram(c.id);
          if (prog && prog.title && prog.title.toLowerCase().includes(this.sideGuideQuery)) {
            progMatch = true;
          }
        }
        return nameMatch || numMatch || catMatch || progMatch;
      });
    }

    // Put favorited channels at the front of the line in their custom order, and sports at the back
    if (this.sideGuideCategory !== 'Favorites' && this.sideGuideCategory !== 'smart-for-you') {
      const isSports = (c) => (c.category || '').toLowerCase() === 'sports';
      const favChannels = favIds
        .map(id => channels.find(c => c.id === id))
        .filter(Boolean);
      const remaining = channels.filter(c => !favIds.includes(c.id));
      if (this.sideGuideCategory !== 'Sports') {
        const nonSports = remaining.filter(c => !isSports(c));
        const sports = remaining.filter(c => isSports(c));
        channels = [...favChannels, ...nonSports, ...sports];
      } else {
        channels = [...favChannels, ...remaining];
      }
    }

    if (counterEl) {
      counterEl.textContent = `${channels.length} ${channels.length === 1 ? 'Guide' : 'Guides'}`;
    }

    if (channels.length === 0) {
      listEl.innerHTML = `
        <div class="side-guide-empty">
          <div class="side-guide-empty-icon">📡</div>
          <div style="font-weight: 700; color: #fff; margin-bottom: 0.25rem;">No channels found</div>
          <div style="font-size: 0.78rem;">Try a different search term or category filter</div>
        </div>
      `;
      return;
    }

    const currentId = this.currentChannel?.id;

    listEl.innerHTML = channels.map(ch => {
      const isActive = ch.id === currentId;
      const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(ch.id);
      const logoSrc = ch.logo || ch.logoUrl || '';
      const fallbackLogo = ch.logoUrl || '';
      const logoHtml = logoSrc
        ? `<img src="${logoSrc}" class="side-guide-logo-img" alt="${ch.name}" loading="lazy" onerror="if(this.dataset.fb!=='1'&&'${fallbackLogo}'){this.dataset.fb='1';this.src='${fallbackLogo}';}else{this.style.display='none';}">`
        : `<span style="font-size:0.65rem;font-weight:800;color:var(--accent-emerald);">${ch.name.substring(0, 3)}</span>`;

      // Get real-time EPG program data
      let nowTitle = 'Live Television Broadcast';
      let nowTimeRange = 'Broadcasting Live';
      let nowDesc = '';
      let nowTag = '';
      let nowSubtitle = '';
      let nowSource = '';
      let progressPercent = 50;
      let minsLeft = 'LIVE';
      let nextTitle = 'Upcoming Broadcast Schedule';
      let nextTimeRange = 'Up Next';
      let nextDuration = '';
      let nextDesc = '';
      let nextTag = '';
      let nextSubtitle = '';

      if (window.ivtvEPG) {
        const prog = window.ivtvEPG.getCurrentProgram(ch.id);
        if (prog) {
          nowTitle = prog.title || nowTitle;
          nowDesc = prog.desc || '';
          nowTag = prog.tag || '';
          nowSubtitle = prog.subtitle || '';
          nowSource = prog.source || '';
          nowTimeRange = `${prog.startTimeFormatted} - ${prog.endTimeFormatted}`;
          progressPercent = prog.progressPercent !== undefined ? prog.progressPercent : 50;
          if (prog.minutesLeft && prog.minutesLeft >= 60) {
            const hrs = Math.floor(prog.minutesLeft / 60);
            const rem = prog.minutesLeft % 60;
            minsLeft = rem > 0 ? `${hrs}h ${rem}m left` : `${hrs}h left`;
          } else {
            minsLeft = prog.minutesLeft ? `${prog.minutesLeft}m left` : 'LIVE';
          }

          if (prog.next && prog.next.title) {
            nextTitle = prog.next.title;
            nextDesc = prog.next.desc || '';
            nextTag = prog.next.tag || '';
            nextSubtitle = prog.next.subtitle || '';
            nextTimeRange = `${prog.next.startTimeFormatted || ''} - ${prog.next.endTimeFormatted || ''}`.trim();
            if (prog.next.durationMinutes) {
              nextDuration = `${prog.next.durationMinutes}m`;
            }
          } else {
            // Find next upcoming show in schedule
            const schedule = window.ivtvEPG.getScheduleForChannel(ch.id);
            if (Array.isArray(schedule) && schedule.length > 1) {
              const currentIdx = schedule.findIndex(s => s.title === prog.title);
              const upcoming = (currentIdx >= 0 && schedule[currentIdx + 1]) ? schedule[currentIdx + 1] : schedule[1];
              if (upcoming && upcoming.title) {
                nextTitle = upcoming.title;
                nextDesc = upcoming.desc || '';
                nextTag = upcoming.tag || '';
                nextSubtitle = upcoming.subtitle || '';
                nextTimeRange = `${upcoming.startTimeFormatted || ''} - ${upcoming.endTimeFormatted || ''}`.trim();
                if (upcoming.durationMinutes) {
                  nextDuration = `${upcoming.durationMinutes}m`;
                }
              }
            }
          }
        }
      }

      const isNowExpanded = Boolean(this.sideGuideExpandedIds && this.sideGuideExpandedIds.has(`now-${ch.id}`));
      const isNextExpanded = Boolean(this.sideGuideExpandedIds && this.sideGuideExpandedIds.has(`next-${ch.id}`));
      const favIdx = favIds.indexOf(ch.id);

      // Authentic ITVX Right-Hand TV Guide Row Layout (Now + 1-line Description + Compact Up Next)
      if (this.theaterTheme === 'itvx') {
        const shortDescText = (nowDesc || nowSubtitle || 'Live television broadcast.').replace(/\s+/g, ' ').trim();
        const nextStartOnly = nextTimeRange && nextTimeRange.includes('-')
          ? nextTimeRange.split('-')[0].trim()
          : (nextTimeRange && nextTimeRange !== 'Up Next' ? nextTimeRange : '');

        return `
          <div class="side-guide-card side-guide-itvx-row ${isActive ? 'is-active' : ''} ${isFav ? 'is-favorite-card' : ''} ${isFav && this.isEditingFavorites ? 'is-draggable-fav' : ''}" data-channel-id="${ch.id}" tabindex="0" draggable="${isFav && this.isEditingFavorites ? 'true' : 'false'}">
            ${isFav && this.isEditingFavorites ? `
              <div class="side-guide-drag-bar">
                <span class="surf-drag-grip">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="6" r="2.2"/><circle cx="16" cy="6" r="2.2"/><circle cx="8" cy="12" r="2.2"/><circle cx="16" cy="12" r="2.2"/><circle cx="8" cy="18" r="2.2"/><circle cx="16" cy="18" r="2.2"/></svg>
                  <span>DRAG FAVORITE #<span class="fav-order-num">${favIdx + 1}</span></span>
                </span>
              </div>
            ` : ''}
            <div class="itvx-guide-main-row">
              <div class="itvx-guide-logo-col">
                ${logoHtml}
              </div>
              <div class="itvx-guide-info-col">
                <div class="itvx-guide-title-row">
                  <span class="itvx-guide-prog-title" title="${nowTitle}">${nowTitle}</span>
                  ${isActive ? `
                    <span class="itvx-live-pill">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/></svg>
                      <span>LIVE</span>
                    </span>
                  ` : ''}
                </div>
                <div class="itvx-guide-progress-row">
                  <div class="itvx-guide-progress-track">
                    <div class="itvx-guide-progress-fill" style="width: ${progressPercent}%;"></div>
                  </div>
                  <span class="itvx-guide-time-left">${minsLeft}</span>
                </div>
                <div class="itvx-guide-short-desc" title="${shortDescText.replace(/"/g, '&quot;')}">${shortDescText}</div>
                <div class="itvx-guide-next-row">
                  <span class="itvx-guide-next-tag">NEXT</span>
                  <span class="itvx-guide-next-title" title="${nextTitle}">${nextTitle}</span>
                  ${nextStartOnly ? `<span class="itvx-guide-next-time">${nextStartOnly}</span>` : ''}
                </div>
              </div>
              <button type="button" class="side-guide-expand-btn itvx-guide-chevron-btn ${isNowExpanded ? 'is-expanded' : ''}" data-expand-id="now-${ch.id}" title="${isNowExpanded ? 'Collapse details' : 'Show full description & Up Next'}" aria-expanded="${isNowExpanded ? 'true' : 'false'}" aria-label="Toggle programme details">
                <svg class="side-guide-expand-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>
            </div>
            <div class="side-guide-prog-details-drawer itvx-guide-details-drawer ${isNowExpanded ? 'is-open' : ''}" id="details-now-${ch.id}">
              <div class="side-guide-prog-details-inner itvx-guide-details-inner">
                <div class="itvx-details-meta-line">
                  <span class="itvx-details-channel">${ch.chNumber ? `CH ${ch.chNumber} • ` : ''}${ch.name}</span>
                  <span class="itvx-details-time">${nowTimeRange}</span>
                </div>
                ${nowSubtitle ? `<div class="side-guide-prog-subtitle">${nowSubtitle}</div>` : ''}
                <div class="side-guide-prog-desc">${nowDesc || 'Live television broadcast.'}</div>
                <div class="itvx-details-next-line">
                  <span class="itvx-details-next-tag">UP NEXT</span>
                  <span class="itvx-details-next-title">${nextTitle}</span>
                  ${nextTimeRange ? `<span class="itvx-details-next-time">${nextTimeRange}</span>` : ''}
                </div>
              </div>
            </div>
          </div>
        `;
      }

      return `
        <div class="side-guide-card ${isActive ? 'is-active' : ''} ${isFav ? 'is-favorite-card' : ''} ${isFav && this.isEditingFavorites ? 'is-draggable-fav' : ''}" data-channel-id="${ch.id}" tabindex="0" draggable="${isFav && this.isEditingFavorites ? 'true' : 'false'}">
          ${isFav && this.isEditingFavorites ? `
            <div class="side-guide-drag-bar">
              <span class="surf-drag-grip">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="6" r="2.2"/><circle cx="16" cy="6" r="2.2"/><circle cx="8" cy="12" r="2.2"/><circle cx="16" cy="12" r="2.2"/><circle cx="8" cy="18" r="2.2"/><circle cx="16" cy="18" r="2.2"/></svg>
                <span>DRAG FAVORITE #<span class="fav-order-num">${favIdx + 1}</span></span>
              </span>
            </div>
          ` : ''}
          <div class="side-guide-card-top">
            <div class="side-guide-channel-identity">
              <div class="side-guide-logo-wrap">
                ${logoHtml}
              </div>
              <div class="side-guide-channel-meta">
                ${ch.chNumber ? `<span class="side-guide-channel-num">CH ${ch.chNumber}</span>` : ''}
                <span class="side-guide-channel-name" title="${ch.name}">${ch.name}</span>
              </div>
            </div>
            <div class="side-guide-badges-group">
              ${isFav ? `<span class="surf-fav-star-badge">★ #<span class="fav-order-num">${favIdx + 1}</span></span>` : ''}
              ${isActive ? `<span class="side-guide-watching-pill"><span class="live-pulse-dot" style="width:5px;height:5px;"></span> WATCHING</span>` : ''}
              <button type="button" class="side-guide-fav-btn ${isFav ? 'is-fav' : ''}" data-fav-id="${ch.id}" title="${isFav ? 'Remove from favorites' : 'Add to favorites'}">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="${isFav ? '#fbbf24' : 'none'}" stroke="currentColor" stroke-width="2">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
              </button>
            </div>
          </div>

          <!-- Dual Schedule Grid: NOW and NEXT -->
          <div class="side-guide-epg-dual-block">
            <!-- 1. NOW PLAYING BLOCK -->
            <div class="side-guide-now-box">
              <div class="side-guide-section-header">
                <span class="side-guide-now-tag">
                  <span class="live-pulse-dot" style="width:5px;height:5px;background:#ef4444;box-shadow:0 0 6px #ef4444;"></span>
                  NOW
                </span>
                <span class="side-guide-time-pill">${nowTimeRange}</span>
              </div>
              <div class="side-guide-prog-title-row">
                <div class="side-guide-prog-title" title="${nowTitle}">${nowTitle}</div>
                <button type="button" class="side-guide-expand-btn ${isNowExpanded ? 'is-expanded' : ''}" data-expand-id="now-${ch.id}" title="${isNowExpanded ? 'Collapse program details' : 'Show description & details'}" aria-expanded="${isNowExpanded ? 'true' : 'false'}" aria-label="Toggle program info">
                  <svg class="side-guide-expand-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
              </div>
              <div class="side-guide-prog-details-drawer ${isNowExpanded ? 'is-open' : ''}" id="details-now-${ch.id}">
                <div class="side-guide-prog-details-inner">
                  ${nowSubtitle ? `<div class="side-guide-prog-subtitle">${nowSubtitle}</div>` : ''}
                  <div class="side-guide-prog-desc">${nowDesc || 'Live television broadcast. No synopsis provided by broadcaster.'}</div>
                  <div class="side-guide-prog-tags">
                    ${nowTag ? `<span class="side-guide-tag-badge">${nowTag}</span>` : ''}
                    ${nowSource ? `<span class="side-guide-source-badge">${nowSource}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="side-guide-progress-wrap">
                <div class="side-guide-progress-track">
                  <div class="side-guide-progress-fill" style="width: ${progressPercent}%;"></div>
                </div>
                <span class="side-guide-mins-left">${minsLeft}</span>
              </div>
            </div>

            <!-- 2. UP NEXT BLOCK -->
            <div class="side-guide-next-box">
              <div class="side-guide-section-header">
                <span class="side-guide-next-tag">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>
                  NEXT
                </span>
                <span class="side-guide-time-pill next-time-pill">${nextTimeRange}</span>
              </div>
              <div class="side-guide-prog-title-row">
                <div class="side-guide-next-title" title="${nextTitle}">${nextTitle}</div>
                <button type="button" class="side-guide-expand-btn ${isNextExpanded ? 'is-expanded' : ''}" data-expand-id="next-${ch.id}" title="${isNextExpanded ? 'Collapse program details' : 'Show description & details'}" aria-expanded="${isNextExpanded ? 'true' : 'false'}" aria-label="Toggle next program info">
                  <svg class="side-guide-expand-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
              </div>
              <div class="side-guide-prog-details-drawer ${isNextExpanded ? 'is-open' : ''}" id="details-next-${ch.id}">
                <div class="side-guide-prog-details-inner">
                  ${nextSubtitle ? `<div class="side-guide-prog-subtitle">${nextSubtitle}</div>` : ''}
                  <div class="side-guide-prog-desc">${nextDesc || 'Upcoming scheduled broadcast.'}</div>
                  <div class="side-guide-prog-tags">
                    ${nextTag ? `<span class="side-guide-tag-badge">${nextTag}</span>` : ''}
                  </div>
                </div>
              </div>
              ${nextDuration ? `
                <div class="side-guide-next-meta">
                  <span class="side-guide-next-duration">${nextDuration}</span>
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Attach click listeners to cards
    listEl.querySelectorAll('.side-guide-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (this.justDraggedSideGuide || this.justDraggedSurfFav) return;
        if (this.isEditingFavorites && card.classList.contains('is-favorite-card')) return;
        if (e.target.closest('.side-guide-fav-btn')) return;
        if (e.target.closest('.side-guide-expand-btn')) return;
        if (e.target.closest('.side-guide-prog-details-drawer')) return;
        const targetId = card.dataset.channelId;
        if (targetId && targetId !== this.currentChannel?.id) {
          this.openPlayer(targetId);
        }
      });
    });

    if (this.isEditingFavorites) {
      this.setupSideGuideFavoritesDragAndDrop(listEl);
    }

    // Attach expandable arrow toggle listeners
    listEl.querySelectorAll('.side-guide-expand-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.justDraggedSideGuide) return;
        const expandId = btn.dataset.expandId;
        if (!expandId) return;

        if (!this.sideGuideExpandedIds) {
          this.sideGuideExpandedIds = new Set();
        }

        const isCurrentlyExpanded = this.sideGuideExpandedIds.has(expandId);
        const drawer = document.getElementById(`details-${expandId}`);

        if (isCurrentlyExpanded) {
          this.sideGuideExpandedIds.delete(expandId);
          btn.classList.remove('is-expanded');
          btn.setAttribute('aria-expanded', 'false');
          btn.setAttribute('title', 'Show description & details');
          if (drawer) drawer.classList.remove('is-open');
        } else {
          this.sideGuideExpandedIds.add(expandId);
          btn.classList.add('is-expanded');
          btn.setAttribute('aria-expanded', 'true');
          btn.setAttribute('title', 'Collapse program details');
          if (drawer) drawer.classList.add('is-open');
        }
      });
    });

    // Prevent clicks inside details drawer from propagating to card
    listEl.querySelectorAll('.side-guide-prog-details-drawer').forEach(drawer => {
      drawer.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    });

    // Attach favorite toggle listeners
    listEl.querySelectorAll('.side-guide-fav-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const chId = btn.dataset.favId;
        if (chId && window.ivtvStorage) {
          const added = window.ivtvStorage.toggleFavorite(chId);
          btn.classList.toggle('is-fav', added);
          const svg = btn.querySelector('svg');
          if (svg) svg.setAttribute('fill', added ? '#fbbf24' : 'none');
          if (this.currentChannel?.id === chId) {
            this.updatePlayerFavState();
          }
          if (this.sideGuideCategory === 'Favorites') {
            this.renderSideGuideList();
          }
        }
      });
    });
  }

  togglePlayPause() {
    if (this.isPlayingYouTube && !this.ytUsingNativeStream && this.youtubeIframe && this.youtubeIframe.contentWindow) {
      this._ytIframePaused = !this._ytIframePaused;
      const func = this._ytIframePaused ? 'pauseVideo' : 'playVideo';
      try {
        this.youtubeIframe.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func, args: [] }),
          '*'
        );
      } catch (e) {}
      this.updatePlayPauseUI(!this._ytIframePaused);
      if (window.showToast) window.showToast(this._ytIframePaused ? 'YouTube Paused' : 'YouTube Resumed', 'info');
      return;
    }
    if (!this.video) return;

    if (this.video.paused) {
      this.video.play().then(() => {
        this.updatePlayPauseUI(true);
        if (window.showToast) window.showToast('Playback Resumed', 'info');
      }).catch(err => {
        console.warn('Play error:', err);
      });
    } else {
      this.video.pause();
      this.updatePlayPauseUI(false);
      if (window.showToast) window.showToast('Playback Paused', 'info');
    }
  }

  updatePlayPauseUI(isPlaying) {
    const btn = document.getElementById('theater-play-pause-btn');
    const icon = document.getElementById('theater-play-pause-icon');
    const label = document.getElementById('theater-play-pause-label');

    if (isPlaying) {
      if (icon) {
        icon.innerHTML = `
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
            <rect x="6" y="4" width="4" height="16" rx="1"/>
            <rect x="14" y="4" width="4" height="16" rx="1"/>
          </svg>
        `;
      }
      if (label) label.textContent = 'Pause';
      if (btn) {
        btn.classList.remove('is-paused');
        btn.title = 'Pause Live Stream (Space or K)';
      }
    } else {
      if (icon) {
        icon.innerHTML = `
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
            <polygon points="6 4 20 12 6 20 6 4"/>
          </svg>
        `;
      }
      if (label) label.textContent = 'Play';
      if (btn) {
        btn.classList.add('is-paused');
        btn.title = 'Play Live Stream (Space or K)';
      }
    }
  }

  recallPreviousChannel() {
    let prevId = this.previousChannelId || '';
    if (!prevId) {
      try { prevId = sessionStorage.getItem('ivtv_prev_recall_id') || ''; } catch (e) {}
    }
    if (!prevId && window.ivtvStorage) {
      const recent = window.ivtvStorage.getRecent() || [];
      prevId = recent.find(id => id && id !== this.currentChannel?.id) || recent[0] || '';
    }
    if (!prevId || prevId === this.currentChannel?.id) {
      if (window.showToast) window.showToast('No previous channel to recall yet', 'info');
      return;
    }
    const target = window.IVTV_DATA?.channels?.find(c => c.id === prevId);
    if (!target) return;
    if (window.showToast) {
      window.showToast(`↩ Recall: ${target.name}`, 'info');
    }
    this.openPlayer(target.id);
  }

  openPlayer(channelId) {
    const channel = window.IVTV_DATA.channels.find(c => c.id === channelId);
    if (!channel) return;

    if (this.currentChannel && this.currentChannel.id && this.currentChannel.id !== channel.id) {
      this.previousChannelId = this.currentChannel.id;
      try { sessionStorage.setItem('ivtv_prev_recall_id', this.previousChannelId); } catch (e) {}
    }

    // Stop UK Radio if playing so TV and Radio audio never overlap
    if (window.ivtvRadio && (window.ivtvRadio.isPlaying || window.ivtvRadio.isOpen)) {
      window.ivtvRadio.closeStudio(true);
    }

    this.currentChannel = channel;
    this.isOpen = true;
    const ytmBtn = document.getElementById('theater-ytm-live-btn');
    if (ytmBtn) ytmBtn.style.display = 'none';

    this.engineMode = 'direct'; // Default to pristine direct stream
    this.fallbackEmbedUrl = '';

    // Scrub any browser-autofilled text from player search inputs when not actively focused
    const surfSearchEl = document.getElementById('theater-surf-search');
    const surfSearchWrapEl = document.getElementById('theater-surf-search-wrap');
    if (surfSearchEl && document.activeElement !== surfSearchEl && !this.surfSearchUnlocked) {
      surfSearchEl.value = '';
      surfSearchEl.readOnly = true;
      this.surfQuery = '';
      if (surfSearchWrapEl) surfSearchWrapEl.classList.remove('expanded');
    }
    const sideSearchEl = document.getElementById('side-guide-search-input');
    if (sideSearchEl && document.activeElement !== sideSearchEl && !this.sideGuideSearchUnlocked) {
      sideSearchEl.value = '';
      sideSearchEl.readOnly = true;
      this.sideGuideQuery = '';
    }

    // Synchronous User Gesture: prime sound to active using user preference
    if (this.video) {
      this.video.volume = this.savedVolume;
      this.video.muted = this.isUserMuted;
    }

    // Track recently watched
    if (window.ivtvStorage) {
      window.ivtvStorage.addToRecent(channel.id);
    }

    // Keep top-left corner completely empty (channel logo now lives in the "What's Playing" large text section)
    const topLeftTitle = document.getElementById('theater-channel-title');
    if (topLeftTitle) topLeftTitle.innerHTML = '';
    const statusBadges = document.querySelector('.theater-status-badges');
    if (statusBadges) statusBadges.innerHTML = '';
    // Reset YouTube, Local Media & HydraHD states when tuning a live TV channel
    this.isPlayingYouTube = false;
    this.ytUsingNativeStream = false;
    this.currentYouTubeItem = null;
    this.isPlayingLocalMedia = false;
    this.isPlayingHydraHD = false;
    this.isPlayingHydraNative = false;
    if (this.video) {
      this.video.onended = null;
    }
    this.isPlayingHydraNative = false;
    window.ivtvLocalPlayer?.deactivate?.();
    if (this.modalContainer) {
      this.modalContainer.classList.remove('has-local-media-active', 'has-hydrahd-active', 'has-hydra-native-active', 'has-hydra-iframe-active');
    }
    const hydraToolbar = document.getElementById('theater-hydra-toolbar');
    if (hydraToolbar) hydraToolbar.style.display = 'none';
    if (this.youtubeIframe) {
      this.youtubeIframe.setAttribute('scrolling', 'no');
      this.youtubeIframe.style.overflow = '';
    }
    if (this.video) {
      this.video.controls = false;
      this.video.onended = null;
    }
    const ytDirectBtn = document.getElementById('theater-yt-direct-btn');
    if (ytDirectBtn) ytDirectBtn.style.display = 'none';

    // Hide YouTube Music header button when tuning a live TV channel
    const ytmHeaderBtn = document.getElementById('theater-ytm-live-btn');
    if (ytmHeaderBtn) ytmHeaderBtn.style.display = 'none';

    // Watch Channel 4 Live direct header button
    const c4LiveBtn = document.getElementById('theater-c4-live-btn');
    const c4LiveLabel = document.getElementById('theater-c4-live-label');
    const isC4Family = channel.id && (channel.id.startsWith('channel4') || channel.id.startsWith('e4') || channel.id.startsWith('more4') || channel.id.startsWith('4seven'));
    if (c4LiveBtn) {
      if (isC4Family) {
        c4LiveBtn.style.display = 'inline-flex';
        let targetC4Url = 'https://www.channel4.com/now/C4';
        let targetLabel = 'Watch Channel 4 Live';
        if (channel.id.startsWith('e4')) {
          targetC4Url = 'https://www.channel4.com/now/E4';
          targetLabel = 'Watch E4 Live';
        } else if (channel.id.startsWith('more4')) {
          targetC4Url = 'https://www.channel4.com/now/M4';
          targetLabel = 'Watch More4 Live';
        } else if (channel.id.startsWith('4seven')) {
          targetC4Url = 'https://www.channel4.com/now/4S';
          targetLabel = 'Watch 4seven Live';
        }
        c4LiveBtn.href = targetC4Url;
        if (c4LiveLabel) c4LiveLabel.textContent = targetLabel;
      } else {
        c4LiveBtn.style.display = 'none';
      }
    }

    this.updateBottomPlayingChannelUI(channel);
    this.updateTheaterViewerCount(channel);
    this.updatePlayerFavState();
    this.updatePlayerEPGTicker(channel.id);
    // Keep the big Information Box closed when turning/switching channels — only open when Info (i) button is clicked
    this.toggleProgramDesc(false);
    this.updatePlayPauseUI(true);
    this.applyAspectRatio(this.aspectRatioMode, false);

    // Dismiss any open EPG details modal or TV Guide modal
    if (window.UIControllerInstance) {
      window.UIControllerInstance.hideProgramDetails();
      window.UIControllerInstance.closeTVGuide();
    }

    // Show modal
    this.modal.classList.add('active');
    document.body.classList.add('theater-active');
    document.body.style.overflow = 'hidden';

    // Start playing ad-free stream
    this.playChannel(channel.id);

    // Ensure auto-OSD remains hidden (Big Info Box is strictly on-demand via Info button)
    const osd = document.getElementById('theater-channel-osd');
    if (osd) osd.classList.add('hidden');

    // Reveal bottom section briefly (3.5s) so playing channel logo & NOW ticker confirm the channel tune
    this.isHoveringBottomSection = false;
    if (this.modalContainer) {
      this.modalContainer.classList.remove('controls-hidden');
    }
    if (typeof this.resetControlsTimer === 'function') {
      this.resetControlsTimer(3500);
    }

    // Populate the in-player channel switcher and start with it collapsed
    // Stop UK Radio audio if active so TV and Radio never overlap
    if (window.ivtvRadio && window.ivtvRadio.isPlaying && typeof window.ivtvRadio.stopPlayback === 'function') {
      window.ivtvRadio.stopPlayback();
    }

    // Record time-of-day viewing habit for Smart AI
    if (window.ivtvSmartAI && channel) {
      window.ivtvSmartAI.recordWatch(channel);
    }

    this.renderInPlayerSurfList(channel.category, channel.id);
    this.toggleSurfDrawer(false);
    if (this.isSideGuideOpen) {
      this.renderSideGuideList();
    }
  }

  updatePlayerEPGTicker(channelId) {
    const tickerTitle = document.getElementById('theater-ticker-title');
    const tickerProgress = document.getElementById('theater-ticker-progress');
    const tickerTime = document.getElementById('theater-ticker-time');
    const tickerNext = document.getElementById('theater-ticker-next');

    if (!window.ivtvEPG) return;
    const current = window.ivtvEPG.getCurrentProgram(channelId);
    if (!current) return;

    if (tickerTitle) tickerTitle.textContent = current.title;
    if (tickerProgress) tickerProgress.style.width = `${current.progressPercent || 0}%`;
    if (tickerTime) {
      tickerTime.textContent = `${current.startTimeFormatted} - ${current.endTimeFormatted} (${current.minutesLeft}m left)`;
    }
    if (tickerNext) {
      if (current.next) {
        tickerNext.textContent = `${current.next.title} (${current.next.startTimeFormatted})`;
      } else {
        tickerNext.textContent = 'Stay tuned for upcoming broadcast';
      }
    }
    if (this.isProgramDescOpen) {
      this.updateProgramDescUI(channelId);
    }

    // Sync Top-Left Floating Broadcast HUD (Active across all themes)
    const ch = this.currentChannel || window.IVTV_DATA?.channels?.find(c => c.id === channelId);
    const hudLogo = document.getElementById('broadcast-hud-logo');
    const hudTime = document.getElementById('broadcast-hud-time');
    const hudTitle = document.getElementById('broadcast-hud-title');
    const hudSub = document.getElementById('broadcast-hud-sub');
    if (hudLogo && ch) {
      const logoSrc = ch.logo || (ch.slug ? `assets/logos/${ch.slug}.png` : '') || ch.logoUrl || '';
      const fallbackDomain = window.IVTV_US_TV_LOGO_FALLBACK_DOMAINS?.[ch.id || ch.slug];
      const fallbackUrl = fallbackDomain
        ? `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=http://${fallbackDomain}&size=128`
        : '';
      const safeAlt = String(ch.name || 'TV').replace(/"/g, '&quot;');
      const safeText = String(ch.name || 'TV').replace(/</g, '&lt;');
      if (logoSrc) {
        hudLogo.innerHTML = `<img src="${logoSrc}" alt="${safeAlt}" data-fallback-src="${fallbackUrl}" onerror="if(this.dataset.fallbackSrc && !this.dataset.fallback){this.dataset.fallback='1';this.src=this.dataset.fallbackSrc;}else{var p=this.parentElement;this.remove();if(p)p.innerHTML='<span class=\\'broadcast-hud-logo-fallback\\'>${safeText}</span>';}">`;
      } else {
        hudLogo.innerHTML = `<span class="broadcast-hud-logo-fallback">${safeText}</span>`;
      }
    }
    if (hudTime) {
      hudTime.textContent = `${current.startTimeFormatted} – ${current.endTimeFormatted}`;
    }
    if (hudTitle) {
      hudTitle.textContent = current.title || (ch ? ch.name : 'Live Broadcast');
    }
    if (hudSub) {
      const parts = [];
      if (current.subtitle) parts.push(current.subtitle);
      if (ch && ch.name) parts.push(ch.name);
      if (ch && ch.genre) parts.push(ch.genre);
      hudSub.textContent = parts.join(' • ') || 'Live HD Broadcast';
    }
  }

  openLocalMedia(item, folderLabel = '') {
    if (!item || !item.streamUrl) return;

    if (this.currentChannel && this.currentChannel.id) {
      this.previousChannelId = this.currentChannel.id;
      try { sessionStorage.setItem('ivtv_prev_recall_id', this.previousChannelId); } catch (e) {}
    }

    // Stop any running HLS / YouTube iframe / HydraHD / Radio audio cleanly
    if (this.hls) {
      try { this.hls.destroy(); } catch (e) {}
      this.hls = null;
    }
    if (window.ivtvRadio && window.ivtvRadio.isPlaying && typeof window.ivtvRadio.stopPlayback === 'function') {
      window.ivtvRadio.stopPlayback();
    }
    if (this.youtubeIframe) {
      this.youtubeIframe.src = '';
      this.youtubeIframe.style.display = 'none';
      this.youtubeIframe.removeAttribute('sandbox');
      this.youtubeIframe.setAttribute('scrolling', 'no');
      this.youtubeIframe.style.overflow = '';
    }
    if (this.loader) this.loader.classList.add('hidden');
    if (this.errorOverlay) this.errorOverlay.classList.add('hidden');

    const ytmBtn = document.getElementById('theater-ytm-live-btn');
    if (ytmBtn) ytmBtn.style.display = 'none';
    const ytDirectBtn = document.getElementById('theater-yt-direct-btn');
    if (ytDirectBtn) ytDirectBtn.style.display = 'none';
    const c4Btn = document.getElementById('theater-c4-live-btn');
    if (c4Btn) c4Btn.style.display = 'none';
    const hydraToolbar = document.getElementById('theater-hydra-toolbar');
    if (hydraToolbar) hydraToolbar.style.display = 'none';

    this.currentChannel = null;
    this.isPlayingYouTube = false;
    this.ytUsingNativeStream = false;
    this.isPlayingHydraHD = false;
    this.isPlayingHydraNative = false;
    this.isPlayingLocalMedia = true;
    this.engineMode = 'direct';

    if (this.modalContainer) {
      this.modalContainer.classList.remove('has-iframe-active', 'has-hydrahd-active', 'has-hydra-native-active', 'has-hydra-iframe-active', 'controls-hidden');
      this.modalContainer.classList.add('has-local-media-active');
    }

    if (this.video) {
      this.video.style.display = 'block';
      this.video.controls = true;
      this.video.muted = this.isUserMuted;
      this.video.volume = this.savedVolume;
    }

    const folderIcon = `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="#64f5b4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`;
    const bottomLogo = document.getElementById('theater-bottom-channel-logo');
    const bottomNum = document.getElementById('theater-bottom-channel-num');
    const bottomName = document.getElementById('theater-bottom-channel-name');
    const tickerTitle = document.getElementById('theater-ticker-title');
    const tickerTime = document.getElementById('theater-ticker-time');
    const tickerNext = document.getElementById('theater-ticker-next');
    const hudLogo = document.getElementById('broadcast-hud-logo');
    const hudTime = document.getElementById('broadcast-hud-time');
    const hudTitle = document.getElementById('broadcast-hud-title');
    const hudSub = document.getElementById('broadcast-hud-sub');

    if (bottomLogo) {
      bottomLogo.innerHTML = '';
      bottomLogo.style.display = 'none';
    }
    if (bottomNum) bottomNum.textContent = `LOCAL ${item.ext || 'MEDIA'}`;
    if (bottomName) bottomName.textContent = folderLabel || 'Local Folder';
    if (tickerTitle) tickerTitle.textContent = item.name || item.filename;
    if (tickerTime) tickerTime.textContent = item.ext || 'LOCAL';
    if (tickerNext) tickerNext.textContent = 'Use Quick Surf → 📁 Local or [ / ] to switch files';
    if (hudLogo) hudLogo.innerHTML = folderIcon;
    if (hudTime) hudTime.textContent = `LOCAL • ${item.ext || 'MEDIA'}`;
    if (hudTitle) hudTitle.textContent = item.name || item.filename;
    if (hudSub) hudSub.textContent = folderLabel || 'Local Media Folder';

    if (this.modal) {
      this.modal.classList.add('active');
    }
    this.isOpen = true;
    document.body.classList.add('theater-active');
    document.body.style.overflow = 'hidden';

    if (window.ivtvLocalPlayer) {
      window.ivtvLocalPlayer.activate(item, folderLabel);
    } else if (this.video) {
      this.video.src = item.streamUrl;
      this.video.play().catch(() => {});
    }

    this.updatePlayPauseUI(true);
    if (typeof this.resetControlsTimer === 'function') {
      this.resetControlsTimer(4200);
    }
    const surfDrawer = document.getElementById('theater-surf-drawer');
    if (surfDrawer && !surfDrawer.classList.contains('collapsed')) {
      this.renderInPlayerSurfList();
    }
  }

  ensureHydraControlsBound() {
    if (this._hydraBound) return;
    this._hydraBound = true;
    this.hydraShieldEnabled = localStorage.getItem('ivtv_hydra_shield_v3') !== '0';
    this.hydraHdUrl = 'https://hydrahd.gd/';

    if (this.screenArea && !document.getElementById('hydrahd-wake-bottom')) {
      const topWake = document.createElement('div');
      topWake.id = 'hydrahd-wake-top';
      topWake.className = 'hydrahd-edge-wake-zone wake-top';
      const bottomWake = document.createElement('div');
      bottomWake.id = 'hydrahd-wake-bottom';
      bottomWake.className = 'hydrahd-edge-wake-zone wake-bottom';
      const wakeHandler = () => {
        if (this.isPlayingHydraHD && typeof this.resetControlsTimer === 'function') {
          this.resetControlsTimer(3800);
        }
      };
      topWake.addEventListener('pointerenter', wakeHandler);
      topWake.addEventListener('pointermove', wakeHandler);
      bottomWake.addEventListener('pointerenter', wakeHandler);
      bottomWake.addEventListener('pointermove', wakeHandler);
      this.screenArea.appendChild(topWake);
      this.screenArea.appendChild(bottomWake);
    }

    document.getElementById('theater-hydra-home-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.close?.();
      document.getElementById('movies-hub-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => document.getElementById('hydra-search-input')?.focus(), 350);
    });

    document.getElementById('theater-hydra-reload-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.hydraActiveEmbedUrl) {
        const sel = document.getElementById('theater-hydra-server-select');
        const srvName = sel?.options?.[sel.selectedIndex]?.textContent || 'Cinema';
        this._playHydraServer(this.hydraActiveEmbedUrl, srvName, { silentToast: true });
      } else if (this.hydraItemUrl) {
        this.openHydraTitle({ url: this.hydraItemUrl, title: this.hydraItemTitle }, {
          season: this.hydraCurrentSeason || 1,
          episode: this.hydraCurrentEpisode || 1,
          silentToast: true
        });
      }
      window.showToast?.('Reloading Cinema stream…', 'info');
    });

    document.getElementById('theater-hydra-shield-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.hydraShieldEnabled = !this.hydraShieldEnabled;
      try { localStorage.setItem('ivtv_hydra_shield_v3', this.hydraShieldEnabled ? '1' : '0'); } catch (err) {}
      this.updateHydraShieldUI();
      if (this.hydraActiveEmbedUrl && !this.isPlayingHydraNative) {
        this._mountHydraEmbed(this.hydraActiveEmbedUrl, { label: this.hydraItemTitle, silentToast: true });
      }
      window.showToast?.(
        this.hydraShieldEnabled
          ? '🛡 HydraHD Ad & Popup Shield enabled'
          : 'Ad Shield disabled (unsandboxed iframe)',
        this.hydraShieldEnabled ? 'success' : 'info'
      );
    });

    document.getElementById('theater-hydra-server-select')?.addEventListener('change', (e) => {
      const url = e.target.value;
      if (!url) return;
      const optText = e.target.options[e.target.selectedIndex]?.textContent || 'Server';
      this._playHydraServer(url, optText, { silentToast: true });
      window.showToast?.(`Switched to ${optText}`, 'info');
    });

    document.getElementById('theater-hydra-season-select')?.addEventListener('change', (e) => {
      const season = Number(e.target.value || 1);
      if (!this.hydraItemUrl) return;
      this.openHydraTitle({ url: this.hydraItemUrl, title: this.hydraItemTitle }, {
        season,
        episode: 1,
        silentToast: true
      });
    });

    document.getElementById('theater-hydra-episode-select')?.addEventListener('change', (e) => {
      const episode = Number(e.target.value || 1);
      if (!this.hydraItemUrl) return;
      this.openHydraTitle({ url: this.hydraItemUrl, title: this.hydraItemTitle }, {
        season: this.hydraCurrentSeason || 1,
        episode,
        silentToast: true
      });
    });

    document.getElementById('theater-hydrahd-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('theater-more-menu-wrapper')?.classList.remove('open');
      this.close?.();
      document.getElementById('movies-hub-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => document.getElementById('hydra-search-input')?.focus(), 350);
    });
  }

  updateHydraShieldUI() {
    const btn = document.getElementById('theater-hydra-shield-btn');
    const lbl = document.getElementById('theater-hydra-shield-label');
    if (btn) {
      btn.classList.toggle('shield-on', Boolean(this.hydraShieldEnabled));
      btn.classList.toggle('shield-off', !this.hydraShieldEnabled);
    }
    if (lbl) {
      lbl.textContent = this.hydraShieldEnabled ? '🛡 Shield: ON' : '🛡 Shield: OFF';
    }
    const hubBtn = document.getElementById('hydra-hub-shield-toggle');
    const hubLbl = document.getElementById('hydra-hub-shield-label');
    if (hubBtn) hubBtn.classList.toggle('is-on', Boolean(this.hydraShieldEnabled));
    if (hubLbl) hubLbl.textContent = this.hydraShieldEnabled ? '🛡 Ad-Shield: ON' : '🛡 Ad-Shield: OFF';
  }

  _prepareHydraTheaterShell(titleText = 'HydraHD Cinema', pageUrl = 'https://hydrahd.gd/') {
    this.ensureHydraControlsBound();

    if (this.currentChannel && this.currentChannel.id) {
      this.previousChannelId = this.currentChannel.id;
      try { sessionStorage.setItem('ivtv_prev_recall_id', this.previousChannelId); } catch (e) {}
    }

    if (this.hls) {
      try { this.hls.destroy(); } catch (e) {}
      this.hls = null;
    }
    if (window.ivtvRadio && window.ivtvRadio.isPlaying && typeof window.ivtvRadio.stopPlayback === 'function') {
      window.ivtvRadio.stopPlayback();
    }
    window.ivtvLocalPlayer?.deactivate?.();

    if (this.video) {
      this.video.onended = null;
      try {
        this.video.pause();
        this.video.removeAttribute('src');
        this.video.load();
      } catch (e) {}
      this.video.style.display = 'none';
      this.video.controls = false;
    }
    if (this.errorOverlay) this.errorOverlay.classList.add('hidden');

    const ytmBtn = document.getElementById('theater-ytm-live-btn');
    if (ytmBtn) ytmBtn.style.display = 'none';
    const ytDirectBtn = document.getElementById('theater-yt-direct-btn');
    if (ytDirectBtn) ytDirectBtn.style.display = 'none';
    const c4Btn = document.getElementById('theater-c4-live-btn');
    if (c4Btn) c4Btn.style.display = 'none';

    const hydraToolbar = document.getElementById('theater-hydra-toolbar');
    if (hydraToolbar) hydraToolbar.style.display = 'inline-flex';
    const hydraExtBtn = document.getElementById('theater-hydra-ext-btn');
    if (hydraExtBtn) hydraExtBtn.href = pageUrl;
    this.updateHydraShieldUI();

    this.currentChannel = null;
    this.isPlayingYouTube = false;
    this.ytUsingNativeStream = false;
    this.isPlayingLocalMedia = false;
    this.isPlayingHydraHD = true;
    this.engineMode = 'direct';

    if (this.modalContainer) {
      this.modalContainer.classList.remove('has-iframe-active', 'has-local-media-active', 'controls-hidden');
      this.modalContainer.classList.add('has-hydrahd-active');
    }

    const bottomLogo = document.getElementById('theater-bottom-channel-logo');
    const bottomNum = document.getElementById('theater-bottom-channel-num');
    const bottomName = document.getElementById('theater-bottom-channel-name');
    const tickerTitle = document.getElementById('theater-ticker-title');
    const tickerTime = document.getElementById('theater-ticker-time');
    const tickerNext = document.getElementById('theater-ticker-next');

    if (bottomLogo) {
      bottomLogo.innerHTML = '';
      bottomLogo.style.display = 'none';
    }
    if (bottomNum) bottomNum.textContent = 'CINEMA';
    if (bottomName) bottomName.textContent = 'HydraHD';
    if (tickerTitle) tickerTitle.textContent = titleText;
    if (tickerTime) tickerTime.textContent = this.hydraShieldEnabled ? '🛡 Ad Shield ON' : 'Direct Frame';
    if (tickerNext) tickerNext.textContent = 'Switch servers or episodes from the top bar';

    if (this.modal) this.modal.classList.add('active');
    this.isOpen = true;
    document.body.classList.add('theater-active');
    document.body.style.overflow = 'hidden';
    this.toggleSurfDrawer(false);
    if (typeof this.resetControlsTimer === 'function') {
      this.resetControlsTimer(3600);
    }
  }

  _isHydraSandboxHostile(embedUrl = '') {
    const low = String(embedUrl || '').toLowerCase();
    return /vidfast\.vc|vidup\.to|ythd\.org|play\.xpass\.top|embedmaster\.|airflix|vidy\.st|1src\.org/.test(low);
  }

  _formatHydraTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  _syncHydraNativeSeekUI() {
    if (!this.isPlayingHydraNative || !this.video) return;
    const dur = Number(this.video.duration);
    const cur = Number(this.video.currentTime) || 0;
    const pct = dur && isFinite(dur) && dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    const fill = document.getElementById('local-seek-fill');
    const thumb = document.getElementById('local-seek-thumb');
    const elapsed = document.getElementById('local-time-elapsed');
    const total = document.getElementById('local-time-total');
    if (fill) fill.style.width = `${pct}%`;
    if (thumb) thumb.style.left = `${pct}%`;
    if (elapsed) elapsed.textContent = this._formatHydraTime(cur);
    if (total) total.textContent = dur && isFinite(dur) ? this._formatHydraTime(dur) : '--:--';
  }

  _ensureHydraNativeSeekBound() {
    if (this._hydraNativeSeekBound) return;
    this._hydraNativeSeekBound = true;
    if (this.video) {
      this.video.addEventListener('timeupdate', () => this._syncHydraNativeSeekUI(), { passive: true });
      this.video.addEventListener('loadedmetadata', () => this._syncHydraNativeSeekUI(), { passive: true });
    }
    const track = document.getElementById('local-seek-track');
    track?.addEventListener('click', (e) => {
      if (!this.isPlayingHydraNative || !this.video || !this.video.duration || !isFinite(this.video.duration)) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
      this.video.currentTime = ratio * this.video.duration;
      this._syncHydraNativeSeekUI();
    });
    const skipBy = (delta) => {
      if (!this.isPlayingHydraNative || !this.video) return;
      const dur = Number(this.video.duration);
      const next = Math.max(0, (this.video.currentTime || 0) + delta);
      this.video.currentTime = dur && isFinite(dur) ? Math.min(dur, next) : next;
      this._syncHydraNativeSeekUI();
    };
    document.getElementById('local-skip-back-btn')?.addEventListener('click', () => skipBy(-10));
    document.getElementById('local-skip-fwd-btn')?.addEventListener('click', () => skipBy(10));
    document.getElementById('local-skip-30-btn')?.addEventListener('click', () => skipBy(30));
    document.getElementById('local-restart-btn')?.addEventListener('click', () => {
      if (!this.isPlayingHydraNative || !this.video) return;
      this.video.currentTime = 0;
      this._syncHydraNativeSeekUI();
    });
  }

  _advanceHydraNextEpisode() {
    if (this.hydraMediaType !== 'series' || !this.hydraSeasonsData || !this.hydraItemUrl) return false;
    const curS = Number(this.hydraCurrentSeason || 1);
    const curE = Number(this.hydraCurrentEpisode || 1);
    const eps = this.hydraSeasonsData[String(curS)] || [];
    const idx = eps.indexOf(curE);
    if (idx >= 0 && idx + 1 < eps.length) {
      const nextE = eps[idx + 1];
      window.showToast?.(`Next episode: S${curS} · E${nextE}`, 'info');
      this.openHydraTitle({ url: this.hydraItemUrl, title: this.hydraItemTitle }, { season: curS, episode: nextE });
      return true;
    }
    const seasonKeys = Object.keys(this.hydraSeasonsData).map(Number).sort((a, b) => a - b);
    const sIdx = seasonKeys.indexOf(curS);
    if (sIdx >= 0 && sIdx + 1 < seasonKeys.length) {
      const nextS = seasonKeys[sIdx + 1];
      const nextEps = this.hydraSeasonsData[String(nextS)] || [1];
      const nextE = nextEps[0] || 1;
      window.showToast?.(`Next season: S${nextS} · E${nextE}`, 'info');
      this.openHydraTitle({ url: this.hydraItemUrl, title: this.hydraItemTitle }, { season: nextS, episode: nextE });
      return true;
    }
    return false;
  }

  _mountHydraNativeStream(streamInfo, options = {}) {
    if (!this.video || !streamInfo?.proxiedUrl) return false;
    this._ensureHydraNativeSeekBound();
    this.hydraActiveEmbedUrl = streamInfo.embedUrl || this.hydraActiveEmbedUrl;
    this.isPlayingHydraNative = true;

    if (this.hls) {
      try { this.hls.destroy(); } catch (e) {}
      this.hls = null;
    }
    if (this.youtubeIframe) {
      this.youtubeIframe.src = '';
      this.youtubeIframe.style.display = 'none';
      this.youtubeIframe.removeAttribute('sandbox');
    }
    if (this.modalContainer) {
      this.modalContainer.classList.remove('has-hydra-iframe-active');
      this.modalContainer.classList.add('has-hydrahd-active', 'has-hydra-native-active');
    }

    const extBadge = document.getElementById('local-seek-ext-badge');
    const titleEl = document.getElementById('local-seek-title');
    const techEl = document.getElementById('local-seek-tech-info');
    const queueEl = document.getElementById('local-queue-pos');
    if (extBadge) extBadge.textContent = 'CINEMA';
    if (titleEl) titleEl.textContent = this.hydraItemTitle || 'HydraHD Cinema';
    if (techEl) techEl.textContent = streamInfo.serverName ? `${streamInfo.serverName} • Ad-Free Native` : 'Ad-Free Native';
    if (queueEl) {
      queueEl.textContent = this.hydraMediaType === 'series'
        ? `S${this.hydraCurrentSeason || 1} · E${this.hydraCurrentEpisode || 1}`
        : 'HD';
    }

    this.video.style.display = 'block';
    this.video.controls = false;
    this.video.volume = this.savedVolume ?? 1;
    this.video.muted = Boolean(this.isUserMuted);
    this.video.onended = () => {
      if (this.isPlayingHydraNative) this._advanceHydraNextEpisode();
    };

    const fallbackToIframe = () => {
      if (!this.isPlayingHydraNative) return;
      this.isPlayingHydraNative = false;
      if (streamInfo.embedUrl) {
        this._mountHydraEmbed(streamInfo.embedUrl, options);
      }
    };

    const playUrl = streamInfo.proxiedUrl;
    const isHls = streamInfo.type !== 'mp4' && typeof Hls !== 'undefined' && Hls.isSupported();
    if (isHls) {
      this.hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        manifestLoadingTimeOut: 10000,
        fragLoadingTimeOut: 15000,
      });
      this.hls.loadSource(playUrl);
      this.hls.attachMedia(this.video);
      this.hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (this.loader) this.loader.classList.add('hidden');
        this.video.play().catch(() => {});
        this.updatePlayPauseUI?.();
      });
      this.hls.on(Hls.Events.ERROR, (ev, data) => {
        if (data?.fatal) fallbackToIframe();
      });
    } else {
      this.video.src = playUrl;
      this.video.onloadeddata = () => {
        if (this.loader) this.loader.classList.add('hidden');
      };
      this.video.onerror = () => fallbackToIframe();
      this.video.play().catch(() => {});
      this.updatePlayPauseUI?.();
    }

    const tickerTime = document.getElementById('theater-ticker-time');
    if (tickerTime) tickerTime.textContent = '🎬 Native IVTV Player';
    if (typeof this.resetControlsTimer === 'function') {
      this.resetControlsTimer(4200);
    }
    return true;
  }

  async _playHydraServer(embedUrl, serverName = 'Cinema', options = {}) {
    this.hydraActiveEmbedUrl = embedUrl;
    if (this.loader) this.loader.classList.remove('hidden');
    if (this.youtubeIframe) this.youtubeIframe.style.display = 'none';

    try {
      const res = await fetch(`/api/hydra/stream?url=${encodeURIComponent(embedUrl)}`);
      const streamData = await res.json();
      if (streamData?.success && streamData?.proxiedUrl) {
        this._mountHydraNativeStream({
          proxiedUrl: streamData.proxiedUrl,
          type: streamData.type || 'hls',
          embedUrl,
          serverName
        }, options);
        return true;
      }
    } catch (e) {}

    this._mountHydraEmbed(embedUrl, options);
    return false;
  }

  _mountHydraEmbed(embedUrl, options = {}) {
    this.hydraActiveEmbedUrl = embedUrl;
    this.isPlayingHydraNative = false;
    if (this.hls) {
      try { this.hls.destroy(); } catch (e) {}
      this.hls = null;
    }
    if (this.video) {
      this.video.onended = null;
      try { this.video.pause(); this.video.removeAttribute('src'); this.video.load(); } catch (e) {}
      this.video.style.display = 'none';
    }
    if (this.modalContainer) {
      this.modalContainer.classList.remove('has-hydra-native-active');
      this.modalContainer.classList.add('has-hydrahd-active', 'has-hydra-iframe-active');
    }
    const useSandbox = Boolean(this.hydraShieldEnabled) && !this._isHydraSandboxHostile(embedUrl);
    if (this.loader) this.loader.classList.add('hidden');
    if (this.youtubeIframe) {
      this.youtubeIframe.classList.remove('crop-channel5-nav', 'crop-channel4-nav');
      this.youtubeIframe.classList.add('aspect-stretch');
      this.youtubeIframe.setAttribute('scrolling', 'yes');
      this.youtubeIframe.style.overflow = 'auto';
      this.youtubeIframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      this.youtubeIframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
      this.youtubeIframe.setAttribute('allowfullscreen', 'true');
      if (useSandbox) {
        this.youtubeIframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-presentation');
      } else {
        this.youtubeIframe.removeAttribute('sandbox');
      }
      this.youtubeIframe.onload = null;
      this.youtubeIframe.style.display = 'block';
      this.youtubeIframe.src = embedUrl;
    }
    const tickerTime = document.getElementById('theater-ticker-time');
    if (tickerTime) tickerTime.textContent = useSandbox ? '🛡 Ad Shield ON' : 'Direct Frame';
  }

  async openHydraTitle(itemOrUrl, options = {}) {
    const item = typeof itemOrUrl === 'string' ? { url: itemOrUrl, title: options.label || 'HydraHD Cinema' } : (itemOrUrl || {});
    const targetUrl = String(item.url || 'https://hydrahd.gd/').trim();
    const season = Number(options.season || 1);
    const episode = Number(options.episode || 1);

    this.hydraItemUrl = targetUrl;
    this.hydraItemTitle = item.title || 'HydraHD Cinema';
    this.hydraCurrentSeason = season;
    this.hydraCurrentEpisode = episode;
    this.hydraHdUrl = targetUrl;

    this._prepareHydraTheaterShell(this.hydraItemTitle, targetUrl);
    if (this.loader) this.loader.classList.remove('hidden');
    if (this.youtubeIframe) this.youtubeIframe.style.display = 'none';

    const serverSelect = document.getElementById('theater-hydra-server-select');
    const seasonSelect = document.getElementById('theater-hydra-season-select');
    const episodeSelect = document.getElementById('theater-hydra-episode-select');
    if (serverSelect) serverSelect.style.display = 'none';
    if (seasonSelect) seasonSelect.style.display = 'none';
    if (episodeSelect) episodeSelect.style.display = 'none';

    try {
      const params = new URLSearchParams({
        url: targetUrl,
        season: String(season),
        episode: String(episode)
      });
      const res = await fetch(`/api/hydra/resolve?${params.toString()}`);
      const data = await res.json();
      const servers = Array.isArray(data?.servers) ? data.servers : [];

      if (data?.title) {
        this.hydraItemTitle = data.title;
        const tickerTitle = document.getElementById('theater-ticker-title');
        if (tickerTitle) {
          tickerTitle.textContent = data.type === 'series'
            ? `${data.title} — S${season} · E${episode}`
            : data.title;
        }
      }

      if (serverSelect && servers.length) {
        serverSelect.innerHTML = servers.map((s) =>
          `<option value="${String(s.url).replace(/"/g, '&quot;')}">${s.name}</option>`
        ).join('');
        serverSelect.style.display = 'inline-block';
      }

      if (data?.type === 'series' && data?.seasons && Object.keys(data.seasons).length) {
        const seasonKeys = Object.keys(data.seasons).map(Number).sort((a, b) => a - b);
        if (seasonSelect) {
          seasonSelect.innerHTML = seasonKeys.map((sn) =>
            `<option value="${sn}" ${sn === season ? 'selected' : ''}>Season ${sn}</option>`
          ).join('');
          seasonSelect.style.display = 'inline-block';
        }
        const eps = data.seasons[String(season)] || data.seasons[String(seasonKeys[0])] || [1];
        if (episodeSelect) {
          episodeSelect.innerHTML = eps.map((ep) =>
            `<option value="${ep}" ${ep === episode ? 'selected' : ''}>Ep ${ep}</option>`
          ).join('');
          episodeSelect.style.display = 'inline-block';
        }
      }

      this.hydraMediaType = data?.type || 'movie';
      this.hydraSeasonsData = data?.seasons || null;

      if (servers.length) {
        const usedNative = await this._playHydraServer(servers[0].url, servers[0].name, options);
        if (!options.silentToast && window.showToast) {
          window.showToast(
            usedNative
              ? `🎬 Playing ${this.hydraItemTitle} in IVTV Player (${servers[0].name})`
              : `🍿 Playing ${this.hydraItemTitle} (${servers[0].name})`,
            'success'
          );
        }
      } else {
        if (this.loader) this.loader.classList.add('hidden');
        if (this.errorOverlay) this.errorOverlay.classList.remove('hidden');
        window.showToast?.('No embed servers found for this title — try opening in Tab.', 'error');
      }
    } catch (err) {
      if (this.loader) this.loader.classList.add('hidden');
      if (this.errorOverlay) this.errorOverlay.classList.remove('hidden');
      window.showToast?.('Failed to resolve HydraHD stream.', 'error');
    }
  }

  openHydraHD(targetUrl = 'https://hydrahd.gd/', options = {}) {
    let cleanUrl = String(targetUrl || 'https://hydrahd.gd/').trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      cleanUrl = 'https://' + cleanUrl.replace(/^\/+/, '');
    }
    if (options.forceShield !== undefined) {
      this.hydraShieldEnabled = Boolean(options.forceShield);
      try { localStorage.setItem('ivtv_hydra_shield_v3', this.hydraShieldEnabled ? '1' : '0'); } catch (e) {}
    }

    if (/hydrahd\.gd\/(movie|watchseries)\//i.test(cleanUrl)) {
      this.openHydraTitle({ url: cleanUrl, title: options.label || 'HydraHD Cinema' }, options);
      return;
    }

    // For HydraHD root/browse URLs, jump to the native Cinema Search & Poster Hub
    if (this.isOpen) this.close?.();
    document.getElementById('movies-hub-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => document.getElementById('hydra-search-input')?.focus(), 350);
  }

  ensureYouTubeMessageBridge() {
    if (this._ytBridgeBound) return;
    this._ytBridgeBound = true;

    window.addEventListener('message', (e) => {
      if (!this.isPlayingYouTube || this.ytUsingNativeStream) return;
      if (!e.origin || (!e.origin.includes('youtube.com') && !e.origin.includes('youtube-nocookie.com'))) return;

      let payload = e.data;
      if (typeof payload === 'string') {
        try { payload = JSON.parse(payload); } catch (err) { return; }
      }
      if (!payload || typeof payload !== 'object') return;

      // 1. Instant "Video Unavailable" / Embed Blocked Error (2, 5, 100, 101, 150, 153) -> Native 1080p HD Stream Fallback!
      if (payload.event === 'onError' && this.currentYouTubeItem) {
        console.info('[IVTV Hybrid YT] Embed error', payload.info, '-> switching to Direct HD Stream for', this.currentYouTubeItem.videoId);
        this.playYouTubeNativeStream(this.currentYouTubeItem, true);
        return;
      }

      // 2. Track Ended (state === 0) -> Auto-advance to next track in playlist queue!
      const stateVal = payload.event === 'onStateChange'
        ? payload.info
        : (payload.event === 'infoDelivery' && payload.info && typeof payload.info.playerState === 'number'
            ? payload.info.playerState
            : null);

      if (stateVal === 0 && Array.isArray(this.ytQueue) && this.ytQueue.length > 1) {
        if (this._lastYtEndedVid !== this.currentYouTubeItem?.videoId) {
          this._lastYtEndedVid = this.currentYouTubeItem?.videoId;
          this.stepYouTubeQueue(1);
        }
      } else if (stateVal === 1) {
        this._ytIframePaused = false;
        this._lastYtEndedVid = null;
        this.updatePlayPauseUI(true);
      } else if (stateVal === 2) {
        this._ytIframePaused = true;
        this.updatePlayPauseUI(false);
      }
    });
  }

  stepYouTubeQueue(step = 1) {
    if (!Array.isArray(this.ytQueue) || !this.ytQueue.length) return false;
    const len = this.ytQueue.length;
    this.ytQueueIndex = ((this.ytQueueIndex || 0) + step + len) % len;
    const nextItem = this.ytQueue[this.ytQueueIndex];
    if (!nextItem) return false;
    if (window.ivtvYouTube) window.ivtvYouTube.addRecent(nextItem);
    this.openYouTubeVideo(nextItem, {
      queue: this.ytQueue,
      queueIndex: this.ytQueueIndex,
      queueTitle: this.ytQueueTitle || 'Playlist'
    });
    return true;
  }

  async playYouTubeNativeStream(item, isAutoFallback = false) {
    if (!item || !item.videoId) return;

    const directBtn = document.getElementById('theater-yt-direct-btn');
    if (directBtn) {
      directBtn.innerHTML = '<span>⚡ Resolving HD…</span>';
    }
    if (isAutoFallback && this.loader) {
      this.loader.classList.remove('hidden');
    }

    try {
      const res = await fetch(`/api/youtube/stream?v=${encodeURIComponent(item.videoId)}`);
      const data = await res.json();
      if (!data || !data.success || (!data.hlsUrl && !data.directUrl && !data.audioUrl)) {
        if (this.loader) this.loader.classList.add('hidden');
        if (!isAutoFallback) {
          // Keep existing YouTube iframe playing cleanly if manual Direct switch wasn't available
          if (directBtn) directBtn.innerHTML = '<span>⚡ Direct HD</span>';
          if (window.showToast) window.showToast('Keeping embedded YouTube player for this stream', 'info');
          return;
        }
        // Auto-fallback on Error 150: if track itself is deleted/unavailable, skip to next queued song!
        if (Array.isArray(this.ytQueue) && this.ytQueue.length > 1) {
          if (window.showToast) window.showToast(`Skipping unavailable track: ${item.title || item.videoId}`, 'info');
          setTimeout(() => this.stepYouTubeQueue(1), 350);
        } else if (window.showToast) {
          window.showToast('This video is unavailable from YouTube', 'info');
        }
        return;
      }

      // Stream resolved! Now transition cleanly from iframe to native HTML5 <video>
      this.ytUsingNativeStream = true;
      if (this.youtubeIframe) {
        this.youtubeIframe.src = '';
        this.youtubeIframe.style.display = 'none';
      }
      if (this.modalContainer) {
        this.modalContainer.classList.remove('has-iframe-active');
      }
      if (directBtn) {
        directBtn.innerHTML = '<span>⚡ Direct HD Active</span>';
      }

      if (data.title && (!item.title || item.title.startsWith('YouTube ('))) {
        item.title = data.title;
        const tickerTitle = document.getElementById('theater-ticker-title');
        const hudTitle = document.getElementById('broadcast-hud-title');
        if (tickerTitle) tickerTitle.textContent = data.title;
        if (hudTitle) hudTitle.textContent = data.title;
      }
      if (data.author && (!item.channel || item.channel === 'YouTube')) {
        item.channel = data.author;
        const bottomName = document.getElementById('theater-bottom-channel-name');
        if (bottomName) bottomName.textContent = data.author;
      }

      if (this.hls) {
        try { this.hls.destroy(); } catch (e) {}
        this.hls = null;
      }

      if (this.video) {
        this.video.style.display = 'block';
        this.video.controls = false;
        this.video.muted = this.isUserMuted;
        this.video.volume = this.savedVolume;
        this.video.onended = () => {
          if (this.isPlayingYouTube && Array.isArray(this.ytQueue) && this.ytQueue.length > 1) {
            this.stepYouTubeQueue(1);
          }
        };

        if (data.hlsUrl && window.Hls && window.Hls.isSupported()) {
          const hls = new window.Hls({ enableWorker: true, lowLatencyMode: false });
          this.hls = hls;
          hls.loadSource(data.hlsUrl);
          hls.attachMedia(this.video);
          hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
            if (this.loader) this.loader.classList.add('hidden');
            this.video.play().catch(() => {});
          });
          hls.on(window.Hls.Events.ERROR, (_ev, errData) => {
            if (errData && errData.fatal && data.directUrl) {
              try { hls.destroy(); } catch (e) {}
              this.hls = null;
              this.video.src = data.directUrl;
              this.video.play().catch(() => {});
              if (this.loader) this.loader.classList.add('hidden');
            }
          });
        } else {
          this.video.src = data.directUrl || data.hlsUrl || data.audioUrl;
          this.video.onloadeddata = () => {
            if (this.loader) this.loader.classList.add('hidden');
          };
          this.video.play().catch(() => {});
          if (this.loader) setTimeout(() => this.loader.classList.add('hidden'), 600);
        }
      }

      if (isAutoFallback && window.showToast) {
        window.showToast(`⚡ Direct HD Stream: ${item.title || 'Playing'}`, 'success');
      }
    } catch (err) {
      if (this.loader) this.loader.classList.add('hidden');
      if (Array.isArray(this.ytQueue) && this.ytQueue.length > 1) {
        setTimeout(() => this.stepYouTubeQueue(1), 400);
      }
    }
  }

  openYouTubeVideo(item, queueContext = null) {
    if (!item || (!item.videoId && !item.playlistId)) return;

    // Never send raw playlist-only items (like list=LM) to iframe videoseries — resolve real tracks first!
    if (!item.videoId && item.playlistId && window.ivtvYouTube) {
      window.ivtvYouTube.openPlaylistById(item.playlistId, item.title || 'Playlist', true, false);
      return;
    }

    this.ensureYouTubeMessageBridge();

    // Update queue context if provided, or keep single-item state
    if (queueContext && Array.isArray(queueContext.queue) && queueContext.queue.length > 0) {
      this.ytQueue = queueContext.queue;
      this.ytQueueIndex = typeof queueContext.queueIndex === 'number' ? queueContext.queueIndex : 0;
      this.ytQueueTitle = queueContext.queueTitle || 'Playlist';
    } else if (!queueContext) {
      this.ytQueue = [item];
      this.ytQueueIndex = 0;
      this.ytQueueTitle = '';
    }

    this.isPlayingYouTube = true;
    this.isPlayingLocalMedia = false;
    this.isPlayingHydraHD = false;
    this.isPlayingHydraNative = false;
    if (this.video) {
      this.video.onended = null;
    }
    this.isPlayingHydraNative = false;
    window.ivtvLocalPlayer?.deactivate?.();
    if (this.modalContainer) {
      this.modalContainer.classList.remove('has-local-media-active', 'has-hydrahd-active', 'has-hydra-native-active', 'has-hydra-iframe-active');
    }
    const hydraToolbar = document.getElementById('theater-hydra-toolbar');
    if (hydraToolbar) hydraToolbar.style.display = 'none';
    if (this.youtubeIframe) {
      this.youtubeIframe.setAttribute('scrolling', 'no');
      this.youtubeIframe.style.overflow = '';
    }
    this.ytUsingNativeStream = false;
    this._ytIframePaused = false;
    this._lastYtEndedVid = null;
    this.currentYouTubeItem = item;

    // Stop any running HLS / native video / Radio stream cleanly
    if (this.hls) {
      try { this.hls.destroy(); } catch (e) {}
      this.hls = null;
    }
    if (window.ivtvRadio && window.ivtvRadio.isPlaying && typeof window.ivtvRadio.stopPlayback === 'function') {
      window.ivtvRadio.stopPlayback();
    }
    if (this.video) {
      this.video.onended = null;
      try {
        this.video.pause();
        this.video.removeAttribute('src');
        this.video.load();
      } catch (e) {}
      this.video.style.display = 'none';
    }
    if (this.loader) this.loader.classList.add('hidden');
    if (this.errorOverlay) this.errorOverlay.classList.add('hidden');

    const title = item.title || 'YouTube Video';
    const channelName = item.channel || 'YouTube';
    const vid = item.videoId;
    const originParam = encodeURIComponent(window.location.origin);

    const embedUrl =
      `https://www.youtube.com/embed/${encodeURIComponent(vid)}` +
      `?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${originParam}`;

    // Header actions: Direct 1080p HD Switcher + Optional Open YouTube Music
    const c4HeaderBtn = document.getElementById('theater-c4-live-btn');
    if (c4HeaderBtn) c4HeaderBtn.style.display = 'none';

    const directBtn = document.getElementById('theater-yt-direct-btn');
    if (directBtn) {
      directBtn.style.display = 'inline-flex';
      directBtn.innerHTML = '<span>⚡ Direct HD</span>';
      directBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.ytUsingNativeStream) {
          this.playYouTubeNativeStream(item, false);
          if (window.showToast) window.showToast('Switched to IVTV Direct 1080p HD Stream (Audio Booster enabled)', 'success');
        }
      };
    }

    const ytmHeaderBtn = document.getElementById('theater-ytm-live-btn');
    if (ytmHeaderBtn) {
      if (item.isYouTubeMusic || this.ytQueueTitle === 'Liked Music') {
        const targetYtmUrl = `https://music.youtube.com/watch?v=${encodeURIComponent(vid)}`;
        ytmHeaderBtn.href = targetYtmUrl;
        ytmHeaderBtn.style.display = 'inline-flex';
        ytmHeaderBtn.onclick = (e) => {
          e.preventDefault();
          window.ivtvYouTube?.openYouTubeMusicWindow?.(targetYtmUrl);
        };
      } else {
        ytmHeaderBtn.style.display = 'none';
      }
    }

    if (this.youtubeIframe) {
      this.youtubeIframe.classList.remove('crop-channel5-nav', 'crop-channel4-nav');
      this.youtubeIframe.classList.add('aspect-stretch');
      this.youtubeIframe.removeAttribute('sandbox');
      this.youtubeIframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      this.youtubeIframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen');
      this.youtubeIframe.setAttribute('allowfullscreen', 'true');
      this.youtubeIframe.onload = () => {
        try {
          this.youtubeIframe.contentWindow?.postMessage(
            JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
            '*'
          );
        } catch (err) {}
      };
      this.youtubeIframe.style.display = 'block';
      this.youtubeIframe.src = embedUrl;
    }

    // Update theater metadata & HUD to show YouTube / Queue playback
    this.engineMode = 'embed';
    this.updatePlayPauseUI(true);
    if (this.modalContainer) {
      this.modalContainer.classList.add('has-iframe-active');
      this.modalContainer.classList.remove('controls-hidden');
    }

    const queueBadge = (this.ytQueue && this.ytQueue.length > 1)
      ? `${this.ytQueueTitle || 'QUEUE'} (${this.ytQueueIndex + 1}/${this.ytQueue.length})`
      : 'YOUTUBE';
    const nextTrack = (this.ytQueue && this.ytQueue.length > 1)
      ? this.ytQueue[(this.ytQueueIndex + 1) % this.ytQueue.length]
      : null;

    const ytSvg = `<svg width="28" height="28" viewBox="0 0 24 24" fill="#ff4d4f"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>`;
    const bottomLogo = document.getElementById('theater-bottom-channel-logo');
    const bottomNum = document.getElementById('theater-bottom-channel-num');
    const bottomName = document.getElementById('theater-bottom-channel-name');
    const tickerTitle = document.getElementById('theater-ticker-title');
    const tickerTime = document.getElementById('theater-ticker-time');
    const tickerNext = document.getElementById('theater-ticker-next');
    const hudLogo = document.getElementById('broadcast-hud-logo');
    const hudTime = document.getElementById('broadcast-hud-time');
    const hudTitle = document.getElementById('broadcast-hud-title');
    const hudSub = document.getElementById('broadcast-hud-sub');

    if (bottomLogo) bottomLogo.innerHTML = ytSvg;
    if (bottomNum) bottomNum.textContent = queueBadge;
    if (bottomName) bottomName.textContent = channelName;
    if (tickerTitle) tickerTitle.textContent = title;
    if (tickerTime) tickerTime.textContent = item.isLive ? 'LIVE' : (item.duration || 'YouTube');
    if (tickerNext) {
      tickerNext.textContent = nextTrack
        ? `${nextTrack.title} (${nextTrack.channel || 'Up Next'})`
        : 'Press ▲ for Quick Surf or PAGE ^/v to switch';
    }
    if (hudLogo) hudLogo.innerHTML = ytSvg;
    if (hudTime) hudTime.textContent = item.isLive ? 'YOUTUBE LIVE' : queueBadge;
    if (hudTitle) hudTitle.textContent = title;
    if (hudSub) hudSub.textContent = channelName;

    if (this.modal) {
      this.modal.classList.add('active');
    }
    this.isOpen = true;
    document.body.classList.add('theater-active');
    document.body.style.overflow = 'hidden';

    const surfDrawer = document.getElementById('theater-surf-drawer');
    if (surfDrawer && !surfDrawer.classList.contains('collapsed')) {
      this.renderInPlayerSurfList();
    }
  }

  cycleTheaterTheme() {
    const order = ['hulu', 'itvx', 'apple', 'classic'];
    const next = order[(order.indexOf(this.theaterTheme) + 1) % order.length];
    this.applyTheaterTheme(next, true);
  }

  applyTheaterTheme(theme, showNotice = false) {
    const valid = ['hulu', 'itvx', 'apple', 'classic'];
    const chosen = valid.includes(theme) ? theme : 'hulu';
    this.theaterTheme = chosen;
    try { localStorage.setItem('ivtv_theater_theme', chosen); } catch (e) {}

    if (this.modal) {
      this.modal.setAttribute('data-theater-theme', chosen);
    }

    // Re-render side guide so theme-specific card layouts (e.g. ITVX right-hand rows) update immediately
    if (this.isSideGuideOpen) {
      this.renderSideGuideList();
    }

    const labels = {
      hulu: { short: 'Hulu', full: 'Hulu Broadcast' },
      itvx: { short: 'ITVX', full: 'ITVX Dark' },
      apple: { short: 'Apple', full: 'Apple Cinema Glass' },
      classic: { short: 'Classic', full: 'IVTV Classic' }
    };
    const labelEl = document.getElementById('theater-theme-label');
    if (labelEl) labelEl.textContent = labels[chosen].short;
    const btnEl = document.getElementById('theater-theme-btn');
    if (btnEl) btnEl.title = `Theater Theme: ${labels[chosen].full} (Press T to switch)`;

    if (showNotice && window.showToast) {
      window.showToast(`Theater Theme: ${labels[chosen].full}`, 'info');
    }
  }

  showOfflineOverlay() {
    if (this.loader) this.loader.classList.add('hidden');
    if (this.errorOverlay) {
      this.errorOverlay.classList.remove('hidden');
      const icon = document.getElementById('theater-error-icon');
      const title = document.getElementById('theater-error-title');
      const desc = document.getElementById('theater-error-desc');
      const switchBtn = document.getElementById('theater-error-switch-btn');
      const guideBtn = document.getElementById('theater-error-guide-btn');
      const extBtn = document.getElementById('theater-error-external-btn');
      const retryBtn = document.getElementById('theater-error-retry-btn');

      if (icon) {
        icon.innerHTML = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"/><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/><path d="M10.71 5.05A16 16 0 0 1 22.58 9"/><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>`;
      }
      if (title) title.textContent = 'Offline Mode Active';
      if (desc) desc.textContent = 'Live video streams require an active internet connection. Your complete 24-hour EPG TV Guide, saved Watchlist, and channel catalog remain fully functional offline.';
      if (switchBtn) switchBtn.style.display = 'none';
      if (extBtn) extBtn.style.display = 'none';
      if (guideBtn) {
        guideBtn.style.display = 'inline-block';
        guideBtn.onclick = () => {
          this.closePlayer();
          if (window.UIControllerInstance) {
            window.UIControllerInstance.openTVGuide();
          }
        };
      }
      if (retryBtn) {
        retryBtn.textContent = 'Check Connection';
        retryBtn.onclick = () => {
          if (navigator.onLine) {
            this.resetErrorOverlayUI();
            this.reloadStream();
          } else {
            window.showToast('Currently offline — connect to the internet to resume stream', 'info');
          }
        };
      }
    }
  }

  resetErrorOverlayUI() {
    const icon = document.getElementById('theater-error-icon');
    const title = document.getElementById('theater-error-title');
    const desc = document.getElementById('theater-error-desc');
    const switchBtn = document.getElementById('theater-error-switch-btn');
    const guideBtn = document.getElementById('theater-error-guide-btn');
    const extBtn = document.getElementById('theater-error-external-btn');
    const retryBtn = document.getElementById('theater-error-retry-btn');

    if (icon) {
      icon.innerHTML = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1"/></svg>`;
    }
    if (title) title.textContent = 'Live Stream Connecting...';
    if (desc) desc.textContent = 'If direct HD playback is slow to connect or throttled by your ISP, switch to the Mirror Player for instant broadcast.';
    if (switchBtn) switchBtn.style.display = 'inline-block';
    if (extBtn) extBtn.style.display = 'inline-block';
    if (extBtn) extBtn.textContent = '↗ Broadcaster Feed';
    if (guideBtn) guideBtn.style.display = 'none';
    if (retryBtn) {
      retryBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg> <span>Retry Direct</span>`;
      retryBtn.onclick = () => {
        if (this.errorOverlay) this.errorOverlay.classList.add('hidden');
        this.reloadStream();
      };
    }
  }

  isHomepageFallbackUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    try {
      const parsed = new URL(trimmed, window.location.origin);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const path = (parsed.pathname || '/').replace(/\/+$/, '') || '/';
      const homepageDomains = new Set([
        'hbo.com', 'cinemax.com', 'nationalgeographic.com', 'amc.com',
        'aetv.com', 'ahctv.com', 'antennatv.tv', 'axs.tv', 'bbcamerica.com',
        'cc.com', 'discovery.com', 'eonline.com', 'foodnetwork.com',
        'freeform.com', 'fxnetworks.com', 'hallmarkchannel.com', 'hgtv.com',
        'history.com', 'ifc.com', 'investigationdiscovery.com', 'mylifetime.com',
        'msnbc.com', 'mtv.com', 'paramountnetwork.com', 'pbs.org',
        'sciencechannel.com', 'syfy.com', 'tbs.com', 'tlc.com',
        'tntdrama.com', 'travelchannel.com', 'trutv.com', 'usanetwork.com',
        'vh1.com', 'wetv.com', 'cnn.com'
      ]);
      if (homepageDomains.has(host) && (path === '/' || path === '')) {
        return true;
      }
      if (host === 'hbo.com' || host.endsWith('.hbo.com') || host === 'cinemax.com') {
        return true;
      }
    } catch (e) { }
    return false;
  }

  isDirectOnlyChannel(ch) {
    if (!ch) return false;
    if (ch.directOnly) return true;
    const id = (ch.id || ch.slug || '').toLowerCase();
    if (id.startsWith('hbo') || id.startsWith('cinemax')) return true;
    return false;
  }

  updateItalyModeUI() {
    const isOn = Boolean(this.italyMode);
    const theaterBtn = document.getElementById('theater-italy-mode-btn');
    const theaterLabel = document.getElementById('theater-italy-mode-label');
    if (theaterBtn) {
      theaterBtn.classList.toggle('active', isOn);
      theaterBtn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    }
    if (theaterLabel) {
      theaterLabel.textContent = isOn ? 'ON' : 'OFF';
    }

    const burgerBtn = document.getElementById('burger-italy-mode-btn');
    const burgerBadge = document.getElementById('burger-italy-mode-badge');
    if (burgerBtn) {
      burgerBtn.classList.toggle('active', isOn);
      burgerBtn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    }
    if (burgerBadge) {
      burgerBadge.textContent = isOn ? 'ON' : 'OFF';
      burgerBadge.style.color = isOn ? 'var(--accent-neon, #00ff88)' : 'var(--text-muted, #94a3b8)';
    }
  }

  async syncItalyModeFromServer() {
    try {
      const res = await fetch('/api/settings/italy-mode');
      if (!res.ok) return;
      const data = await res.json();
      if (data && typeof data.enabled === 'boolean') {
        this.italyMode = data.enabled;
        localStorage.setItem('ivtv_italy_mode', String(this.italyMode));
        this.updateItalyModeUI();
      }
    } catch (e) { }
  }

  async setItalyMode(enabled, { syncServer = true, reload = true } = {}) {
    const next = Boolean(enabled);
    this.italyMode = next;
    localStorage.setItem('ivtv_italy_mode', String(next));
    this.updateItalyModeUI();
    if (this.streamCache) {
      this.streamCache.clear();
    }

    if (syncServer) {
      try {
        await fetch('/api/settings/italy-mode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: next })
        });
      } catch (e) { }
    }

    window.showToast(
      next ? '🇮🇹 Italy Mode ON — Streams optimized for Italy' : 'Italy Mode OFF',
      next ? 'success' : 'info'
    );

    if (reload && this.isOpen && this.currentChannel && !this.isPlayingHydraHD && !this.isPlayingYouTube) {
      this.playChannel(this.currentChannel.id);
    }
  }

  showDirectOnlyErrorOverlay(message = 'Direct HD stream is temporarily unavailable or buffering.') {
    if (this.loader) this.loader.classList.add('hidden');
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    const title = document.getElementById('theater-error-title');
    const desc = document.getElementById('theater-error-desc');
    const switchBtn = document.getElementById('theater-error-switch-btn');
    const extBtn = document.getElementById('theater-error-external-btn');
    const guideBtn = document.getElementById('theater-error-guide-btn');
    const retryBtn = document.getElementById('theater-error-retry-btn');

    if (title) title.textContent = `${this.currentChannel?.name || 'Direct HD'} Stream Unavailable`;
    if (desc) desc.textContent = message;
    if (switchBtn) switchBtn.style.display = 'none';
    if (extBtn) extBtn.style.display = 'none';
    if (guideBtn) {
      guideBtn.style.display = 'inline-block';
      guideBtn.textContent = 'Next Channel →';
      guideBtn.onclick = () => {
        if (this.errorOverlay) this.errorOverlay.classList.add('hidden');
        this.zapChannel(1);
      };
    }
    if (retryBtn) {
      retryBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg> <span>Retry Direct HD</span>`;
      retryBtn.onclick = () => {
        if (this.errorOverlay) this.errorOverlay.classList.add('hidden');
        this.reloadStream();
      };
    }
    if (this.errorOverlay) {
      this.errorOverlay.classList.remove('hidden');
    }
  }

  async playChannel(channelId) {
    this.resetErrorOverlayUI();
    if (!navigator.onLine) {
      this.showOfflineOverlay();
      return;
    }

    const reqSeq = ++this.streamRequestSeq;
    if (this.streamFetchController) {
      try { this.streamFetchController.abort(); } catch (e) { }
      this.streamFetchController = null;
    }

    if (this.loader) {
      this.loader.classList.remove('hidden');
    }
    if (this.errorOverlay) {
      this.errorOverlay.classList.add('hidden');
    }
    this.hideUnmuteBadge();
    this.fatalErrorCount = 0;
    this.consecutiveStallCount = 0;
    this.lastStallTime = 0;
    this.stopWatchTicker();

    // Track accurate view event
    if (window.ivtvStorage && typeof window.ivtvStorage.trackChannelView === 'function') {
      window.ivtvStorage.trackChannelView(channelId);
    }

    // Destroy existing Hls instance and detach previous video listeners/source immediately
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    if (this.video) {
      if (this._onRenderSuccessBound) {
        this.video.removeEventListener('timeupdate', this._onRenderSuccessBound);
        this.video.removeEventListener('playing', this._onRenderSuccessBound);
        this._onRenderSuccessBound = null;
      }
      try {
        this.video.pause();
        this.video.removeAttribute('src');
        this.video.load();
      } catch (e) { }
    }
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }

    const chObj = (window.IVTV_DATA && window.IVTV_DATA.channels.find(c => c.id === channelId)) || this.currentChannel;
    if (this.isDirectOnlyChannel(chObj)) {
      this.engineMode = 'direct';
    }

    // If user explicitly chose Mirror Player engine (on non-Direct-only channels)
    if (this.engineMode === 'mirror') {
      this.loadEmbedMirror(channelId);
      return;
    }

    // Reset backup failover state
    this.hasTriedBackup = false;
    this.backupStreamUrl = '';

    // Direct HD Native Video + Hls.js Mode
    this.setEngineUI('direct', 'Direct HD');
    if (this.modalContainer) {
      this.modalContainer.classList.remove('has-iframe-active');
    }
    if (this.youtubeIframe) {
      this.youtubeIframe.src = '';
      this.youtubeIframe.style.display = 'none';
      this.youtubeIframe.classList.remove('crop-channel5-nav', 'crop-channel4-nav');
    }
    if (this.video) {
      this.video.style.display = 'block';
    }

    // Fast-failover watchdog: 3.5s for US / HBO / Direct-only channels, 6.5s otherwise
    const isFastFailoverChannel = (chObj && chObj.category === 'US TV') || this.isDirectOnlyChannel(chObj);
    const watchdogMs = isFastFailoverChannel ? 3500 : 6500;
    this.watchdogTimer = setTimeout(() => {
      if (reqSeq !== this.streamRequestSeq) return;
      if (this.isOpen && this.engineMode === 'direct') {
        const isActuallyRendering = this.video && !this.video.paused && this.video.videoWidth > 0 && this.video.currentTime > 0.1;
        if (!isActuallyRendering) {
          console.warn(`[IVTV Player] Black screen / stalled stream detected by ${watchdogMs}ms watchdog.`);
          const ch = this.currentChannel;

          // Attempt backup server stream first whenever available
          if (this.backupStreamUrl && !this.hasTriedBackup && this.hls) {
            console.log('[IVTV Player] Watchdog: Trying Backup Server stream first...');
            this.hasTriedBackup = true;
            window.showToast('Switching to Backup Direct HD ⚡', 'info');
            const resolvedBackup = (typeof this.backupStreamUrl === 'string' && this.backupStreamUrl.startsWith('/'))
              ? (window.location.origin + this.backupStreamUrl)
              : this.backupStreamUrl;
            this.hls.loadSource(resolvedBackup);
            this.hls.startLoad();
            return;
          }

          if (this.isDirectOnlyChannel(ch)) {
            this.showDirectOnlyErrorOverlay('Direct HD stream did not start in time. You can retry or switch to the next channel.');
            return;
          }

          const fallback = this.fallbackEmbedUrl || (ch && ch.iframeUrl);
          if (!fallback || this.isHomepageFallbackUrl(fallback)) {
            console.log('[IVTV Player] Watchdog: No mirror iframe for this channel; nudging HLS buffer.');
            if (this.hls) {
              try { this.hls.startLoad(); } catch (e) {}
            }
            if (this.video) {
              this.video.play().catch(() => {});
            }
            return;
          }
          console.log('[IVTV Player] Watchdog: Auto-recovering via Mirror Player.');
          window.showToast('Stream recovered via Mirror Player ⚡', 'info');
          this.loadEmbedMirror(channelId, fallback);
        }
      }
    }, watchdogMs);

    try {
      const cacheKey = `${channelId}|${this.italyMode ? 'it' : 'std'}`;
      const cachedEntry = this.streamCache.get(cacheKey);
      let data = null;

      if (cachedEntry && (Date.now() - cachedEntry.ts) < 300000) {
        data = cachedEntry.data;
      } else {
        this.streamFetchController = new AbortController();
        const italyParam = this.italyMode ? '&italy=1' : '';
        const res = await fetch(`/api/stream?channel=${encodeURIComponent(channelId)}${italyParam}`, {
          signal: this.streamFetchController.signal
        });
        data = await res.json();
        if (data && data.success && (data.type === 'hls' || data.type === 'hls-proxy')) {
          this.streamCache.set(cacheKey, { data, ts: Date.now() });
        }
      }

      if (reqSeq !== this.streamRequestSeq) return;

      if (data && data.success && data.type === 'youtube' && data.streamUrl) {
        this.setEngineUI('youtube', 'YouTube HD');
        if (this.modalContainer) {
          this.modalContainer.classList.add('has-iframe-active');
          this.modalContainer.classList.remove('controls-hidden');
        }
        if (this.video) {
          this.video.pause();
          this.video.style.display = 'none';
        }
        if (this.youtubeIframe) {
          this.youtubeIframe.classList.remove('crop-channel5-nav', 'crop-channel4-nav');
          this.youtubeIframe.style.display = 'block';
          this.youtubeIframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-forms allow-fullscreen');
          this.youtubeIframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen');
          this.youtubeIframe.setAttribute('allowfullscreen', 'true');
          this.youtubeIframe.src = data.streamUrl;
        }
        setTimeout(() => {
          if (this.loader) this.loader.classList.add('hidden');
        }, 800);
        return;
      }

      if (data && data.success && (data.type === 'iframe' || data.type === 'embed') && data.streamUrl) {
        if (this.watchdogTimer) {
          clearTimeout(this.watchdogTimer);
          this.watchdogTimer = null;
        }
        this.engineMode = 'embed';
        this.fallbackEmbedUrl = data.fallbackEmbedUrl || '';
        this.setEngineUI('embed', 'Official Player');
        if (this.video) {
          this.video.pause();
          this.video.style.display = 'none';
        }
        this.loadEmbedMirror(channelId, data.streamUrl);
        return;
      }

      if (data && data.success && (data.type === 'hls' || data.type === 'hls-proxy') && data.streamUrl) {
        this.fallbackEmbedUrl = data.fallbackEmbedUrl || '';
        this.backupStreamUrl = data.backupStreamUrl || '';
        this.initHlsStream(data.streamUrl, data.channelSlug, data.currentToken, data.fallbackEmbedUrl, data.backupStreamUrl);
      } else if (this.currentChannel && this.currentChannel.directHlsUrl) {
        this.fallbackEmbedUrl = '';
        this.backupStreamUrl = '';
        const isAndroidApk = Boolean(window.AndroidYouTubeAuth);
        const hlsTarget = isAndroidApk && !this.currentChannel.directHlsUrl.startsWith('/api/')
          ? `/api/proxy/hls?url=${encodeURIComponent(this.currentChannel.directHlsUrl)}`
          : this.currentChannel.directHlsUrl;
        this.initHlsStream(hlsTarget, channelId, '', '', '');
      } else if (data && data.fallbackEmbedUrl) {
        console.log('[IVTV Player] Direct HLS unavailable, auto-switching to Mirror Player.');
        this.loadEmbedMirror(channelId, data.fallbackEmbedUrl);
      } else {
        throw new Error((data && data.error) || 'Stream lookup failed');
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (reqSeq !== this.streamRequestSeq) return;
      if (!navigator.onLine) {
        this.showOfflineOverlay();
        return;
      }
      if (this.isDirectOnlyChannel(this.currentChannel)) {
        console.warn('[IVTV Player] Direct-only API lookup error:', err);
        this.showDirectOnlyErrorOverlay('Could not reach the Direct HD stream. Please retry or switch channels.');
        return;
      }
      console.warn('[IVTV Player] API lookup error, falling back to mirror:', err);
      this.loadEmbedMirror(channelId);
    }
  }

  initHlsStream(streamUrl, slug, token, fallbackEmbedUrl, backupStreamUrl = '') {
    if (!this.video) return;

    const resolvedUrl = (typeof streamUrl === 'string' && streamUrl.startsWith('/'))
      ? (window.location.origin + streamUrl)
      : streamUrl;

    const isUsChannel = this.currentChannel?.category === 'US TV' || this.isDirectOnlyChannel(this.currentChannel);
    const isAndroidApk = Boolean(window.AndroidYouTubeAuth);

    if (window.Hls && Hls.isSupported()) {
      // Fast-start HLS tuning for snappy channel switching + smooth playback
      const hlsConfig = isUsChannel ? {
        enableWorker: !isAndroidApk,
        lowLatencyMode: false,
        startLevel: -1,
        abrEwmaDefaultEstimate: 5000000,
        startFragPrefetch: true,
        testBandwidth: false,
        backBufferLength: 20,
        maxBufferLength: 15,
        maxMaxBufferLength: 45,
        maxBufferSize: 50 * 1000 * 1000,
        liveSyncDurationCount: 2,
        liveMaxLatencyDurationCount: 6,
        liveDurationInfinity: true,
        maxBufferHole: 0.8,
        highBufferWatchdogPeriod: 2,
        nudgeOffset: 0.3,
        nudgeMaxRetry: 10,
        enableSoftwareAES: true,
        manifestLoadingTimeOut: 6000,
        manifestLoadingMaxRetry: 4,
        manifestLoadingRetryDelay: 400,
        levelLoadingTimeOut: 6000,
        levelLoadingMaxRetry: 4,
        levelLoadingRetryDelay: 400,
        fragLoadingTimeOut: 10000,
        fragLoadingMaxRetry: 5,
        fragLoadingRetryDelay: 500
      } : {
        enableWorker: true,
        lowLatencyMode: false,
        startLevel: -1,
        abrEwmaDefaultEstimate: 5000000,
        startFragPrefetch: true,
        testBandwidth: false,
        backBufferLength: 20,
        maxBufferLength: 15,
        maxMaxBufferLength: 30,
        maxBufferSize: 30 * 1000 * 1000,
        liveSyncDurationCount: 2,
        liveMaxLatencyDurationCount: 8,
        liveDurationInfinity: true,
        maxBufferHole: 0.5,
        highBufferWatchdogPeriod: 2,
        nudgeOffset: 0.2,
        nudgeMaxRetry: 8,
        enableSoftwareAES: true,
        manifestLoadingTimeOut: 6000,
        manifestLoadingMaxRetry: 4,
        manifestLoadingRetryDelay: 400,
        levelLoadingTimeOut: 6000,
        levelLoadingMaxRetry: 4,
        levelLoadingRetryDelay: 400,
        fragLoadingTimeOut: 10000,
        fragLoadingMaxRetry: 4,
        fragLoadingRetryDelay: 500
      };

      hlsConfig.enableWorker = !isAndroidApk;
      hlsConfig.enableCEA708Captions = false;
      hlsConfig.enableWebVTT = false;
      hlsConfig.enableIMSC1 = false;
      hlsConfig.renderTextTracksNatively = false;

      this.hls = new Hls(hlsConfig);
      this.hls.subtitleDisplay = false;
      this.hls.subtitleTrack = -1;
      this.disableVideoSubtitles();

      this.hls.loadSource(resolvedUrl);
      this.hls.attachMedia(this.video);

      // Verify active video decoding before dismissing loader and watchdog
      const onRenderSuccess = () => {
        if (this.video && this.video.videoWidth > 0 && this.video.currentTime > 0.1 && !this.video.paused) {
          if (this.loader) this.loader.classList.add('hidden');
          if (this.errorOverlay) this.errorOverlay.classList.add('hidden');
          if (this.watchdogTimer) {
            clearTimeout(this.watchdogTimer);
            this.watchdogTimer = null;
          }
          this.stallCount = 0;
          this.consecutiveStallCount = 0;
          this.fatalErrorCount = 0;

          if (!this.watchTimeTicker && this.isOpen) {
            this.startWatchTicker();
          }
        }
      };

      this._onRenderSuccessBound = onRenderSuccess;
      this.video.addEventListener('timeupdate', this._onRenderSuccessBound, { passive: true });
      this.video.addEventListener('playing', this._onRenderSuccessBound, { passive: true });

      const startPlayback = () => {
        if (!this.video) return;

        // Apply user's saved volume and mute preference
        this.video.volume = this.savedVolume;
        this.video.muted = this.isUserMuted;

        const playPromise = this.video.play();
        if (playPromise !== undefined) {
          playPromise.then(() => {
            // Playback started!
            this.isAutoplayMuted = false;
            this.hideUnmuteBadge();
            this.updateVolumeUI();
            this.startWatchTicker();
          }).catch((err) => {
            console.log('[IVTV Player] Autoplay restricted by browser, engaging muted play with sound badge:', err.name);
            this.isAutoplayMuted = true;
            this.video.muted = true;
            this.video.play().then(() => {
              this.showUnmuteBadge();
              this.updateVolumeUI();
              this.startWatchTicker();
            }).catch(e => console.warn('[IVTV Player] Muted play attempt notice:', e));
          });
        }
      };

      this.hls.on(Hls.Events.MANIFEST_PARSED, () => {
        startPlayback();
      });

      this.hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (event, data) => {
        if (data && data.audioTracks && data.audioTracks.length > 0) {
          if (this.hls && (this.hls.audioTrack === -1 || this.hls.audioTrack === undefined)) {
            console.log('[IVTV Player] Ensuring primary audio track is active (track 0)');
            try { this.hls.audioTrack = 0; } catch (e) { }
          }
        }
      });

      this.hls.on(Hls.Events.BUFFER_APPENDED, () => {
        // One-time seek past dead zero timestamp if live stream buffer starts ahead
        if (this.video && this.video.buffered && this.video.buffered.length > 0) {
          const bufStart = this.video.buffered.start(0);
          if (this.video.currentTime < bufStart - 0.5) {
            try {
              this.video.currentTime = bufStart + 0.2;
            } catch (e) { }
          }
        }
        if (this.video && this.video.paused) {
          startPlayback();
        }
      });

      this.hls.on(Hls.Events.ERROR, (event, data) => {
        const now = Date.now();
        const upstreamHttpCode = data && data.response && Number(data.response.code);
        const isForbiddenStream = [403, 404, 410].includes(upstreamHttpCode) ||
          (data &&
            data.type === Hls.ErrorTypes.NETWORK_ERROR &&
            data.details === Hls.ErrorDetails.HTTP_ERROR &&
            data.response &&
            [403, 404, 410].includes(data.response.code));

        if (isForbiddenStream) {
          // If backup stream is available, auto-failover to backup first
          if (backupStreamUrl && !this.hasTriedBackup) {
            console.warn('[IVTV Player] Primary Stream returned HTTP error, auto-failing over to Backup Server.');
            this.hasTriedBackup = true;
            window.showToast?.('Primary busy, switching to Backup Direct HD ⚡', 'info');
            const resolvedBackup = (typeof backupStreamUrl === 'string' && backupStreamUrl.startsWith('/'))
              ? (window.location.origin + backupStreamUrl)
              : backupStreamUrl;
            this.hls.loadSource(resolvedBackup);
            this.hls.startLoad();
            return;
          }

          const ch = this.currentChannel;
          if (this.isDirectOnlyChannel(ch)) {
            this.showDirectOnlyErrorOverlay('Direct HD stream returned an upstream error. Please retry or try the next channel.');
            return;
          }

          console.warn('[IVTV Player] Upstream HLS media rejected or expired, switching to Mirror Player.');
          const fallback = fallbackEmbedUrl || (ch && ch.iframeUrl);
          if (fallback && !this.isHomepageFallbackUrl(fallback)) {
            this.loadEmbedMirror(this.currentChannel?.id, fallback);
            return;
          }
        }

        // 1. Buffer stall handling
        if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
          if (now - this.lastStallTime > 15000) {
            this.consecutiveStallCount = 0;
          }
          this.consecutiveStallCount = (this.consecutiveStallCount || 0) + 1;
          this.lastStallTime = now;
          console.warn(`[IVTV Player] Stream buffer stall #${this.consecutiveStallCount}`);

          // Nudge playhead forward within buffer window or align with live sync position
          if (this.video && this.video.buffered && this.video.buffered.length > 0) {
            const bufEnd = this.video.buffered.end(this.video.buffered.length - 1);
            if (this.video.currentTime < bufEnd - 0.4) {
              console.log('[IVTV Player] Nudging playhead forward to jump buffer gap');
              this.video.currentTime += 0.2;
            } else if (this.hls && this.hls.liveSyncPosition) {
              console.log('[IVTV Player] Aligning playhead to liveSyncPosition');
              this.video.currentTime = this.hls.liveSyncPosition;
            }
          }

          if (this.hls) {
            this.hls.startLoad();
          }

          // If US channel stalls 3+ times, auto-switch to backup server before iframe fallback
          if (this.consecutiveStallCount >= 3 && isUsChannel && backupStreamUrl && !this.hasTriedBackup) {
            console.warn('[IVTV Player] US Channel stall threshold reached, auto-switching to Backup Server.');
            this.hasTriedBackup = true;
            window.showToast?.('Switched to US Backup Stream ⚡', 'info');
            const resolvedBackup = (typeof backupStreamUrl === 'string' && backupStreamUrl.startsWith('/'))
              ? (window.location.origin + backupStreamUrl)
              : backupStreamUrl;
            this.hls.loadSource(resolvedBackup);
            this.hls.startLoad();
            return;
          }

          // Only switch to Mirror Player if stalls persist repeatedly for >= 5 cycles within a short window
          if (this.consecutiveStallCount >= 5) {
            const ch = this.currentChannel;
            const fallback = fallbackEmbedUrl || (ch && ch.iframeUrl);
            if (fallback) {
              console.warn('[IVTV Player] Buffer stalled repeatedly, auto-switching to Mirror Player.');
              this.loadEmbedMirror(this.currentChannel?.id, fallback);
              return;
            }
          }
        }

        // 2. Buffer full handling (prevent QuotaExceededError during long watching)
        if (data.details === Hls.ErrorDetails.BUFFER_FULL_ERROR) {
          console.warn('[IVTV Player] Buffer full warning, cleaning up buffer memory...');
          try {
            if (this.hls) {
              this.hls.cleanUpBuffer(15);
            }
          } catch (e) { }
        }

        // 3. Fatal errors handling
        if (data.fatal) {
          this.fatalErrorCount++;
          console.warn(`[IVTV Player] Fatal HLS error #${this.fatalErrorCount} (${data.type}/${data.details})`);

          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              if (!navigator.onLine) {
                this.showOfflineOverlay();
                return;
              }
              // For US channels, attempt backup server stream on network error
              if (isUsChannel && backupStreamUrl && !this.hasTriedBackup) {
                console.warn('[IVTV Player] US Channel network error, switching to Backup Server.');
                this.hasTriedBackup = true;
                window.showToast?.('Switched to US Backup Stream ⚡', 'info');
                const resolvedBackup = (typeof backupStreamUrl === 'string' && backupStreamUrl.startsWith('/'))
                  ? (window.location.origin + backupStreamUrl)
                  : backupStreamUrl;
                this.hls.loadSource(resolvedBackup);
                this.hls.startLoad();
                return;
              }
              if (this.fatalErrorCount >= 3) {
                console.warn('[IVTV Player] Multiple network errors, auto-switching to Mirror Player.');
                const ch = this.currentChannel;
                const fallback = fallbackEmbedUrl || (ch && ch.iframeUrl);
                this.loadEmbedMirror(this.currentChannel?.id, fallback);
                return;
              }
              console.log('[IVTV Player] Attempting HLS network recovery (startLoad)...');
              setTimeout(() => {
                if (this.hls) this.hls.startLoad();
              }, 1000);
              break;

            case Hls.ErrorTypes.MEDIA_ERROR:
              if (!this.mediaErrorRecoveries) this.mediaErrorRecoveries = 0;
              this.mediaErrorRecoveries++;
              if (this.mediaErrorRecoveries === 1) {
                console.warn('[IVTV Player] Media decode error #1, attempting recoverMediaError()...');
                this.hls.recoverMediaError();
              } else if (this.mediaErrorRecoveries === 2) {
                console.warn('[IVTV Player] Media decode error #2, swapping audio codec and recovering...');
                try { this.hls.swapAudioCodec(); } catch (e) { }
                this.hls.recoverMediaError();
              } else {
                console.warn('[IVTV Player] Persistent media error, auto-falling back to Mirror Player...');
                this.mediaErrorRecoveries = 0;
                const ch = this.currentChannel;
                const fallback = fallbackEmbedUrl || (ch && ch.iframeUrl);
                this.loadEmbedMirror(this.currentChannel?.id, fallback);
              }
              break;

            default:
              if (this.fatalErrorCount >= 2) {
                const ch = this.currentChannel;
                const fallback = fallbackEmbedUrl || (ch && ch.iframeUrl);
                this.loadEmbedMirror(this.currentChannel?.id, fallback);
              } else {
                this.reloadStream();
              }
              break;
          }
        }
      });

      // Background token heartbeat refresh every 3 minutes (keeps server token cache fresh without tearing down player)
      if (slug && token) {
        this.scheduleTokenRefresh(slug, token);
      }
    } else if (this.video.canPlayType('application/vnd.apple.mpegurl')) {
      // Native Apple Safari HLS playback
      this.video.src = streamUrl;
      this.video.volume = this.savedVolume;
      this.video.muted = this.isUserMuted;
      this.video.play().catch(() => {
        this.isAutoplayMuted = true;
        this.video.muted = true;
        this.video.play();
        this.showUnmuteBadge();
      });
      this.video.addEventListener('loadeddata', () => {
        if (this.loader) this.loader.classList.add('hidden');
      }, { once: true });
    }
  }

  loadEmbedMirror(channelId, customUrl) {
    const ch = (window.IVTV_DATA && window.IVTV_DATA.channels.find(c => c.id === channelId)) || this.currentChannel;
    const candidateUrl = customUrl || this.fallbackEmbedUrl || (ch && ch.iframeUrl) || '';

    if (this.isDirectOnlyChannel(ch) || !candidateUrl || this.isHomepageFallbackUrl(candidateUrl)) {
      this.engineMode = 'direct';
      this.setEngineUI('direct', 'Direct HD');
      if (this.backupStreamUrl && !this.hasTriedBackup && this.hls) {
        this.hasTriedBackup = true;
        window.showToast?.('Switching to Backup Direct HD ⚡', 'info');
        const resolvedBackup = (typeof this.backupStreamUrl === 'string' && this.backupStreamUrl.startsWith('/'))
          ? (window.location.origin + this.backupStreamUrl)
          : this.backupStreamUrl;
        this.hls.loadSource(resolvedBackup);
        this.hls.startLoad();
        return;
      }
      this.showDirectOnlyErrorOverlay('This channel is locked to Direct HD (no Mirror Player available).');
      return;
    }

    this.engineMode = 'mirror';
    this.setEngineUI('mirror', 'Mirror Player');
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.src = '';
      this.video.style.display = 'none';
    }
    this.hideUnmuteBadge();
    if (this.errorOverlay) {
      this.errorOverlay.classList.add('hidden');
    }
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }

    let embedUrl = customUrl || this.fallbackEmbedUrl || (ch && ch.iframeUrl) || `https://freeshot.live/embed/${channelId}.php`;

    // Strictly route external mirrors through the ad-sanitizing reverse proxy (bypass for official Channel 5)
    if (embedUrl && !embedUrl.includes('youtube') && !embedUrl.includes('channel5.com') && !embedUrl.startsWith('/api/proxy/embed')) {
      embedUrl = `/api/proxy/embed?url=${encodeURIComponent(embedUrl)}`;
    }

    const isChannel5 = channelId === 'channel5' || 
                       channelId === 'channel5-uk' || 
                       (embedUrl && embedUrl.includes('channel5.com'));

    const isChannel4 = (channelId && (channelId.startsWith('channel4') || channelId.startsWith('e4') || channelId.startsWith('more4') || channelId.startsWith('4seven') || channelId.startsWith('film4'))) && 
                       (embedUrl && embedUrl.includes('channel4.com'));

    if (this.modalContainer) {
      this.modalContainer.classList.add('has-iframe-active');
      this.modalContainer.classList.remove('controls-hidden');
    }

    if (this.youtubeIframe) {
      this.youtubeIframe.style.display = 'block';
      this.youtubeIframe.classList.toggle('crop-channel5-nav', Boolean(isChannel5));
      this.youtubeIframe.classList.toggle('crop-channel4-nav', Boolean(isChannel4));
      if (isChannel5 || isChannel4) {
        this.youtubeIframe.removeAttribute('sandbox');
      } else {
        this.youtubeIframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-forms allow-fullscreen allow-popups allow-modals allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation');
      }
      this.youtubeIframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen');
      this.youtubeIframe.setAttribute('allowfullscreen', 'true');
      this.youtubeIframe.src = embedUrl;
    }

    setTimeout(() => {
      if (this.loader) this.loader.classList.add('hidden');
    }, 1200);

    window.showToast('Switched to Mirror Player ⚡', 'info');
  }

  switchToEmbedMirror() {
    if (!this.currentChannel) return;
    if (this.isDirectOnlyChannel(this.currentChannel)) {
      window.showToast?.(`${this.currentChannel.name} runs in Direct HD only`, 'info');
      return;
    }
    this.loadEmbedMirror(this.currentChannel.id);
  }

  toggleEngine() {
    if (!this.currentChannel) return;

    if (this.isDirectOnlyChannel(this.currentChannel)) {
      this.engineMode = 'direct';
      this.setEngineUI('direct', 'Direct HD');
      window.showToast?.(`${this.currentChannel.name} is locked to Direct HD ⚡`, 'info');
      return;
    }

    if (this.engineMode === 'direct') {
      this.loadEmbedMirror(this.currentChannel.id);
    } else {
      const ytmBtn = document.getElementById('theater-ytm-live-btn');
    if (ytmBtn) ytmBtn.style.display = 'none';

    this.engineMode = 'direct';
      this.playChannel(this.currentChannel.id);
      window.showToast('Switched to Direct HD Engine 🚀', 'info');
    }
  }

  setEngineUI(mode, label) {
    if (this.engineLabel) this.engineLabel.textContent = label;
    if (this.engineIcon) {
      if (mode === 'direct') {
        this.engineIcon.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;
      } else if (mode === 'youtube') {
        this.engineIcon.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>`;
      } else {
        this.engineIcon.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><polyline points="8 21 12 17 16 21"/></svg>`;
      }
    }
    if (this.engineBtn) {
      this.engineBtn.classList.toggle('active', mode === 'mirror');
      this.engineBtn.style.display = (mode === 'youtube') ? 'none' : 'flex';
    }
  }

  disableVideoSubtitles() {
    if (!this.video || !this.video.textTracks) return;
    try {
      for (let i = 0; i < this.video.textTracks.length; i++) {
        const track = this.video.textTracks[i];
        if (track && track.mode !== 'disabled') {
          track.mode = 'disabled';
        }
      }
    } catch (e) { }
  }

  ensureAudioBooster() {
    if (!this.video) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
        this.audioSource = this.audioCtx.createMediaElementSource(this.video);

        // Warm low-shelf EQ for fuller broadcast sound
        this.audioBassFilter = this.audioCtx.createBiquadFilter();
        this.audioBassFilter.type = 'lowshelf';
        this.audioBassFilter.frequency.value = 110;
        this.audioBassFilter.gain.value = 0;

        // Dialogue clarity presence boost around 2.8 kHz
        this.audioVoiceFilter = this.audioCtx.createBiquadFilter();
        this.audioVoiceFilter.type = 'peaking';
        this.audioVoiceFilter.frequency.value = 2800;
        this.audioVoiceFilter.Q.value = 1.1;
        this.audioVoiceFilter.gain.value = 0;

        // Gain stage for 1x -> 3x volume boost
        this.audioGainNode = this.audioCtx.createGain();
        this.audioGainNode.gain.value = 1;

        // Broadcast dynamics compressor / limiter to lift quiet dialogue & prevent clipping
        this.audioCompressor = this.audioCtx.createDynamicsCompressor();
        this.audioCompressor.threshold.value = -14;
        this.audioCompressor.knee.value = 18;
        this.audioCompressor.ratio.value = 6;
        this.audioCompressor.attack.value = 0.005;
        this.audioCompressor.release.value = 0.15;

        this.audioSource
          .connect(this.audioBassFilter)
          .connect(this.audioVoiceFilter)
          .connect(this.audioGainNode)
          .connect(this.audioCompressor)
          .connect(this.audioCtx.destination);
      }

      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }

      this.applyAudioBoostNodes();
    } catch (e) {
      // Gracefully fall back to native HTML5 video audio if Web Audio is unavailable
    }
  }

  applyAudioBoostNodes() {
    const boost = this.audioBoost || 1;
    const now = this.audioCtx ? this.audioCtx.currentTime : 0;
    if (this.audioGainNode && this.audioCtx) {
      this.audioGainNode.gain.setTargetAtTime(boost, now, 0.03);
    }
    if (this.audioBassFilter && this.audioCtx) {
      this.audioBassFilter.gain.setTargetAtTime(boost > 1 ? 2.0 : 0, now, 0.05);
    }
    if (this.audioVoiceFilter && this.audioCtx) {
      this.audioVoiceFilter.gain.setTargetAtTime(boost > 1 ? 2.5 : 0, now, 0.05);
    }
  }

  cycleAudioBoost() {
    const levels = this.audioBoostLevels || [1, 1.5, 2, 3];
    const idx = levels.indexOf(this.audioBoost);
    this.audioBoost = levels[(idx + 1) % levels.length];
    try {
      localStorage.setItem('ivtv_audio_boost', String(this.audioBoost));
    } catch (e) { }
    this.ensureAudioBooster();
    this.updateBoostUI();
    this.showVolumeHUD();
    const labelMap = {
      1: 'Normal (100%)',
      1.5: 'Cinema Clarity (150%)',
      2: 'Loud Boost (200%)',
      3: 'Max Boost + Limiter (300%)'
    };
    window.showToast?.(`Audio Boost: ${labelMap[this.audioBoost] || (this.audioBoost + '×')}`, 'success');
  }

  updateBoostUI() {
    const boost = this.audioBoost || 1;
    if (this.boostLabel) {
      this.boostLabel.textContent = `${boost}×`;
    }
    if (this.boostBtn) {
      this.boostBtn.classList.toggle('boosted', boost > 1 && boost < 3);
      this.boostBtn.classList.toggle('boost-max', boost >= 3);
      this.boostBtn.title = `Audio Booster: ${Math.round(boost * 100)}% (Press B to cycle: 1× / 1.5× / 2× / 3×)`;
    }
  }

  setVolume(vol, showHud = true) {
    if (!this.video) return;
    vol = Math.max(0, Math.min(1, parseFloat(vol)));
    this.savedVolume = vol;
    try {
      localStorage.setItem('ivtv_player_volume', vol.toString());
    } catch (e) { }

    this.video.volume = vol;
    this.ensureAudioBooster();
    if (vol > 0 && this.video.muted) {
      this.video.muted = false;
      this.isUserMuted = false;
      try {
        localStorage.setItem('ivtv_player_muted', 'false');
      } catch (e) { }
    } else if (vol === 0) {
      this.video.muted = true;
      this.isUserMuted = true;
      try {
        localStorage.setItem('ivtv_player_muted', 'true');
      } catch (e) { }
    }

    this.isAutoplayMuted = false;
    this.hideUnmuteBadge();
    this.updateVolumeUI();
    if (showHud) {
      this.showVolumeHUD();
    }
  }

  adjustVolume(delta) {
    let current = (this.video && !this.video.muted) ? this.video.volume : (this.savedVolume || 0.85);
    let next = Math.round((current + delta) * 100) / 100;
    this.setVolume(next, true);
  }

  showVolumeHUD() {
    if (!this.volumeHud) return;
    const isMuted = !this.video || this.video.muted || this.video.volume === 0;
    const boost = this.audioBoost || 1;
    const rawPct = isMuted ? 0 : Math.round(this.video.volume * 100);
    const effectivePct = isMuted ? 0 : Math.round(this.video.volume * boost * 100);

    if (this.volumeHudFill) {
      this.volumeHudFill.style.width = `${Math.min(100, rawPct)}%`;
      this.volumeHudFill.classList.toggle('is-boosted', !isMuted && effectivePct > 100);
    }
    if (this.volumeHudText) {
      this.volumeHudText.textContent = isMuted ? 'Muted' : `${effectivePct}%`;
    }
    const pct = rawPct;
    if (this.volumeHudIcon) {
      if (isMuted) {
        this.volumeHudIcon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;
      } else if (pct > 50) {
        this.volumeHudIcon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`;
      } else {
        this.volumeHudIcon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`;
      }
    }

    this.volumeHud.classList.remove('hidden');
    // Restart animation
    this.volumeHud.classList.remove('active');
    void this.volumeHud.offsetWidth; // trigger reflow
    this.volumeHud.classList.add('active');

    if (this.volumeHudTimer) clearTimeout(this.volumeHudTimer);
    this.volumeHudTimer = setTimeout(() => {
      if (this.volumeHud) {
        this.volumeHud.classList.remove('active');
        setTimeout(() => {
          if (this.volumeHud && !this.volumeHud.classList.contains('active')) {
            this.volumeHud.classList.add('hidden');
          }
        }, 300);
      }
    }, 1500);
  }

  unmute() {
    if (!this.video) return;
    this.video.muted = false;
    this.isUserMuted = false;
    this.isAutoplayMuted = false;
    try {
      localStorage.setItem('ivtv_player_muted', 'false');
    } catch (e) { }
    if (this.video.volume === 0) {
      this.video.volume = this.savedVolume > 0 ? this.savedVolume : 0.85;
    }
    this.video.play().catch(() => { });
    this.hideUnmuteBadge();
    this.updateVolumeUI();
    this.showVolumeHUD();
    window.showToast('Sound Enabled 🔊', 'success');
  }

  toggleMute() {
    if (!this.video) return;
    const willMute = !this.video.muted;
    this.video.muted = willMute;
    this.isUserMuted = willMute;
    try {
      localStorage.setItem('ivtv_player_muted', willMute ? 'true' : 'false');
    } catch (e) { }

    if (!willMute) {
      this.isAutoplayMuted = false;
      this.hideUnmuteBadge();
      if (this.video.volume === 0) {
        this.video.volume = this.savedVolume > 0 ? this.savedVolume : 0.85;
      }
    }
    this.updateVolumeUI();
    this.showVolumeHUD();
  }

  updateVolumeUI() {
    if (!this.video) return;

    const isMuted = this.video.muted || this.video.volume === 0;

    if (this.volIcon) {
      if (isMuted) {
        this.volIcon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;
      } else if (this.video.volume > 0.5) {
        this.volIcon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`;
      } else {
        this.volIcon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`;
      }
    }

    if (this.volumeSlider) {
      this.volumeSlider.value = isMuted ? 0 : this.video.volume;
      this.volumeSlider.title = `Volume: ${isMuted ? 'Muted' : Math.round(this.video.volume * 100) + '%'}`;
    }

    // Only show unmute badge if the sound is muted due to browser autoplay restriction!
    // Normal user mute or 0% volume should NOT trigger the badge.
    if (this.isAutoplayMuted) {
      this.showUnmuteBadge();
    } else {
      this.hideUnmuteBadge();
    }
  }

  showUnmuteBadge() {
    if (this.unmuteBadge) {
      this.unmuteBadge.classList.remove('hidden');
    }
  }

  hideUnmuteBadge() {
    if (this.unmuteBadge) {
      this.unmuteBadge.classList.add('hidden');
    }
  }

  startWatchTicker() {
    this.stopWatchTicker();
    this.watchTimeTicker = setInterval(() => {
      if (this.isOpen && this.video && !this.video.paused && this.video.currentTime > 0) {
        if (window.ivtvStorage && this.currentChannel) {
          window.ivtvStorage.trackWatchDuration(this.currentChannel.id, 20);
          this.updateTheaterViewerCount(this.currentChannel);
        }
      }
    }, 20000);
  }

  stopWatchTicker() {
    if (this.watchTimeTicker) {
      clearInterval(this.watchTimeTicker);
      this.watchTimeTicker = null;
    }
  }

  scheduleTokenRefresh(slug, token) {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);

    // Refresh token in the background every 180 seconds without tearing down player
    this.refreshTimer = setTimeout(async () => {
      try {
        const res = await fetch('/api/refresh_token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel: slug, current_token: token })
        });
        const data = await res.json();
        if (data && data.success && data.token && this.isOpen) {
          console.log('[IVTV Player] Background token heartbeat refreshed successfully');
          this.scheduleTokenRefresh(slug, data.token);
        }
      } catch (e) {
        console.warn('[IVTV Player] Token heartbeat notice:', e);
      }
    }, 180000);
  }

  closePlayer() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.stopWatchTicker();
    this.modal.classList.remove('active');
    document.body.classList.remove('theater-active');
    document.body.style.overflow = '';
    const heroCenter = document.getElementById('hero-centerpiece');
    if (heroCenter && window.scrollY < 180) {
      heroCenter.classList.remove('is-animating');
      void heroCenter.offsetWidth;
      heroCenter.classList.add('is-animating');
    }
    if (this.isSideGuideOpen) {
      this.toggleSideGuide(false);
    }

    // Reset active zap/section filters back to default (Favorites zapping) on leaving Watch Live
    this.activeZapCategory = 'all';
    this.surfCategory = 'all';
    this.sideGuideCategory = 'all';
    this.surfQuery = '';
    this.sideGuideQuery = '';
    this.surfSearchUnlocked = false;
    this.sideGuideSearchUnlocked = false;
    const surfSearchResetEl = document.getElementById('theater-surf-search');
    const surfSearchWrapResetEl = document.getElementById('theater-surf-search-wrap');
    if (surfSearchResetEl) {
      surfSearchResetEl.value = '';
      surfSearchResetEl.readOnly = true;
    }
    if (surfSearchWrapResetEl) surfSearchWrapResetEl.classList.remove('expanded');
    const sideSearchResetEl = document.getElementById('side-guide-search-input');
    if (sideSearchResetEl) {
      sideSearchResetEl.value = '';
      sideSearchResetEl.readOnly = true;
    }
    const surfCatsEl = document.getElementById('theater-surf-cats');
    if (surfCatsEl) {
      surfCatsEl.querySelectorAll('.surf-cat-pill').forEach(p => {
        p.classList.toggle('active', (p.dataset.category || 'all') === 'all');
      });
    }
    const sideCatsEl = document.getElementById('side-guide-categories');
    if (sideCatsEl) {
      sideCatsEl.querySelectorAll('.side-guide-cat-btn').forEach(b => {
        b.classList.toggle('active', (b.dataset.category || 'all') === 'all');
      });
    }

    // If in PiP, exit PiP and cleanup restore pill
    if (document.pictureInPictureElement) {
      try {
        document.exitPictureInPicture().catch(() => {});
      } catch (e) {}
    }
    this.isPiPActive = false;
    this.updatePiPButtonState(false);
    if (this.modal) this.modal.classList.remove('in-pip-mode');
    const pill = document.getElementById('theater-pip-restore-pill');
    if (pill) pill.style.display = 'none';

    // Exit fullscreen if active
    const isNativeFs = !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    );
    if (isNativeFs) {
      const exitFn = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
      if (exitFn) {
        try {
          const res = exitFn.call(document);
          if (res && res.catch) res.catch(() => { });
        } catch (e) { }
      }
    }
    if (this.modalContainer) this.modalContainer.classList.remove('is-fullscreen');
    if (this.modal) this.modal.classList.remove('is-fullscreen', 'cinema-wide');
    this.handleFullscreenChange(false);

    // Stop and cleanup streams
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.src = '';
    }
    this.isPlayingLocalMedia = false;
    this.isPlayingHydraHD = false;
    this.isPlayingHydraNative = false;
    if (this.video) {
      this.video.onended = null;
    }
    window.ivtvLocalPlayer?.deactivate?.();
    const hydraToolbar = document.getElementById('theater-hydra-toolbar');
    if (hydraToolbar) hydraToolbar.style.display = 'none';
    if (this.youtubeIframe) {
      this.youtubeIframe.src = '';
      this.youtubeIframe.style.display = 'none';
      this.youtubeIframe.removeAttribute('sandbox');
      this.youtubeIframe.setAttribute('scrolling', 'no');
      this.youtubeIframe.style.overflow = '';
      this.youtubeIframe.classList.remove('crop-channel5-nav', 'crop-channel4-nav');
    }
    this.hideUnmuteBadge();
    if (this.errorOverlay) {
      this.errorOverlay.classList.add('hidden');
    }
    const osd = document.getElementById('theater-channel-osd');
    if (osd) osd.classList.add('hidden');
    if (this.osdTimer) {
      clearTimeout(this.osdTimer);
      this.osdTimer = null;
    }
    if (this.controlsHideTimer) {
      clearTimeout(this.controlsHideTimer);
      this.controlsHideTimer = null;
    }
    if (this.modalContainer) {
      this.modalContainer.classList.remove('controls-hidden', 'has-iframe-active', 'has-local-media-active', 'has-hydrahd-active', 'has-hydra-native-active', 'has-hydra-iframe-active');
    }
    const popmenu = document.getElementById('theater-popmenu-wrapper');
    if (popmenu) popmenu.classList.remove('open');
    this.toggleProgramDesc(false);
    this.currentChannel = null;
  }

  reloadStream() {
    if (!this.currentChannel) return;
    if (this.streamCache) {
      this.streamCache.delete(`${this.currentChannel.id}|std`);
      this.streamCache.delete(`${this.currentChannel.id}|it`);
    }
    this.playChannel(this.currentChannel.id);
    window.showToast(`Reloading ${this.currentChannel.name}...`, 'info');
  }

  toggleFullscreen() {
    const isNativeFs = !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    );
    const isPseudoFs = !!(
      this.modalContainer?.classList.contains('is-fullscreen') ||
      this.modal?.classList.contains('is-fullscreen')
    );

    if (isNativeFs || isPseudoFs) {
      this._wasNativeFullscreen = false;
      if (isNativeFs) {
        const exitFn = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
        if (exitFn) {
          try {
            const res = exitFn.call(document);
            if (res && res.catch) res.catch(() => { });
          } catch (e) { }
        }
      }
      this.handleFullscreenChange(false);
      window.showToast?.('Exited Fullscreen', 'info');
    } else {
      // Immediately activate pure fullscreen UI state so it works 100% reliably in standalone app, webviews, and browsers
      this.handleFullscreenChange(true);

      const target = this.modalContainer || this.modal || document.getElementById('theater-modal-container') || this.screenArea;
      if (!target) return;

      const reqFn = target.requestFullscreen || target.webkitRequestFullscreen || target.mozRequestFullScreen || target.msRequestFullscreen;
      if (reqFn) {
        try {
          const p = reqFn.call(target);
          if (p && p.catch) {
            p.catch(() => {
              // Keep windowed fullscreen active if native OS fullscreen is disallowed
            });
          }
        } catch (err) { }
      }
    }
  }

  handleFullscreenChange(forcedState) {
    const isNativeFs = !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    );
    const isFs = (forcedState !== undefined) ? forcedState : isNativeFs;

    // Toggle fullscreen classes on container and overlay
    if (this.modalContainer) {
      this.modalContainer.classList.toggle('is-fullscreen', isFs);
    }
    if (this.modal) {
      this.modal.classList.toggle('is-fullscreen', isFs);
      this.modal.classList.toggle('cinema-wide', isFs);
    }

    if (isFs) {
      this.isHoveringBottomSection = false;
      if (typeof this.resetControlsTimer === 'function') {
        this.resetControlsTimer(2500);
      }
    } else {
      if (this._surfEdgeCloseTimer) {
        clearTimeout(this._surfEdgeCloseTimer);
        this._surfEdgeCloseTimer = null;
      }
      this._surfOpenedByEdge = false;
    }

    // 1. Update Bottom Action Bar Fullscreen Button (#theater-fs-btn)
    const fsBtn = document.getElementById('theater-fs-btn');
    if (fsBtn) {
      fsBtn.classList.toggle('active', isFs);
      const label = isFs ? 'Exit Fullscreen' : 'Fullscreen';
      fsBtn.setAttribute('aria-label', label);
      const text = fsBtn.querySelector('.theater-control-tooltip');
      const svg = fsBtn.querySelector('svg');
      if (text) text.textContent = label;
      if (svg) {
        svg.innerHTML = isFs
          ? '<path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/>'
          : '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>';
      }
    }

    // Subtle feedback toast on fullscreen enter
    if (isFs && forcedState === true) {
      window.showToast?.('Fullscreen Mode Enabled', 'info');
    }
  }

  openInNewWindow() {
    if (!this.currentChannel) return;
    const ch = this.currentChannel;
    let targetUrl = '';
    
    // Official broadcaster feeds
    if (ch.id === 'channel4' || ch.id === 'channel4-uk') {
      targetUrl = 'https://www.channel4.com/now/C4';
    } else if (ch.id.startsWith('e4')) {
      targetUrl = 'https://www.channel4.com/now/E4';
    } else if (ch.id.startsWith('more4')) {
      targetUrl = 'https://www.channel4.com/now/M4';
    } else if (ch.id.startsWith('4seven')) {
      targetUrl = 'https://www.channel4.com/now/4S';
    } else if (ch.id.startsWith('channel5')) {
      targetUrl = 'https://www.channel5.com/channels/5#state=5';
    } else if (ch.iframeUrl && !ch.iframeUrl.includes('freeshot.live')) {
      targetUrl = ch.iframeUrl;
    } else {
      // Pure ad-free IVTV standalone pop-out window
      targetUrl = `/?play=${encodeURIComponent(ch.id)}&popout=1`;
    }

    const popupName = `IVTV_${ch.id.replace(/[^a-zA-Z0-9]/g, '_')}`;
    window.open(targetUrl, popupName, 'width=1020,height=600,scrollbars=no,resizable=yes');
    if (window.showToast) {
      window.showToast(`Opened ${ch.name} in pop-out window ↗`, 'info');
    }
  }

  togglePlayerFavorite() {
    if (!this.currentChannel || !window.ivtvStorage) return;
    const added = window.ivtvStorage.toggleFavorite(this.currentChannel.id);
    this.updatePlayerFavState();
    window.showToast(
      added ? `Added ${this.currentChannel.name} to Favorites` : `Removed ${this.currentChannel.name} from Favorites`,
      added ? 'success' : 'info'
    );
  }

  updatePlayerFavState() {
    const favBtn = document.getElementById('theater-fav-btn');
    if (!favBtn || !this.currentChannel) return;
    const isFav = window.ivtvStorage && window.ivtvStorage.isFavorite(this.currentChannel.id);
    favBtn.classList.toggle('active', isFav);
    favBtn.innerHTML = `
      <svg class="fav-star-icon" width="13" height="13" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
      </svg>
      <span class="theater-expandable-label" id="theater-fav-label">${isFav ? 'Favorited' : 'Favorite'}</span>
    `;
  }

  getZapChannelList() {
    const allChannels = window.IVTV_DATA?.channels || [];
    const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];
    const favChannels = favIds.map(id => allChannels.find(c => c.id === id)).filter(Boolean);
    const activeCat = this.activeZapCategory || 'all';

    // Default ('all' or 'Favorites'): always cycle Favorites (fallback to all channels if Favorites is empty)
    if (activeCat === 'all' || activeCat === 'Favorites') {
      return favChannels.length > 0 ? favChannels : allChannels;
    }

    // Specific section selected via Quick Surf or Side TV Guide
    const isSports = (c) => {
      const category = (c.category || '').toLowerCase();
      const name = (c.name || '').toLowerCase();
      const id = (c.id || '').toLowerCase();
      return category === 'sports' || name.includes('sport') || id.includes('sport') || id.includes('f1') || id.includes('tnt');
    };

    let list = [...allChannels];
    if (activeCat === 'most-viewed') {
      const nonSports = list.filter(c => !isSports(c)).sort((a, b) => (b.viewsNum || 0) - (a.viewsNum || 0));
      const sports = list.filter(c => isSports(c)).sort((a, b) => (b.viewsNum || 0) - (a.viewsNum || 0));
      list = [...nonSports, ...sports].slice(0, 20);
    } else if (activeCat === 'sky') {
      list = list.filter(c => this.isSkyChannel(c));
    } else if (activeCat === 'freeview') {
      const fvIds = [
        'bbc-one-uk', 'itv1-uk', 'channel4', 'channel5',
        'bbc-two-uk', 'bbc-three-uk', 'bbc-news-uk',
        'itv2-uk', 'itv3-uk', 'itv4-uk', 'film4-uk',
        'sky-news', 'gb-news'
      ];
      list = list.filter(c => fvIds.includes(c.id));
    } else {
      list = list.filter(c => c.category === activeCat);
    }

    if (list.length === 0) {
      return favChannels.length > 0 ? favChannels : allChannels;
    }

    // Keep favorited channels within the selected section at the front in user-chosen order
    return list.sort((a, b) => {
      const aFavIdx = favIds.indexOf(a.id);
      const bFavIdx = favIds.indexOf(b.id);
      if (aFavIdx !== -1 && bFavIdx !== -1) return aFavIdx - bFavIdx;
      if (aFavIdx !== -1) return -1;
      if (bFavIdx !== -1) return 1;
      return 0;
    });
  }

  zapChannel(direction) {
    // When watching Local Media, Prev/Next and [ / ] / PageUp / PageDown step local files in the folder!
    if (this.isPlayingLocalMedia && window.ivtvLocalPlayer) {
      window.ivtvLocalPlayer.stepTrack(direction);
      return;
    }
    // When watching a YouTube / Liked Music / Playlist queue, PAGE ^/v and Prev/Next step tracks!
    if (this.isPlayingYouTube && Array.isArray(this.ytQueue) && this.ytQueue.length > 1) {
      this.stepYouTubeQueue(direction);
      return;
    }
    if (!this.currentChannel || !window.IVTV_DATA?.channels) return;
    const channels = this.getZapChannelList();
    if (!channels || channels.length === 0) return;

    const currentIndex = channels.findIndex(c => c.id === this.currentChannel.id);
    let nextIndex;
    if (currentIndex === -1) {
      // Current channel is not in the active zap list (e.g. non-favorite in default Favorites mode)
      nextIndex = direction >= 0 ? 0 : channels.length - 1;
    } else {
      nextIndex = (currentIndex + direction + channels.length) % channels.length;
    }

    const nextChannel = channels[nextIndex];
    if (nextChannel) {
      this.openPlayer(nextChannel.id);
    }
  }

  showChannelOSD(channel) {
    const osd = document.getElementById('theater-channel-osd');
    if (!osd || !channel) return;

    const logoWrap = document.getElementById('osd-channel-logo-wrap');
    const chName = document.getElementById('osd-channel-name');
    const progTitle = document.getElementById('osd-program-title');
    const progSub = document.getElementById('osd-program-sub');
    const progDesc = document.getElementById('osd-program-desc');
    const progTime = document.getElementById('osd-program-time');
    const timeRemaining = document.getElementById('osd-time-remaining');
    const progressFill = document.getElementById('osd-progress-fill');
    const nextRow = document.getElementById('osd-up-next-row');
    const nextTitle = document.getElementById('osd-next-title');

    if (logoWrap) {
      logoWrap.innerHTML = this.buildLargeChannelLogoHtml(channel);
    }

    if (chName) {
      const catBadge = channel.genre || channel.category || 'HD';
      chName.textContent = channel.chNumber ? `CH ${channel.chNumber} • ${channel.name} • ${catBadge}` : `${channel.name} • ${catBadge}`;
    }

    let title = `${channel.name} Live`;
    let subtitle = channel.genre || channel.category || '';
    let timeFormatted = 'Live 24/7';
    let minsLeft = 'LIVE HD';
    let progressPercent = 50;
    let nextShow = null;
    let prog = null;

    if (window.ivtvEPG) {
      prog = window.ivtvEPG.getCurrentProgram(channel.id);
      if (prog) {
        title = prog.title || title;
        subtitle = prog.subtitle || prog.tag || subtitle;
        if (prog.startTimeFormatted && prog.endTimeFormatted) {
          timeFormatted = `${prog.startTimeFormatted} – ${prog.endTimeFormatted}`;
        }
        if (prog.minutesLeft) {
          minsLeft = `${prog.minutesLeft}m left`;
        }
        if (typeof prog.progressPercent === 'number') {
          progressPercent = Math.min(100, Math.max(0, prog.progressPercent));
        }
        nextShow = prog.next;
      }
    }

    const desc = this.buildRichChannelDescription(channel, prog);

    if (progTitle) progTitle.textContent = title;
    if (progSub) {
      progSub.textContent = subtitle;
      progSub.style.display = subtitle ? 'block' : 'none';
    }
    if (progDesc) progDesc.textContent = desc;
    if (progTime) progTime.textContent = timeFormatted;
    if (timeRemaining) timeRemaining.textContent = minsLeft;
    if (progressFill) progressFill.style.width = `${progressPercent}%`;

    if (nextRow && nextTitle) {
      if (nextShow) {
        nextTitle.textContent = `${nextShow.title} (${nextShow.startTimeFormatted})`;
        nextRow.style.display = 'flex';
      } else {
        nextRow.style.display = 'none';
      }
    }

    // Dismiss detailed persistent description HUD if open to avoid overlap
    if (this.isProgramDescOpen) {
      this.toggleProgramDesc(false);
    }

    // Show floating WHAT'S PLAYING HUD
    osd.classList.remove('hidden');

    // Auto-hide after 5.2 seconds
    if (this.osdTimer) clearTimeout(this.osdTimer);
    this.osdTimer = setTimeout(() => {
      osd.classList.add('hidden');
    }, 5200);

    // Hover pauses timer to allow reading; unhover resumes; click dismisses
    if (!osd._hasOsdListeners) {
      osd._hasOsdListeners = true;
      osd.addEventListener('mouseenter', () => {
        if (this.osdTimer) clearTimeout(this.osdTimer);
      });
      osd.addEventListener('mouseleave', () => {
        if (!osd.classList.contains('hidden')) {
          this.osdTimer = setTimeout(() => {
            osd.classList.add('hidden');
          }, 2000);
        }
      });
      osd.addEventListener('click', () => {
        if (this.osdTimer) clearTimeout(this.osdTimer);
        osd.classList.add('hidden');
      });
    }
  }

  updateTheaterViewerCount(channel) {
    const viewerCount = document.querySelector('#theater-viewers-count span');
    if (viewerCount) {
      viewerCount.textContent = channel.views ? `${channel.views} viewers` : 'Viewers unavailable';
    }
  }

  applyAspectRatio(mode = 'stretch', showNotification = false) {
    const modes = ['stretch', 'fit', 'fill'];
    if (!modes.includes(mode)) mode = 'stretch';
    this.aspectRatioMode = mode;
    try {
      localStorage.setItem('ivtv_player_aspect', mode);
    } catch (e) { }

    const labels = {
      stretch: 'Stretch',
      fit: '16:9',
      fill: 'Zoom'
    };

    if (this.video) {
      this.video.classList.remove('aspect-fit', 'aspect-fill', 'aspect-stretch');
      this.video.classList.add(`aspect-${mode}`);
    }
    if (this.youtubeIframe) {
      this.youtubeIframe.classList.remove('aspect-fit', 'aspect-fill', 'aspect-stretch');
      this.youtubeIframe.classList.add(`aspect-${mode}`);
    }

    const label = document.getElementById('theater-aspect-label');
    if (label) label.textContent = labels[mode];

    if (showNotification && window.showToast) {
      window.showToast(`Aspect Ratio: ${labels[mode]}`, 'info');
    }
  }

  toggleAspectRatio() {
    const modes = ['stretch', 'fit', 'fill'];
    const currentIdx = modes.indexOf(this.aspectRatioMode);
    const nextMode = modes[(currentIdx + 1) % modes.length];
    this.applyAspectRatio(nextMode, true);
  }

  async togglePiP() {
    if (!this.isOpen || !this.currentChannel) return;

    // 1. If currently in PiP, exit cleanly
    if (document.pictureInPictureElement || this.isPiPActive || this.pipWindow) {
      if (document.pictureInPictureElement) {
        try {
          await document.exitPictureInPicture();
        } catch (e) {}
      } else if (this.video && this.video.webkitPresentationMode === 'picture-in-picture') {
        this.video.webkitSetPresentationMode('inline');
      } else if (this.pipWindow) {
        try {
          this.pipWindow.close();
        } catch (e) {}
        this.pipWindow = null;
      }
      this.onLeavePiP();
      return;
    }

    const isIframe = this.engineMode === 'mirror' || 
                     this.engineMode === 'embed' || 
                     (this.youtubeIframe && this.youtubeIframe.style.display !== 'none');

    // 2. Handle Iframe / Embed channels via Document PiP or clean detached window
    if (isIframe) {
      if (window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function') {
        try {
          const pipWin = await window.documentPictureInPicture.requestWindow({ width: 640, height: 380 });
          this.pipWindow = pipWin;
          this.setupDocumentPiP(pipWin);
          this.onEnterPiP();
          return;
        } catch (e) {
          console.warn('[IVTV Player] Document PiP request failed:', e);
        }
      }
      this.openInNewWindow();
      return;
    }

    // 3. Handle Standard HTML5 Video Stream
    try {
      if (this.video && this.video.requestPictureInPicture) {
        await this.video.requestPictureInPicture();
        this.onEnterPiP();
        return;
      }
      if (this.video && typeof this.video.webkitSetPresentationMode === 'function') {
        this.video.webkitSetPresentationMode('picture-in-picture');
        this.onEnterPiP();
        return;
      }
      if (window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function') {
        const pipWin = await window.documentPictureInPicture.requestWindow({ width: 640, height: 380 });
        this.pipWindow = pipWin;
        this.setupDocumentPiP(pipWin);
        this.onEnterPiP();
        return;
      }
      this.openInNewWindow();
    } catch (err) {
      console.warn('[IVTV Player] Native PiP error, falling back to windowed PiP:', err);
      if (window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function') {
        try {
          const pipWin = await window.documentPictureInPicture.requestWindow({ width: 640, height: 380 });
          this.pipWindow = pipWin;
          this.setupDocumentPiP(pipWin);
          this.onEnterPiP();
          return;
        } catch (e) {}
      }
      this.openInNewWindow();
    }
  }

  setupDocumentPiP(pipWin) {
    if (!pipWin) return;
    const chName = this.currentChannel ? this.currentChannel.name : 'Live TV';
    pipWin.document.title = `${chName} — IVTV Floating Player`;

    document.querySelectorAll('link[rel="stylesheet"]').forEach(link => {
      pipWin.document.head.appendChild(link.cloneNode(true));
    });

    const style = pipWin.document.createElement('style');
    style.textContent = `
      body, html { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; display: flex; align-items: center; justify-content: center; }
      video, iframe { width: 100%; height: 100%; border: 0; object-fit: contain; }
    `;
    pipWin.document.head.appendChild(style);

    if (this.youtubeIframe && this.youtubeIframe.style.display !== 'none' && this.youtubeIframe.src) {
      const clonedIframe = pipWin.document.createElement('iframe');
      clonedIframe.src = this.youtubeIframe.src;
      clonedIframe.allow = 'autoplay; encrypted-media; fullscreen';
      clonedIframe.style.width = '100%';
      clonedIframe.style.height = '100%';
      clonedIframe.style.border = '0';
      pipWin.document.body.appendChild(clonedIframe);
    } else if (this.video) {
      pipWin.document.body.appendChild(this.video);
    }

    pipWin.addEventListener('pagehide', () => {
      if (this.screenArea && this.video && !this.screenArea.contains(this.video)) {
        this.screenArea.appendChild(this.video);
      }
      this.pipWindow = null;
      this.onLeavePiP();
    });
  }

  onEnterPiP() {
    this.isPiPActive = true;
    if (window.showToast) {
      window.showToast('Picture-in-Picture Active 📺 (Player minimized)', 'success');
    }
    // Update active states on PiP buttons
    this.updatePiPButtonState(true);

    // Minimize modal overlay so the user can interact freely with IVTV website
    if (this.modal) {
      this.modal.classList.add('in-pip-mode');
    }
    document.body.classList.remove('theater-active');
    document.body.style.overflow = '';

    // Show restore pill at bottom right
    const pill = document.getElementById('theater-pip-restore-pill');
    if (pill) {
      const channelName = this.currentChannel ? this.currentChannel.name : 'Live Stream';
      const textElem = document.getElementById('theater-pip-restore-text');
      if (textElem) {
        textElem.textContent = `Playing ${channelName} in PiP`;
      }
      pill.style.display = 'inline-flex';
    }
  }

  onLeavePiP() {
    this.isPiPActive = false;
    this.updatePiPButtonState(false);

    // Hide restore pill
    const pill = document.getElementById('theater-pip-restore-pill');
    if (pill) {
      pill.style.display = 'none';
    }

    // If player is still open, restore theater modal overlay
    if (this.isOpen && this.modal) {
      this.modal.classList.remove('in-pip-mode');
      document.body.classList.add('theater-active');
      document.body.style.overflow = 'hidden';
    }
  }

  restoreFromPiP() {
    if (this.modal) {
      this.modal.classList.remove('in-pip-mode');
    }
    if (this.isOpen) {
      document.body.classList.add('theater-active');
      document.body.style.overflow = 'hidden';
    }
    const pill = document.getElementById('theater-pip-restore-pill');
    if (pill) {
      pill.style.display = 'none';
    }
    if (window.showToast) {
      window.showToast('Player window restored', 'info');
    }
  }

  updatePiPButtonState(isActive) {
    const directBtn = document.getElementById('theater-direct-pip-btn');
    if (directBtn) directBtn.classList.toggle('active', isActive);

    const headerBtn = document.getElementById('theater-header-pip-btn');
    if (headerBtn) headerBtn.classList.toggle('active', isActive);

    const popmenuPipBtn = document.getElementById('theater-pip-btn');
    if (popmenuPipBtn) popmenuPipBtn.classList.toggle('active', isActive);
  }

  renderInPlayerSurfList(currentCategory, currentChannelId) {
    const surfTrack = document.getElementById('theater-surf-list');
    if (!surfTrack) return;

    const prevScrollLeft = surfTrack.scrollLeft;

    // Dedicated Music View inside Quick Channel Surf (Liked Music LM + Playlists + Music Streams + Music TV Channels)
    if (this.surfCategory === 'Music') {
      const yt = window.ivtvYouTube;
      const signedIn = Boolean(yt && yt.isSignedIn());
      const likedTracks = (yt && Array.isArray(yt.likedMusic)) ? yt.likedMusic : [];
      const playlists = (yt && Array.isArray(yt.playlists)) ? yt.playlists : [];
      const musicYtItems = (yt && typeof yt.getMusicItems === 'function') ? yt.getMusicItems() : [];
      const allTv = Array.isArray(window.IVTV_DATA?.channels) ? window.IVTV_DATA.channels : [];
      const musicTvChannels = allTv.filter(ch => {
        const hay = `${ch.id || ''} ${ch.name || ''} ${ch.genre || ''} ${(ch.tags || []).join(' ')}`.toLowerCase();
        return hay.includes('music') || hay.includes('mtv') || hay.includes('vault') || ch.id === 'sky-arts-uk';
      });

      const q = (this.surfQuery || '').toLowerCase();
      const filteredPlaylists = q
        ? playlists.filter(pl => (pl.title || '').toLowerCase().includes(q))
        : playlists;
      const filteredYt = q
        ? musicYtItems.filter(it => `${it.title} ${it.channel}`.toLowerCase().includes(q))
        : musicYtItems;
      const filteredTv = q
        ? musicTvChannels.filter(ch => `${ch.name} ${ch.genre || ''}`.toLowerCase().includes(q))
        : musicTvChannels;

      const activeVid = this.isPlayingYouTube ? (this.currentYouTubeItem?.videoId || '') : '';

      const actionCardHtml = !signedIn
        ? `
          <div class="surf-channel-item surf-music-signin-card" tabindex="0" role="button" title="Sign in with Google to sync your Liked Music (LM) &amp; Playlists">
            <div class="surf-card-header">
              <div class="surf-logo-badge"><span class="surf-fallback-text" style="color:#64f5b4;">🎵 GOOGLE SIGN-IN</span></div>
              <div class="surf-meta-corner">
                <span class="surf-watching-tag" style="color:#64f5b4;">YT MUSIC</span>
              </div>
            </div>
            <div class="surf-card-whats-on">
              <div class="surf-channel-name">Sync Liked Music &amp; Playlists</div>
              <div class="surf-prog-row">
                <span class="surf-prog-title">Sign in with Google to load your personal songs</span>
              </div>
            </div>
          </div>
        `
        : (likedTracks.length > 0
            ? `
              <div class="surf-channel-item surf-music-shuffle-card" tabindex="0" role="button" title="Shuffle all ${likedTracks.length} Liked Music tracks">
                <div class="surf-card-header">
                  <div class="surf-logo-badge"><span class="surf-fallback-text" style="color:#64f5b4;">🔀 SHUFFLE LM</span></div>
                  <div class="surf-meta-corner">
                    <span class="surf-watching-tag" style="color:#64f5b4;">${likedTracks.length} SONGS</span>
                  </div>
                </div>
                <div class="surf-card-whats-on">
                  <div class="surf-channel-name">Shuffle Liked Music</div>
                  <div class="surf-prog-row">
                    <span class="surf-prog-title">Play all your Liked Songs in random order</span>
                  </div>
                </div>
              </div>
            `
            : '');

      const playlistCardsHtml = filteredPlaylists.slice(0, 12).map((pl, idx) => `
        <div class="surf-channel-item surf-music-pl-item" data-music-pl-idx="${idx}" tabindex="0" role="button" title="Play Playlist: ${pl.title}">
          <div class="surf-card-header" style="min-height: 44px; gap: 0.55rem;">
            <img src="${pl.thumbnail || 'assets/images/hero-cinema-neon.jpg'}" alt="${pl.title}" style="width:74px;height:42px;object-fit:cover;border-radius:6px;flex-shrink:0;background:#0a0d12;" loading="lazy" />
            <div class="surf-meta-corner" style="flex:1;align-items:flex-end;">
              <span class="surf-watching-tag" style="color:#7dd3fc;">📂 PLAYLIST</span>
              <span class="surf-ch-badge">${pl.countText || 'Playlist'}</span>
            </div>
          </div>
          <div class="surf-card-whats-on">
            <div class="surf-channel-name">${pl.title}</div>
            <div class="surf-prog-row">
              <span class="surf-prog-title">Click or press OK to queue playlist</span>
            </div>
          </div>
        </div>
      `).join('');

      const ytCardsHtml = filteredYt.map((it, idx) => {
        const isNow = activeVid && it.videoId === activeVid;
        const thumb = it.thumbnail || `https://i.ytimg.com/vi/${it.videoId}/hqdefault.jpg`;
        return `
          <div class="surf-channel-item surf-music-yt-item ${isNow ? 'active' : ''}" data-music-yt-idx="${idx}" tabindex="0" role="button" title="${it.title}">
            <div class="surf-card-header" style="min-height: 44px; gap: 0.55rem;">
              <img src="${thumb}" alt="${it.title}" style="width:74px;height:42px;object-fit:cover;border-radius:6px;flex-shrink:0;background:#0a0d12;" loading="lazy" />
              <div class="surf-meta-corner" style="flex:1;align-items:flex-end;">
                <span class="${isNow ? 'surf-watching-tag' : 'surf-live-tag'}" style="${!isNow ? 'color:#64f5b4;' : ''}">${isNow ? '● PLAYING' : (it.isLive ? '● LIVE' : (it.duration || 'MUSIC'))}</span>
                <span class="surf-ch-badge">${it.channel || 'YouTube Music'}</span>
              </div>
            </div>
            <div class="surf-card-whats-on">
              <div class="surf-channel-name">${it.title}</div>
              <div class="surf-prog-row">
                <span class="surf-prog-title">${it.isLive ? '24/7 Music Stream' : 'Liked Music Track'}</span>
              </div>
            </div>
          </div>
        `;
      }).join('');

      const tvCardsHtml = filteredTv.map((ch, idx) => {
        const isNow = !this.isPlayingYouTube && this.currentChannel && this.currentChannel.id === ch.id;
        const logoHtml = ch.logo
          ? `<img src="${ch.logo}" alt="${ch.name}" class="surf-channel-logo" loading="lazy" onerror="this.style.display='none';">`
          : `<span class="surf-fallback-text">🎵 ${ch.name}</span>`;
        return `
          <div class="surf-channel-item surf-music-tv-item ${isNow ? 'active' : ''}" data-music-tv-idx="${idx}" tabindex="0" role="button" title="Watch ${ch.name}">
            <div class="surf-card-header">
              <div class="surf-logo-badge">${logoHtml}</div>
              <div class="surf-meta-corner">
                <span class="${isNow ? 'surf-watching-tag' : 'surf-live-tag'}">${isNow ? '● WATCHING' : 'MUSIC TV'}</span>
                ${ch.chNumber ? `<span class="surf-ch-badge">CH ${ch.chNumber}</span>` : ''}
              </div>
            </div>
            <div class="surf-card-whats-on">
              <div class="surf-channel-name">${ch.name}</div>
              <div class="surf-prog-row">
                <span class="surf-prog-now-badge">LIVE</span>
                <span class="surf-prog-title">${ch.genre || 'Music Television'}</span>
              </div>
            </div>
          </div>
        `;
      }).join('');

      surfTrack.innerHTML = (actionCardHtml + playlistCardsHtml + ytCardsHtml + tvCardsHtml) || `<div class="surf-empty-msg">No music streams match "${this.surfQuery}"</div>`;

      surfTrack.querySelector('.surf-music-signin-card')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleSurfDrawer(false);
        yt?.openSignInPanel?.();
      });

      surfTrack.querySelector('.surf-music-shuffle-card')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        yt?.playQueue?.(likedTracks, 0, 'Liked Music', true);
      });

      surfTrack.querySelectorAll('.surf-music-pl-item').forEach(card => {
        card.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const pl = filteredPlaylists[Number(card.dataset.musicPlIdx)];
          if (pl && yt) yt.openPlaylistById(pl.playlistId, pl.title, true, false);
        });
      });

      surfTrack.querySelectorAll('.surf-music-yt-item').forEach(card => {
        card.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const idx = Number(card.dataset.musicYtIdx);
          const it = filteredYt[idx];
          if (it && yt) {
            yt.playQueue(filteredYt, idx, likedTracks.length ? 'Liked Music' : 'Music Queue', false);
          }
        });
      });

      surfTrack.querySelectorAll('.surf-music-tv-item').forEach(card => {
        card.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const ch = filteredTv[Number(card.dataset.musicTvIdx)];
          if (ch) this.openPlayer(ch.id);
        });
      });
      return;
    }

    // Dedicated UK Radio Stations View inside Quick Channel Surf
    if (this.surfCategory === 'Radio') {
      const radio = window.ivtvRadio;
      if (!radio) {
        surfTrack.innerHTML = `<div class="surf-empty-msg">UK Radio module unavailable</div>`;
        return;
      }

      if (!Array.isArray(radio.stations) || radio.stations.length === 0) {
        surfTrack.innerHTML = `<div class="surf-empty-msg">Loading UK Radio stations…</div>`;
        if (typeof radio.loadStations === 'function') {
          Promise.resolve(radio.loadStations('hip-hop', '', true)).then(() => {
            if (this.surfCategory === 'Radio') {
              this.renderInPlayerSurfList(currentCategory, currentChannelId);
            }
          });
        }
        return;
      }

      let stations = [...radio.stations];
      if (this.surfQuery) {
        const q = this.surfQuery.toLowerCase();
        stations = stations.filter(st =>
          (st.name || '').toLowerCase().includes(q) ||
          (st.genre || '').toLowerCase().includes(q) ||
          (st.tags || '').toLowerCase().includes(q)
        );
      }

      if (stations.length === 0) {
        surfTrack.innerHTML = `<div class="surf-empty-msg">No UK Radio stations match "${this.surfQuery}"</div>`;
        return;
      }

      const activeId = radio.currentStation?.id || '';
      surfTrack.innerHTML = stations.map((st, idx) => {
        const isNow = activeId && st.id === activeId && radio.isPlaying;
        const logoHtml = st.logo
          ? `<img src="${st.logo}" alt="${st.name}" class="surf-channel-logo" loading="lazy" onerror="this.style.display='none';">`
          : `<span class="surf-fallback-text">📻 ${st.name}</span>`;
        return `
          <div class="surf-channel-item surf-radio-item ${isNow ? 'active' : ''}" data-radio-idx="${idx}" tabindex="0" role="button" title="Listen to ${st.name}">
            <div class="surf-card-header">
              <div class="surf-logo-badge">${logoHtml}</div>
              <div class="surf-meta-corner">
                <span class="${isNow ? 'surf-watching-tag' : 'surf-live-tag'}">${isNow ? '● PLAYING' : 'RADIO'}</span>
                ${st.bitrate ? `<span class="surf-ch-badge">${st.bitrate} kbps</span>` : ''}
              </div>
            </div>
            <div class="surf-card-whats-on">
              <div class="surf-channel-name">${st.name}</div>
              <div class="surf-prog-row">
                <span class="surf-prog-now-badge">LIVE</span>
                <span class="surf-prog-title">${st.genre || 'UK Live Radio'}</span>
              </div>
              <div class="surf-progress-track">
                <div class="surf-progress-fill" style="width: ${isNow ? 100 : 45}%;"></div>
              </div>
              <div class="surf-time-row">
                <span>UK Radio Studio</span>
                <span class="surf-time-left">60fps Visualizer</span>
              </div>
            </div>
          </div>
        `;
      }).join('');

      surfTrack.querySelectorAll('.surf-radio-item').forEach(card => {
        card.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const st = stations[Number(card.dataset.radioIdx)];
          if (!st) return;
          this.closePlayer();
          if (typeof radio.openStudio === 'function') {
            radio.openStudio();
          }
          if (typeof radio.playStation === 'function') {
            radio.playStation(st);
          }
        });
      });
      return;
    }

    // Dedicated YouTube Cinema View inside Quick Channel Surf
    if (this.surfCategory === 'YouTube') {
      const yt = window.ivtvYouTube;
      if (!yt) {
        surfTrack.innerHTML = `<div class="surf-empty-msg">YouTube module unavailable</div>`;
        return;
      }

      let items = typeof yt.getSurfItems === 'function' ? yt.getSurfItems() : [];
      if (this.surfQuery) {
        const q = this.surfQuery.toLowerCase();
        items = items.filter(it =>
          (it.title || '').toLowerCase().includes(q) ||
          (it.channel || '').toLowerCase().includes(q)
        );
      }

      const activeVid = (this.youtubeIframe && this.youtubeIframe.style.display !== 'none' && this.youtubeIframe.src)
        ? (this.youtubeIframe.src.match(/\/embed\/([a-zA-Z0-9_-]{11})/) || [])[1] || ''
        : '';

      const searchCardHtml = `
        <div class="surf-channel-item surf-yt-search-card" style="min-width: 260px; flex: 0 0 260px; justify-content: center;">
          <div class="surf-card-header" style="min-height: 24px;">
            <span style="display:inline-flex;align-items:center;gap:0.4rem;font-size:0.76rem;font-weight:800;color:#ffffff;">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="#ff4d4f"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>
              <span>Search or Paste URL</span>
            </span>
          </div>
          <form id="surf-yt-form" style="display:flex;flex-direction:column;gap:0.5rem;width:100%;" autocomplete="off">
            <input type="text" id="surf-yt-input" value="${yt.escapeHtml(yt.lastQuery || '')}" placeholder="Search YouTube or paste link..." style="width:100%;background:rgba(0,0,0,0.32);border:1px solid rgba(255,255,255,0.18);border-radius:8px;padding:0.42rem 0.6rem;color:#fff;font-size:0.76rem;outline:none;" spellcheck="false" />
            <button type="submit" id="surf-yt-submit" style="background:rgba(255,77,79,0.22);border:none;border-radius:8px;padding:0.38rem 0.6rem;color:#ff8585;font-size:0.74rem;font-weight:700;cursor:pointer;">▶ Play / Search</button>
          </form>
        </div>
      `;

      const videoCardsHtml = items.map((it, idx) => {
        const isNow = activeVid && it.videoId === activeVid;
        const thumb = it.thumbnail || `https://i.ytimg.com/vi/${it.videoId}/hqdefault.jpg`;
        return `
          <div class="surf-channel-item surf-yt-item ${isNow ? 'active' : ''}" data-yt-surf-idx="${idx}" tabindex="0" role="button" title="${yt.escapeHtml(it.title)}">
            <div class="surf-card-header" style="min-height: 44px; gap: 0.55rem;">
              <img src="${yt.escapeHtml(thumb)}" alt="${yt.escapeHtml(it.title)}" style="width:74px;height:42px;object-fit:cover;border-radius:6px;flex-shrink:0;background:#0a0d12;" loading="lazy" />
              <div class="surf-meta-corner" style="flex:1;align-items:flex-end;">
                <span class="${isNow ? 'surf-watching-tag' : (it.isLive ? 'surf-watching-tag' : 'surf-live-tag')}" style="${!isNow && it.isLive ? 'color:#ff6b6b;' : ''}">${isNow ? '● PLAYING' : (it.isLive ? '● LIVE' : (it.duration || 'YOUTUBE'))}</span>
                <span class="surf-ch-badge" style="max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${yt.escapeHtml(it.channel || 'YouTube')}</span>
              </div>
            </div>
            <div class="surf-card-whats-on">
              <div class="surf-channel-name" style="white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.25;">${yt.escapeHtml(it.title)}</div>
            </div>
          </div>
        `;
      }).join('');

      surfTrack.innerHTML = searchCardHtml + videoCardsHtml;

      const form = document.getElementById('surf-yt-form');
      const inp = document.getElementById('surf-yt-input');
      if (form && inp) {
        ['click', 'mousedown', 'keydown'].forEach(ev => {
          inp.addEventListener(ev, (e) => e.stopPropagation());
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const val = inp.value.trim();
          if (!val) return;
          const parsed = yt.parseYouTubeInput(val);
          if (parsed) {
            yt.handleSubmit(val);
            return;
          }
          const btn = document.getElementById('surf-yt-submit');
          if (btn) btn.textContent = 'Searching…';
          await yt.searchYouTube(val);
          if (this.surfCategory === 'YouTube') {
            this.renderInPlayerSurfList(currentCategory, currentChannelId);
          }
        });
      }

      surfTrack.querySelectorAll('.surf-yt-item').forEach(card => {
        card.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const it = items[Number(card.dataset.ytSurfIdx)];
          if (it) yt.playVideo(it);
        });
      });
      return;
    }

    // Dedicated HydraHD Movies & Streaming View inside Quick Channel Surf
    if (this.surfCategory === 'Movies') {
      this.ensureHydraControlsBound();
      const shieldOn = Boolean(this.hydraShieldEnabled);
      surfTrack.innerHTML = `
        <div class="surf-channel-item ${this.isPlayingHydraHD ? 'active' : ''}" id="surf-hydra-launch-main" tabindex="0" role="button" style="min-width: 255px; flex: 0 0 255px;">
          <div class="surf-card-header">
            <div class="surf-logo-badge"><span class="surf-fallback-text">🍿 HYDRAHD</span></div>
            <div class="surf-meta-corner">
              <span class="${this.isPlayingHydraHD ? 'surf-watching-tag' : 'surf-live-tag'}">${this.isPlayingHydraHD ? '● ACTIVE' : 'ON-DEMAND'}</span>
              <span class="surf-ch-badge">${shieldOn ? '🛡 Shield ON' : 'Direct'}</span>
            </div>
          </div>
          <div class="surf-card-whats-on">
            <div class="surf-channel-name">HydraHD Movies &amp; Series</div>
            <div class="surf-prog-row">
              <span class="surf-prog-now-badge">STREAM</span>
              <span class="surf-prog-title">https://hydrahd.gd/</span>
            </div>
          </div>
        </div>
        <div class="surf-channel-item" id="surf-hydra-toggle-shield" tabindex="0" role="button" style="min-width: 225px; flex: 0 0 225px;">
          <div class="surf-card-header">
            <div class="surf-logo-badge"><span class="surf-fallback-text">🛡️ SHIELD</span></div>
            <div class="surf-meta-corner">
              <span class="surf-watching-tag">${shieldOn ? 'ENABLED' : 'OFF'}</span>
            </div>
          </div>
          <div class="surf-card-whats-on">
            <div class="surf-channel-name">${shieldOn ? 'Popup Shield: ON' : 'Popup Shield: OFF'}</div>
            <div class="surf-prog-row">
              <span class="surf-prog-title">Click to toggle sandbox ad blocker</span>
            </div>
          </div>
        </div>
        <div class="surf-channel-item surf-yt-search-card" style="min-width: 265px; flex: 0 0 265px; justify-content: center;">
          <div class="surf-card-header" style="min-height: 24px;">
            <span style="display:inline-flex;align-items:center;gap:0.4rem;font-size:0.76rem;font-weight:800;color:#ffffff;">
              <span>🔗 Open HydraHD URL</span>
            </span>
          </div>
          <form id="surf-hydra-form" style="display:flex;flex-direction:column;gap:0.5rem;width:100%;" autocomplete="off">
            <input type="url" id="surf-hydra-input" value="${this.hydraHdUrl || 'https://hydrahd.gd/'}" placeholder="https://hydrahd.gd/..." style="width:100%;background:rgba(0,0,0,0.32);border:1px solid rgba(255,255,255,0.18);border-radius:8px;padding:0.42rem 0.6rem;color:#fff;font-size:0.76rem;outline:none;" spellcheck="false" />
            <button type="submit" style="background:rgba(251,191,36,0.22);border:none;border-radius:8px;padding:0.38rem 0.6rem;color:#fde68a;font-size:0.74rem;font-weight:700;cursor:pointer;">▶ Load in Theater</button>
          </form>
        </div>
      `;

      document.getElementById('surf-hydra-launch-main')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.openHydraHD('https://hydrahd.gd/');
      });
      document.getElementById('surf-hydra-toggle-shield')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.hydraShieldEnabled = !this.hydraShieldEnabled;
        try { localStorage.setItem('ivtv_hydra_shield_v3', this.hydraShieldEnabled ? '1' : '0'); } catch (err) {}
        this.updateHydraShieldUI();
        if (this.isPlayingHydraHD) {
          this.openHydraHD(this.hydraHdUrl || 'https://hydrahd.gd/', { silentToast: true });
        }
        this.renderInPlayerSurfList();
      });
      const hydraForm = document.getElementById('surf-hydra-form');
      const hydraInp = document.getElementById('surf-hydra-input');
      if (hydraForm && hydraInp) {
        ['click', 'mousedown', 'keydown'].forEach(ev => hydraInp.addEventListener(ev, (e) => e.stopPropagation()));
        hydraForm.addEventListener('submit', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.openHydraHD(hydraInp.value.trim() || 'https://hydrahd.gd/');
        });
      }
      return;
    }

    // Dedicated Local Media Folder View inside Quick Channel Surf
    if (this.surfCategory === 'Local') {
      const lm = window.ivtvLocalMedia;
      if (!lm || !Array.isArray(lm.items) || lm.items.length === 0) {
        surfTrack.innerHTML = `
          <div class="surf-empty-msg" style="display:flex;align-items:center;gap:0.75rem;">
            <span>No hard-drive folder selected yet.</span>
            <button type="button" class="local-pick-btn" id="surf-local-pick-btn">📂 Browse Hard Drive</button>
          </div>
        `;
        const pickBtn = document.getElementById('surf-local-pick-btn');
        if (pickBtn && lm) {
          pickBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            lm.openFolderPicker();
          });
        }
        return;
      }

      let items = [...lm.items];
      if (this.surfQuery) {
        const q = this.surfQuery.toLowerCase();
        items = items.filter(it =>
          it.name.toLowerCase().includes(q) ||
          (it.ext || '').toLowerCase().includes(q)
        );
      }

      const activeItem = lm.currentIndex >= 0 ? lm.items[lm.currentIndex] : null;
      surfTrack.innerHTML = items.map((it, idx) => {
        const isNow = activeItem && activeItem.id === it.id;
        return `
          <div class="surf-channel-item surf-local-item ${isNow ? 'active' : ''}" data-local-surf-idx="${idx}" tabindex="0" role="button" title="${it.filename}">
            <div class="surf-card-header">
              <div class="surf-logo-badge"><span class="surf-fallback-text">${it.kind === 'video' ? '🎬' : '🎵'} ${it.ext}</span></div>
              <div class="surf-meta-corner">
                <span class="${isNow ? 'surf-watching-tag' : 'surf-live-tag'}">${isNow ? '● PLAYING' : (it.kind === 'video' ? 'VIDEO' : 'AUDIO')}</span>
                ${it.size ? `<span class="surf-ch-badge">${lm.formatSize(it.size)}</span>` : ''}
              </div>
            </div>
            <div class="surf-card-whats-on">
              <div class="surf-channel-name">${it.name}</div>
              <div class="surf-prog-row">
                <span class="surf-prog-now-badge">LOCAL</span>
                <span class="surf-prog-title">${lm.folderLabel || 'Selected Folder'}</span>
              </div>
            </div>
          </div>
        `;
      }).join('');

      surfTrack.querySelectorAll('.surf-local-item').forEach(card => {
        card.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const it = items[Number(card.dataset.localSurfIdx)];
          if (it) lm.playItem(it);
        });
      });
      return;
    }

    const surfBtnLabel = document.getElementById('theater-surf-btn-label');
    if (surfBtnLabel && window.IVTV_DATA?.channels) {
      surfBtnLabel.textContent = `${window.IVTV_DATA.channels.length}`;
    }

    const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];

    // Filter by selected category & search query
    let list = [...window.IVTV_DATA.channels];

    const isSports = (c) => {
      const category = (c.category || '').toLowerCase();
      const name = (c.name || '').toLowerCase();
      const id = (c.id || '').toLowerCase();
      return category === 'sports' || name.includes('sport') || id.includes('sport') || id.includes('f1') || id.includes('tnt');
    };

    if ((this.surfCategory === 'smart-for-you' || (this.surfCategory && this.surfCategory.startsWith('smart-col:'))) && window.ivtvSmartAI) {
      list = window.ivtvSmartAI.getChannelsForKey(this.surfCategory);
    } else if (this.surfCategory === 'Favorites') {
      list = favIds.map(id => list.find(c => c.id === id)).filter(Boolean);
    } else if (this.surfCategory === 'most-viewed') {
      const nonSports = list.filter(c => !isSports(c)).sort((a, b) => (b.viewsNum || 0) - (a.viewsNum || 0));
      const sports = list.filter(c => isSports(c)).sort((a, b) => (b.viewsNum || 0) - (a.viewsNum || 0));
      list = [...nonSports, ...sports].slice(0, 20);
    } else if (this.surfCategory === 'sky') {
      list = list.filter(c => this.isSkyChannel(c));
    } else if (this.surfCategory === 'freeview') {
      const fvIds = [
        'bbc-one-uk', 'itv1-uk', 'channel4', 'channel5',
        'bbc-two-uk', 'bbc-three-uk', 'bbc-news-uk',
        'itv2-uk', 'itv3-uk', 'itv4-uk', 'film4-uk',
        'sky-news', 'gb-news'
      ];
      list = list.filter(c => fvIds.includes(c.id));
    } else if (this.surfCategory && this.surfCategory !== 'all') {
      list = list.filter(c => c.category === this.surfCategory);
    }

    if (this.surfQuery) {
      list = list.filter(c =>
        c.name.toLowerCase().includes(this.surfQuery) ||
        (c.chNumber && c.chNumber.toString().includes(this.surfQuery)) ||
        c.category.toLowerCase().includes(this.surfQuery)
      );
    }

    // Sort: Favorited channels ALWAYS placed at the front of the line in the exact user-chosen order!
    const isSportsCategorySelected = this.surfCategory === 'Sports';
    const cat = currentCategory || this.currentChannel?.category;

    const sorted = list.sort((a, b) => {
      const aFavIdx = favIds.indexOf(a.id);
      const bFavIdx = favIds.indexOf(b.id);
      const aIsFav = aFavIdx !== -1;
      const bIsFav = bFavIdx !== -1;

      if (aIsFav && !bIsFav) return -1;
      if (!aIsFav && bIsFav) return 1;
      if (aIsFav && bIsFav) return aFavIdx - bFavIdx;

      if (!isSportsCategorySelected) {
        const aIsSport = isSports(a);
        const bIsSport = isSports(b);
        if (!aIsSport && bIsSport) return -1;
        if (aIsSport && !bIsSport) return 1;
      }

      if (cat) {
        if (a.category === cat && b.category !== cat) return -1;
        if (b.category === cat && a.category !== cat) return 1;
      }

      return (b.viewsNum || 0) - (a.viewsNum || 0);
    });

    const headerCount = document.getElementById('theater-surf-header-count');
    if (headerCount) {
      headerCount.textContent = `${sorted.length} Channels`;
    }

    surfTrack.classList.toggle('is-editing-favorites', Boolean(this.isEditingFavorites));

    if (sorted.length === 0) {
      surfTrack.innerHTML = `
        <div style="padding: 1rem 1.5rem; color: var(--text-muted); font-size: 0.78rem;">
          No channels found matching "${this.surfQuery || this.surfCategory}"
        </div>
      `;
      return;
    }

    surfTrack.innerHTML = sorted.map(ch => {
      const logoSrc = ch.logo || ch.logoUrl || '';
      const fallbackLogo = ch.logoUrl || '';
      const logoHtml = logoSrc
        ? `<img src="${logoSrc}" class="surf-channel-logo" alt="${ch.name}" loading="lazy" onerror="if(this.dataset.fb!=='1'&&'${fallbackLogo}'){this.dataset.fb='1';this.src='${fallbackLogo}';}else{this.style.display='none';}">`
        : '';

      // Get real-time What's On programme data
      let progTitle = `${ch.category} Live Broadcast`;
      let progTime = 'Broadcasting Live';
      let progressPercent = 50;
      let minsLeft = '';
      if (window.ivtvEPG) {
        const prog = window.ivtvEPG.getCurrentProgram(ch.id);
        if (prog) {
          progTitle = prog.title || progTitle;
          if (prog.startTimeFormatted && prog.endTimeFormatted) {
            progTime = `${prog.startTimeFormatted} - ${prog.endTimeFormatted}`;
          }
          if (prog.minutesLeft) {
            minsLeft = `${prog.minutesLeft}m left`;
          }
          progressPercent = typeof prog.progressPercent === 'number' ? prog.progressPercent : 50;
        }
      }

      const isActive = ch.id === currentChannelId;
      const favIdx = favIds.indexOf(ch.id);
      const isFav = favIdx !== -1;
      const isDraggable = Boolean(isFav && this.isEditingFavorites);

      return `
        <div role="button" tabindex="0" class="surf-channel-item ${isActive ? 'active' : ''} ${isFav ? 'is-favorite-card' : ''} ${isDraggable ? 'is-draggable-fav' : ''}" draggable="${isDraggable ? 'true' : 'false'}" data-channel-id="${ch.id}" data-fav-index="${favIdx}" title="${isDraggable ? 'Drag to position favorite channel order' : `${ch.name} — ${progTitle}`}">
          ${isDraggable ? `
            <div class="surf-drag-handle-bar">
              <span class="surf-drag-grip">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="6" r="2.2"/><circle cx="16" cy="6" r="2.2"/><circle cx="8" cy="12" r="2.2"/><circle cx="16" cy="12" r="2.2"/><circle cx="8" cy="18" r="2.2"/><circle cx="16" cy="18" r="2.2"/></svg>
                <span>DRAG #<span class="fav-order-num">${favIdx + 1}</span></span>
              </span>
              <div class="surf-order-arrows">
                <button type="button" class="surf-move-btn prev" data-move-id="${ch.id}" data-dir="-1" title="Move Favorite Left">◀</button>
                <button type="button" class="surf-move-btn next" data-move-id="${ch.id}" data-dir="1" title="Move Favorite Right">▶</button>
              </div>
            </div>
          ` : ''}
          <div class="surf-card-header">
            <div class="surf-logo-badge" title="${ch.name}">
              ${logoHtml || `<span class="surf-fallback-text">${ch.name}</span>`}
            </div>
            <div class="surf-meta-corner">
              <div style="display: flex; align-items: center; gap: 0.25rem;">
                ${isFav ? `<span class="surf-fav-star-badge" title="Favorited Channel #${favIdx + 1}">★ #<span class="fav-order-num">${favIdx + 1}</span></span>` : ''}
                <button type="button" class="surf-card-fav-btn ${isFav ? 'is-fav' : ''}" data-surf-fav-id="${ch.id}" title="${isFav ? 'Remove from Favorites' : 'Add to Favorites'}" aria-label="Toggle Favorite">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="${isFav ? '#fbbf24' : 'none'}" stroke="currentColor" stroke-width="2.2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                  </svg>
                </button>
              </div>
              <div style="display: flex; align-items: center; gap: 0.25rem;">
                ${isActive ? '<span class="surf-watching-tag"><span class="live-pulse-dot" style="width: 4px; height: 4px;"></span> NOW</span>' : '<span class="surf-live-tag">LIVE</span>'}
                ${ch.chNumber ? `<span class="surf-ch-badge">${ch.chNumber}</span>` : ''}
              </div>
            </div>
          </div>

          <div class="surf-card-whats-on">
            <div class="surf-channel-name">${ch.name}</div>
            <div class="surf-prog-row">
              <span class="surf-now-tag">NOW</span>
              <span class="surf-prog-title" title="${progTitle}">${progTitle}</span>
            </div>
            <div class="surf-prog-progress">
              <div class="surf-prog-progress-fill" style="width: ${progressPercent}%;"></div>
            </div>
            <div class="surf-prog-footer">
              <span class="surf-prog-time">${progTime}</span>
              ${minsLeft ? `<span class="surf-prog-mins">${minsLeft}</span>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    if (this.isEditingFavorites && prevScrollLeft > 0) {
      surfTrack.scrollLeft = prevScrollLeft;
    } else {
      surfTrack.scrollLeft = 0;
    }

    // Favorite toggle button on surf cards
    surfTrack.querySelectorAll('.surf-card-fav-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const chId = btn.dataset.surfFavId;
        if (chId && window.ivtvStorage) {
          const added = window.ivtvStorage.toggleFavorite(chId);
          if (this.currentChannel?.id === chId) {
            this.updatePlayerFavState();
          }
          if (window.showToast) {
            const chObj = window.IVTV_DATA?.channels?.find(c => c.id === chId);
            window.showToast(
              added ? `Added ${chObj ? chObj.name : chId} to Favorites ★` : `Removed ${chObj ? chObj.name : chId} from Favorites`,
              added ? 'success' : 'info'
            );
          }
          this.renderInPlayerSurfList(this.currentChannel?.category, this.currentChannel?.id);
        }
      });
    });

    // Quick-move left/right arrow buttons in Edit Mode
    surfTrack.querySelectorAll('.surf-move-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const chId = btn.dataset.moveId;
        const dir = parseInt(btn.dataset.dir || '0', 10);
        if (chId && dir && window.ivtvStorage) {
          const moved = window.ivtvStorage.moveFavorite(chId, dir);
          if (moved) {
            this.renderInPlayerSurfList(this.currentChannel?.category, this.currentChannel?.id);
            if (window.showToast) window.showToast('Favorite channel order updated ★', 'info');
          }
        }
      });
    });

    // Attach click and remote Enter/Space handlers for tuning channels
    surfTrack.querySelectorAll('.surf-channel-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.surf-card-fav-btn') || e.target.closest('.surf-move-btn')) return;
        if (this.justDraggedSurfFav) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        // In Edit Mode, clicking a favorited card does not switch channels so dragging/positioning is effortless
        if (this.isEditingFavorites && item.classList.contains('is-favorite-card')) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const id = item.dataset.channelId;
        if (id && id !== this.currentChannel?.id) {
          this.openPlayer(id);
        }
      });

      item.addEventListener('keydown', (e) => {
        if (e.target.closest('button')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (this.isEditingFavorites && item.classList.contains('is-favorite-card')) return;
          const id = item.dataset.channelId;
          if (id && id !== this.currentChannel?.id) {
            this.openPlayer(id);
          }
        }
      });
    });

    // Setup Drag-and-Drop for Favorited Channels in Edit Mode
    if (this.isEditingFavorites) {
      this.setupSurfFavoritesDragAndDrop(surfTrack);
    }

    // Enable horizontal scroll and drag on the surf drawer track
    if (window.enableHorizontalScrollAndDrag) {
      window.enableHorizontalScrollAndDrag(surfTrack);
    } else if (window.UIControllerInstance && typeof window.UIControllerInstance.enableHorizontalScrollAndDrag === 'function') {
      window.UIControllerInstance.enableHorizontalScrollAndDrag(surfTrack);
    }
  }

  setupSurfFavoritesDragAndDrop(surfTrack) {
    if (!surfTrack) return;

    let draggedCard = null;
    let isDragging = false;

    const refreshOrderBadgesAndSave = () => {
      const favCards = [...surfTrack.querySelectorAll('.surf-channel-item.is-favorite-card')];
      const newOrder = favCards.map((c, idx) => {
        c.dataset.favIndex = String(idx);
        c.querySelectorAll('.fav-order-num').forEach(numEl => {
          numEl.textContent = String(idx + 1);
        });
        return c.dataset.channelId;
      }).filter(Boolean);

      if (window.ivtvStorage && typeof window.ivtvStorage.reorderFavorites === 'function') {
        this.justDraggedSurfFav = true;
        window.ivtvStorage.reorderFavorites(newOrder);
        setTimeout(() => {
          this.justDraggedSurfFav = false;
        }, 250);
      }
    };

    const draggableCards = surfTrack.querySelectorAll('.surf-channel-item.is-draggable-fav');

    draggableCards.forEach(card => {
      card.addEventListener('dragstart', (e) => {
        draggedCard = card;
        isDragging = true;
        this.justDraggedSurfFav = true;
        card.classList.add('is-dragging-card');
        surfTrack.classList.add('track-is-reordering');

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

      card.addEventListener('dragend', () => {
        if (draggedCard) {
          draggedCard.classList.remove('is-dragging-card', 'drag-ghost');
        }
        surfTrack.classList.remove('track-is-reordering');
        refreshOrderBadgesAndSave();
        isDragging = false;
        draggedCard = null;
      });

      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'move';
        }
        if (!draggedCard || draggedCard === card) return;
        if (!card.classList.contains('is-favorite-card')) return;

        const rect = card.getBoundingClientRect();
        const midPoint = rect.left + rect.width / 2;

        if (e.clientX < midPoint) {
          if (card.previousElementSibling !== draggedCard) {
            surfTrack.insertBefore(draggedCard, card);
          }
        } else {
          if (card.nextElementSibling !== draggedCard) {
            surfTrack.insertBefore(draggedCard, card.nextElementSibling);
          }
        }
      });

      card.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        refreshOrderBadgesAndSave();
        if (window.showToast) {
          window.showToast('Favorite channel order updated ★', 'info');
        }
      });

      // Touch drag support
      let touchStartX = 0;
      let touchStartY = 0;
      let touchMoved = false;

      card.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1 || e.target.closest('button')) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchMoved = false;
      }, { passive: true });

      card.addEventListener('touchmove', (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        const touch = e.touches[0];
        const dx = touch.clientX - touchStartX;
        const dy = touch.clientY - touchStartY;

        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          touchMoved = true;
          this.justDraggedSurfFav = true;
          card.classList.add('is-dragging-card');

          const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
          const targetCard = elemBelow ? elemBelow.closest('.surf-channel-item.is-draggable-fav') : null;
          if (targetCard && targetCard !== card && targetCard.parentElement === surfTrack) {
            const rect = targetCard.getBoundingClientRect();
            const midPoint = rect.left + rect.width / 2;
            if (touch.clientX < midPoint) {
              if (targetCard.previousElementSibling !== card) {
                surfTrack.insertBefore(card, targetCard);
              }
            } else {
              if (targetCard.nextElementSibling !== card) {
                surfTrack.insertBefore(card, targetCard.nextElementSibling);
              }
            }
          }
        }
      }, { passive: true });

      card.addEventListener('touchend', () => {
        if (touchMoved) {
          card.classList.remove('is-dragging-card');
          refreshOrderBadgesAndSave();
          if (window.showToast) {
            window.showToast('Favorite channel order updated ★', 'info');
          }
        }
        touchMoved = false;
      });
    });
  }

  setupSideGuideFavoritesDragAndDrop(listEl) {
    if (!listEl) return;

    let draggedCard = null;

    const refreshOrderBadgesAndSave = () => {
      const favCards = [...listEl.querySelectorAll('.side-guide-card.is-favorite-card')];
      const newOrder = favCards.map((c, idx) => {
        c.querySelectorAll('.fav-order-num').forEach(numEl => {
          numEl.textContent = String(idx + 1);
        });
        return c.dataset.channelId;
      }).filter(Boolean);

      if (window.ivtvStorage && typeof window.ivtvStorage.reorderFavorites === 'function') {
        this.justDraggedSurfFav = true;
        window.ivtvStorage.reorderFavorites(newOrder);
        this.renderInPlayerSurfList(this.currentChannel?.category, this.currentChannel?.id);
        setTimeout(() => {
          this.justDraggedSurfFav = false;
        }, 250);
      }
    };

    const draggableCards = listEl.querySelectorAll('.side-guide-card.is-draggable-fav');

    draggableCards.forEach(card => {
      card.addEventListener('dragstart', (e) => {
        draggedCard = card;
        this.justDraggedSurfFav = true;
        card.classList.add('is-dragging-card');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try {
            e.dataTransfer.setData('text/plain', card.dataset.channelId || '');
          } catch (err) {}
        }
      });

      card.addEventListener('dragend', () => {
        if (draggedCard) {
          draggedCard.classList.remove('is-dragging-card');
        }
        refreshOrderBadgesAndSave();
        draggedCard = null;
      });

      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        if (!draggedCard || draggedCard === card) return;
        if (!card.classList.contains('is-favorite-card')) return;

        const rect = card.getBoundingClientRect();
        const midPoint = rect.top + rect.height / 2;
        if (e.clientY < midPoint) {
          if (card.previousElementSibling !== draggedCard) {
            listEl.insertBefore(draggedCard, card);
          }
        } else {
          if (card.nextElementSibling !== draggedCard) {
            listEl.insertBefore(draggedCard, card.nextElementSibling);
          }
        }
      });

      card.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        refreshOrderBadgesAndSave();
        if (window.showToast) {
          window.showToast('Favorite channel order updated ★', 'info');
        }
      });
    });
  }
}

// Global player controller
window.ivtvPlayer = new PlayerController();
