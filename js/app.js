/* ==========================================================================
   IVTV APPLICATION BOOTSTRAPPER
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  // Initialize Components safely
  if (window.ivtvAuth) {
    try {
      window.ivtvAuth.init();
    } catch (e) {
      console.warn('[App] Error initializing ivtvAuth:', e);
    }
  }

  if (window.ivtvPlayer) {
    try {
      window.ivtvPlayer.init();
    } catch (e) {
      console.warn('[App] Error initializing ivtvPlayer:', e);
    }
  }

  if (window.UIControllerInstance) {
    try {
      window.UIControllerInstance.init();
    } catch (e) {
      console.error('[App] Error initializing UIControllerInstance:', e);
    }
  }

  // Handle URL Query Params for auto-play, theater mode, or standalone pop-out window
  const urlParams = new URLSearchParams(window.location.search);
  const playTarget = urlParams.get('play') || urlParams.get('channel');
  const forceHome = urlParams.get('home') === '1';
  // Popout mode is ONLY for single-channel floating player windows, never for the main standalone app
  const isPopout = urlParams.get('popout') === '1' && Boolean(playTarget);

  if (isPopout) {
    document.body.classList.add('popout-mode');
  }

  // Open directly in Theater Mode immediately without any delay or Home Screen flash
  const shouldAutoOpenTheater = Boolean(playTarget) || !forceHome;

  if (shouldAutoOpenTheater && window.ivtvPlayer) {
    const allChannels = window.IVTV_DATA?.channels || [];
    const savedLastId = window.ivtvStorage?.getLastChannel?.() || '';
    let targetChannelId = playTarget || '';

    if (!targetChannelId && savedLastId) {
      if (allChannels.some(c => c.id === savedLastId)) {
        targetChannelId = savedLastId;
      } else {
        // Channel may be an async Plex/M3U channel loading via /api/plex/channels — remember it!
        window.__ivtvPendingLastChannelId = savedLastId;
      }
    }

    if (!targetChannelId) {
      if (window.UIControllerInstance && typeof window.UIControllerInstance.getPrimaryLiveChannel === 'function') {
        targetChannelId = window.UIControllerInstance.getPrimaryLiveChannel();
      } else {
        const favs = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];
        targetChannelId = favs.find(id => allChannels.some(c => c.id === id)) || 'sky-atlantic-uk';
      }
    }

    // Open initial channel without overwriting a pending Plex last-channel ID, and check disk state if localStorage was empty
    const preserveLastId = window.__ivtvPendingLastChannelId || '';
    window.ivtvPlayer.openPlayer(targetChannelId);
    if (preserveLastId) {
      try { localStorage.setItem('ivtv_last_channel_v1', preserveLastId); } catch (e) {}
    } else if (!playTarget && !savedLastId) {
      // Fresh browser storage: check server-side ivtv_app_state.json for last-watched channel!
      fetch('/api/app-state')
        .then(r => r.json())
        .then(st => {
          const diskLast = st?.lastChannelId || '';
          if (diskLast && diskLast !== window.ivtvPlayer.currentChannel?.id) {
            if ((window.IVTV_DATA?.channels || []).some(c => c.id === diskLast)) {
              window.ivtvPlayer.openPlayer(diskLast);
            } else {
              window.__ivtvPendingLastChannelId = diskLast;
            }
          }
        })
        .catch(() => {});
    }
  }

  // Navbar Dynamic Blur on Scroll
  const header = document.querySelector('.app-header');
  window.addEventListener('scroll', () => {
    if (window.scrollY > 40) {
      header?.classList.add('scrolled');
    } else {
      header?.classList.remove('scrolled');
    }
  });

  // ==========================================================================
  // SILENT CACHE PURGE (NO PAGE RELOAD / NO FLASHING)
  // ==========================================================================
  const APP_BUILD_VER = 'v146';
  const lastKnownVer = localStorage.getItem('ivtv_client_build_ver');

  if (lastKnownVer !== APP_BUILD_VER) {
    localStorage.setItem('ivtv_client_build_ver', APP_BUILD_VER);
    if ('caches' in window) {
      caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))).catch(() => {});
    }
  }

  // Dedicated App Reload Button (Top Floating Glass Navbar)
  const reloadBtn = document.getElementById('app-reload-btn');
  if (reloadBtn) {
    reloadBtn.addEventListener('click', async () => {
      reloadBtn.style.transform = 'rotate(360deg)';
      reloadBtn.style.transition = 'transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1)';
      if (window.showToast) window.showToast('Refreshing TV channels & layout...', 'info');
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const r of regs) await r.unregister();
      }
      setTimeout(() => {
        window.location.reload(true);
      }, 150);
    });
  }

  // Handle PWA / Standalone Desktop Installation
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
  });

  const installAppBtn = document.getElementById('nav-install-app-btn');
  if (installAppBtn) {
    installAppBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          if (window.showToast) window.showToast('IVTV installed to desktop successfully!', 'success');
        }
        deferredPrompt = null;
      } else {
        if (window.showToast) {
          window.showToast('Standalone desktop app ready! Launch "IV - TV" from your Desktop.', 'success');
        }
      }
    });
  }

  // Check for Desktop App Updates and show Update item in Menu (+ dot on Menu pill) when available
  const updateAppBtn = document.getElementById('nav-update-app-btn');
  const updateAppLabel = document.getElementById('nav-update-app-label');
  const updateAppHint = document.getElementById('nav-update-app-hint');
  const menuUpdateDot = document.getElementById('nav-menu-update-dot');
  if (updateAppBtn) {
    let latestUpdateInfo = null;
    const checkAppUpdate = async () => {
      try {
        const res = await fetch('/api/app/update/check');
        if (!res.ok) return;
        const data = await res.json();
        if (data?.success && data?.currentVersion) {
          const aboutVer = document.getElementById('about-app-version');
          if (aboutVer) aboutVer.textContent = `IVTV v${data.currentVersion}`;
        }
        if (data?.success && data?.updateAvailable) {
          latestUpdateInfo = data;
          if (updateAppLabel) {
            updateAppLabel.textContent = `Update to v${data.latestVersion}`;
          }
          if (updateAppHint) {
            updateAppHint.textContent = `v${data.currentVersion} → v${data.latestVersion} available`;
          }
          updateAppBtn.title = `Update available: v${data.currentVersion} → v${data.latestVersion}`;
          updateAppBtn.style.display = 'flex';
          if (menuUpdateDot) menuUpdateDot.style.display = 'inline-block';
        } else {
          updateAppBtn.style.display = 'none';
          if (menuUpdateDot) menuUpdateDot.style.display = 'none';
        }
      } catch (e) {
        // Silent ignore when offline
      }
    };

    setTimeout(checkAppUpdate, 1200);

    updateAppBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      if (!latestUpdateInfo) return;
      updateAppBtn.disabled = true;
      if (updateAppLabel) updateAppLabel.textContent = 'Installing Update…';
      try {
        const res = await fetch('/api/app/update/install', { method: 'POST' });
        const result = await res.json();
        if (result?.started) {
          window.showToast?.(`Installing IVTV v${result.latestVersion} in the background…`, 'success');
          if (updateAppLabel) updateAppLabel.textContent = `Updating to v${result.latestVersion}…`;
        } else if (result?.downloadUrl) {
          window.open(result.downloadUrl, '_blank', 'noopener,noreferrer');
          updateAppBtn.disabled = false;
          if (updateAppLabel) updateAppLabel.textContent = `⬆ Update v${latestUpdateInfo.latestVersion}`;
        } else {
          window.showToast?.(result?.message || 'No installer found — check dist/ or GitHub Releases.', 'info');
          updateAppBtn.disabled = false;
          if (updateAppLabel) updateAppLabel.textContent = `⬆ Update v${latestUpdateInfo.latestVersion}`;
        }
      } catch (err) {
        window.showToast?.('Could not start update.', 'error');
        updateAppBtn.disabled = false;
        if (updateAppLabel) updateAppLabel.textContent = `⬆ Update v${latestUpdateInfo.latestVersion}`;
      }
    });
  }

  // About Us Modal (Vian Network / Ivan Clague)
  const aboutBtn = document.getElementById('burger-about-btn');
  const aboutModal = document.getElementById('about-us-modal');
  const aboutCloseBtn = document.getElementById('about-modal-close');
  if (aboutBtn && aboutModal) {
    const closeAbout = () => {
      aboutModal.style.display = 'none';
    };
    aboutBtn.addEventListener('click', (e) => {
      e.preventDefault();
      document.getElementById('nav-burger-wrapper')?.classList.remove('open');
      aboutModal.style.display = 'flex';
    });
    aboutCloseBtn?.addEventListener('click', closeAbout);
    aboutModal.addEventListener('click', (e) => {
      if (e.target === aboutModal) closeAbout();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && aboutModal.style.display === 'flex') {
        closeAbout();
      }
    });
  }

  // Global Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    // Standalone desktop refresh (F5 or Ctrl+R)
    if (e.key === 'F5' || (e.ctrlKey && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      if ('caches' in window) {
        caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))).then(() => {
          window.location.reload(true);
        });
      } else {
        window.location.reload(true);
      }
      return;
    }

    // Focus search on '/' or 'Ctrl+K'
    if ((e.key === '/' || (e.ctrlKey && e.key === 'k')) && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      const searchInput = document.getElementById('nav-search-input');
      if (searchInput) {
        searchInput.readOnly = false;
        searchInput.dataset.userTouched = '1';
        searchInput.focus();
        searchInput.select();
      }
    }

    // Escape clears search or blurs
    if (e.key === 'Escape') {
      const searchInput = document.getElementById('nav-search-input');
      if (document.activeElement === searchInput) {
        searchInput.value = '';
        searchInput.blur();
        window.UIControllerInstance?.handleSearch('');
      }
    }
  });

  // Harden all non-auth search/prompt inputs against Chromium Password Manager autofill on launch
  const guardedSearchIds = [
    'nav-search-input',
    'smart-ai-input',
    'smart-ai-key-input',
    'yt-search-input',
    'yt-cookie-input',
    'yt-handle-input',
    'yt-oauth-client-input',
    'yt-oauth-secret-input',
    'voice-hud-cmd-input',
    'voice-hud-key-input',
    'local-folder-path-input',
    'local-media-search',
    'us-tv-search-input'
  ];

  const scrubUntouchedInputs = () => {
    guardedSearchIds.forEach((id) => {
      const el = document.getElementById(id);
      if (!el || el.dataset.userTouched === '1') return;
      if (id === 'local-folder-path-input' && localStorage.getItem('ivtv_local_media_folder_v1')) {
        el.readOnly = true;
        return;
      }
      if (el.value) {
        el.value = '';
        if (id === 'nav-search-input') {
          window.UIControllerInstance?.handleSearch('');
        }
      }
      el.readOnly = true;
    });
  };

  guardedSearchIds.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.readOnly = true;

    const unlock = () => {
      el.dataset.userTouched = '1';
      el.readOnly = false;
    };

    el.addEventListener('pointerdown', unlock);
    el.addEventListener('keydown', unlock);
    el.addEventListener('blur', () => {
      if (!el.value.trim()) {
        el.readOnly = true;
      }
    });
    el.addEventListener('input', () => {
      if (el.dataset.userTouched !== '1') {
        el.value = '';
        el.readOnly = true;
        if (id === 'nav-search-input') {
          window.UIControllerInstance?.handleSearch('');
        }
      }
    });
  });

  scrubUntouchedInputs();
  setTimeout(scrubUntouchedInputs, 180);
  setTimeout(scrubUntouchedInputs, 650);

  // Dedicated Brand Home Link Smooth Scroll
  const brandLogo = document.getElementById('brand-home-link');
  if (brandLogo) {
    brandLogo.addEventListener('click', (e) => {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // Smooth scroll links
  document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function(e) {
      const href = this.getAttribute('href');
      if (!href || href === '#' || href === '#!') {
        if (this.id === 'brand-home-link') {
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }
      e.preventDefault();
      try {
        const target = document.querySelector(href);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth' });
        }
      } catch (err) {}
    });
  });

  // ==========================================================================
  // SERVICE WORKER REGISTRATION (OFFLINE / PWA)
  // ==========================================================================
  if ('serviceWorker' in navigator && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js?v=146')
        .then((reg) => {
          console.log('[IVTV PWA] Service Worker registered successfully (scope: ' + reg.scope + ')');
        })
        .catch((err) => {
          console.warn('[IVTV PWA] Service Worker registration note:', err);
        });
    });
  }

  // ==========================================================================
  // OFFLINE / ONLINE CONNECTIVITY MONITOR
  // ==========================================================================
  const statusPill = document.getElementById('network-status-pill');
  const statusText = document.getElementById('network-status-text');

  function updateNetworkStatus(isOnline, isInitial = false) {
    if (!statusPill) return;

    if (isOnline) {
      statusPill.className = 'network-status-pill online';
      statusPill.title = 'Network status: Connected to live UK feeds';
      if (statusText) statusText.textContent = 'ONLINE';
      if (!isInitial) {
        window.showToast('Back Online — Live streams reconnected', 'success');
        if (window.ivtvEPG && typeof window.ivtvEPG.refreshLiveEPG === 'function') {
          window.ivtvEPG.refreshLiveEPG();
        }
      }
    } else {
      statusPill.className = 'network-status-pill offline';
      statusPill.title = 'Network status: Offline mode active (EPG & Directory cached)';
      if (statusText) statusText.textContent = 'OFFLINE';
      if (!isInitial) {
        window.showToast('Offline Mode Active — Guide, Favorites & Directory available', 'info');
      }
    }
  }

  // Initial check
  updateNetworkStatus(navigator.onLine, true);

  // Network transition events
  window.addEventListener('online', () => updateNetworkStatus(true));
  window.addEventListener('offline', () => updateNetworkStatus(false));

  // Welcome Toast Notification
  setTimeout(() => {
    if (navigator.onLine) {
      window.showToast('IVTV Live — 70 UK & Sky Channels Streaming in HD', 'success');
    } else {
      window.showToast('IVTV Offline Mode — Full TV Guide & Directory Ready', 'info');
    }
  }, 900);
});

// Homepage hero typewriter: one prompt at a time (watch -> listen), looped + static mic toggle
(function initHeroTypewriter() {
  const el = document.getElementById('hero-text-shimmer');
  const micBtn = document.getElementById('hero-mic-btn');
  if (micBtn) {
    micBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      window.ivtvGeminiVoice?.toggleWakeWord();
    });
  }
  const radioBtn = document.getElementById('hero-radio-btn');
  if (radioBtn) {
    radioBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      window.ivtvRadio?.openStudio('hip-hop');
    });
  }
  if (!el) return;
  const prompts = [
    'What do you want to watch?',
    'What do you want to listen to?',
  ];
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitVisible = async () => { while (document.visibilityState === 'hidden') await sleep(500); };

  (async function loop() {
    let i = 0;
    while (true) {
      const text = prompts[i % prompts.length];
      if (reduce) {
        el.textContent = text;
        await sleep(4000);
      } else {
        for (let c = 1; c <= text.length; c++) {
          await waitVisible();
          el.textContent = text.slice(0, c);
          await sleep(55);
        }
        await sleep(2200);
        for (let c = text.length - 1; c >= 0; c--) {
          await waitVisible();
          el.textContent = text.slice(0, c);
          await sleep(28);
        }
        await sleep(350);
      }
      i++;
    }
  })();
})();