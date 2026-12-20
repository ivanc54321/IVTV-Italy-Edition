/* ==========================================================================
   IVTV 2.0 — YOUTUBE HUB, GOOGLE SIGN-IN, LIKED MUSIC (LM) & MY PLAYLISTS
   Supports:
   1. Zero-Setup Browser Session Sync (SAPISIDHASH Innertube + Android WebView
      1-Click Google Login Bridge) -> syncs actual Liked Music (LM) & Playlists
   2. Official Google OAuth 2.0 (Web Popup + TV Device Code at google.com/device)
   3. Full Playlist Browsing, Play All, Shuffle & Queueing into Hybrid Player
   ========================================================================== */

(function () {
  const YT_FAVS_KEY = 'ivtv_yt_favs_v1';
  const YT_RECENT_KEY = 'ivtv_yt_recent_v1';
  const YT_LIKED_MUSIC_URL = 'https://music.youtube.com/playlist?list=LM';

  const CURATED_YOUTUBE = [
    {
      videoId: 'jfKfPfyJRdk',
      title: 'lofi hip hop radio 📚 beats to relax/study to',
      channel: 'Lofi Girl',
      isLive: true,
      duration: 'LIVE',
      thumbnail: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg'
    },
    {
      videoId: '5yx6BWlEVcY',
      title: 'Chillhop Radio — jazzy & lofi hip hop beats 🐾',
      channel: 'Chillhop Music',
      isLive: true,
      duration: 'LIVE',
      thumbnail: 'https://i.ytimg.com/vi/5yx6BWlEVcY/hqdefault.jpg'
    },
    {
      videoId: '4xDzrJKXOOY',
      title: 'synthwave radio 🌌 beats to chill/game to',
      channel: 'Lofi Girl',
      isLive: true,
      duration: 'LIVE',
      thumbnail: 'https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg'
    },
    {
      videoId: 'YDvsBbKfLPA',
      title: 'Sky News Live — Breaking UK & World News',
      channel: 'Sky News',
      isLive: true,
      duration: 'LIVE',
      thumbnail: 'https://i.ytimg.com/vi/YDvsBbKfLPA/hqdefault.jpg'
    },
    {
      videoId: 'gCNeDWCI0vo',
      title: 'Al Jazeera English | Live Global News',
      channel: 'Al Jazeera English',
      isLive: true,
      duration: 'LIVE',
      thumbnail: 'https://i.ytimg.com/vi/gCNeDWCI0vo/hqdefault.jpg'
    },
    {
      videoId: 'xRPjKQtRXR8',
      title: 'NASA Live: Official Stream of NASA TV & Earth From Space',
      channel: 'NASA',
      isLive: true,
      duration: 'LIVE',
      thumbnail: 'https://i.ytimg.com/vi/xRPjKQtRXR8/hqdefault.jpg'
    },
    {
      videoId: 'Ap-UM1O9RBU',
      title: 'FRANCE 24 English — LIVE International News',
      channel: 'FRANCE 24 English',
      isLive: true,
      duration: 'LIVE',
      thumbnail: 'https://i.ytimg.com/vi/Ap-UM1O9RBU/hqdefault.jpg'
    },
    {
      videoId: 'LuKwFajn37U',
      title: 'DW News Live — Breaking World & European News',
      channel: 'DW News',
      isLive: true,
      duration: 'LIVE',
      thumbnail: 'https://i.ytimg.com/vi/LuKwFajn37U/hqdefault.jpg'
    }
  ];

  const CURATED_MUSIC_STREAMS = CURATED_YOUTUBE.slice(0, 3);

  const QUICK_TOPICS = [
    { label: '🎵 My Liked Music', action: 'music' },
    { label: '📂 My Playlists', action: 'playlists' },
    { label: 'Live Music', query: 'live music radio stream' },
    { label: '4K Nature', query: '4k ultra hd nature documentary' },
    { label: 'Premier League', query: 'premier league highlights' },
    { label: 'Movie Trailers', query: 'official movie trailers 2026 4k' }
  ];

  class IVTVYouTubeHub {
    constructor() {
      this.activeTab = 'curated'; // 'curated' | 'music' | 'playlists' | 'search' | 'saved'
      this.searchResults = [];
      this.likedMusic = [];
      this.playlists = [];
      this.openedPlaylist = null; // { playlistId, title, items: [] }
      this.lastQuery = '';
      this.favorites = this.loadJSON(YT_FAVS_KEY, []);
      this.recent = this.loadJSON(YT_RECENT_KEY, []);
      this.account = {
        signedIn: false,
        mode: '',
        displayName: '',
        handle: '',
        avatar: '',
        clientId: ''
      };
      this.devicePollTimer = null;
      this.isSearching = false;
      this.isLoadingLibrary = false;
      this.initialized = false;
    }

    loadJSON(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return fallback;
      }
    }

    saveJSON(key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch (e) {}
    }

    isSignedIn() {
      return Boolean(this.account && this.account.signedIn);
    }

    escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    getItemKey(item) {
      if (!item) return '';
      if (typeof item === 'string') return item;
      return item.videoId || item.id || (item.playlistId ? `list:${item.playlistId}` : '');
    }

    isFavorite(itemOrId) {
      const key = this.getItemKey(itemOrId);
      if (!key) return false;
      return this.favorites.some(item => this.getItemKey(item) === key);
    }

    toggleFavorite(item) {
      const key = this.getItemKey(item);
      if (!key) return;
      if (this.isFavorite(item)) {
        this.favorites = this.favorites.filter(f => this.getItemKey(f) !== key);
      } else {
        this.favorites = [
          {
            id: item.id || key,
            videoId: item.videoId || '',
            playlistId: item.playlistId || '',
            title: item.title || 'YouTube Video',
            channel: item.channel || 'YouTube',
            duration: item.duration || '',
            isLive: Boolean(item.isLive),
            thumbnail: item.thumbnail || (item.videoId ? `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg` : 'assets/images/hero-cinema-neon.jpg')
          },
          ...this.favorites
        ].slice(0, 40);
      }
      this.saveJSON(YT_FAVS_KEY, this.favorites);
      this.render();
    }

    addRecent(item) {
      if (!item || !item.videoId) return;
      this.recent = [
        {
          videoId: item.videoId,
          title: item.title || 'YouTube Video',
          channel: item.channel || 'YouTube',
          duration: item.duration || '',
          isLive: Boolean(item.isLive),
          thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
          watchedAt: Date.now()
        },
        ...this.recent.filter(r => r.videoId !== item.videoId)
      ].slice(0, 30);
      this.saveJSON(YT_RECENT_KEY, this.recent);
    }

    /* ========================================================================
       GOOGLE SIGN-IN & PERSONAL LIBRARY SYNC (OAUTH + TV CODE + COOKIE SESSION)
       ======================================================================== */
    async loadAccountAndLibrary(forceRefresh = false) {
      this.isLoadingLibrary = true;
      try {
        const res = await fetch(`/api/youtube/library${forceRefresh ? '?refresh=1' : ''}`);
        const data = await res.json();
        if (data && data.account) {
          this.account = data.account;
        }
        if (Array.isArray(data?.likedMusic)) {
          this.likedMusic = data.likedMusic;
        }
        if (Array.isArray(data?.playlists)) {
          this.playlists = data.playlists;
        }
      } catch (e) {
        console.warn('[YouTubeHub] Library load warning:', e);
      } finally {
        this.isLoadingLibrary = false;
        this.updateAccountUI();
        this.render();
      }
    }

    openSignInPanel() {
      this.scrollToHub(false);
      const panel = document.getElementById('yt-account-panel');
      const btn = document.getElementById('yt-account-btn');
      if (panel) panel.classList.add('open');
      if (btn) btn.setAttribute('aria-expanded', 'true');
    }

    openBrowserGoogleSignIn() {
      // On XGODY Android TV / Mobile APK: invoke native WebView Google Sign-In dialog with auto-cookie capture!
      if (window.AndroidYouTubeAuth && typeof window.AndroidYouTubeAuth.openGoogleLogin === 'function') {
        window.AndroidYouTubeAuth.openGoogleLogin();
        return;
      }

      const w = 540;
      const h = 680;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
      const loginUrl = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2Fplaylist%3Flist%3DLM';
      window.open(loginUrl, 'ivtv_youtube_login', `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,status=no`);

      if (window.showToast) {
        window.showToast('Sign into Google in the window, then paste your Cookie header (or use Sign in with Google OAuth)', 'info');
      }
    }

    async syncCookieSession(rawCookie) {
      const cleaned = (rawCookie || '').trim();
      if (!cleaned) {
        if (window.showToast) window.showToast('Paste your YouTube / YouTube Music Cookie header or cookies.txt first', 'info');
        return;
      }
      const btn = document.getElementById('yt-cookie-submit-btn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Syncing…';
      }
      try {
        const res = await fetch('/api/youtube/cookies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cookie: cleaned })
        });
        const data = await res.json();
        if (!data.success) {
          if (window.showToast) window.showToast(data.error || 'Could not verify YouTube session cookies', 'info');
          return;
        }
        if (data.account) this.account = data.account;
        if (data.library) {
          this.likedMusic = data.library.likedMusic || [];
          this.playlists = data.library.playlists || [];
        }
        const cookieInp = document.getElementById('yt-cookie-input');
        if (cookieInp) cookieInp.value = '';
        document.getElementById('yt-account-panel')?.classList.remove('open');
        this.activeTab = 'music';
        this.updateAccountUI();
        this.render();
        if (window.showToast) {
          window.showToast(
            `Connected as ${this.account.displayName} — ${this.likedMusic.length} Liked tracks & ${this.playlists.length} Playlists synced!`,
            'success'
          );
        }
      } catch (err) {
        if (window.showToast) window.showToast('Failed to sync YouTube session', 'info');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Sync Session';
        }
      }
    }

    async startGoogleOAuthPopup() {
      const clientInput = document.getElementById('yt-oauth-client-input');
      const secretInput = document.getElementById('yt-oauth-secret-input');
      const clientId = (clientInput?.value || this.account.clientId || '').trim();
      const clientSecret = (secretInput?.value || '').trim();

      if (!clientId) {
        if (window.showToast) {
          window.showToast('Enter your Google OAuth Client ID first, or use Option 1 (Zero-Setup Session Sync)', 'info');
        }
        if (clientInput) {
          clientInput.readOnly = false;
          clientInput.dataset.userTouched = '1';
          clientInput.focus();
        }
        return;
      }

      try {
        await fetch('/api/youtube/oauth-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId, clientSecret })
        });
        this.account.clientId = clientId;
      } catch (e) {}

      const redirectUri = `${window.location.origin}/api/youtube/oauth-callback`;
      const scope = 'https://www.googleapis.com/auth/youtube.readonly';
      const authUrl =
        `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&response_type=token` +
        `&scope=${encodeURIComponent(scope)}` +
        `&include_granted_scopes=true&prompt=select_account`;

      const w = 520;
      const h = 660;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
      window.open(authUrl, 'ivtv_yt_oauth', `width=${w},height=${h},left=${left},top=${top}`);
    }

    async startDeviceCodeFlow() {
      const clientInput = document.getElementById('yt-oauth-client-input');
      const secretInput = document.getElementById('yt-oauth-secret-input');
      const customClientId = (clientInput?.value || '').trim();
      const customClientSecret = (secretInput?.value || '').trim();
      const hasAnyId = Boolean(customClientId || this.account.tvClientId || this.account.clientId);

      if (!hasAnyId) {
        if (window.showToast) {
          window.showToast('Enter a Google OAuth Client ID (TVs and Limited-Input devices) first', 'info');
        }
        return;
      }

      clearInterval(this.devicePollTimer);
      const box = document.getElementById('yt-device-code-box');
      const digits = document.getElementById('yt-device-code-digits');
      const link = document.getElementById('yt-device-verify-link');
      const status = document.getElementById('yt-device-code-status');

      try {
        const res = await fetch('/api/youtube/device/code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: customClientId, clientSecret: customClientSecret })
        });
        const data = await res.json();
        if (!data.success) {
          if (window.showToast) window.showToast(data.error || 'Could not start TV code flow', 'info');
          return;
        }
        if (box) box.style.display = 'block';
        if (digits) digits.textContent = data.userCode || '----';
        if (link) {
          link.href = data.verificationUrl || 'https://www.google.com/device';
          link.textContent = (data.verificationUrl || 'https://www.google.com/device').replace(/^https?:\/\/(www\.)?/, '');
        }
        if (status) status.textContent = 'Waiting for you to approve on your phone or PC…';

        const intervalMs = Math.max(4, Number(data.interval || 5)) * 1000;
        this.devicePollTimer = setInterval(async () => {
          try {
            const pRes = await fetch('/api/youtube/device/poll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
            const pData = await pRes.json();
            if (pData.status === 'connected') {
              clearInterval(this.devicePollTimer);
              if (box) box.style.display = 'none';
              document.getElementById('yt-account-panel')?.classList.remove('open');
              this.activeTab = 'music';
              await this.loadAccountAndLibrary(true);
              if (window.showToast) {
                window.showToast(`Signed in to YouTube as ${this.account.displayName}!`, 'success');
              }
            } else if (pData.status === 'expired' || pData.status === 'error') {
              clearInterval(this.devicePollTimer);
              if (status) status.textContent = pData.error || 'Code expired.';
            }
          } catch (e) {}
        }, intervalMs);
      } catch (e) {
        if (window.showToast) window.showToast('Failed to request Google TV code', 'info');
      }
    }

    async signOut() {
      clearInterval(this.devicePollTimer);
      try {
        await fetch('/api/youtube/signout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      } catch (e) {}
      this.account.signedIn = false;
      this.account.displayName = '';
      this.account.avatar = '';
      this.likedMusic = [];
      this.playlists = [];
      this.openedPlaylist = null;
      this.updateAccountUI();
      this.render();
      document.getElementById('yt-account-panel')?.classList.remove('open');
      if (window.showToast) window.showToast('Signed out of YouTube in IVTV', 'info');
    }

    updateAccountUI() {
      const btn = document.getElementById('yt-account-btn');
      const label = document.getElementById('yt-account-btn-label');
      const avatarEl = document.getElementById('yt-account-avatar');
      const statusText = document.getElementById('yt-account-status-text');
      const signoutBtn = document.getElementById('yt-signout-btn');
      const refreshBtn = document.getElementById('yt-refresh-library-btn');
      const browserLoginLabel = document.getElementById('yt-browser-login-label');

      if (window.AndroidYouTubeAuth && browserLoginLabel) {
        browserLoginLabel.textContent = '1-Click Sign in with Google';
      }

      const signedIn = this.isSignedIn();
      if (btn) btn.classList.toggle('is-signed-in', signedIn);
      if (label) {
        label.textContent = signedIn
          ? (this.account.displayName || this.account.handle || 'Google Connected')
          : 'Sign in with Google';
      }
      if (avatarEl) {
        if (signedIn && this.account.avatar) {
          avatarEl.innerHTML = `<img src="${this.escapeHtml(this.account.avatar)}" alt="" style="width:18px;height:18px;border-radius:50%;object-fit:cover;" />`;
        } else {
          avatarEl.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
        }
      }
      if (statusText) {
        statusText.textContent = signedIn
          ? `Signed in as ${this.account.displayName || 'YouTube Account'} — ${this.likedMusic.length} Liked tracks & ${this.playlists.length} Playlists ready`
          : 'Sign in with Google to load your actual Liked Music (LM) & Personal Playlists';
      }
      if (signoutBtn) signoutBtn.style.display = signedIn ? 'inline-flex' : 'none';
      if (refreshBtn) refreshBtn.style.display = signedIn ? 'inline-flex' : 'none';
    }

    /* ========================================================================
       URL PARSER, PLAYLIST RESOLVER & QUEUE PLAYBACK
       ======================================================================== */
    parseYouTubeInput(raw) {
      const text = (raw || '').trim();
      if (!text) return null;

      if (/^[a-zA-Z0-9_-]{11}$/.test(text)) {
        return { videoId: text, playlistId: '' };
      }

      try {
        const withProto = /^https?:\/\//i.test(text) ? text : `https://${text}`;
        const url = new URL(withProto);
        const host = url.hostname.replace(/^www\./i, '').toLowerCase();
        if (host === 'youtu.be') {
          const id = url.pathname.replace(/^\//, '').split('/')[0];
          if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
            return { videoId: id, playlistId: url.searchParams.get('list') || '' };
          }
        }
        if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
          const v = url.searchParams.get('v');
          const list = url.searchParams.get('list') || '';
          if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) {
            return { videoId: v, playlistId: list };
          }
          const parts = url.pathname.split('/').filter(Boolean);
          if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0]) && /^[a-zA-Z0-9_-]{11}$/.test(parts[1])) {
            return { videoId: parts[1], playlistId: list };
          }
          if (list) {
            return { videoId: '', playlistId: list };
          }
        }
      } catch (e) {}

      return null;
    }

    openYouTubeMusicWindow(url = YT_LIKED_MUSIC_URL) {
      const w = Math.min(1220, Math.round(window.screen.availWidth * 0.86));
      const h = Math.min(780, Math.round(window.screen.availHeight * 0.84));
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
      const win = window.open(
        url || YT_LIKED_MUSIC_URL,
        'ivtv_youtube_music',
        `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,status=no`
      );
      if (!win) {
        window.open(url || YT_LIKED_MUSIC_URL, '_blank', 'noopener');
      }
    }

    playQueue(tracks, startIndex = 0, queueTitle = 'YouTube Queue', shuffle = false) {
      const valid = (tracks || []).filter(t => t && t.videoId);
      if (!valid.length) {
        if (!this.isSignedIn()) {
          if (window.showToast) {
            window.showToast('Sign in with Google first to load your personal Liked Music & Playlists', 'info');
          }
          this.openSignInPanel();
        } else if (window.showToast) {
          window.showToast('No playable tracks found in this playlist yet', 'info');
        }
        return;
      }

      let queue = [...valid];
      let idx = Math.max(0, Math.min(queue.length - 1, startIndex));
      if (shuffle && queue.length > 1) {
        for (let i = queue.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [queue[i], queue[j]] = [queue[j], queue[i]];
        }
        idx = 0;
      }

      const current = queue[idx];
      this.addRecent(current);
      if (window.ivtvPlayer && typeof window.ivtvPlayer.openYouTubeVideo === 'function') {
        window.ivtvPlayer.openYouTubeVideo(current, {
          queue,
          queueIndex: idx,
          queueTitle
        });
      }
    }

    async openPlaylistById(playlistId, titleHint = 'Playlist', autoPlay = false, shuffle = false) {
      const pid = (playlistId || '').trim();
      if (!pid) return;

      if ((pid === 'LM' || pid === 'LL') && !this.isSignedIn()) {
        if (window.showToast) {
          window.showToast('Sign in with Google to sync your personal Liked Music (LM) & Playlists!', 'info');
        }
        this.openSignInPanel();
        return;
      }

      if (pid === 'LM' && this.likedMusic.length > 0) {
        if (autoPlay) {
          this.playQueue(this.likedMusic, 0, 'Liked Music', shuffle);
        } else {
          this.activeTab = 'music';
          this.render();
        }
        return;
      }

      this.isSearching = true;
      this.activeTab = 'playlists';
      this.render();

      try {
        const res = await fetch(`/api/youtube/playlist?list=${encodeURIComponent(pid)}`);
        const data = await res.json();
        const items = Array.isArray(data?.items) ? data.items : [];
        this.openedPlaylist = {
          playlistId: pid,
          title: (data?.title && data.title !== 'Playlist') ? data.title : titleHint,
          items
        };
        this.isSearching = false;
        this.render();

        if (autoPlay && items.length > 0) {
          this.playQueue(items, 0, this.openedPlaylist.title, shuffle);
        } else if (!items.length && window.showToast) {
          window.showToast(
            this.isSignedIn()
              ? 'Playlist is empty or unavailable'
              : 'Private playlist — Sign in with Google above to load your private playlists',
            'info'
          );
        }
      } catch (e) {
        this.isSearching = false;
        this.render();
        if (window.showToast) window.showToast('Could not load playlist tracks', 'info');
      }
    }

    playLikedMusic(shuffle = false) {
      if (this.likedMusic.length > 0) {
        this.playQueue(this.likedMusic, 0, 'Liked Music', shuffle);
        return;
      }
      if (!this.isSignedIn()) {
        if (window.showToast) {
          window.showToast('Sign in with Google to play your personal Liked Music (LM)!', 'info');
        }
        this.openSignInPanel();
        return;
      }
      this.openPlaylistById('LM', 'Liked Music', true, shuffle);
    }

    playVideo(item, queueContext = null) {
      if (!item) return;
      if (!item.videoId && item.playlistId) {
        this.openPlaylistById(item.playlistId, item.title || 'Playlist', true, false);
        return;
      }
      if (!item.videoId) return;
      this.addRecent(item);
      if (window.ivtvPlayer && typeof window.ivtvPlayer.openYouTubeVideo === 'function') {
        window.ivtvPlayer.openYouTubeVideo(item, queueContext);
      }
      if (this.activeTab === 'saved') {
        this.render();
      }
    }

    async handleSubmit(rawInput) {
      const cleaned = (rawInput || '').trim();
      if (!cleaned) return;

      const parsed = this.parseYouTubeInput(cleaned);
      if (parsed) {
        if (parsed.playlistId && !parsed.videoId) {
          await this.openPlaylistById(parsed.playlistId, `Playlist (${parsed.playlistId})`, true, false);
          return;
        }
        const item = {
          videoId: parsed.videoId,
          playlistId: parsed.playlistId || '',
          title: `YouTube (${parsed.videoId})`,
          channel: 'YouTube',
          thumbnail: `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`
        };
        this.playVideo(item);
        return;
      }

      await this.searchYouTube(cleaned);
    }

    async searchYouTube(query) {
      const q = (query || '').trim();
      if (!q || this.isSearching) return;

      this.isSearching = true;
      this.lastQuery = q;
      this.activeTab = 'search';
      this.setBusyUI(true);
      this.render();

      try {
        const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        this.searchResults = (data && data.success && Array.isArray(data.items)) ? data.items : [];
      } catch (err) {
        this.searchResults = [];
      } finally {
        this.isSearching = false;
        this.setBusyUI(false);
        this.render();
      }
    }

    setBusyUI(busy) {
      const btn = document.getElementById('yt-search-submit-btn');
      if (btn) {
        btn.disabled = busy;
        btn.textContent = busy ? 'Searching…' : 'Play / Search';
      }
    }

    scrollToHub(focusInput = false) {
      if (window.ivtvPlayer && typeof window.ivtvPlayer.closePlayer === 'function') {
        const modal = document.getElementById('theater-modal');
        if (modal && modal.classList.contains('active')) {
          window.ivtvPlayer.closePlayer();
        }
      }
      const sec = document.getElementById('youtube-hub-section');
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (focusInput) {
        setTimeout(() => {
          const inp = document.getElementById('yt-search-input');
          if (inp) {
            inp.readOnly = false;
            inp.dataset.userTouched = '1';
            inp.focus();
          }
        }, 360);
      }
    }

    getMusicItems() {
      const seen = new Set();
      return [...this.likedMusic, ...CURATED_MUSIC_STREAMS].filter(it => {
        if (!it || !it.videoId || seen.has(it.videoId)) return false;
        seen.add(it.videoId);
        return true;
      });
    }

    getSurfItems() {
      // If a playlist queue is currently loaded in player, surface those tracks first!
      const activeQueue = window.ivtvPlayer?.ytQueue || [];
      const seen = new Set();
      const combined = [
        ...activeQueue,
        ...this.likedMusic.slice(0, 15),
        ...this.searchResults,
        ...this.favorites,
        ...this.recent,
        ...CURATED_YOUTUBE
      ];
      return combined.filter(item => {
        if (!item || !item.videoId || seen.has(item.videoId)) return false;
        seen.add(item.videoId);
        return true;
      });
    }

    /* ========================================================================
       RENDER YOUTUBE HUB (CURATED, LIKED MUSIC LM, MY PLAYLISTS, SEARCH, SAVED)
       ======================================================================== */
    render() {
      const track = document.getElementById('youtube-hub-track');
      const countEl = document.getElementById('youtube-hub-counter');
      const tabsEl = document.getElementById('youtube-hub-tabs');
      const toolbar = document.getElementById('yt-playlist-toolbar');
      if (!track) return;

      if (tabsEl) {
        tabsEl.querySelectorAll('.yt-tab-btn').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.ytTab === this.activeTab);
        });
      }

      if (toolbar) {
        toolbar.style.display = 'none';
        toolbar.innerHTML = '';
      }

      if (this.isSearching || this.isLoadingLibrary) {
        track.innerHTML = `<div class="yt-empty-state">Loading YouTube…</div>`;
        return;
      }

      // 1. MY PLAYLISTS TAB (Either Playlist Folders Grid OR Opened Playlist Tracks)
      if (this.activeTab === 'playlists') {
        if (this.openedPlaylist) {
          const pl = this.openedPlaylist;
          if (countEl) countEl.textContent = `${pl.items.length} Tracks`;
          if (toolbar) {
            toolbar.style.display = 'flex';
            toolbar.innerHTML = `
              <div class="yt-toolbar-left">
                <button type="button" class="yt-toolbar-btn" id="yt-pl-back-btn">← All Playlists</button>
                <span class="yt-toolbar-title">📂 ${this.escapeHtml(pl.title)}</span>
                <span class="yt-toolbar-count">(${pl.items.length} videos)</span>
              </div>
              <div class="yt-toolbar-right">
                <button type="button" class="yt-toolbar-btn primary" id="yt-pl-playall-btn">▶ Play All</button>
                <button type="button" class="yt-toolbar-btn" id="yt-pl-shuffle-btn">🔀 Shuffle</button>
              </div>
            `;
            document.getElementById('yt-pl-back-btn')?.addEventListener('click', () => {
              this.openedPlaylist = null;
              this.render();
            });
            document.getElementById('yt-pl-playall-btn')?.addEventListener('click', () => {
              this.playQueue(pl.items, 0, pl.title, false);
            });
            document.getElementById('yt-pl-shuffle-btn')?.addEventListener('click', () => {
              this.playQueue(pl.items, 0, pl.title, true);
            });
          }

          if (!pl.items.length) {
            track.innerHTML = `<div class="yt-empty-state">No playable tracks in this playlist.</div>`;
            return;
          }
          this.renderVideoCards(track, pl.items, { queue: pl.items, queueTitle: pl.title });
          return;
        }

        if (countEl) countEl.textContent = `${this.playlists.length} Playlists`;
        if (!this.isSignedIn() && !this.playlists.length) {
          track.innerHTML = `
            <div class="yt-empty-state">
              <span>Sign in with Google to automatically load all your YouTube &amp; YouTube Music playlists — or paste any playlist URL in the search bar above.</span>
              <button type="button" class="yt-toolbar-btn primary" id="yt-empty-signin-pl-btn">Sign in with Google</button>
            </div>
          `;
          document.getElementById('yt-empty-signin-pl-btn')?.addEventListener('click', () => this.openSignInPanel());
          return;
        }

        if (!this.playlists.length) {
          track.innerHTML = `<div class="yt-empty-state">No personal playlists found on this account yet — paste any YouTube playlist URL above to open it.</div>`;
          return;
        }

        track.innerHTML = this.playlists.map((pl, idx) => `
          <div class="yt-video-card channel-card yt-playlist-folder-card" data-pl-idx="${idx}" tabindex="0" title="${this.escapeHtml(pl.title)}">
            <div class="yt-thumb-wrap">
              <img src="${this.escapeHtml(pl.thumbnail || 'assets/images/hero-cinema-neon.jpg')}" alt="${this.escapeHtml(pl.title)}" class="yt-thumb-img" loading="lazy" />
              <div class="yt-thumb-gradient"></div>
              <span class="yt-play-overlay" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
              </span>
              <span class="yt-playlist-stack-badge">📂 ${this.escapeHtml(pl.countText || 'Playlist')}</span>
            </div>
            <div class="yt-card-body">
              <div class="yt-card-title">${this.escapeHtml(pl.title)}</div>
              <div class="yt-card-meta">
                <span class="yt-card-channel">${pl.isYouTubeMusic ? 'YouTube Music Playlist' : 'YouTube Playlist'}</span>
                <span class="yt-card-duration">OPEN →</span>
              </div>
            </div>
          </div>
        `).join('');

        track.querySelectorAll('.yt-playlist-folder-card').forEach(card => {
          card.addEventListener('click', (e) => {
            e.stopPropagation();
            const pl = this.playlists[Number(card.dataset.plIdx)];
            if (pl) this.openPlaylistById(pl.playlistId, pl.title, false, false);
          });
        });
        this._renderedItems = null;
        return;
      }

      // 2. LIKED MUSIC (LM) TAB
      if (this.activeTab === 'music') {
        const musicList = this.likedMusic.length ? this.likedMusic : CURATED_MUSIC_STREAMS;
        if (countEl) {
          countEl.textContent = this.likedMusic.length
            ? `${this.likedMusic.length} Liked Songs`
            : `${musicList.length} Live Music`;
        }

        if (toolbar) {
          toolbar.style.display = 'flex';
          toolbar.innerHTML = this.isSignedIn() && this.likedMusic.length
            ? `
              <div class="yt-toolbar-left">
                <span class="yt-toolbar-title">🎵 Liked Music (Your Likes • LM)</span>
                <span class="yt-toolbar-count">${this.likedMusic.length} tracks synced</span>
              </div>
              <div class="yt-toolbar-right">
                <button type="button" class="yt-toolbar-btn primary" id="yt-lm-playall-btn">▶ Play All</button>
                <button type="button" class="yt-toolbar-btn" id="yt-lm-shuffle-btn">🔀 Shuffle</button>
                <button type="button" class="yt-toolbar-btn" id="yt-lm-openapp-btn">↗ YT Music Web</button>
              </div>
            `
            : `
              <div class="yt-toolbar-left">
                <span class="yt-toolbar-title">🎵 YouTube Music — Liked Music (LM)</span>
                <span class="yt-toolbar-count">${this.isSignedIn() ? '0 liked songs found — showing 24/7 music streams' : 'Sign in with Google to load your actual Liked Music'}</span>
              </div>
              <div class="yt-toolbar-right">
                ${!this.isSignedIn() ? `<button type="button" class="yt-toolbar-btn primary" id="yt-lm-signin-btn">Sign in with Google</button>` : ''}
                <button type="button" class="yt-toolbar-btn" id="yt-lm-openapp-btn">↗ Open music.youtube.com</button>
              </div>
            `;
          document.getElementById('yt-lm-playall-btn')?.addEventListener('click', () => this.playQueue(this.likedMusic, 0, 'Liked Music', false));
          document.getElementById('yt-lm-shuffle-btn')?.addEventListener('click', () => this.playQueue(this.likedMusic, 0, 'Liked Music', true));
          document.getElementById('yt-lm-signin-btn')?.addEventListener('click', () => this.openSignInPanel());
          document.getElementById('yt-lm-openapp-btn')?.addEventListener('click', () => this.openYouTubeMusicWindow(YT_LIKED_MUSIC_URL));
        }

        this.renderVideoCards(
          track,
          musicList,
          this.likedMusic.length ? { queue: this.likedMusic, queueTitle: 'Liked Music' } : null
        );
        return;
      }

      // 3. CURATED, SEARCH, OR SAVED TABS
      let items = [];
      if (this.activeTab === 'curated') {
        items = CURATED_YOUTUBE;
        if (countEl) countEl.textContent = `${items.length} Live & Ready`;
      } else if (this.activeTab === 'search') {
        items = this.searchResults;
        if (countEl) countEl.textContent = `${items.length} Results`;
      } else if (this.activeTab === 'saved') {
        const seen = new Set();
        items = [...this.favorites, ...this.recent].filter(i => {
          const k = this.getItemKey(i);
          if (!k || seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        if (countEl) countEl.textContent = `${items.length} Saved`;
      }

      if (!items.length) {
        const msg = this.activeTab === 'search'
          ? `No YouTube results found${this.lastQuery ? ` for "${this.escapeHtml(this.lastQuery)}"` : ''}.`
          : 'No saved or recently watched YouTube videos yet.';
        track.innerHTML = `<div class="yt-empty-state">${msg}</div>`;
        return;
      }

      this.renderVideoCards(track, items, { queue: items, queueTitle: 'YouTube' });
    }

    renderVideoCards(track, items, queueMeta = null) {
      track.innerHTML = items.map((item, idx) => {
        const fav = this.isFavorite(item);
        const itemKey = this.getItemKey(item);
        const thumb = item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
        const metaRight = item.isLive
          ? `<span class="yt-card-live-text">● LIVE</span>`
          : (item.duration ? `<span class="yt-card-duration">${this.escapeHtml(item.duration)}</span>` : '');
        return `
          <div class="yt-video-card channel-card" data-yt-idx="${idx}" tabindex="0" title="${this.escapeHtml(item.title)}">
            <div class="yt-thumb-wrap">
              <img src="${this.escapeHtml(thumb)}" alt="${this.escapeHtml(item.title)}" class="yt-thumb-img" loading="lazy" onerror="this.onerror=null;this.src='assets/images/hero-cinema-neon.jpg';" />
              <div class="yt-thumb-gradient"></div>
              <span class="yt-play-overlay" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
              </span>
              <button type="button" class="yt-fav-btn ${fav ? 'is-fav' : ''}" data-yt-fav="${this.escapeHtml(itemKey)}" title="${fav ? 'Remove from Favorites' : 'Save to Favorites'}" aria-label="Favorite">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="${fav ? '#fde047' : 'none'}" stroke="currentColor" stroke-width="2">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
              </button>
            </div>
            <div class="yt-card-body">
              <div class="yt-card-title">${this.escapeHtml(item.title)}</div>
              <div class="yt-card-meta">
                <span class="yt-card-channel">${this.escapeHtml(item.channel || 'YouTube')}</span>
                ${metaRight}
              </div>
            </div>
          </div>
        `;
      }).join('');

      this._renderedItems = items;
      this._renderedQueueMeta = queueMeta;
    }

    init() {
      if (this.initialized) return;
      this.initialized = true;

      // Render Quick Topics
      const topicsEl = document.getElementById('yt-quick-topics');
      if (topicsEl) {
        topicsEl.innerHTML = QUICK_TOPICS.map(t => `
          <button type="button" class="smart-preset-btn yt-topic-btn" ${t.action ? `data-yt-action="${t.action}"` : `data-yt-query="${this.escapeHtml(t.query)}"`}>${this.escapeHtml(t.label)}</button>
        `).join('');
        topicsEl.addEventListener('click', (e) => {
          const btn = e.target.closest('.yt-topic-btn');
          if (!btn) return;
          if (btn.dataset.ytAction === 'music') {
            this.activeTab = 'music';
            this.render();
            if (this.likedMusic.length) this.playQueue(this.likedMusic, 0, 'Liked Music', false);
            else if (!this.isSignedIn()) this.openSignInPanel();
            return;
          }
          if (btn.dataset.ytAction === 'playlists') {
            this.activeTab = 'playlists';
            this.openedPlaylist = null;
            this.render();
            if (!this.isSignedIn() && !this.playlists.length) this.openSignInPanel();
            return;
          }
          const inp = document.getElementById('yt-search-input');
          if (inp) inp.value = btn.dataset.ytQuery || '';
          this.searchYouTube(btn.dataset.ytQuery);
        });
      }

      // Search / Paste Video or Playlist URL form
      const form = document.getElementById('yt-search-form');
      const input = document.getElementById('yt-search-input');
      if (form && input) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          this.handleSubmit(input.value);
        });
      }

      // Account Sign-In Panel Controls
      const accountBtn = document.getElementById('yt-account-btn');
      const accountPanel = document.getElementById('yt-account-panel');
      const browserLoginBtn = document.getElementById('yt-browser-login-btn');
      const cookieForm = document.getElementById('yt-cookie-form');
      const cookieInput = document.getElementById('yt-cookie-input');
      const oauthPopupBtn = document.getElementById('yt-oauth-popup-btn');
      const deviceCodeBtn = document.getElementById('yt-device-code-btn');
      const refreshLibBtn = document.getElementById('yt-refresh-library-btn');
      const signoutBtn = document.getElementById('yt-signout-btn');

      if (accountBtn && accountPanel) {
        accountBtn.addEventListener('click', () => {
          const open = accountPanel.classList.toggle('open');
          accountBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
      }

      browserLoginBtn?.addEventListener('click', () => this.openBrowserGoogleSignIn());
      cookieForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        this.syncCookieSession(cookieInput?.value || '');
      });
      oauthPopupBtn?.addEventListener('click', () => this.startGoogleOAuthPopup());
      deviceCodeBtn?.addEventListener('click', () => this.startDeviceCodeFlow());
      refreshLibBtn?.addEventListener('click', () => this.loadAccountAndLibrary(true));
      signoutBtn?.addEventListener('click', () => this.signOut());

      // Listen for Google OAuth popup callback
      window.addEventListener('message', async (e) => {
        if (e.origin !== window.location.origin) return;
        if (e.data && e.data.type === 'ivtv-yt-oauth') {
          if (e.data.accessToken) {
            if (accountPanel) accountPanel.classList.remove('open');
            this.activeTab = 'music';
            await this.loadAccountAndLibrary(true);
            if (window.showToast) {
              window.showToast(`Signed in to YouTube as ${this.account.displayName || 'Google Account'}!`, 'success');
            }
          } else if (e.data.error && window.showToast) {
            window.showToast(`Google Sign-In cancelled: ${e.data.error}`, 'info');
          }
        }
      });

      // Android native WebView Google Sign-In callback hook
      window.onAndroidYouTubeCookieSynced = (cookieStr) => {
        if (cookieStr) this.syncCookieSession(cookieStr);
      };

      // Tab switching
      const tabsEl = document.getElementById('youtube-hub-tabs');
      if (tabsEl) {
        tabsEl.addEventListener('click', (e) => {
          const btn = e.target.closest('.yt-tab-btn');
          if (!btn) return;
          this.activeTab = btn.dataset.ytTab || 'curated';
          if (this.activeTab === 'playlists') this.openedPlaylist = null;
          this.render();
        });
      }

      // Video Card Click Delegation
      const track = document.getElementById('youtube-hub-track');
      if (track) {
        track.addEventListener('click', (e) => {
          if (e.target.closest('.yt-playlist-folder-card')) return;
          const favBtn = e.target.closest('.yt-fav-btn');
          const card = e.target.closest('.yt-video-card');
          if (!card || !this._renderedItems) return;
          const idx = Number(card.dataset.ytIdx);
          const item = this._renderedItems[idx];
          if (!item) return;
          if (favBtn) {
            e.stopPropagation();
            this.toggleFavorite(item);
            return;
          }
          if (this._renderedQueueMeta && Array.isArray(this._renderedQueueMeta.queue)) {
            this.playQueue(this._renderedQueueMeta.queue, idx, this._renderedQueueMeta.queueTitle, false);
          } else {
            this.playVideo(item);
          }
        });
      }

      // Navigation shortcuts
      document.getElementById('hero-youtube-btn')?.addEventListener('click', (e) => {
        e.preventDefault();
        this.scrollToHub(true);
      });

      document.querySelectorAll('[data-nav="youtube"]').forEach(el => {
        el.addEventListener('click', (e) => {
          e.preventDefault();
          this.scrollToHub(false);
        });
      });

      document.querySelectorAll('[data-nav="music"]').forEach(el => {
        el.addEventListener('click', (e) => {
          e.preventDefault();
          this.activeTab = 'music';
          this.render();
          this.scrollToHub(false);
        });
      });

      document.getElementById('theater-youtube-btn')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (window.ivtvPlayer) {
          window.ivtvPlayer.surfCategory = 'YouTube';
          document.querySelectorAll('#theater-surf-cats .surf-cat-pill').forEach(p => {
            p.classList.toggle('active', p.dataset.category === 'YouTube');
          });
          window.ivtvPlayer.toggleSurfDrawer(true);
          window.ivtvPlayer.renderInPlayerSurfList();
        }
      });

      document.getElementById('theater-music-btn')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        document.getElementById('theater-more-menu-wrapper')?.classList.remove('open');
        if (window.ivtvPlayer) {
          window.ivtvPlayer.surfCategory = 'Music';
          document.querySelectorAll('#theater-surf-cats .surf-cat-pill').forEach(p => {
            p.classList.toggle('active', p.dataset.category === 'Music');
          });
          window.ivtvPlayer.toggleSurfDrawer(true);
          window.ivtvPlayer.renderInPlayerSurfList();
        }
      });

      // Load saved Google / YouTube account & personal library on startup
      this.render();
      this.loadAccountAndLibrary(false);
    }
  }

  window.ivtvYouTube = new IVTVYouTubeHub();
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => window.ivtvYouTube.init(), 260);
  });
})();


/* ==========================================================================
   IVTV YOUTUBE MUSIC HOMEPAGE SECTION (SIGNED-IN ACCOUNT)
   ========================================================================== */
(function initYouTubeMusicSection() {
  const trackEl = document.getElementById('ytmusic-track');
  const badgeEl = document.getElementById('ytmusic-account-badge');
  const authBtn = document.getElementById('ytmusic-auth-btn');
  const tabsEl = document.getElementById('ytmusic-tabs');
  const formEl = document.getElementById('ytmusic-search-form');
  const inputEl = document.getElementById('ytmusic-search-input');
  if (!trackEl) return;

  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  const renderItems = (data) => {
    if (badgeEl) {
      if (data.signedIn) {
        badgeEl.textContent = data.accountName ? `Signed in: ${data.accountName}` : 'Signed In';
      } else {
        badgeEl.textContent = 'Not Signed In';
      }
    }
    if (authBtn) {
      authBtn.textContent = data.signedIn ? 'Account ✓' : 'Sign In to YouTube Music 🎵';
    }

    const tracks = Array.isArray(data.tracks) ? data.tracks : [];
    const playlists = Array.isArray(data.playlists) ? data.playlists : [];
    const items = tracks.length ? tracks : playlists;

    if (!items.length) {
      trackEl.innerHTML = `<div style="padding:1.25rem;color:rgba(226,232,240,0.65);font-size:0.88rem;">${
        data.signedIn
          ? 'No tracks found for this view. Try another tab or search.'
          : 'Sign in to your YouTube account above to load your personal YouTube Music mixes, liked songs, and playlists.'
      }</div>`;
      return;
    }

    trackEl.innerHTML = items.map((item) => {
      const isPlaylist = Boolean(item.playlistId && !item.videoId);
      const title = esc(item.title || 'Untitled');
      const sub = esc(item.artist || item.author || item.subtitle || (isPlaylist ? 'Playlist' : 'YouTube Music'));
      const thumb = esc(item.thumbnail || item.thumb || '');
      const vid = esc(item.videoId || '');
      const pid = esc(item.playlistId || '');
      return `
        <div class="hydra-poster-card" style="flex:0 0 180px;min-width:180px;" role="button" tabindex="0" data-ytm-vid="${vid}" data-ytm-pid="${pid}" data-ytm-title="${title}">
          <div style="position:relative;aspect-ratio:1/1;background:#111622;overflow:hidden;">
            ${thumb ? `<img src="${thumb}" alt="${title}" loading="lazy" style="width:100%;height:100%;object-fit:cover;">` : ''}
            <span style="position:absolute;top:8px;left:8px;padding:2px 7px;border-radius:999px;background:rgba(0,0,0,0.72);font-size:10px;font-weight:700;color:#ff4e45;">${isPlaylist ? 'PLAYLIST' : 'MUSIC'}</span>
          </div>
          <div style="padding:0.65rem 0.75rem;">
            <div style="font-size:0.84rem;font-weight:600;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${title}</div>
            <div style="font-size:0.74rem;color:rgba(203,213,225,0.72);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${sub}</div>
          </div>
        </div>
      `;
    }).join('');

    trackEl.querySelectorAll('[data-ytm-vid]').forEach((card) => {
      const play = () => {
        const vid = card.dataset.ytmVid;
        const pid = card.dataset.ytmPid;
        const title = card.dataset.ytmTitle;
        if (vid && window.ivtvYouTube?.playVideo) {
          window.ivtvYouTube.playVideo(vid, title);
        } else if (pid && window.ivtvYouTube?.openPlaylist) {
          window.ivtvYouTube.openPlaylist(pid, title);
        } else if (vid) {
          window.open(`https://music.youtube.com/watch?v=${encodeURIComponent(vid)}`, '_blank');
        }
      };
      card.addEventListener('click', play);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          play();
        }
      });
    });
  };

  const loadTab = async (tab = 'home') => {
    trackEl.innerHTML = '<div style="padding:1.25rem;color:rgba(226,232,240,0.6);font-size:0.85rem;">Loading YouTube Music…</div>';
    try {
      const res = await fetch(`/api/ytmusic/home?tab=${encodeURIComponent(tab)}`);
      const data = await res.json();
      renderItems(data);
    } catch (e) {
      trackEl.innerHTML = '<div style="padding:1.25rem;color:#f87171;font-size:0.85rem;">Could not load YouTube Music.</div>';
    }
  };

  if (tabsEl) {
    tabsEl.querySelectorAll('[data-ytm-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tabsEl.querySelectorAll('[data-ytm-tab]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        loadTab(btn.dataset.ytmTab);
      });
    });
  }

  if (formEl && inputEl) {
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = inputEl.value.trim();
      if (!q) return loadTab('home');
      trackEl.innerHTML = '<div style="padding:1.25rem;color:rgba(226,232,240,0.6);font-size:0.85rem;">Searching YouTube Music…</div>';
      try {
        const res = await fetch(`/api/ytmusic/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        renderItems(data);
      } catch (err) {
        trackEl.innerHTML = '<div style="padding:1.25rem;color:#f87171;font-size:0.85rem;">Search failed.</div>';
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => loadTab('home'));
  } else {
    loadTab('home');
  }
})();
