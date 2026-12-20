/* ==========================================================================
   IVTV 2.0 — LOCAL MEDIA (user folder tabs + thumbnail cards)
   Windows: server.py /api/local/* (native folder picker, ffmpeg thumbnails)
   Android: IvtvLocalServer.kt implements the same /api/local/* JSON shape and
            the folder picker goes through window.IVTVAndroid.pickFolder().
   ========================================================================== */

(function () {
  const ACTIVE_TAB_KEY = 'ivtv_local_active_folder_v2';

  class IVTVLocalMedia {
    constructor() {
      this.folders = [];          // [{path, name, exists}]
      this.activeFolder = '';
      this.items = [];            // items of active folder tab
      this.folderLabel = '';
      this.activeFilter = 'all';
      this.searchQuery = '';
      this.currentIndex = -1;
      this.isPicking = false;
      this.initialized = false;
      this.thumbObserver = null;
      this.fallbackThumbCache = new Map();
    }

    formatSize(bytes) {
      if (!bytes || bytes <= 0) return '';
      if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
      if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
      return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }

    cleanTitle(name) {
      return String(name || 'Local Media')
        .replace(/\.[^/.]+$/, '')
        .replace(/[._]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    // ------------------------------------------------------------ folders
    async loadFolders() {
      try {
        const res = await fetch('/api/local/folders');
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || `Could not load folders (HTTP ${res.status})`);
        }
        this.folders = (data && Array.isArray(data.folders)) ? data.folders : [];
      } catch (e) {
        this.folders = [];
        window.showToast?.(e.message || 'Could not load Local Media folders', 'info');
      }
      let saved = '';
      try { saved = localStorage.getItem(ACTIVE_TAB_KEY) || ''; } catch (e) {}
      const target = this.folders.find(f => f.path === saved) || this.folders[0];
      this.renderFolderTabs();
      if (target) {
        await this.selectFolder(target.path, true);
      } else {
        this.items = [];
        this.activeFolder = '';
        this.folderLabel = '';
        this.render();
      }
    }

    async addFolder(path) {
      try {
        const res = await fetch('/api/local/folders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'add', path })
        });
        const data = await res.json();
        if (!data || !data.success) {
          window.showToast && window.showToast(data?.error || 'Could not add that folder', 'info');
          return;
        }
        this.folders = data.folders || [];
        this.renderFolderTabs();
        await this.selectFolder(data.added || path, false);
      } catch (e) {
        window.showToast && window.showToast('Could not add that folder', 'info');
      }
    }

    async removeFolder(path) {
      const f = this.folders.find(x => x.path === path);
      if (!window.confirm(`Remove "${f ? f.name : path}" from Local Media?\n(No files are deleted.)`)) return;
      try {
        const res = await fetch('/api/local/folders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'remove', path })
        });
        const data = await res.json();
        this.folders = (data && data.folders) || this.folders.filter(x => x.path !== path);
      } catch (e) {
        this.folders = this.folders.filter(x => x.path !== path);
      }
      if (this.activeFolder === path) {
        const next = this.folders[0];
        if (next) {
          await this.selectFolder(next.path, true);
        } else {
          this.activeFolder = '';
          this.folderLabel = '';
          this.items = [];
          this.render();
        }
      }
      this.renderFolderTabs();
    }

    async selectFolder(path, silent = false) {
      this.activeFolder = path;
      try { localStorage.setItem(ACTIVE_TAB_KEY, path); } catch (e) {}
      this.renderFolderTabs();
      const track = document.getElementById('local-media-track');
      if (track) track.innerHTML = '<div class="local-empty-state"><span>Scanning folder…</span></div>';
      try {
        const res = await fetch(`/api/local/browse?path=${encodeURIComponent(path)}`);
        const data = await res.json();
        if (!data || !data.success) {
          this.items = [];
          this.folderLabel = path;
          this.render(data?.error || 'Folder not available (drive disconnected?)');
          return false;
        }
        this.items = (data.items || []).map(it => ({ ...it, name: this.cleanTitle(it.filename || it.name), source: 'disk' }));
        this.folderLabel = data.folder || path;
        this.currentIndex = -1;
        this.render();
        if (window.ivtvPlayer && window.ivtvPlayer.surfCategory === 'Local') {
          window.ivtvPlayer.renderInPlayerSurfList();
        }
        if (!silent && window.showToast) {
          window.showToast(`${this.items.length} media file${this.items.length === 1 ? '' : 's'} in ${this.folderLabel}${data.truncated ? ' (first 5,000 shown)' : ''}`, 'success');
        }
        return true;
      } catch (e) {
        this.items = [];
        this.render('Could not read that folder');
        return false;
      }
    }

    async openFolderPicker() {
      if (this.isPicking) return;
      this.isPicking = true;
      const pickLabel = document.getElementById('local-pick-folder-label');
      if (pickLabel) pickLabel.textContent = 'Choose a folder…';
      try {
        // Android TV / tablet: Storage Access Framework picker via JS bridge
        if (window.IVTVAndroid && typeof window.IVTVAndroid.pickFolder === 'function') {
          window.IVTVAndroid.pickFolder();
          return; // result arrives via window.ivtvLocalMedia.onAndroidFolderPicked()
        }
        const res = await fetch('/api/local/pick-folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const data = await res.json();
        if (data && data.success && data.folder) {
          await this.addFolder(data.folder);
        } else if (data && !data.cancelled && window.showToast) {
          window.showToast(data.error || 'Folder picker unavailable', 'info');
        }
      } catch (e) {
        window.showToast && window.showToast('Folder picker unavailable', 'info');
      } finally {
        this.isPicking = false;
        if (pickLabel) pickLabel.textContent = 'Add folder';
      }
    }

    // Called by Android MainActivity after the SAF picker returns (folder already persisted server-side)
    async onAndroidFolderPicked(path) {
      this.isPicking = false;
      const pickLabel = document.getElementById('local-pick-folder-label');
      if (pickLabel) pickLabel.textContent = 'Add folder';
      if (!path) return;
      try {
        const res = await fetch('/api/local/folders');
        const data = await res.json();
        this.folders = data.folders || [];
      } catch (e) {}
      this.renderFolderTabs();
      await this.selectFolder(path, false);
    }

    renderFolderTabs() {
      const el = document.getElementById('local-folder-tabs');
      if (!el) return;
      if (!this.folders.length) {
        el.innerHTML = '<span class="local-folder-tabs-empty">No folders yet — add one to start.</span>';
        return;
      }
      el.innerHTML = this.folders.map((f, i) => `
        <div class="local-folder-tab ${f.path === this.activeFolder ? 'active' : ''} ${f.exists === false ? 'missing' : ''}" role="tab" aria-selected="${f.path === this.activeFolder}">
          <button type="button" class="local-folder-tab-main" data-folder-idx="${i}" title="${this.escapeHtml(f.path)}">📁 ${this.escapeHtml(f.name)}</button>
          <button type="button" class="local-folder-tab-remove" data-folder-remove="${i}" title="Remove this folder" aria-label="Remove ${this.escapeHtml(f.name)}">✕</button>
        </div>`).join('');
    }

    // ------------------------------------------------------------ list
    getFilteredItems() {
      let list = this.items;
      if (this.activeFilter !== 'all') list = list.filter(it => it.kind === this.activeFilter);
      if (this.searchQuery) {
        const q = this.searchQuery.toLowerCase();
        list = list.filter(it =>
          it.name.toLowerCase().includes(q) ||
          (it.ext || '').toLowerCase().includes(q) ||
          (it.relPath || '').toLowerCase().includes(q));
      }
      return list;
    }

    playItem(item) {
      if (!item || !item.streamUrl) return;
      this.currentIndex = this.items.findIndex(i => i.id === item.id);
      if (window.ivtvPlayer && typeof window.ivtvPlayer.openLocalMedia === 'function') {
        window.ivtvPlayer.openLocalMedia(item, this.folderLabel);
      }
      this.render();
    }

    // Used by the custom player (prev/next/shuffle/repeat) & Quick Surf
    stepMedia(delta, opts = {}) {
      if (!this.items.length) return false;
      let nextIdx;
      if (opts.shuffle && this.items.length > 1) {
        do { nextIdx = Math.floor(Math.random() * this.items.length); } while (nextIdx === this.currentIndex);
      } else {
        nextIdx = this.currentIndex + delta;
        if (nextIdx < 0 || nextIdx >= this.items.length) {
          if (opts.wrap === false) return false;
          nextIdx = (nextIdx + this.items.length) % this.items.length;
        }
      }
      this.playItem(this.items[nextIdx]);
      return true;
    }

    scrollToHub() {
      const modal = document.getElementById('theater-modal');
      if (window.ivtvPlayer && modal && modal.classList.contains('active') && window.ivtvPlayer.isOpen) {
        window.ivtvPlayer.closePlayer();
      }
      const sec = document.getElementById('local-media-section');
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    ensureThumbObserver() {
      if (this.thumbObserver || !('IntersectionObserver' in window)) return;
      this.thumbObserver = new IntersectionObserver((entries) => {
        entries.forEach(en => {
          if (!en.isIntersecting) return;
          const img = en.target;
          this.thumbObserver.unobserve(img);
          if (img.dataset.src) {
            img.src = img.dataset.src;
            img.removeAttribute('data-src');
          }
        });
      }, { rootMargin: '200px' });
    }

    generateVideoThumbnail(img, item) {
      const cached = this.fallbackThumbCache.get(item.id);
      if (cached) {
        img.src = cached;
        img.classList.add('loaded');
        return;
      }

      const video = document.createElement('video');
      let completed = false;
      let seekTarget = 0;
      let timeout;

      const cleanup = () => {
        clearTimeout(timeout);
        video.pause();
        video.removeAttribute('src');
        video.load();
      };
      const fail = () => {
        if (completed) return;
        completed = true;
        cleanup();
        img.remove();
      };
      const capture = () => {
        if (completed || !img.isConnected) {
          fail();
          return;
        }
        if (!video.videoWidth || !video.videoHeight) return;
        try {
          const scale = Math.min(320 / video.videoWidth, 180 / video.videoHeight);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
          const thumbnail = canvas.toDataURL('image/jpeg', 0.78);
          this.fallbackThumbCache.set(item.id, thumbnail);
          while (this.fallbackThumbCache.size > 40) {
            this.fallbackThumbCache.delete(this.fallbackThumbCache.keys().next().value);
          }
          img.src = thumbnail;
          img.classList.add('loaded');
          completed = true;
          cleanup();
        } catch (e) {
          fail();
        }
      };

      timeout = setTimeout(fail, 8000);
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.addEventListener('loadedmetadata', () => {
        const duration = video.duration;
        seekTarget = Number.isFinite(duration) && duration > 2
          ? Math.min(1.5, duration - 0.25)
          : 0;
        if (seekTarget > 0) {
          try { video.currentTime = seekTarget; } catch (e) { fail(); }
        }
      }, { once: true });
      video.addEventListener('loadeddata', () => {
        if (seekTarget === 0) capture();
      }, { once: true });
      video.addEventListener('seeked', capture, { once: true });
      video.addEventListener('error', fail, { once: true });
      video.src = item.streamUrl;
      video.load();
    }

    render(errorMsg) {
      const track = document.getElementById('local-media-track');
      const countEl = document.getElementById('local-media-counter');
      const folderBadge = document.getElementById('local-media-folder-label');
      const tabsEl = document.getElementById('local-media-tabs');
      if (!track) return;

      if (tabsEl) {
        tabsEl.querySelectorAll('.local-tab-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.localFilter === this.activeFilter);
        });
      }
      const filtered = this.getFilteredItems();
      if (countEl) countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'File' : 'Files'}`;
      if (folderBadge) folderBadge.textContent = this.folderLabel ? `📁 ${this.folderLabel}` : 'No folder selected';

      if (!filtered.length) {
        const msg = errorMsg || (!this.folders.length
          ? 'Click "+ Add folder" to choose a folder of movies, videos or music. Subfolders are included.'
          : (this.items.length ? 'No files match this filter.' : 'No video or music files found in this folder.'));
        track.innerHTML = `<div class="local-empty-state"><span>${this.escapeHtml(msg)}</span></div>`;
        this._renderedFiltered = [];
        return;
      }

      const activeItem = this.currentIndex >= 0 ? this.items[this.currentIndex] : null;
      const videoIcon = `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><polygon points="10 9 15 12 10 15 10 9" fill="currentColor"/></svg>`;
      const musicIcon = `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;

      track.innerHTML = filtered.map((item, idx) => {
        const isPlaying = activeItem && activeItem.id === item.id;
        let resume = 0;
        try { resume = Number(localStorage.getItem(`ivtv_resume_${item.id}`) || 0); } catch (e) {}
        return `
          <div class="local-media-card channel-card ${isPlaying ? 'active' : ''}" data-local-idx="${idx}" tabindex="0" title="${this.escapeHtml(item.relPath || item.filename)}">
            <div class="local-card-thumb ${item.kind}">
              <span class="local-card-thumb-icon">${item.kind === 'video' ? videoIcon : musicIcon}</span>
              ${item.thumbUrl ? `<img class="local-card-thumb-img" alt="" data-local-idx="${idx}" data-src="${this.escapeHtml(item.thumbUrl)}">` : ''}
              <span class="local-card-ext">${this.escapeHtml(item.ext)}</span>
              ${resume > 0 ? '<span class="local-card-resume" title="Resume available">↻</span>' : ''}
            </div>
            <div class="local-card-body">
              <div class="local-card-title">${this.escapeHtml(item.name)}</div>
              <div class="local-card-sub">
                <span>${item.size ? this.formatSize(item.size) : (item.kind === 'video' ? 'Video' : 'Audio')}</span>
                ${isPlaying ? '<span class="local-playing-tag">● PLAYING</span>' : ''}
              </div>
            </div>
          </div>`;
      }).join('');

      this._renderedFiltered = filtered;
      this.ensureThumbObserver();
      track.querySelectorAll('img[data-src]').forEach(img => {
        const item = filtered[Number(img.dataset.localIdx)];
        const cached = this.fallbackThumbCache.get(item?.id);
        if (cached) {
          img.src = cached;
          img.classList.add('loaded');
          return;
        }
        img.addEventListener('load', () => img.classList.add('loaded'), { once: true });
        img.addEventListener('error', () => {
          if (item?.kind === 'video') this.generateVideoThumbnail(img, item);
          else img.remove();
        }, { once: true });
        if (this.thumbObserver) this.thumbObserver.observe(img);
        else { img.src = img.dataset.src; img.removeAttribute('data-src'); }
      });
    }

    init() {
      if (this.initialized) return;
      this.initialized = true;

      document.getElementById('local-pick-folder-btn')?.addEventListener('click', () => this.openFolderPicker());

      const ftabs = document.getElementById('local-folder-tabs');
      if (ftabs) {
        ftabs.addEventListener('click', (e) => {
          const rm = e.target.closest('[data-folder-remove]');
          if (rm) {
            e.stopPropagation();
            const f = this.folders[Number(rm.dataset.folderRemove)];
            if (f) this.removeFolder(f.path);
            return;
          }
          const main = e.target.closest('[data-folder-idx]');
          if (main) {
            const f = this.folders[Number(main.dataset.folderIdx)];
            if (f) this.selectFolder(f.path, true);
          }
        });
      }

      const tabsEl = document.getElementById('local-media-tabs');
      if (tabsEl) {
        tabsEl.addEventListener('click', (e) => {
          const btn = e.target.closest('.local-tab-btn');
          if (!btn) return;
          this.activeFilter = btn.dataset.localFilter || 'all';
          this.render();
        });
      }

      const searchInput = document.getElementById('local-media-search');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          this.searchQuery = e.target.value.trim();
          this.render();
        });
      }

      const track = document.getElementById('local-media-track');
      if (track) {
        const activate = (e) => {
          const card = e.target.closest('.local-media-card');
          if (!card || !this._renderedFiltered) return;
          const item = this._renderedFiltered[Number(card.dataset.localIdx)];
          if (item) this.playItem(item);
        };
        track.addEventListener('click', activate);
        track.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') activate(e);
        });
      }

      const theaterLocalBtn = document.getElementById('theater-local-btn');
      if (theaterLocalBtn) {
        theaterLocalBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          document.getElementById('theater-more-menu-wrapper')?.classList.remove('open');
          if (window.ivtvPlayer && window.ivtvPlayer.isOpen) {
            window.ivtvPlayer.surfCategory = 'Local';
            document.querySelectorAll('#theater-surf-cats .surf-cat-pill').forEach(p => {
              p.classList.toggle('active', p.dataset.category === 'Local');
            });
            window.ivtvPlayer.toggleSurfDrawer(true);
            window.ivtvPlayer.renderInPlayerSurfList();
          } else {
            this.scrollToHub();
          }
        });
      }

      document.querySelectorAll('[data-nav="local-media"]').forEach(el => {
        el.addEventListener('click', (e) => {
          e.preventDefault();
          this.scrollToHub();
        });
      });

      this.loadFolders();
    }
  }

  window.ivtvLocalMedia = new IVTVLocalMedia();
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => window.ivtvLocalMedia.init(), 300);
  });
})();
