/* ==========================================================================
   IVTV 2.0 — HYBRID SMART CHANNELS AI ENGINE
   100% Local On-Device Smart Ranking & Semantic EPG Clustering (works offline
   & on XGODY Android projectors) + Optional Gemini Flash LLM Upgrade.
   ========================================================================== */

(function () {
  const HABITS_KEY = 'ivtv_smart_habits_v1';
  const COLLECTIONS_KEY = 'ivtv_smart_collections_v1';
  const GEMINI_KEY_STORAGE = 'ivtv_gemini_api_key';

  const SMART_PRESETS = [
    {
      id: 'preset-movies',
      label: 'Movies On Now',
      icon: '🎬',
      prompt: 'Blockbuster movies, films, and cinema airing right now'
    },
    {
      id: 'preset-sports',
      label: 'Live Sports',
      icon: '⚽',
      prompt: 'Live football, F1, cricket, tennis, and sports action on now'
    },
    {
      id: 'preset-morning',
      label: 'Morning Briefing',
      icon: '☕',
      prompt: 'Live news, breakfast TV, morning shows, and business headlines'
    },
    {
      id: 'preset-crime',
      label: 'Crime & Thrillers',
      icon: '🕵️',
      prompt: 'Crime drama, thrillers, detective series, and prestige drama on now'
    },
    {
      id: 'preset-comedy',
      label: 'Chill & Comedy',
      icon: '😂',
      prompt: 'Comedy, sitcoms, light entertainment, and easy watching shows'
    }
  ];

  const SEMANTIC_RULES = [
    {
      key: 'movies-now',
      label: 'Movies On Now',
      icon: '🎬',
      categories: ['cinema', 'movies'],
      keywords: ['movie', 'film', 'cinema', 'blockbuster', 'premiere', 'thriller', 'sci-fi', 'action', 'horror', 'hbo', 'cinemax', 'film4', 'tcm', 'mgm']
    },
    {
      key: 'sports-now',
      label: 'Live Sports',
      icon: '⚽',
      categories: ['sports'],
      keywords: ['sport', 'football', 'premier league', 'f1', 'formula', 'cricket', 'golf', 'tennis', 'boxing', 'ufc', 'racing', 'laliga', 'espn', 'rally', 'match', 'live:']
    },
    {
      key: 'crime-drama',
      label: 'Crime & Drama',
      icon: '🕵️',
      categories: ['entertainment', 'drama'],
      keywords: ['crime', 'drama', 'detective', 'murder', 'police', 'thriller', 'billions', 'atlantic', 'mystery', 'investigation', 'law', 'series', 'prestige', 'plumbers']
    },
    {
      key: 'news-now',
      label: 'Live News',
      icon: '📰',
      categories: ['news'],
      keywords: ['news', 'breakfast', 'morning', 'headlines', 'bbc news', 'sky news', 'cnn', 'bloomberg', 'al jazeera', 'reuters', 'gb news', 'live', 'briefing', 'politics', 'business']
    },
    {
      key: 'comedy-chill',
      label: 'Chill & Comedy',
      icon: '😂',
      categories: ['entertainment', 'comedy'],
      keywords: ['comedy', 'sitcom', 'laugh', 'gold', 'panel', 'quiz', 'game show', 'chase', 'deal or no deal', 'this morning', 'lorraine', 'chat', 'friends', 'big bang', 'dave', 'e4']
    }
  ];

  class IVTVSmartAI {
    constructor() {
      this.habits = this.loadJSON(HABITS_KEY, {});
      this.collections = this.loadJSON(COLLECTIONS_KEY, []);
      this.activeBucket = 'for-you';
      this.isBusy = false;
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

    saveJSON(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (e) {}
    }

    getGeminiKey() {
      try {
        return (localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim();
      } catch (e) {
        return '';
      }
    }

    setGeminiKey(key) {
      try {
        const cleaned = (key || '').trim();
        if (cleaned) {
          localStorage.setItem(GEMINI_KEY_STORAGE, cleaned);
        } else {
          localStorage.removeItem(GEMINI_KEY_STORAGE);
        }
      } catch (e) {}
      this.updateEngineBadge();
    }

    getTimeSlot(date = new Date()) {
      const h = date.getHours();
      if (h >= 5 && h < 11) return 'morning';
      if (h >= 11 && h < 17) return 'afternoon';
      if (h >= 17 && h < 22) return 'evening';
      return 'latenight';
    }

    getTimeSlotLabel() {
      const slot = this.getTimeSlot();
      const map = {
        morning: 'Morning Picks',
        afternoon: 'Afternoon Picks',
        evening: 'Evening Lineup',
        latenight: 'Late Night Picks'
      };
      return map[slot] || 'For You Now';
    }

    recordWatch(channel) {
      if (!channel || !channel.id) return;
      const slot = this.getTimeSlot();
      if (!this.habits[slot]) this.habits[slot] = {};
      const entry = this.habits[slot][channel.id] || { count: 0, lastAt: 0 };
      entry.count += 1;
      entry.lastAt = Date.now();
      this.habits[slot][channel.id] = entry;
      this.saveJSON(HABITS_KEY, this.habits);
    }

    getAllChannels() {
      return (window.IVTV_DATA && Array.isArray(window.IVTV_DATA.channels))
        ? window.IVTV_DATA.channels
        : [];
    }

    getChannelContextText(ch) {
      const prog = window.ivtvEPG ? window.ivtvEPG.getCurrentProgram(ch.id) : null;
      return [
        ch.name || '',
        ch.category || '',
        ch.country || '',
        ch.genre || '',
        prog?.title || '',
        prog?.subtitle || '',
        prog?.desc || '',
        prog?.tag || ''
      ].join(' ').toLowerCase();
    }

    getForYouChannels(limit = 24) {
      const channels = this.getAllChannels();
      if (!channels.length) return [];

      const slot = this.getTimeSlot();
      const slotHabits = this.habits[slot] || {};
      const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];
      const recentIds = window.ivtvStorage ? window.ivtvStorage.getRecent() : [];

      const slotCategoryBoost = {
        morning: { News: 26, Entertainment: 14, Cinema: 4, Sports: 6 },
        afternoon: { Entertainment: 20, Cinema: 16, News: 12, Sports: 14 },
        evening: { Cinema: 26, Entertainment: 24, Sports: 14, News: 10 },
        latenight: { Cinema: 28, Entertainment: 18, News: 14, Sports: 6 }
      }[slot] || {};

      const scored = channels.map((ch) => {
        let score = 0;

        // 1. User's own time-of-day habit score
        const h = slotHabits[ch.id];
        if (h) {
          score += Math.min(h.count * 18, 90);
        }

        // 2. Favorites & recent watch affinity
        const favIdx = favIds.indexOf(ch.id);
        if (favIdx >= 0) {
          score += Math.max(45 - favIdx * 1.5, 18);
        }
        const recIdx = recentIds.indexOf(ch.id);
        if (recIdx >= 0) {
          score += Math.max(36 - recIdx * 3, 10);
        }

        // 3. Natural time-of-day category relevance
        score += slotCategoryBoost[ch.category] || 8;

        // 4. Live EPG freshness bonus (shows currently active and not about to end in 2 mins)
        if (window.ivtvEPG) {
          const prog = window.ivtvEPG.getCurrentProgram(ch.id);
          if (prog && prog.title && prog.title !== 'Live Television Broadcast') {
            score += 10;
            if (prog.minutesLeft && prog.minutesLeft >= 15) score += 6;
          }
        }

        // 5. Mild popularity tie-breaker
        if (ch.viewsNum) {
          score += Math.min(ch.viewsNum / 120000, 8);
        }

        return { ch, score };
      });

      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, limit).map(s => s.ch);
    }

    getBucketChannels(bucketKey, limit = 24) {
      if (bucketKey === 'for-you') {
        return this.getForYouChannels(limit);
      }
      if (bucketKey.startsWith('smart-col:')) {
        const colId = bucketKey.slice('smart-col:'.length);
        const col = this.collections.find(c => c.id === colId);
        if (!col) return [];
        const all = this.getAllChannels();
        const byId = new Map(all.map(c => [c.id, c]));
        return (col.channelIds || []).map(id => byId.get(id)).filter(Boolean);
      }

      const rule = SEMANTIC_RULES.find(r => r.key === bucketKey);
      if (!rule) return this.getForYouChannels(limit);

      const channels = this.getAllChannels();
      const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];

      const scored = [];
      for (const ch of channels) {
        const ctx = this.getChannelContextText(ch);
        let score = 0;
        if (rule.categories.includes((ch.category || '').toLowerCase())) {
          score += 22;
        }
        for (const kw of rule.keywords) {
          if (ctx.includes(kw)) score += 14;
        }
        if (score > 0) {
          if (favIds.includes(ch.id)) score += 10;
          scored.push({ ch, score });
        }
      }

      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, limit).map(s => s.ch);
    }

    getChannelsForKey(key) {
      if (key === 'smart-for-you') return this.getForYouChannels(30);
      return this.getBucketChannels(key, 30);
    }

    localPromptOrganize(promptText) {
      const q = (promptText || '').trim().toLowerCase();
      const channels = this.getAllChannels();
      const favIds = window.ivtvStorage ? window.ivtvStorage.getFavorites() : [];

      // Tokenize meaningful keywords
      const stopWords = new Set(['the', 'and', 'for', 'with', 'show', 'me', 'my', 'channels', 'channel', 'organize', 'group', 'make', 'create', 'a', 'an', 'of', 'on', 'now', 'right', 'tonight', 'today', 'watching', 'watch', 'tv', 'live', 'by', 'into', 'all', 'put', 'first', 'best']);
      const tokens = q.split(/[^a-z0-9]+/).filter(t => t.length >= 2 && !stopWords.has(t));

      // Semantic expansions so natural phrases match cleanly
      const expansions = {
        movie: ['cinema', 'film', 'hbo', 'premiere', 'blockbuster', 'action', 'thriller'],
        movies: ['cinema', 'film', 'hbo', 'premiere', 'blockbuster', 'action', 'thriller'],
        film: ['cinema', 'movie', 'film4', 'premiere'],
        football: ['premier league', 'sports', 'laliga', 'sky sports'],
        sports: ['football', 'f1', 'cricket', 'golf', 'tennis', 'racing', 'espn'],
        sport: ['football', 'f1', 'cricket', 'golf', 'tennis', 'racing'],
        morning: ['breakfast', 'news', 'good morning', 'this morning', 'lorraine', 'bbc one', 'itv1'],
        briefing: ['news', 'bbc news', 'sky news', 'bloomberg', 'cnn', 'reuters'],
        chill: ['comedy', 'gold', 'sitcom', 'entertainment', 'itv2', 'e4'],
        relaxing: ['arts', 'history', 'nature', 'documentary', 'comedy'],
        crime: ['thriller', 'detective', 'drama', 'sky crime', 'atlantic', 'mystery'],
        thriller: ['crime', 'action', 'drama', 'sky cinema thriller'],
        thrillers: ['crime', 'action', 'drama', 'sky cinema thriller'],
        comedy: ['sitcom', 'laugh', 'gold', 'sky comedy', 'e4'],
        uk: ['bbc', 'itv', 'sky', 'channel 4', 'channel 5', 'film4', 'freeview'],
        us: ['usa', 'american', 'hbo', 'cnn', 'fox', 'espn', 'nbc', 'abc', 'cbs', 'tnt'],
        usa: ['us tv', 'hbo', 'cnn', 'fox', 'espn', 'tnt'],
        favorites: ['__favorites__'],
        favourites: ['__favorites__']
      };

      const expandedTerms = new Set(tokens);
      tokens.forEach(t => {
        if (expansions[t]) expansions[t].forEach(e => expandedTerms.add(e));
      });

      const favOnly = expandedTerms.has('__favorites__');
      expandedTerms.delete('__favorites__');

      const scored = [];
      for (const ch of channels) {
        if (favOnly && !favIds.includes(ch.id)) continue;
        const ctx = this.getChannelContextText(ch);
        let score = 0;

        for (const term of expandedTerms) {
          if (ctx.includes(term)) {
            score += tokens.includes(term) ? 24 : 11;
          }
        }
        if (favOnly && score === 0) score = 15;
        if (score > 0) {
          if (favIds.includes(ch.id)) score += 6;
          scored.push({ ch, score });
        }
      }

      scored.sort((a, b) => b.score - a.score);
      let picked = scored.slice(0, 18).map(s => s.ch.id);
      if (picked.length === 0) {
        picked = this.getForYouChannels(14).map(c => c.id);
      }

      // Build a clean title & icon
      let icon = '✨';
      if (q.includes('movie') || q.includes('film') || q.includes('cinema')) icon = '🎬';
      else if (q.includes('sport') || q.includes('football') || q.includes('f1')) icon = '⚽';
      else if (q.includes('news') || q.includes('morning') || q.includes('briefing')) icon = '☕';
      else if (q.includes('crime') || q.includes('thriller') || q.includes('drama')) icon = '🕵️';
      else if (q.includes('comedy') || q.includes('chill')) icon = '😂';

      const cleanTitle = promptText.trim().length > 26
        ? promptText.trim().slice(0, 24).replace(/\s+\S*$/, '') + '…'
        : promptText.trim().replace(/\b\w/g, m => m.toUpperCase());

      return {
        name: cleanTitle || 'Smart Mix',
        icon,
        reason: `Organized ${picked.length} live channels matching "${promptText.trim()}"`,
        channelIds: picked,
        engine: 'Local Smart AI'
      };
    }

    async geminiPromptOrganize(promptText, apiKey) {
      const channels = this.getAllChannels();
      const catalog = channels.slice(0, 140).map(ch => {
        const prog = window.ivtvEPG ? window.ivtvEPG.getCurrentProgram(ch.id) : null;
        return {
          id: ch.id,
          name: ch.name,
          cat: ch.category,
          now: prog?.title || ''
        };
      });

      const sysPrompt =
        'You are a TV channel organizer. Given a user request and a JSON list of live TV channels (with id, name, cat, and currently airing show "now"), return ONLY valid JSON with no markdown fences: {"name":"Short 2-4 word collection title","icon":"single emoji","reason":"1 concise sentence","channelIds":["id1","id2",...]} selecting 6 to 20 best matching channel ids in priority order.';

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [{ text: `${sysPrompt}\n\nUser request: ${promptText}\n\nChannels: ${JSON.stringify(catalog)}` }]
          }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: 'application/json'
          }
        })
      });

      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(text.replace(/^```json\s*|\s*```$/g, '').trim());

      const validIds = new Set(channels.map(c => c.id));
      const filtered = (parsed.channelIds || []).filter(id => validIds.has(id));
      if (!filtered.length) throw new Error('Gemini returned no valid channel IDs');

      return {
        name: String(parsed.name || 'AI Collection').slice(0, 32),
        icon: String(parsed.icon || '✨').slice(0, 4),
        reason: String(parsed.reason || `Gemini curated ${filtered.length} channels`),
        channelIds: filtered,
        engine: 'Gemini AI'
      };
    }

    async organizeWithPrompt(promptText, customLabel = null, customIcon = null) {
      const cleaned = (promptText || '').trim();
      if (!cleaned || this.isBusy) return null;

      this.isBusy = true;
      this.setBusyUI(true);

      try {
        const apiKey = this.getGeminiKey();
        let result;
        if (apiKey) {
          try {
            result = await this.geminiPromptOrganize(cleaned, apiKey);
          } catch (err) {
            console.warn('[SmartAI] Gemini fallback to local engine:', err);
            result = this.localPromptOrganize(cleaned);
          }
        } else {
          result = this.localPromptOrganize(cleaned);
        }

        if (customLabel) result.name = customLabel;
        if (customIcon) result.icon = customIcon;

        const col = {
          id: 'col-' + Date.now().toString(36),
          name: result.name,
          icon: result.icon,
          reason: result.reason,
          prompt: cleaned,
          engine: result.engine,
          channelIds: result.channelIds,
          createdAt: Date.now()
        };

        // Replace existing collection with same name or prepend (keep max 6 custom collections)
        this.collections = [
          col,
          ...this.collections.filter(c => c.name.toLowerCase() !== col.name.toLowerCase())
        ].slice(0, 6);
        this.saveJSON(COLLECTIONS_KEY, this.collections);

        this.activeBucket = `smart-col:${col.id}`;
        this.renderHomepageHub();
        this.syncTheaterTabs();

        if (window.showToast) {
          window.showToast(`${col.icon} ${col.name} (${col.channelIds.length} channels • ${col.engine})`, 'success');
        }
        return col;
      } finally {
        this.isBusy = false;
        this.setBusyUI(false);
      }
    }

    deleteCollection(colId) {
      this.collections = this.collections.filter(c => c.id !== colId);
      this.saveJSON(COLLECTIONS_KEY, this.collections);
      if (this.activeBucket === `smart-col:${colId}`) {
        this.activeBucket = 'for-you';
      }
      this.renderHomepageHub();
      this.syncTheaterTabs();
    }

    setBusyUI(busy) {
      const btn = document.getElementById('smart-ai-submit-btn');
      if (btn) {
        btn.disabled = busy;
        btn.textContent = busy ? 'Thinking…' : 'Organize';
      }
    }

    updateEngineBadge() {
      const badge = document.getElementById('smart-ai-engine-badge');
      if (!badge) return;
      const hasKey = Boolean(this.getGeminiKey());
      badge.textContent = hasKey ? '✨ Gemini AI Ready' : '⚡ Local Smart AI';
      badge.classList.toggle('is-gemini', hasKey);
    }

    renderHomepageHub() {
      const tabsEl = document.getElementById('smart-ai-tabs');
      const trackEl = document.getElementById('smart-channels-track');
      const reasonEl = document.getElementById('smart-ai-reason');
      const countEl = document.getElementById('smart-channels-counter');
      if (!tabsEl || !trackEl) return;

      // 1. Render built-in live buckets + saved custom AI collections
      const builtInTabs = [
        { key: 'for-you', label: this.getTimeSlotLabel(), icon: '✨' },
        ...SEMANTIC_RULES.map(r => ({ key: r.key, label: r.label, icon: r.icon }))
      ];

      const customTabs = this.collections.map(c => ({
        key: `smart-col:${c.id}`,
        id: c.id,
        label: c.name,
        icon: c.icon || '✨',
        isCustom: true
      }));

      const allTabs = [...builtInTabs, ...customTabs];
      tabsEl.innerHTML = allTabs.map(t => `
        <button type="button" class="smart-tab-btn ${this.activeBucket === t.key ? 'active' : ''}" data-smart-key="${t.key}">
          <span class="smart-tab-icon">${t.icon}</span>
          <span>${t.label}</span>
          ${t.isCustom ? `<span class="smart-tab-del" data-del-col="${t.id}" title="Remove collection" aria-label="Remove collection">×</span>` : ''}
        </button>
      `).join('');

      // 2. Render channels in VisionOS glass cards
      const channels = this.getBucketChannels(this.activeBucket, 24);
      if (countEl) {
        countEl.textContent = `${channels.length} Smart Picks`;
      }

      if (reasonEl) {
        if (this.activeBucket === 'for-you') {
          reasonEl.textContent = `Ranked for your ${this.getTimeSlot()} viewing habits & live EPG`;
        } else if (this.activeBucket.startsWith('smart-col:')) {
          const col = this.collections.find(c => `smart-col:${c.id}` === this.activeBucket);
          reasonEl.textContent = col ? `${col.reason} • ${col.engine}` : '';
        } else {
          const rule = SEMANTIC_RULES.find(r => r.key === this.activeBucket);
          reasonEl.textContent = rule ? `Live channels airing ${rule.label.toLowerCase()} right now` : '';
        }
      }

      const ui = window.UIControllerInstance;
      if (ui && typeof ui.buildChannelCardInner === 'function') {
        trackEl.innerHTML = channels.map(ch => {
          const isFav = window.ivtvStorage ? window.ivtvStorage.isFavorite(ch.id) : false;
          return `
            <div class="channel-card" data-channel-id="${ch.id}" title="${ch.name}" onclick="window.UIControllerInstance?.openCardChannel ? window.UIControllerInstance.openCardChannel('${ch.id}') : window.ivtvPlayer?.openPlayer('${ch.id}')">
              ${ui.buildChannelCardInner(ch, isFav, null, false)}
            </div>
          `;
        }).join('');
        if (typeof ui.initCarouselMouseNavigation === 'function') {
          ui.initCarouselMouseNavigation();
        }
      }

      this.updateEngineBadge();
    }

    syncTheaterTabs() {
      // Sync saved custom AI collections into Quick Surf category tabs
      const surfCats = document.getElementById('theater-surf-cats');
      if (surfCats) {
        surfCats.querySelectorAll('.surf-cat-pill[data-smart-custom="1"]').forEach(el => el.remove());
        const smartBtn = surfCats.querySelector('.surf-cat-pill[data-category="smart-for-you"]');
        this.collections.forEach(col => {
          const btn = document.createElement('button');
          btn.className = 'surf-cat-pill';
          btn.dataset.category = `smart-col:${col.id}`;
          btn.dataset.smartCustom = '1';
          btn.textContent = `${col.icon || '✨'} ${col.name}`;
          if (smartBtn && smartBtn.nextSibling) {
            surfCats.insertBefore(btn, smartBtn.nextSibling);
          } else {
            surfCats.appendChild(btn);
          }
        });
      }
    }

    init() {
      if (this.initialized) return;
      this.initialized = true;

      // Render 1-click remote-friendly Smart Presets
      const presetsEl = document.getElementById('smart-ai-presets');
      if (presetsEl) {
        presetsEl.innerHTML = SMART_PRESETS.map(p => `
          <button type="button" class="smart-preset-btn" data-preset-id="${p.id}">
            <span>${p.icon}</span>
            <span>${p.label}</span>
          </button>
        `).join('');

        presetsEl.addEventListener('click', (e) => {
          const btn = e.target.closest('.smart-preset-btn');
          if (!btn) return;
          const preset = SMART_PRESETS.find(p => p.id === btn.dataset.presetId);
          if (preset) {
            this.organizeWithPrompt(preset.prompt, preset.label, preset.icon);
          }
        });
      }

      // Tab switching & custom collection delete
      const tabsEl = document.getElementById('smart-ai-tabs');
      if (tabsEl) {
        tabsEl.addEventListener('click', (e) => {
          const del = e.target.closest('.smart-tab-del');
          if (del) {
            e.stopPropagation();
            this.deleteCollection(del.dataset.delCol);
            return;
          }
          const btn = e.target.closest('.smart-tab-btn');
          if (!btn) return;
          this.activeBucket = btn.dataset.smartKey || 'for-you';
          this.renderHomepageHub();
        });
      }

      // Free-text Smart Organize form
      const form = document.getElementById('smart-ai-form');
      const input = document.getElementById('smart-ai-input');
      if (form && input) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const val = input.value.trim();
          if (!val) return;
          this.organizeWithPrompt(val);
          input.value = '';
        });
      }

      // Optional Gemini API Key settings popover
      const keyToggle = document.getElementById('smart-ai-key-toggle');
      const keyPanel = document.getElementById('smart-ai-key-panel');
      const keyInput = document.getElementById('smart-ai-key-input');
      const keySave = document.getElementById('smart-ai-key-save');
      if (keyToggle && keyPanel) {
        keyToggle.addEventListener('click', () => {
          const open = keyPanel.classList.toggle('open');
          if (open && keyInput) {
            keyInput.value = this.getGeminiKey();
            keyInput.focus();
          }
        });
      }
      if (keySave && keyInput && keyPanel) {
        keySave.addEventListener('click', () => {
          this.setGeminiKey(keyInput.value);
          keyPanel.classList.remove('open');
          if (window.showToast) {
            window.showToast(
              this.getGeminiKey() ? 'Gemini AI key saved locally' : 'Switched to Local Smart AI',
              'info'
            );
          }
        });
      }

      // Re-render when favorites/recent or EPG update
      window.addEventListener('ivtv:recent-changed', () => {
        if (this.activeBucket === 'for-you') this.renderHomepageHub();
      });
      window.addEventListener('ivtv:favorites-changed', () => {
        if (this.activeBucket === 'for-you') this.renderHomepageHub();
      });

      this.renderHomepageHub();
      this.syncTheaterTabs();

      // Auto-refresh live EPG buckets every 5 minutes
      setInterval(() => {
        this.renderHomepageHub();
      }, 5 * 60 * 1000);
    }
  }

  window.ivtvSmartAI = new IVTVSmartAI();

  document.addEventListener('DOMContentLoaded', () => {
    // Initialize shortly after UIController renders initial channels
    setTimeout(() => {
      window.ivtvSmartAI.init();
    }, 350);
  });
})();
