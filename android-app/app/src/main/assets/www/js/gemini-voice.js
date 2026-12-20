/* ==========================================================================
   IVTV 2.0 — GEMINI VOICE CONTROL FOR WATCH LIVE MODE
   Hybrid Web Speech Recognition + Gemini 2.5 Flash Action Brain + Spoken
   Replies (with TV volume ducking) + Zero-Key Local Voice Command Fallback
   + Optional "Hey IVTV" Hands-Free Wake Word.
   ========================================================================== */

(function () {
  const GEMINI_KEY_STORAGE = 'ivtv_gemini_api_key';
  const WAKEWORD_KEY = 'ivtv_voice_wakeword_v1';
  const VOICE_TTS_KEY = 'ivtv_voice_tts_v1';

  class IVTVGeminiVoice {
    constructor() {
      this.SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
      this.recognition = null;
      this.isListening = false;
      this.isProcessing = false;
      this.wakeWordEnabled = localStorage.getItem(WAKEWORD_KEY) === '1';
      this.ttsEnabled = localStorage.getItem(VOICE_TTS_KEY) !== '0';
      this.awaitingWakeCommand = false;
      this.hideTimer = null;
      this.savedVideoVolume = null;
      this.initialized = false;
    }

    getGeminiKey() {
      try {
        return (localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim();
      } catch (e) {
        return '';
      }
    }

    setGeminiKey(val) {
      try {
        const cleaned = (val || '').trim();
        if (cleaned) localStorage.setItem(GEMINI_KEY_STORAGE, cleaned);
        else localStorage.removeItem(GEMINI_KEY_STORAGE);
      } catch (e) {}
      if (window.ivtvSmartAI && typeof window.ivtvSmartAI.updateEngineBadge === 'function') {
        window.ivtvSmartAI.updateEngineBadge();
      }
      this.updateUIState();
    }

    isTheaterOpen() {
      const modal = document.getElementById('theater-modal');
      return Boolean(modal && modal.classList.contains('active'));
    }

    showHud(state = 'listening', transcript = '', reply = '') {
      const hud = document.getElementById('theater-voice-hud');
      const statusEl = document.getElementById('voice-hud-status');
      const transcriptEl = document.getElementById('voice-hud-transcript');
      const replyEl = document.getElementById('voice-hud-reply');
      if (!hud) return;

      // Mount HUD in fullscreen root, theater container, or document.body (Homepage) so 🎙️ works everywhere
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      const theaterContainer = document.getElementById('theater-modal-container');
      const desiredParent = fsEl || (this.isTheaterOpen() && theaterContainer ? theaterContainer : document.body);
      if (desiredParent && hud.parentElement !== desiredParent) {
        desiredParent.appendChild(hud);
      }

      clearTimeout(this.hideTimer);
      hud.classList.remove('hidden');
      hud.dataset.voiceState = state;

      if (statusEl) {
        const hasKey = Boolean(this.getGeminiKey());
        const labels = {
          listening: hasKey ? 'Gemini Listening…' : 'Listening…',
          thinking: 'Gemini Thinking…',
          speaking: 'Gemini',
          idle: hasKey ? 'Gemini Voice Ready' : 'Smart Voice Ready'
        };
        statusEl.textContent = labels[state] || 'Gemini Voice';
      }

      if (transcriptEl) {
        transcriptEl.textContent = transcript || (state === 'listening' ? 'Try "Put on Sky Atlantic", "What\'s on ITV1?", or "Play lofi on YouTube"' : '');
      }

      if (replyEl) {
        replyEl.textContent = reply || '';
        replyEl.style.display = reply ? 'block' : 'none';
      }
    }

    scheduleHideHud(delayMs = 4600) {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => {
        const hud = document.getElementById('theater-voice-hud');
        const drawersOpen = hud && (hud.classList.contains('cmd-open') || hud.classList.contains('key-open'));
        if (hud && !this.isListening && !this.isProcessing && !drawersOpen) {
          hud.classList.add('hidden');
        }
      }, delayMs);
    }

    hideHudImmediate() {
      clearTimeout(this.hideTimer);
      const hud = document.getElementById('theater-voice-hud');
      if (hud) {
        hud.classList.add('hidden');
        hud.classList.remove('cmd-open', 'key-open');
      }
    }

    duckVideoVolume(duck) {
      const video = document.getElementById('theater-video');
      if (!video) return;
      try {
        if (duck) {
          if (this.savedVideoVolume === null && !video.muted) {
            this.savedVideoVolume = video.volume;
            video.volume = Math.min(video.volume, 0.16);
          }
        } else if (this.savedVideoVolume !== null) {
          video.volume = this.savedVideoVolume;
          this.savedVideoVolume = null;
        }
      } catch (e) {}
    }

    pickBritishFemaleVoice() {
      if (!('speechSynthesis' in window)) return null;
      const v = window.speechSynthesis.getVoices() || [];
      const gb = v.filter(x => /^en[-_]GB$/i.test(x.lang));
      const rank = [/Google UK English Female/i, /Sonia/i, /Libby/i, /Hazel/i, /Susan/i, /Maisie/i, /Female/i];
      for (const re of rank) {
        const m = gb.find(x => re.test(x.name));
        if (m) return m;
      }
      return gb[0] || v.find(x => /^en/i.test(x.lang)) || null;
    }

    speakReply(text) {
      if (!text || !this.ttsEnabled || !('speechSynthesis' in window)) {
        this.scheduleHideHud(4500);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        const preferred = this.pickBritishFemaleVoice();
        if (preferred) utter.voice = preferred;
        utter.lang = 'en-GB';
        utter.rate = 1.0;
        utter.pitch = 1.05;

        utter.onstart = () => {
          this.duckVideoVolume(true);
          const hud = document.getElementById('theater-voice-hud');
          if (hud) hud.dataset.voiceState = 'speaking';
        };
        utter.onend = () => {
          this.duckVideoVolume(false);
          this.scheduleHideHud(3600);
        };
        utter.onerror = () => {
          this.duckVideoVolume(false);
          this.scheduleHideHud(3600);
        };

        window.speechSynthesis.speak(utter);
      } catch (e) {
        this.duckVideoVolume(false);
        this.scheduleHideHud(4200);
      }
    }

    togglePushToTalk() {
      if (this.isListening && !this.wakeWordEnabled) {
        this.stopRecognition();
        this.showHud('idle', 'Listening stopped', '');
        this.scheduleHideHud(2000);
        return;
      }

      if (!this.SpeechRecognition) {
        // Graceful fallback when browser lacks SpeechRecognition: open inline command bar
        this.showHud('idle', 'Type a command for Gemini below', '');
        const hud = document.getElementById('theater-voice-hud');
        const cmdInput = document.getElementById('voice-hud-cmd-input');
        if (hud) hud.classList.add('cmd-open');
        if (cmdInput) {
          cmdInput.readOnly = false;
          cmdInput.dataset.userTouched = '1';
          setTimeout(() => cmdInput.focus(), 50);
        }
        return;
      }

      this.awaitingWakeCommand = true;
      this.duckVideoVolume(true);
      this.showHud('listening', '', '');
      this.startRecognition(false);
    }

    toggleWakeWord() {
      this.wakeWordEnabled = !this.wakeWordEnabled;
      try { localStorage.setItem(WAKEWORD_KEY, this.wakeWordEnabled ? '1' : '0'); } catch (e) {}
      this.updateUIState();

      if (this.wakeWordEnabled) {
        if (!this.SpeechRecognition) {
          this.wakeWordEnabled = false;
          this.updateUIState();
          if (window.showToast) window.showToast('Hands-free speech recognition is not supported in this browser', 'info');
          return;
        }
        this.startRecognition(true);
        if (window.showToast) window.showToast('🎙️ Hands-Free Wake Word ON — say "Hey IVTV" anytime', 'success');
      } else {
        this.stopRecognition();
        if (window.showToast) window.showToast('Hands-Free Wake Word OFF', 'info');
      }
    }

    startRecognition(continuousWakeMode = false) {
      if (!this.SpeechRecognition) return;
      this.stopRecognition();

      try {
        const rec = new this.SpeechRecognition();
        rec.lang = 'en-GB';
        rec.interimResults = true;
        rec.continuous = Boolean(continuousWakeMode);
        rec.maxAlternatives = 1;

        rec.onstart = () => {
          this.isListening = true;
          this.updateUIState();
        };

        rec.onresult = (event) => {
          let interim = '';
          let finalTranscript = '';

          for (let i = event.resultIndex; i < event.results.length; i++) {
            const txt = event.results[i][0].transcript;
            if (event.results[i].isFinal) finalTranscript += txt;
            else interim += txt;
          }

          if (continuousWakeMode && !this.awaitingWakeCommand) {
            const combined = (finalTranscript || interim).toLowerCase().trim();
            const wakeMatch = combined.match(/\b(?:hey|hi|ok|okay)\s+(?:ivtv|iv\s*tv|t\s*v|tee\s*vee|tv)\b(.*)$/i);
            if (wakeMatch) {
              const remainder = (wakeMatch[1] || '').trim();
              if (finalTranscript && remainder.length > 2) {
                this.showHud('thinking', remainder, '');
                this.processCommand(remainder);
              } else if (finalTranscript) {
                this.awaitingWakeCommand = true;
                this.duckVideoVolume(true);
                this.showHud('listening', 'Listening…', '');
              } else {
                this.showHud('listening', remainder || 'Listening…', '');
              }
            }
            return;
          }

          if (interim && !finalTranscript) {
            this.showHud('listening', interim.trim(), '');
          }

          if (finalTranscript) {
            const cleaned = finalTranscript.replace(/^\s*(?:hey|hi|ok|okay)\s+(?:ivtv|iv\s*tv|t\s*v|tee\s*vee|tv)\s*/i, '').trim();
            this.awaitingWakeCommand = false;
            this.duckVideoVolume(false);
            if (!continuousWakeMode) {
              this.stopRecognition();
            }
            if (cleaned) {
              this.processCommand(cleaned);
            } else {
              this.scheduleHideHud(2000);
            }
          }
        };

        rec.onerror = (e) => {
          this.duckVideoVolume(false);
          if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
            this.wakeWordEnabled = false;
            try { localStorage.setItem(WAKEWORD_KEY, '0'); } catch (err) {}
            this.showHud('idle', 'Microphone access blocked — type a command below instead', '');
            const hud = document.getElementById('theater-voice-hud');
            if (hud) hud.classList.add('cmd-open');
          }
          this.isListening = false;
          this.updateUIState();
        };

        rec.onend = () => {
          this.isListening = false;
          this.duckVideoVolume(false);
          this.updateUIState();
          if (this.wakeWordEnabled) {
            setTimeout(() => {
              if (this.wakeWordEnabled && !this.isListening) {
                this.startRecognition(true);
              }
            }, 400);
          }
        };

        this.recognition = rec;
        rec.start();
      } catch (e) {
        this.isListening = false;
        this.updateUIState();
      }
    }

    stopRecognition() {
      if (this.recognition) {
        try {
          this.recognition.onend = null;
          this.recognition.stop();
        } catch (e) {}
        this.recognition = null;
      }
      this.isListening = false;
      this.duckVideoVolume(false);
      this.updateUIState();
    }

    getAllChannels() {
      return (window.IVTV_DATA && Array.isArray(window.IVTV_DATA.channels))
        ? window.IVTV_DATA.channels
        : [];
    }

    findChannelMatch(query) {
      const q = (query || '').toLowerCase().trim();
      const channels = this.getAllChannels();
      if (!q || !channels.length) return null;

      // 1. Channel number match (e.g. "channel 108" or "108")
      const numMatch = q.match(/\b(\d{3})\b/);
      if (numMatch) {
        const byNum = channels.find(c => String(c.chNumber) === numMatch[1]);
        if (byNum) return byNum;
      }

      // 2. Exact / substring channel name match (longest name first so "BBC Two" beats "BBC")
      const sortedByLen = [...channels].sort((a, b) => (b.name || '').length - (a.name || '').length);
      for (const ch of sortedByLen) {
        const cleanName = (ch.name || '').toLowerCase().replace(/\s+uk$/i, '').trim();
        if (cleanName.length >= 3 && q.includes(cleanName)) {
          return ch;
        }
      }

      // 3. Semantic show/genre match via Smart AI
      if (window.ivtvSmartAI) {
        const organized = window.ivtvSmartAI.localPromptOrganize(q);
        if (organized && organized.channelIds && organized.channelIds.length) {
          return channels.find(c => c.id === organized.channelIds[0]) || null;
        }
      }

      return null;
    }

    localParseIntent(utterance) {
      const q = utterance.toLowerCase().trim();
      const player = window.ivtvPlayer;
      const curCh = player?.currentChannel;

      // 1. UI / Playback controls
      if (/\b(next channel|channel up|skip channel)\b/.test(q)) {
        return { action: 'channel_step', delta: 1, reply: 'Switching to the next channel.' };
      }
      if (/\b(previous channel|prev channel|last channel|channel down|go back)\b/.test(q)) {
        return { action: 'channel_step', delta: -1, reply: 'Going back to the previous channel.' };
      }
      if (/\b(close|hide)\b.*\b(guide|schedule)\b/.test(q)) {
        return { action: 'toggle_guide', open: false, reply: 'Closing the TV Guide.' };
      }
      if (/\b(open|show)\b.*\b(guide|schedule)\b|^tv guide$/.test(q)) {
        return { action: 'toggle_guide', open: true, reply: 'Opening the Live TV Guide.' };
      }
      if (/\b(close|hide)\b.*\b(channels|quick surf|surf)\b/.test(q)) {
        return { action: 'toggle_surf', open: false, reply: 'Closing Quick Channel Surf.' };
      }
      if (/\b(open|show|browse)\b.*\b(channels|quick surf|surf)\b/.test(q)) {
        return { action: 'toggle_surf', open: true, reply: 'Opening Quick Channel Surf.' };
      }
      if (/\b(itvx|itv x)\b.*\btheme\b|\bswitch to itvx\b/.test(q)) {
        return { action: 'set_theme', theme: 'itvx', reply: 'Switched to the ITVX Dark theme.' };
      }
      if (/\bapple\b.*\btheme\b|\bswitch to apple\b/.test(q)) {
        return { action: 'set_theme', theme: 'apple', reply: 'Switched to Apple Cinema Glass.' };
      }
      if (/\bhulu\b.*\btheme\b|\bswitch to hulu\b/.test(q)) {
        return { action: 'set_theme', theme: 'hulu', reply: 'Switched to Hulu Broadcast.' };
      }
      if (/\bclassic\b.*\btheme\b|\bswitch to classic\b/.test(q)) {
        return { action: 'set_theme', theme: 'classic', reply: 'Switched to IVTV Classic.' };
      }
      if (/\b(fullscreen|full screen)\b/.test(q)) {
        return { action: 'fullscreen', reply: 'Toggling fullscreen.' };
      }
      if (/\b(unmute|sound on)\b/.test(q)) {
        return { action: 'mute', mute: false, reply: 'Unmuted.' };
      }
      if (/\b(mute|silence)\b/.test(q)) {
        return { action: 'mute', mute: true, reply: 'Muted.' };
      }
      if (/\b(pause|stop)\b/.test(q)) {
        return { action: 'play_pause', pause: true, reply: 'Paused.' };
      }
      if (q === 'play' || q === 'resume') {
        return { action: 'play_pause', pause: false, reply: 'Resuming live broadcast.' };
      }
      if (/\b(volume up|louder|turn it up)\b/.test(q)) {
        return { action: 'volume', delta: 0.2, reply: 'Turning volume up.' };
      }
      if (/\b(volume down|quieter|softer|turn it down)\b/.test(q)) {
        return { action: 'volume', delta: -0.2, reply: 'Turning volume down.' };
      }

      // 2. YouTube Music / Liked Music (list=LM) voice request
      if (/\b(youtube music|liked music|my likes|my music)\b/.test(q) || q === 'play music' || q === 'open music') {
        return { action: 'play_yt_music', reply: 'Playing your YouTube Music Liked Music playlist.' };
      }

      // 2b. YouTube voice request
      if (/\bon youtube\b|\byoutube\b/.test(q)) {
        const ytQuery = q
          .replace(/\b(play|watch|search|find|put on|open|on youtube|youtube|for me|please)\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim() || 'live news';
        return { action: 'play_youtube', query: ytQuery, reply: `Playing ${ytQuery} on YouTube.` };
      }

      // 3. UK Radio voice request
      if (/\bradio\b|\brinse fm\b|\bcapital xtra\b|\breprezent\b/.test(q)) {
        const stationQ = q.replace(/\b(play|listen to|open|put on|uk|radio)\b/gi, ' ').trim();
        return { action: 'play_radio', query: stationQ, reply: 'Opening UK Radio Studio.' };
      }

      // 4. What's playing / EPG question
      if (/\b(what's on|whats on|what is on|what's playing|whats playing|what is playing)\b/.test(q)) {
        const targetCh = this.findChannelMatch(q) || curCh;
        if (targetCh && window.ivtvEPG) {
          const prog = window.ivtvEPG.getCurrentProgram(targetCh.id);
          if (prog && prog.title) {
            const left = prog.minutesLeft ? ` with ${prog.minutesLeft} minutes left` : '';
            const nextTxt = prog.next?.title ? ` Up next is ${prog.next.title}.` : '';
            return {
              action: 'answer_only',
              reply: `${targetCh.name} is showing ${prog.title}${left}.${nextTxt}`
            };
          }
        }
        return {
          action: 'answer_only',
          reply: curCh ? `You're watching ${curCh.name}.` : 'Live broadcast is playing.'
        };
      }

      // 5. Tune to channel or genre/mood
      const matched = this.findChannelMatch(q);
      if (matched) {
        const prog = window.ivtvEPG ? window.ivtvEPG.getCurrentProgram(matched.id) : null;
        const showNote = (prog && prog.title && prog.title !== 'Live Television Broadcast')
          ? ` — ${prog.title} is on now.`
          : '.';
        return {
          action: 'tune_channel',
          channelId: matched.id,
          reply: `Switching to ${matched.name}${showNote}`
        };
      }

      return {
        action: 'answer_only',
        reply: `I couldn't find a channel matching "${utterance}". Try saying a channel name, genre, or "play on YouTube".`
      };
    }

    async geminiParseIntent(utterance, apiKey) {
      const channels = this.getAllChannels();
      const curCh = window.ivtvPlayer?.currentChannel;
      const catalog = channels.slice(0, 130).map(ch => {
        const prog = window.ivtvEPG ? window.ivtvEPG.getCurrentProgram(ch.id) : null;
        return {
          id: ch.id,
          num: ch.chNumber || '',
          name: ch.name,
          cat: ch.category,
          now: prog?.title || '',
          left: prog?.minutesLeft ? `${prog.minutesLeft}m` : '',
          next: prog?.next?.title || ''
        };
      });

      const sysInstruction = `You are IVTV's built-in voice assistant inside Watch Live TV mode.
Current channel: ${curCh ? `${curCh.name} (${curCh.id})` : 'none'}.
Return ONLY valid JSON matching ONE of these actions:
- {"action":"tune_channel","channelId":"exact-id-from-catalog","reply":"Short friendly spoken confirmation (1 sentence)"}
- {"action":"play_youtube","query":"search query","reply":"Short spoken confirmation"}
- {"action":"play_radio","query":"station or genre","reply":"Short spoken confirmation"}
- {"action":"channel_step","delta":1 or -1,"reply":"Short spoken confirmation"}
- {"action":"toggle_guide","open":true or false,"reply":"Short spoken confirmation"}
- {"action":"toggle_surf","open":true or false,"reply":"Short spoken confirmation"}
- {"action":"set_theme","theme":"itvx"|"apple"|"hulu"|"classic","reply":"Short spoken confirmation"}
- {"action":"fullscreen","reply":"Short spoken confirmation"}
- {"action":"mute","mute":true or false,"reply":"Short spoken confirmation"}
- {"action":"play_pause","pause":true or false,"reply":"Short spoken confirmation"}
- {"action":"volume","delta":0.2 or -0.2,"reply":"Short spoken confirmation"}
- {"action":"answer_only","reply":"Concise 1-2 sentence answer using the live EPG data"}`;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [{ text: `${sysInstruction}\n\nUser said: "${utterance}"\n\nLive Catalog: ${JSON.stringify(catalog)}` }]
          }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json'
          }
        })
      });

      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim());
    }

    async executeAction(plan) {
      if (!plan) return;
      const player = window.ivtvPlayer;
      if (!player) return;

      switch (plan.action) {
        case 'tune_channel': {
          const exists = this.getAllChannels().find(c => c.id === plan.channelId);
          if (exists) player.openPlayer(exists.id);
          break;
        }
        case 'channel_step': {
          if (typeof player.zapChannel === 'function') {
            player.zapChannel(plan.delta || 1);
          } else {
            const btn = document.getElementById((plan.delta || 1) > 0 ? 'theater-next-ch-btn' : 'theater-prev-ch-btn');
            btn?.click();
          }
          break;
        }
        case 'toggle_guide': {
          if (typeof player.toggleSideGuide === 'function') {
            player.toggleSideGuide(plan.open);
          }
          break;
        }
        case 'toggle_surf': {
          if (typeof player.toggleSurfDrawer === 'function') {
            player.toggleSurfDrawer(plan.open);
          }
          break;
        }
        case 'set_theme': {
          if (typeof player.applyTheaterTheme === 'function') {
            player.applyTheaterTheme(plan.theme, false);
          }
          break;
        }
        case 'fullscreen': {
          if (typeof player.toggleFullscreen === 'function') {
            player.toggleFullscreen();
          }
          break;
        }
        case 'mute': {
          if (player.video) {
            player.video.muted = Boolean(plan.mute);
          }
          break;
        }
        case 'play_pause': {
          if (player.video) {
            if (plan.pause) player.video.pause();
            else player.video.play().catch(() => {});
          }
          break;
        }
        case 'volume': {
          if (player.video) {
            player.video.muted = false;
            player.video.volume = Math.max(0, Math.min(1, (player.video.volume || 0.8) + (plan.delta || 0.2)));
            const slider = document.getElementById('theater-volume-slider');
            if (slider) slider.value = String(player.video.volume);
          }
          break;
        }
        case 'play_yt_music': {
          if (window.ivtvYouTube && typeof window.ivtvYouTube.playLikedMusic === 'function') {
            window.ivtvYouTube.playLikedMusic(false);
          }
          break;
        }
        case 'play_youtube': {
          if (window.ivtvYouTube && plan.query) {
            await window.ivtvYouTube.searchYouTube(plan.query);
            if (window.ivtvYouTube.searchResults && window.ivtvYouTube.searchResults.length > 0) {
              window.ivtvYouTube.playVideo(window.ivtvYouTube.searchResults[0]);
            }
          }
          break;
        }
        case 'play_radio': {
          if (window.ivtvRadio) {
            player.closePlayer();
            window.ivtvRadio.openStudio('hip-hop');
            if (plan.query && Array.isArray(window.ivtvRadio.stations)) {
              const q = plan.query.toLowerCase();
              const st = window.ivtvRadio.stations.find(s => (s.name || '').toLowerCase().includes(q)) || window.ivtvRadio.stations[0];
              if (st) window.ivtvRadio.playStation(st);
            }
          }
          break;
        }
        default:
          break;
      }
    }

    async processCommand(utterance) {
      const cleaned = (utterance || '').trim();
      if (!cleaned || this.isProcessing) return;

      this.isProcessing = true;
      this.showHud('thinking', `"${cleaned}"`, '');

      try {
        const apiKey = this.getGeminiKey();
        let plan = null;
        if (apiKey) {
          try {
            plan = await this.geminiParseIntent(cleaned, apiKey);
          } catch (err) {
            console.warn('[GeminiVoice] Cloud fallback to local voice brain:', err);
            plan = this.localParseIntent(cleaned);
          }
        } else {
          plan = this.localParseIntent(cleaned);
        }

        await this.executeAction(plan);
        const replyText = plan?.reply || 'Done.';
        this.showHud('speaking', `"${cleaned}"`, replyText);
        this.speakReply(replyText);
      } finally {
        this.isProcessing = false;
      }
    }

    updateUIState() {
      const micBtn = document.getElementById('theater-voice-btn');
      const heroMicBtn = document.getElementById('hero-mic-btn');
      const wakeBtn = document.getElementById('theater-wakeword-btn');
      const wakeVal = document.getElementById('theater-wakeword-label');
      const ttsBtn = document.getElementById('voice-hud-tts-btn');
      const keyBtn = document.getElementById('voice-hud-key-btn');

      if (micBtn) {
        micBtn.classList.toggle('is-listening', this.isListening);
        micBtn.classList.toggle('is-wake-active', this.wakeWordEnabled);
      }
      if (heroMicBtn) {
        heroMicBtn.classList.toggle('is-listening', this.wakeWordEnabled && this.isListening);
        heroMicBtn.classList.toggle('is-wake-active', this.wakeWordEnabled);
        heroMicBtn.setAttribute('aria-pressed', this.wakeWordEnabled ? 'true' : 'false');
      }
      const heroTagline = document.getElementById('hero-shimmer-tagline');
      if (heroTagline) {
        heroTagline.classList.toggle('is-visible', this.wakeWordEnabled);
      }
      if (wakeBtn) {
        wakeBtn.classList.toggle('active', this.wakeWordEnabled);
      }
      if (wakeVal) {
        wakeVal.textContent = this.wakeWordEnabled ? 'ON' : 'OFF';
      }
      if (ttsBtn) {
        ttsBtn.classList.toggle('is-muted', !this.ttsEnabled);
        ttsBtn.title = this.ttsEnabled ? 'Spoken Replies: ON (Click to mute voice)' : 'Spoken Replies: OFF (Silent HUD)';
      }
      if (keyBtn) {
        keyBtn.classList.toggle('has-key', Boolean(this.getGeminiKey()));
      }
    }

    init() {
      if (this.initialized) return;
      this.initialized = true;

      // Pre-warm speech synthesis voices list
      if ('speechSynthesis' in window) {
        try { window.speechSynthesis.getVoices(); } catch (e) {}
      }

      const micBtn = document.getElementById('theater-voice-btn');
      if (micBtn) {
        micBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.togglePushToTalk();
        });
      }

      const wakeBtn = document.getElementById('theater-wakeword-btn');
      if (wakeBtn) {
        wakeBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.toggleWakeWord();
        });
      }

      const closeBtn = document.getElementById('voice-hud-close-btn');
      if (closeBtn) {
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!this.wakeWordEnabled) this.stopRecognition();
          if ('speechSynthesis' in window) {
            try { window.speechSynthesis.cancel(); } catch (err) {}
          }
          this.hideHudImmediate();
        });
      }

      const ttsBtn = document.getElementById('voice-hud-tts-btn');
      if (ttsBtn) {
        ttsBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.ttsEnabled = !this.ttsEnabled;
          try { localStorage.setItem(VOICE_TTS_KEY, this.ttsEnabled ? '1' : '0'); } catch (err) {}
          if (!this.ttsEnabled && 'speechSynthesis' in window) {
            try { window.speechSynthesis.cancel(); } catch (err) {}
          }
          this.updateUIState();
        });
      }

      const kbdBtn = document.getElementById('voice-hud-kbd-btn');
      const keyBtn = document.getElementById('voice-hud-key-btn');
      const hud = document.getElementById('theater-voice-hud');
      const cmdForm = document.getElementById('voice-hud-cmd-form');
      const cmdInput = document.getElementById('voice-hud-cmd-input');
      const keyForm = document.getElementById('voice-hud-key-form');
      const keyInput = document.getElementById('voice-hud-key-input');

      if (kbdBtn && hud) {
        kbdBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          hud.classList.remove('key-open');
          const open = hud.classList.toggle('cmd-open');
          if (open && cmdInput) {
            clearTimeout(this.hideTimer);
            cmdInput.readOnly = false;
            cmdInput.dataset.userTouched = '1';
            setTimeout(() => cmdInput.focus(), 40);
          }
        });
      }

      if (keyBtn && hud) {
        keyBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          hud.classList.remove('cmd-open');
          const open = hud.classList.toggle('key-open');
          if (open && keyInput) {
            clearTimeout(this.hideTimer);
            keyInput.readOnly = false;
            keyInput.dataset.userTouched = '1';
            keyInput.value = this.getGeminiKey();
            setTimeout(() => keyInput.focus(), 40);
          }
        });
      }

      if (cmdForm && cmdInput) {
        ['click', 'mousedown', 'keydown'].forEach(ev => {
          cmdInput.addEventListener(ev, (e) => e.stopPropagation());
        });
        cmdForm.addEventListener('submit', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const val = cmdInput.value.trim();
          if (!val) return;
          cmdInput.value = '';
          if (hud) hud.classList.remove('cmd-open');
          this.processCommand(val);
        });
      }

      if (keyForm && keyInput) {
        ['click', 'mousedown', 'keydown'].forEach(ev => {
          keyInput.addEventListener(ev, (e) => e.stopPropagation());
        });
        keyForm.addEventListener('submit', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.setGeminiKey(keyInput.value);
          if (hud) hud.classList.remove('key-open');
          this.showHud('idle', this.getGeminiKey() ? 'Gemini API key saved — ready for voice commands!' : 'Using Local Smart Voice mode', '');
          this.scheduleHideHud(3000);
        });
      }

      // Keyboard shortcut 'V' works on both Watch Live and Homepage when not typing
      window.addEventListener('keydown', (e) => {
        const active = document.activeElement;
        const isTyping = active && (
          (active.tagName === 'INPUT' && !active.readOnly) ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable
        );
        if (isTyping) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'v' || e.key === 'V') {
          e.preventDefault();
          this.togglePushToTalk();
        }
      });

      this.updateUIState();
      if (this.wakeWordEnabled) {
        this.startRecognition(true);
      }
    }
  }

  window.ivtvGeminiVoice = new IVTVGeminiVoice();
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => window.ivtvGeminiVoice.init(), 360);
  });
})();
