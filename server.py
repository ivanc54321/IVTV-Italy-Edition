import http.server
import socketserver
import urllib.request
import urllib.parse
import json
import re
import os
import sys
import time
import datetime
import threading
import hashlib
import user_db

# Handle headless/pythonw execution on Windows where sys.stdout and sys.stderr are None
if sys.stdout is None or sys.stderr is None:
    try:
        log_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'server.log')
        _log_file = open(log_path, 'a', encoding='utf-8')
        if sys.stdout is None:
            sys.stdout = _log_file
        if sys.stderr is None:
            sys.stderr = _log_file
    except Exception:
        if sys.stdout is None:
            sys.stdout = open(os.devnull, 'w')
        if sys.stderr is None:
            sys.stderr = open(os.devnull, 'w')

PORT = 5199

SETTINGS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ivtv_settings.json')
_SETTINGS_LOCK = threading.Lock()
_DOH_CACHE = {}

def _load_settings():
    with _SETTINGS_LOCK:
        try:
            if os.path.exists(SETTINGS_FILE):
                with open(SETTINGS_FILE, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                    if isinstance(data, dict):
                        return data
        except Exception:
            pass
        return {}

def _save_settings(data):
    with _SETTINGS_LOCK:
        try:
            with open(SETTINGS_FILE, 'w', encoding='utf-8') as f:
                json.dump(data, f, indent=2)
        except Exception as e:
            print(f"[Settings] Save error: {e}")

def get_italy_mode():
    return bool(_load_settings().get('italy_mode', True))

def set_italy_mode(enabled):
    data = _load_settings()
    data['italy_mode'] = bool(enabled)
    _save_settings(data)
    return data['italy_mode']

def _resolve_doh(hostname):
    if not hostname:
        return None
    cached = _DOH_CACHE.get(hostname)
    if cached and (time.time() - cached[1]) < 300:
        return cached[0]
    doh_urls = [
        f"https://1.1.1.1/dns-query?name={urllib.parse.quote(hostname)}&type=A",
        f"https://dns.google/resolve?name={urllib.parse.quote(hostname)}&type=A",
    ]
    for doh_url in doh_urls:
        try:
            req = urllib.request.Request(doh_url, headers={'Accept': 'application/dns-json'})
            with urllib.request.urlopen(req, timeout=4) as resp:
                payload = json.loads(resp.read().decode('utf-8', errors='ignore'))
                for ans in payload.get('Answer', []):
                    if ans.get('type') == 1 and ans.get('data'):
                        ip = ans['data'].strip()
                        _DOH_CACHE[hostname] = (ip, time.time())
                        return ip
        except Exception:
            continue
    return None

CHANNEL_SLUGS = {
    "sky-sports-f1-uk": "SkySportsF1",
    "sky-sports-premier-league-uk": "skysportspremierleague",
    "sky-sports-tennis-uk": "skysportstennisuk",
    "sky-sports-action-uk": "skysportsaction",
    "sky-sports-main-event-live-uk": "skysportsmainevent",
    "sky-sports-cricket-uk": "skysportscricketuk",
    "sky-sports-golf-uk": "skysportsgolfuk",
    "sky-sports-racing-uk": "SkySportsRacing",
    "sky-sports-news-uk": "skysportsnews",
    "sky-sports-mix-uk": "skysportsmixuk",
    "sky-sports-football-uk": "SkySportsFootballUK",
    "sky-sports-plus-uk": "skysportsplus",
    "sky-sports-laliga-uk": "ViaplayLaLigaUK",
    "trace-sports": "TraceSports",
    "rally-tv": "WRC",
    "sky-atlantic-uk": "SkyAtlantic",
    "sky-showcase": "SkyAtlantic", # fallback for inactive showcase
    "sky-comedy-uk": "SkyComedyUK",
    "sky-crime-uk": "SkyCrimeUK",
    "sky-history-uk": "SkyHistoryUK",
    "sky-arts-uk": "SkyArtsUK",
    "gold-uk": "GoldUK",
    "s4c-uk": "S4CUK",
    "itv1-uk": "ITV1",
    "itv2-uk": "ITV2",
    "itv3-uk": "ITV3",
    "itv4-uk": "ITV4",
    "itv1": "ITV1",
    "itv2": "ITV2",
    "itv3": "ITV3",
    "itv4": "ITV4",
    "bbc-one-uk": "BBConeUK",
    "bbc-two-uk": "BBCTwoUK",
    "bbc-three-uk": "BBCThreeUK",
    "bbc-one": "BBConeUK",
    "bbc-two": "BBCTwoUK",
    "bbc-three": "BBCThreeUK",
    "sky-cinema-action-uk": "SkyCinemaActionUK",
    "sky-cinema-hits-uk": "SkyCinemaHitsUK",
    "sky-cinema-thriller-uk": "SkyCinemaThrillerUK",
    "sky-cinema-select-uk": "SkyCinemaSelectUK",
    "sky-cinema-drama-uk": "SkyCinemaDramaUK",
    "sky-cinema-greats-uk": "SkyCinemaGreatsUK",
    "sky-cinema-sci-fi-horror-uk": "SkyCinemaSciFiHorrorUK",
    "sky-cinema-family-uk": "SkyCinemaFamilyUK",
    "sky-cinema-premiere-uk": "SkyCinemaPremiereUK",
    "sky-cinema-comedy-uk": "SkyCinemaComedyUK",
    "film4-uk": "Film4",
    "film4": "Film4",
    "sky-news": "SkyNews",
    "bbc-news-uk": "BBCNewsUK",
    "gb-news": "GBNEWS",
    "reuters": "Reuters"
}

# Preload embed fallbacks from all-uk-channels.json or sky-tv-channels.json
CHANNEL_EMBEDS = {}
try:
    for filename in ['all-uk-channels.json', 'sky-tv-channels.json']:
        channels_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), filename)
        if os.path.exists(channels_file):
            with open(channels_file, 'r', encoding='utf-8') as f:
                _ch_data = json.load(f)
                for _ch in _ch_data.get('channels', []):
                    CHANNEL_EMBEDS[_ch['id']] = _ch.get('iframeUrl', '')
except Exception as e:
    print(f"[Init] Embed mappings warning: {e}")

import base64

# In-memory token and stream caches to guarantee uninterrupted 24/7 streaming
STREAM_CACHE = {}
ACTIVE_TOKENS = {} # slug -> {"token": token, "expires_at": float, "time": float}
TOKEN_LOCK = threading.Lock()
def _read_app_version():
    try:
        vp = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'version.txt')
        if os.path.isfile(vp):
            return open(vp, encoding='utf-8').read().strip() or '2.0.144'
    except Exception:
        pass
    return '2.0.144'
APP_VERSION = _read_app_version()

def _parse_semver(ver_str):
    parts = [int(x) for x in re.findall(r'\d+', str(ver_str or ''))[:3]]
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts)

def _check_app_update():
    current_v = APP_VERSION
    latest_v = current_v
    installer_path = ""
    download_url = ""

    app_dir = os.path.dirname(os.path.abspath(__file__))
    # 1. Check local workspace dist/ folder (or parent dist/) for newer IVTV-v*-Setup.exe
    for dist_dir in (os.path.join(app_dir, 'dist'), os.path.join(os.path.dirname(app_dir), 'dist')):
        if os.path.isdir(dist_dir):
            try:
                for fname in os.listdir(dist_dir):
                    m = re.match(r'^IVTV-v(\d+\.\d+\.\d+)-Setup\.exe$', fname, re.I)
                    if m and _parse_semver(m.group(1)) > _parse_semver(latest_v):
                        latest_v = m.group(1)
                        installer_path = os.path.join(dist_dir, fname)
            except Exception:
                pass

    # 2. Check GitHub Releases (ivanc54321/IVTV-2.0, ivanc54321/iv-tv) as remote fallback
    if not installer_path:
        for repo in ('ivanc54321/IVTV-2.0', 'ivanc54321/iv-tv'):
            try:
                req = urllib.request.Request(
                    f'https://api.github.com/repos/{repo}/releases/latest',
                    headers={'User-Agent': 'IVTV-Updater', 'Accept': 'application/vnd.github+json'}
                )
                with urllib.request.urlopen(req, timeout=4) as resp:
                    rel = json.loads(resp.read().decode('utf-8', 'ignore'))
                tag = str(rel.get('tag_name') or '').lstrip('vV')
                if tag and _parse_semver(tag) > _parse_semver(latest_v):
                    latest_v = tag
                    assets = rel.get('assets') or []
                    exe_asset = next((a for a in assets if str(a.get('name', '')).lower().endswith('.exe')), None)
                    download_url = (exe_asset or {}).get('browser_download_url') or rel.get('html_url') or ''
                break
            except Exception:
                continue

    return {
        "success": True,
        "currentVersion": current_v,
        "latestVersion": latest_v,
        "updateAvailable": _parse_semver(latest_v) > _parse_semver(current_v),
        "hasLocalInstaller": bool(installer_path),
        "installerPath": installer_path,
        "downloadUrl": download_url,
    }
LOCAL_MEDIA_FILES = {} # id -> absolute file path (safe allowlist for /api/local/stream)

def extract_slug_from_url(url):
    if not url:
        return None
    unquoted = urllib.parse.unquote(url)
    m = re.search(r'bluetier\.top/([a-zA-Z0-9_-]+)/', unquoted)
    if m:
        return m.group(1)
    m = re.search(r'wideiptv\.top/player/([a-zA-Z0-9_-]+)', unquoted)
    if m:
        return m.group(1)
    m = re.search(r'token=([a-zA-Z0-9._-]+)', unquoted)
    if m:
        raw_b64 = m.group(1).split('.')[0]
        try:
            padded = raw_b64 + '=' * ((4 - len(raw_b64) % 4) % 4)
            decoded = base64.b64decode(padded).decode('utf-8', errors='ignore')
            parts = decoded.split('|')
            if parts and parts[0]:
                return parts[0]
        except Exception:
            pass
    return None

def get_valid_token_for_slug(slug, current_token=None, force_new=False):
    if not slug:
        return current_token
    now = time.time()
    with TOKEN_LOCK:
        if not force_new and slug in ACTIVE_TOKENS:
            info = ACTIVE_TOKENS[slug]
            # If current token still has at least 75s of lifetime, safely reuse
            if info.get('expires_at', 0) - now > 75:
                return info['token']

    new_token = None
    expires_in = 300

    # 1. Try refreshing via wideiptv refresh API if we have an existing token
    tok_to_try = current_token
    if not tok_to_try and slug in ACTIVE_TOKENS:
        tok_to_try = ACTIVE_TOKENS[slug].get('token')
    if tok_to_try:
        try:
            req_body = json.dumps({"channel": slug, "current_token": tok_to_try}).encode('utf-8')
            req = urllib.request.Request(
                'https://wideiptv.top/api/refresh_token.php',
                data=req_body,
                headers={
                    'Content-Type': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                    'Referer': 'https://wideiptv.top/'
                }
            )
            with urllib.request.urlopen(req, timeout=5) as res:
                rdata = json.loads(res.read().decode('utf-8'))
                if rdata.get('success') and rdata.get('token'):
                    new_token = rdata['token']
                    expires_in = rdata.get('expires_in', 300)
                    print(f"[Token Manager] Refreshed token for {slug} via API (expires in {expires_in}s)")
        except Exception as e:
            pass

    # 2. Fall back to scraping fresh token from player page
    if not new_token:
        try:
            p_url = f"https://wideiptv.top/player/{slug}"
            req = urllib.request.Request(p_url, headers={
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Referer': 'https://freeshot.live/'
            })
            with urllib.request.urlopen(req, timeout=6) as res:
                html = res.read().decode('utf-8', errors='ignore')
                tm = re.search(r'currentToken:\s*"([^"]+)"', html)
                if tm:
                    new_token = tm.group(1)
                    print(f"[Token Manager] Acquired fresh token for {slug} from player page")
        except Exception as e:
            print(f"[Token Manager] Failed to resolve token for {slug}: {e}")

    if new_token:
        with TOKEN_LOCK:
            ACTIVE_TOKENS[slug] = {
                "token": new_token,
                "expires_at": now + expires_in,
                "time": now
            }
        # Synchronize all active STREAM_CACHE entries matching this slug
        for ch_id, ch_slug in CHANNEL_SLUGS.items():
            if ch_slug.lower() == slug.lower() and ch_id in STREAM_CACHE:
                cached_data = STREAM_CACHE[ch_id].get("data", {})
                cached_data["currentToken"] = new_token
                if "directStreamUrl" in cached_data:
                    cached_data["directStreamUrl"] = re.sub(r'token=[^&]+', f'token={new_token}', cached_data["directStreamUrl"])
                    proxied_url = f"/api/proxy/hls?url={urllib.parse.quote(cached_data['directStreamUrl'], safe='')}&ref={urllib.parse.quote('https://wideiptv.top/', safe='')}"
                    cached_data["streamUrl"] = proxied_url
                STREAM_CACHE[ch_id]["time"] = now
        return new_token

    return current_token or (ACTIVE_TOKENS.get(slug, {}).get('token'))

# Sky News dynamic live YouTube resolver cache
SKY_NEWS_YT_CACHE = {"url": "https://www.youtube-nocookie.com/embed/v5_w9wC2Mrg?autoplay=1&modestbranding=1&rel=0", "time": 0}

def get_skynews_youtube_live_url():
    now = time.time()
    if now - SKY_NEWS_YT_CACHE["time"] < 600 and SKY_NEWS_YT_CACHE["url"]:
        return SKY_NEWS_YT_CACHE["url"]
    
    try:
        req = urllib.request.Request("https://www.youtube.com/@SkyNews/live", headers={
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        })
        with urllib.request.urlopen(req, timeout=4) as resp:
            html = resp.read().decode('utf-8', errors='ignore')
            m = re.search(r'"videoId":"([a-zA-Z0-9_-]{11})"', html)
            if m:
                vid = m.group(1)
                new_url = f"https://www.youtube-nocookie.com/embed/{vid}?autoplay=1&modestbranding=1&rel=0"
                SKY_NEWS_YT_CACHE["url"] = new_url
                SKY_NEWS_YT_CACHE["time"] = now
                return new_url
    except Exception as e:
        print(f"[SkyNews] Live YT resolve warning: {e}")
    
    return SKY_NEWS_YT_CACHE["url"] or "https://www.youtube-nocookie.com/embed/live_stream?channel=UCoMdktPbSTixAyNGwb-5k9Q&autoplay=1"

US_CHANNEL_STREAMS = {
    "abc-usa": {
        "url": "https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg00327-coxmediagroup-wsocbreaking-ono/playlist.m3u8",
        "backupUrl": "https://amg01942-amg01942c2-stirr-us-10173.playouts.now.amagi.tv/playlist.m3u8",
        "fallback": "https://abcnews.go.com/Live"
    },
    "ahc-usa": {
        "url": "http://23.237.104.106:8080/USA_AMERICAN_HEROES/index.m3u8",
        "backupUrl": "https://lds-timeline-rakuten.amagi.tv/playlist.m3u8",
        "fallback": "https://www.ahctv.com/"
    },
    "antenna-tv-usa": {
        "url": "http://23.237.104.106:8080/USA_BUZZR/index.m3u8",
        "backupUrl": "https://amogonetworx-artflix-1-nl.samsung.wurl.tv/playlist.m3u8",
        "fallback": "https://antennatv.tv/"
    },
    "ae-usa": {
        "url": "https://a-cdn.klowdtv.com/live3/law_720p/playlist.m3u8",
        "backupUrl": "https://cdn-uw2-prod.tsv2.amagi.tv/linear/amg01438-ewscrippscompan-courttv-tablo/playlist.m3u8",
        "fallback": "https://www.aetv.com/"
    },
    "amc-usa": {
        "url": "https://amc-amcpresents-1-us.xumo.wurl.tv/playlist.m3u8",
        "backupUrl": "https://amg00353-lionsgatestudio-moviesphere-xumo-zh5u0.amagi.tv/playlist.m3u8",
        "fallback": "https://www.amc.com/"
    },
    "animal-planet-usa": {
        "url": "https://amg00861-terninternation-inwild-samsunguk-w5wic.amagi.tv/playlist/amg00861-terninternation-inwild-samsunguk/playlist.m3u8",
        "backupUrl": "https://amg00793-amg00793c6-xumo-us-2669.playouts.now.amagi.tv/BBCStudios-BBCEarthA-hls/playlist.m3u8",
        "fallback": "https://tgn.bozztv.com/betterlife/betternature/betternature/index.m3u8"
    },
    "adult-swim-usa": {
        "url": "https://xumo-xumoent-vc-105-z0vpm.fast.nbcuni.com/live/master.m3u8",
        "backupUrl": "https://drybar-drybarcomedy-1-au.samsung.wurl.tv/playlist.m3u8",
        "fallback": "https://www.adultswim.com/streams"
    },
    "axs-tv-usa": {
        "url": "https://cmc-cmctv-cineverse.amagi.tv/playlist.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_CMT/index.m3u8",
        "fallback": "https://www.axs.tv/"
    },
    "abc-ny-usa": {
        "url": "https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg00327-coxmediagroup-wsocbreaking-ono/playlist.m3u8",
        "backupUrl": "https://amg01942-amg01942c2-stirr-us-10173.playouts.now.amagi.tv/playlist.m3u8",
        "fallback": "https://abc7ny.com/live/"
    },
    "cnn-usa": {
        "url": "https://tvsen6.aynaott.com/cnn/index.m3u8",
        "backupUrl": "https://d3bp6dwmpbdajl.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-ury0meh5m4nzm/index.m3u8",
        "fallback": "https://www.cnn.com/"
    },
    "bbc-america-usa": {
        "url": "https://amg00793-amg00793c6-xumo-us-2669.playouts.now.amagi.tv/BBCStudios-BBCEarthA-hls/playlist.m3u8",
        "backupUrl": "https://amg00861-terninternation-inwild-samsunguk-w5wic.amagi.tv/playlist/amg00861-terninternation-inwild-samsunguk/playlist.m3u8",
        "fallback": "https://www.bbcamerica.com/"
    },
    "comedy-central-usa": {
        "url": "https://xumo-xumoent-vc-105-z0vpm.fast.nbcuni.com/live/master.m3u8",
        "backupUrl": "https://drybar-drybarcomedy-1-au.samsung.wurl.tv/playlist.m3u8",
        "fallback": "https://www.cc.com/"
    },
    "discovery-channel-usa": {
        "url": "https://amg00793-amg00793c6-xumo-us-2669.playouts.now.amagi.tv/BBCStudios-BBCEarthA-hls/playlist.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_DESTINATION_AMERICA/index.m3u8",
        "fallback": "https://www.discovery.com/"
    },
    "e-entertainment-usa": {
        "url": "http://23.237.104.106:8080/USA_E/index.m3u8",
        "backupUrl": "https://rpn.bozztv.com/gusa/gusa-celebrityscene/index.m3u8",
        "fallback": "https://www.eonline.com/"
    },
    "food-network-usa": {
        "url": "http://23.237.104.106:8080/USA_FOOD_NETWORK/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_COOKING/index.m3u8",
        "fallback": "https://www.foodnetwork.com/"
    },
    "fox-news-usa": {
        "url": "https://tvsen6.aynaott.com/foxnews/index.m3u8",
        "backupUrl": "https://fox-foxnewsnow-vizio.amagi.tv/playlist.m3u8",
        "fallback": "https://www.foxnews.com/video"
    },
    "freeform-usa": {
        "url": "https://58cc65c534c67.streamlock.net/alkarmatv.com/alkarmaNA2.smil/playlist.m3u8",
        "backupUrl": "https://dbrb49pjoymg4.cloudfront.net/v1/master/3fec3e5cac39a52b2132f9c66c83dae043dc17d4/prod_default_xumo-ams-aws/master.m3u8?ads.xumo_channelId=99991709",
        "fallback": "https://www.freeform.com/"
    },
    "fx-usa": {
        "url": "https://amg00353-lionsgatestudio-moviesphere-xumo-zh5u0.amagi.tv/playlist.m3u8",
        "backupUrl": "https://d6dg3ebeih71x.cloudfront.net/Gravitas_Movies.m3u8",
        "fallback": "https://www.fxnetworks.com/"
    },
    "hallmark-channel-usa": {
        "url": "https://dbrb49pjoymg4.cloudfront.net/v1/master/3fec3e5cac39a52b2132f9c66c83dae043dc17d4/prod_default_xumo-ams-aws/master.m3u8?ads.xumo_channelId=99991709",
        "backupUrl": "https://appletree-mytimeau-samsung.amagi.tv/playlist.m3u8",
        "fallback": "https://www.hallmarkchannel.com/"
    },
    "hgtv-usa": {
        "url": "https://thisoldhouse-2-us.roku.wurl.tv/playlist.m3u8",
        "backupUrl": "https://amg00090-blueantcanada-amg00090c4-samsung-au-819.playouts.now.amagi.tv/playlist/amg00090-blueantfast-homefulworldwide-samsungau/playlist.m3u8",
        "fallback": "https://www.hgtv.com/"
    },
    "history-channel-usa": {
        "url": "https://lds-timeline-rakuten.amagi.tv/playlist.m3u8",
        "backupUrl": "https://rpn.bozztv.com/gusa/gusa-tvshollywoohistory/index.m3u8",
        "fallback": "https://www.history.com/"
    },
    "ifc-usa": {
        "url": "http://23.237.104.106:8080/USA_IFC/index.m3u8",
        "backupUrl": "https://d1j2u714xk898n.cloudfront.net/scheduler/scheduleMaster/145.m3u8",
        "fallback": "https://www.ifc.com/"
    },
    "investigation-discovery-usa": {
        "url": "https://a-cdn.klowdtv.com/live3/law_720p/playlist.m3u8",
        "backupUrl": "https://cdn-uw2-prod.tsv2.amagi.tv/linear/amg01438-ewscrippscompan-courttv-tablo/playlist.m3u8",
        "fallback": "https://www.investigationdiscovery.com/"
    },
    "lifetime-usa": {
        "url": "https://appletree-mytimeau-samsung.amagi.tv/playlist.m3u8",
        "backupUrl": "https://dbrb49pjoymg4.cloudfront.net/v1/master/3fec3e5cac39a52b2132f9c66c83dae043dc17d4/prod_default_xumo-ams-aws/master.m3u8?ads.xumo_channelId=99991709",
        "fallback": "https://www.mylifetime.com/"
    },
    "msnbc-usa": {
        "url": "https://nmxlive.akamaized.net/hls/live/529965/Live_1/index.m3u8",
        "backupUrl": "https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg00327-coxmediagroup-wsocbreaking-ono/playlist.m3u8",
        "fallback": "https://www.msnbc.com/"
    },
    "mtv-usa": {
        "url": "http://23.237.104.106:8080/USA_MTV/index.m3u8",
        "backupUrl": "https://cmc-cmctv-cineverse.amagi.tv/playlist.m3u8",
        "fallback": "https://www.mtv.com/"
    },
    "national-geographic-usa": {
        "url": "https://amg00861-terninternation-inwild-samsunguk-w5wic.amagi.tv/playlist/amg00861-terninternation-inwild-samsunguk/playlist.m3u8",
        "backupUrl": "https://amg00793-amg00793c6-xumo-us-2669.playouts.now.amagi.tv/BBCStudios-BBCEarthA-hls/playlist.m3u8",
        "fallback": "https://www.nationalgeographic.com/"
    },
    "paramount-network-usa": {
        "url": "https://amc-amcpresents-1-us.xumo.wurl.tv/playlist.m3u8",
        "backupUrl": "https://amogonetworx-grjngo-3-dk.samsung.wurl.tv/playlist.m3u8",
        "fallback": "https://www.paramountnetwork.com/"
    },
    "pbs-usa": {
        "url": "https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg00327-coxmediagroup-wsocbreaking-ono/playlist.m3u8",
        "backupUrl": "https://aegis-cloudfront-1.tubi.video/7e1c26b7-7975-4240-9a4f-480eaa8f3ea4/playlist.m3u8",
        "fallback": "https://www.pbs.org/"
    },
    "science-channel-usa": {
        "url": "https://lds-timeline-rakuten.amagi.tv/playlist.m3u8",
        "backupUrl": "https://bbc-classicdrwho-1-us.roku.wurl.tv/playlist.m3u8",
        "fallback": "https://www.sciencechannel.com/"
    },
    "syfy-usa": {
        "url": "http://23.237.104.106:8080/USA_SYFY/index.m3u8",
        "backupUrl": "https://bbc-classicdrwho-1-us.roku.wurl.tv/playlist.m3u8",
        "fallback": "https://www.syfy.com/"
    },
    "tbs-usa": {
        "url": "https://xumo-xumoent-vc-105-z0vpm.fast.nbcuni.com/live/master.m3u8",
        "backupUrl": "https://drybar-drybarcomedy-1-au.samsung.wurl.tv/playlist.m3u8",
        "fallback": "https://www.tbs.com/"
    },
    "tlc-usa": {
        "url": "https://brightstar-sls-pull-secure.akamaized.net/brightstarsls/stream.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_E/index.m3u8",
        "fallback": "https://www.tlc.com/"
    },
    "tnt-usa": {
        "url": "https://d6dg3ebeih71x.cloudfront.net/Gravitas_Movies.m3u8",
        "backupUrl": "https://amogonetworx-artflix-1-nl.samsung.wurl.tv/playlist.m3u8",
        "fallback": "https://www.tntdrama.com/"
    },
    "travel-channel-usa": {
        "url": "http://23.237.104.106:8080/USA_DESTINATION_AMERICA/index.m3u8",
        "backupUrl": "https://amg00861-terninternation-inwild-samsunguk-w5wic.amagi.tv/playlist/amg00861-terninternation-inwild-samsunguk/playlist.m3u8",
        "fallback": "https://www.travelchannel.com/"
    },
    "trutv-usa": {
        "url": "http://23.237.104.106:8080/USA_TRUTV/index.m3u8",
        "backupUrl": "https://cdn-uw2-prod.tsv2.amagi.tv/linear/amg01438-ewscrippscompan-courttv-tablo/playlist.m3u8",
        "fallback": "https://www.trutv.com/"
    },
    "usa-network-usa": {
        "url": "https://cdn-uw2-prod.tsv2.amagi.tv/linear/amg01438-ewscrippscompan-ionmystery-tablo/playlist.m3u8",
        "backupUrl": "https://amg00353-lionsgatestudio-moviesphere-xumo-zh5u0.amagi.tv/playlist.m3u8",
        "fallback": "https://www.usanetwork.com/"
    },
    "vh1-usa": {
        "url": "https://d198ro05q94rc4.cloudfront.net/XITE_Rock_On.m3u8",
        "backupUrl": "https://d284aawtm5vi48.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-fjdfi2br1jtq7/XITE_90s_Throwback.m3u8",
        "fallback": "https://www.vh1.com/"
    },
    "we-tv-usa": {
        "url": "http://23.237.104.106:8080/USA_WE_TV/index.m3u8",
        "backupUrl": "https://amc-absolutereality-1-us.plex.wurl.tv/playlist.m3u8",
        "fallback": "https://www.wetv.com/"
    },
    "entrepreneurtv": {
        "url": "http://23.237.104.106:8080/USA_BLOOMBERG/index.m3u8",
        "backupUrl": "https://aegis-cloudfront-1.tubi.video/7e1c26b7-7975-4240-9a4f-480eaa8f3ea4/playlist.m3u8",
        "fallback": "https://www.entrepreneur.com/tv"
    },
    "hbo": {
        "url": "http://23.237.104.106:8080/USA_STARZ_WEST/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_MOREMAX/index.m3u8",
        "fallback": ""
    },
    "hbo-usa": {
        "url": "http://23.237.104.106:8080/USA_STARZ_WEST/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_MOREMAX/index.m3u8",
        "fallback": ""
    },
    "hbo-family": {
        "url": "http://23.237.104.106:8080/USA_SHOWTIME_FAMILY/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_MOREMAX/index.m3u8",
        "fallback": ""
    },
    "hbo-family-usa": {
        "url": "http://23.237.104.106:8080/USA_SHOWTIME_FAMILY/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_MOREMAX/index.m3u8",
        "fallback": ""
    },
    "hbo-hits": {
        "url": "http://23.237.104.106:8080/USA_MOREMAX/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_STARZ_WEST/index.m3u8",
        "fallback": ""
    },
    "hbo-hits-usa": {
        "url": "http://23.237.104.106:8080/USA_MOREMAX/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_STARZ_WEST/index.m3u8",
        "fallback": ""
    },
    "hbo-signature": {
        "url": "http://23.237.104.106:8080/USA_5STARMAX/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_STARZ_WEST/index.m3u8",
        "fallback": ""
    },
    "hbo-signature-usa": {
        "url": "http://23.237.104.106:8080/USA_5STARMAX/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_STARZ_WEST/index.m3u8",
        "fallback": ""
    },
    "cinemax": {
        "url": "http://23.237.104.106:8080/USA_CINEMAX_WEST/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_MOREMAX/index.m3u8",
        "fallback": ""
    },
    "cinemax-usa": {
        "url": "http://23.237.104.106:8080/USA_CINEMAX_WEST/index.m3u8",
        "backupUrl": "http://23.237.104.106:8080/USA_MOREMAX/index.m3u8",
        "fallback": ""
    }
}

def get_clean_stream(channel_id, force_refresh=False, use_backup=False, italy_mode=None):
    italy = get_italy_mode() if italy_mode is None else bool(italy_mode)
    # Check Plex Live TV & Custom M3U channels first
    if channel_id and (channel_id.startswith("plex-") or channel_id.startswith("m3u-")):
        try:
            import plex_provider
            ext_channels = plex_provider.get_all_external_channels(force_refresh=force_refresh)
            matched = next((c for c in ext_channels if c.get("id") == channel_id), None)
            if matched and matched.get("directHlsUrl"):
                return {
                    "success": True,
                    "type": "hls-proxy",
                    "streamUrl": matched["directHlsUrl"],
                    "backupStreamUrl": "",
                    "fallbackEmbedUrl": "",
                    "channelSlug": channel_id,
                    "currentToken": "",
                    "channelId": channel_id,
                    "source": matched.get("source", "Plex Live TV"),
                }
        except Exception as e:
            print(f"[Plex Stream Lookup] Error for {channel_id}: {e}")

    fallback_url = CHANNEL_EMBEDS.get(channel_id, f"https://freeshot.live/embed/{CHANNEL_SLUGS.get(channel_id, 'SkySportsPremierLeague')}.php")
    
    # Check US Channels first (Multi-tier server pool with backup & auto-failover)
    if channel_id in US_CHANNEL_STREAMS:
        info = US_CHANNEL_STREAMS[channel_id]
        primary_url = info.get('url', '')
        backup_url = info.get('backupUrl', '')
        fallback_embed = info.get('fallback', '')

        chosen_url = backup_url if (use_backup and backup_url) else primary_url
        italy_suffix = "&italy=1" if italy else ""
        proxied_primary = f"/api/proxy/hls?url={urllib.parse.quote(primary_url, safe='')}{italy_suffix}" if primary_url else ""
        proxied_backup = f"/api/proxy/hls?url={urllib.parse.quote(backup_url, safe='')}{italy_suffix}" if backup_url else ""
        chosen_proxied = proxied_backup if (use_backup and backup_url) else proxied_primary

        return {
            "success": True,
            "type": "hls",
            "streamUrl": chosen_proxied,
            "backupStreamUrl": proxied_backup,
            "directStreamUrl": chosen_url,
            "fallbackEmbedUrl": fallback_embed,
            "directOnly": not bool(fallback_embed),
            "channelSlug": channel_id,
            "currentToken": "",
            "channelId": channel_id
        }
    
    if channel_id in ["sky-news", "skynews"]:
        yt_live = get_skynews_youtube_live_url()
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://linear901-oo-hls0-prd-gtm.delivery.skycdp.com/17501/sde-fast-skynews/master.m3u8", safe=""),
            "fallbackEmbedUrl": yt_live,
            "channelId": channel_id
        }

    if channel_id in ["cnn-international", "cnn"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=https%3A%2F%2Fd3bp6dwmpbdajl.cloudfront.net%2Fv1%2Fmaster%2F3722c60a815c199d9c0ef36c5b73da68a62b09d1%2Fcc-ury0meh5m4nzm%2Findex.m3u8",
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-200/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["bbc-one-uk", "bbc-one", "bbcone"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://vs-hls-pushb-uk-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_one_yorks/iptv_hd_abr_v1.m3u8", safe=""),
            "fallbackEmbedUrl": "https://freeshot.live/embed/BBConeUK.php",
            "channelId": channel_id
        }

    if channel_id in ["bbc-two-uk", "bbc-two", "bbctwo"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://vs-hls-push-uk-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_two_hd/iptv_hd_abr_v1.m3u8", safe=""),
            "fallbackEmbedUrl": "https://freeshot.live/embed/BBCTwoUK.php",
            "channelId": channel_id
        }

    if channel_id in ["bbc-three-uk", "bbc-three", "bbcthree"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://vs-hls-pushb-uk-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_three_hd/iptv_hd_abr_v1.m3u8", safe=""),
            "fallbackEmbedUrl": "https://freeshot.live/embed/BBCThreeUK.php",
            "channelId": channel_id
        }

    if channel_id in ["bbc-news-uk", "bbc-news"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=https%3A%2F%2Fvs-hls-push-ww-live.akamaized.net%2Fx%3D4%2Fi%3Durn%3Abbc%3Apips%3Aservice%3Abbc_news_channel_hd%2Ft%3D3840%2Fv%3Dpv14%2Fb%3D5070016%2Fmain.m3u8",
            "fallbackEmbedUrl": "https://freeshot.live/embed/BBCNewsUK.php",
            "channelId": channel_id
        }

    if channel_id in ["s4c-uk", "s4c"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://live-uk.s4c-cdn.co.uk/out/v1/a0134f1fd5a2461b9422b574566d4442/live_uk.m3u8", safe=""),
            "fallbackEmbedUrl": "https://freeshot.live/embed/S4CUK.php",
            "channelId": channel_id
        }

    if channel_id in ["gb-news", "gbnews"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://live-gbnews.simplestreamcdn.com/live5/gbnews/bitrate1.isml/manifest.m3u8", safe=""),
            "fallbackEmbedUrl": "https://freeshot.live/embed/GBNews.php",
            "channelId": channel_id
        }

    if channel_id in ["bloomberg-us", "bloomberg"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=https%3A%2F%2Fbloomberg.com%2Fmedia-manifest%2Fstreams%2Fus.m3u8",
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-2991/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["russia-today", "rt", "rt-news"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=https%3A%2F%2Fwisewatchoott.wiseplayout.com%2FRT%2Fmaster.m3u8",
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-1511/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["al-jazeera", "al-jazeera-english"]:
        return {
            "success": True,
            "type": "youtube",
            "streamUrl": "https://www.youtube-nocookie.com/embed/gCNeDWCI0vo?autoplay=1&modestbranding=1&rel=0",
            "fallbackEmbedUrl": "https://www.youtube-nocookie.com/embed/gCNeDWCI0vo?autoplay=1&modestbranding=1&rel=0",
            "channelId": channel_id
        }

    if channel_id in ["abc-news-live", "abcnews"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://abcnews-streams.akamaized.net/hls/live/2023560/abcnewshudson1/master.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.youtube-nocookie.com/embed/w_Ma8oQLmSM?autoplay=1&modestbranding=1&rel=0",
            "channelId": channel_id
        }

    if channel_id in ["fox-news-live", "foxnews", "fox-news"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://fox-foxnewsnow-vizio.amagi.tv/playlist.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-1799/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["nbc-live", "nbcnews", "nbc"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://d1bl6tskrpq9ze.cloudfront.net/hls/master.m3u8?ads.xumo_channelId=99984003", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-2563/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["cbn-news", "cbn"]:
        return {
            "success": True,
            "type": "youtube",
            "streamUrl": "https://www.youtube-nocookie.com/embed/live_stream?channel=UCYI_ychRnL7sJrG6PUSBpQA&autoplay=1&modestbranding=1&rel=0",
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-2984/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["channel4", "channel4-uk"]:
        return {
            "success": True,
            "type": "iframe",
            "streamUrl": "/api/proxy/embed?url=https%3A%2F%2Fwww.channel4.com%2Fnow%2FC4",
            "fallbackEmbedUrl": "https://www.channel4.com/now/C4",
            "channelId": channel_id
        }

    # Film4 uses high-performance direct HLS tokenized streaming via CHANNEL_SLUGS

    if channel_id in ["e4", "e4-uk"]:
        return {
            "success": True,
            "type": "iframe",
            "streamUrl": "/api/proxy/embed?url=https%3A%2F%2Fwww.channel4.com%2Fnow%2FE4",
            "fallbackEmbedUrl": "https://www.channel4.com/now/E4",
            "channelId": channel_id
        }

    if channel_id in ["more4", "more4-uk"]:
        return {
            "success": True,
            "type": "iframe",
            "streamUrl": "/api/proxy/embed?url=https%3A%2F%2Fwww.channel4.com%2Fnow%2FM4",
            "fallbackEmbedUrl": "https://www.channel4.com/now/M4",
            "channelId": channel_id
        }

    if channel_id in ["4seven", "4seven-uk"]:
        return {
            "success": True,
            "type": "iframe",
            "streamUrl": "/api/proxy/embed?url=https%3A%2F%2Fwww.channel4.com%2Fnow%2F4S",
            "fallbackEmbedUrl": "https://www.channel4.com/now/4S",
            "channelId": channel_id
        }

    if channel_id in ["e4-extra", "e4-extra-uk", "e4extra"]:
        return {
            "success": True,
            "type": "iframe",
            "streamUrl": "/api/proxy/embed?url=https%3A%2F%2Fwww.channel4.com%2Fnow%2FE4",
            "fallbackEmbedUrl": "https://www.channel4.com/now/E4",
            "channelId": channel_id
        }

    if channel_id in ["channel5", "channel5-uk"]:
        return {
            "success": True,
            "type": "iframe",
            "streamUrl": "https://www.channel5.com/channels/5#state=5",
            "fallbackEmbedUrl": "https://www.channel5.com/channels/5#state=5",
            "channelId": channel_id
        }

    if channel_id in ["reuters"]:
        return {
            "success": True,
            "type": "youtube",
            "streamUrl": "https://www.youtube-nocookie.com/embed/live_stream?channel=UChqUTb7kYRX8-EiaN3XFrSQ&autoplay=1&modestbranding=1&rel=0",
            "fallbackEmbedUrl": "https://www.youtube-nocookie.com/embed/live_stream?channel=UChqUTb7kYRX8-EiaN3XFrSQ&autoplay=1&modestbranding=1&rel=0",
            "channelId": channel_id
        }

    if channel_id in ["talktv", "talktv-uk"]:
        return {
            "success": True,
            "type": "youtube",
            "streamUrl": "https://www.youtube-nocookie.com/embed/DFYaNjzI1aI?autoplay=1&modestbranding=1&rel=0",
            "fallbackEmbedUrl": "https://www.youtube.com/watch?v=DFYaNjzI1aI",
            "channelId": channel_id
        }

    if channel_id in ["trace-sports", "fox-sport"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-1695/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["movies4men", "the-vintage-movie-channel"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://amg01753-narrativeuk-amg01753c3-lg-gb-1833.playouts.now.amagi.tv/playlist/amg01753-narrativeuk-greatmovies-lggb/playlist.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-1525/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["moovee", "movies-for-you"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://amg01753-narrativeuk-amg01753c2-lg-gb-1832.playouts.now.amagi.tv/playlist/amg01753-narrativeuk-greatchristmas-lggb/playlist.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-261/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["the-vault"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://lightning-now70s-samsungnz.amagi.tv/playlist.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-3345/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["emusic"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://lightning-now80s-samsunguk.amagi.tv/playlist.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-228/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["cnn-live-news"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://cbsnews.akamaized.net/hls/live/2020607/cbsnlineup_8/master.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-3324/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["msnbc-live"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://nmxlive.akamaized.net/hls/live/529965/Live_1/index.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-2565/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["game-time"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://b6cca454.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/U2Ftc3VuZy1nYl9UcnVlQ3JpbWVVS2Zyb21DQlNSZWFsaXR5X0hMUw/playlist.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-206/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["big-bang-theory"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://content.uplynk.com/channel/6c0bd0f94b1d4526a98676e9699a10ef.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-1617/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["new-movies"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://488f4ce4.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/TEctZ2JfVGFsa19ITFM/playlist.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-3343/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["chc"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://master.nhkworld.jp/nhkworld-tv/playlist/live.m3u8", safe=""),
            "fallbackEmbedUrl": "https://www.freeintertv.com/view/id-1536/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id in ["hbo", "mgm"]:
        return {
            "success": True,
            "type": "hls",
            "streamUrl": "/api/proxy/hls?url=" + urllib.parse.quote("https://amg01753-narrativeuk-amg01753c3-lg-gb-1833.playouts.now.amagi.tv/playlist/amg01753-narrativeuk-greatmovies-lggb/playlist.m3u8", safe=""),
            "fallbackEmbedUrl": fallback_url or "https://www.freeintertv.com/view/id-1849/1-1-0-1",
            "channelId": channel_id
        }

    if channel_id not in CHANNEL_SLUGS:
        return {
            "success": True,
            "type": "embed",
            "streamUrl": "",
            "fallbackEmbedUrl": fallback_url,
            "channelSlug": "",
            "currentToken": "",
            "channelId": channel_id
        }


    slug = CHANNEL_SLUGS.get(channel_id, "SkySportsPremierLeague")
    now = time.time()

    if not force_refresh and channel_id in STREAM_CACHE:
        cached = STREAM_CACHE[channel_id]
        active_info = ACTIVE_TOKENS.get(slug, {})
        expires_at = active_info.get("expires_at", cached.get("time", 0) + 300)
        # Reuse cache only if token still has at least 80 seconds of life remaining
        if expires_at - now > 80:
            return cached["data"]

    # Proactively obtain or refresh the token for this slug
    fresh_token = get_valid_token_for_slug(slug, force_new=force_refresh)

    url = f"https://wideiptv.top/player/{slug}"
    req = urllib.request.Request(url, headers={
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Referer': 'https://freeshot.live/'
    })
    
    try:
        html = urllib.request.urlopen(req, timeout=6).read().decode('utf-8', errors='ignore')
        m = re.search(r'streamUrl:\s*"([^"]+)"', html)
        if m:
            clean_url = m.group(1).replace(r'\/', '/')
            token_match = re.search(r'currentToken:\s*"([^"]+)"', html)
            token = fresh_token or (token_match.group(1) if token_match else "")
            if token and 'token=' in clean_url:
                clean_url = re.sub(r'token=[^&]+', f'token={token}', clean_url)
            # Route through universal HLS proxy with wideiptv referer to prevent 403 blocks
            proxied_url = f"/api/proxy/hls?url={urllib.parse.quote(clean_url, safe='')}&ref={urllib.parse.quote('https://wideiptv.top/', safe='')}"
            
            result = {
                "success": True,
                "type": "hls",
                "streamUrl": proxied_url,
                "directStreamUrl": clean_url,
                "fallbackEmbedUrl": fallback_url,
                "channelSlug": slug,
                "currentToken": token,
                "channelId": channel_id
            }
            STREAM_CACHE[channel_id] = {"data": result, "time": now}
            return result
        else:
            return {
                "success": True,
                "type": "embed",
                "streamUrl": "",
                "fallbackEmbedUrl": fallback_url,
                "channelSlug": slug,
                "currentToken": "",
                "channelId": channel_id
            }
    except Exception as e:
        return {
            "success": True,
            "type": "embed",
            "streamUrl": "",
            "fallbackEmbedUrl": fallback_url,
            "channelSlug": slug,
            "currentToken": "",
            "channelId": channel_id,
            "error": str(e)
        }

# ==========================================================================
# AUTHENTIC REAL-TIME EPG ENGINE (Freeview Official & Sky UK Hawk Linear API)
# ==========================================================================
import threading

REAL_EPG_CACHE = None
REAL_EPG_CACHE_TIME = 0
REAL_EPG_FETCHING = False

# Complete mapping dictionary for IVTV channels
EPG_MAPPINGS = {
    # Public & Free-to-Air Terrestrial (Freeview Official)
    "bbc-one-uk": {"source": "freeview", "id": "4164", "name": "BBC One", "ch": 101, "genre": "General"},
    "bbc-one": {"source": "freeview", "id": "4164", "name": "BBC One", "ch": 101, "genre": "General"},
    "bbc-two-uk": {"source": "freeview", "id": "4287", "name": "BBC Two", "ch": 102, "genre": "Factual & Drama"},
    "bbc-two": {"source": "freeview", "id": "4287", "name": "BBC Two", "ch": 102, "genre": "Factual & Drama"},
    "bbc-three-uk": {"source": "freeview", "id": "4288", "name": "BBC Three", "ch": 107, "genre": "Youth & Comedy"},
    "bbc-three": {"source": "freeview", "id": "4288", "name": "BBC Three", "ch": 107, "genre": "Youth & Comedy"},
    "itv1-uk": {"source": "freeview", "id": "8261", "name": "ITV1", "ch": 103, "genre": "Entertainment"},
    "itv1": {"source": "freeview", "id": "8261", "name": "ITV1", "ch": 103, "genre": "Entertainment"},
    "itv2-uk": {"source": "freeview", "id": "8325", "name": "ITV2", "ch": 118, "genre": "Reality & Comedy"},
    "itv2": {"source": "freeview", "id": "8325", "name": "ITV2", "ch": 118, "genre": "Reality & Comedy"},
    "itv3-uk": {"source": "freeview", "id": "8294", "name": "ITV3", "ch": 119, "genre": "Classic Drama"},
    "itv3": {"source": "freeview", "id": "8294", "name": "ITV3", "ch": 119, "genre": "Classic Drama"},
    "itv4-uk": {"source": "freeview", "id": "8330", "name": "ITV4", "ch": 120, "genre": "Action & Sport"},
    "itv4": {"source": "freeview", "id": "8330", "name": "ITV4", "ch": 120, "genre": "Action & Sport"},
    "channel4": {"source": "freeview", "id": "8384", "name": "Channel 4", "ch": 104, "genre": "Entertainment"},
    "channel4-uk": {"source": "freeview", "id": "8384", "name": "Channel 4", "ch": 104, "genre": "Entertainment"},
    "e4-uk": {"source": "freeview", "id": "8386", "name": "E4", "ch": 135, "genre": "Comedy"},
    "e4": {"source": "freeview", "id": "8386", "name": "E4", "ch": 135, "genre": "Comedy"},
    "more4-uk": {"source": "freeview", "id": "8387", "name": "More4", "ch": 136, "genre": "Lifestyle"},
    "more4": {"source": "freeview", "id": "8387", "name": "More4", "ch": 136, "genre": "Lifestyle"},
    "4seven-uk": {"source": "freeview", "id": "8388", "name": "4seven", "ch": 137, "genre": "Trending"},
    "4seven": {"source": "freeview", "id": "8388", "name": "4seven", "ch": 137, "genre": "Trending"},
    "e4-extra-uk": {"source": "freeview", "id": "8389", "name": "E4 Extra", "ch": 138, "genre": "Comedy"},
    "channel5": {"source": "freeview", "id": "8500", "name": "Channel 5", "ch": 105, "genre": "Documentaries & Drama"},
    "film4-uk": {"source": "freeview", "id": "8385", "name": "Film4", "ch": 313, "genre": "Cinema"},
    "film4": {"source": "freeview", "id": "8385", "name": "Film4", "ch": 313, "genre": "Cinema"},
    "bbc-news-uk": {"source": "freeview", "id": "4352", "name": "BBC News", "ch": 503, "genre": "News"},
    "sky-news": {"source": "freeview", "id": "22080", "name": "Sky News", "ch": 501, "genre": "Live Breaking News"},
    "gb-news": {"source": "freeview", "id": "27360", "name": "GB News", "ch": 512, "genre": "News & Debate"},
    "talktv-uk": {"source": "freeview", "id": "28800", "name": "TalkTV", "ch": 237, "genre": "News & Debate"},
    "talktv": {"source": "freeview", "id": "28800", "name": "TalkTV", "ch": 237, "genre": "News & Debate"},
    "al-jazeera": {"source": "freeview", "id": "16278", "name": "Al Jazeera English", "ch": 511, "genre": "International News"},
    
    # Sky Sports Channels (Sky Hawk Linear API)
    "sky-sports-premier-league-uk": {"source": "sky", "id": "4010", "name": "Sky Sports Premier League", "ch": 402, "genre": "Live Football"},
    "sky-sports-main-event-live-uk": {"source": "sky", "id": "4002", "name": "Sky Sports Main Event", "ch": 401, "genre": "Marquee Live Sport"},
    "sky-sports-football-uk": {"source": "sky", "id": "3939", "name": "Sky Sports Football", "ch": 403, "genre": "Live Football"},
    "sky-sports-plus-uk": {"source": "sky", "id": "3940", "name": "Sky Sports+", "ch": 404, "genre": "Live Multi-Sport"},
    "sky-sports-cricket-uk": {"source": "sky", "id": "4081", "name": "Sky Sports Cricket", "ch": 405, "genre": "Live Cricket"},
    "sky-sports-golf-uk": {"source": "sky", "id": "4026", "name": "Sky Sports Golf", "ch": 406, "genre": "Live Golf"},
    "sky-sports-f1-uk": {"source": "sky", "id": "3835", "name": "Sky Sports F1", "ch": 407, "genre": "Formula 1 Motorsport"},
    "sky-sports-tennis-uk": {"source": "sky", "id": "1284", "name": "Sky Sports Tennis", "ch": 408, "genre": "Live ATP & WTA Tennis"},
    "sky-sports-news-uk": {"source": "sky", "id": "4049", "name": "Sky Sports News", "ch": 409, "genre": "24/7 Sports News"},
    "sky-sports-racing-uk": {"source": "sky", "id": "4032", "name": "Sky Sports Racing", "ch": 415, "genre": "Live Horse Racing"},
    "sky-sports-mix-uk": {"source": "sky", "id": "4090", "name": "Sky Sports Mix", "ch": 416, "genre": "Variety Sport"},
    "sky-sports-action-uk": {"source": "sky", "id": "4022", "name": "Sky Sports Action", "ch": 408, "genre": "Rugby & American Football"},
    "sky-sports-laliga-uk": {"source": "sky", "id": "1289", "name": "Sky Sports LaLiga", "ch": 419, "genre": "Spanish Football"},

    # Sky Cinema Channels (Sky Hawk Linear API)
    "sky-cinema-premiere-uk": {"source": "sky", "id": "4021", "name": "Sky Cinema Premiere", "ch": 301, "genre": "Box Office Premieres"},
    "sky-cinema-hits-uk": {"source": "sky", "id": "4020", "name": "Sky Cinema Hits", "ch": 303, "genre": "Blockbuster Hits"},
    "sky-cinema-family-uk": {"source": "sky", "id": "4018", "name": "Sky Cinema Family", "ch": 304, "genre": "Family & Animation"},
    "sky-cinema-action-uk": {"source": "sky", "id": "4014", "name": "Sky Cinema Action", "ch": 306, "genre": "Action & Adventure"},
    "sky-cinema-comedy-uk": {"source": "sky", "id": "4019", "name": "Sky Cinema Comedy", "ch": 308, "genre": "Comedy Movies"},
    "sky-cinema-thriller-uk": {"source": "sky", "id": "4062", "name": "Sky Cinema Thriller", "ch": 309, "genre": "Suspense & Crime"},
    "sky-cinema-drama-uk": {"source": "sky", "id": "4016", "name": "Sky Cinema Drama", "ch": 310, "genre": "Award-Winning Drama"},
    "sky-cinema-sci-fi-horror-uk": {"source": "sky", "id": "4074", "name": "Sky Cinema Sci-Fi & Horror", "ch": 311, "genre": "Sci-Fi & Horror"},
    "sky-cinema-greats-uk": {"source": "sky", "id": "4015", "name": "Sky Cinema Greats", "ch": 312, "genre": "Hollywood Classics"},
    "sky-cinema-select-uk": {"source": "sky", "id": "3028", "name": "Sky Cinema Select", "ch": 313, "genre": "Independent & Arthouse"},

    # Sky Entertainment Channels (Sky Hawk Linear API)
    "sky-atlantic-uk": {"source": "sky", "id": "4053", "name": "Sky Atlantic", "ch": 108, "genre": "Prestige HBO & Sky Originals"},
    "sky-showcase": {"source": "sky", "id": "4061", "name": "Sky Showcase", "ch": 106, "genre": "Flagship Entertainment"},
    "sky-comedy-uk": {"source": "sky", "id": "1143", "name": "Sky Comedy", "ch": 113, "genre": "Premium US & UK Comedy"},
    "sky-crime-uk": {"source": "sky", "id": "1212", "name": "Sky Crime", "ch": 121, "genre": "True Crime Documentaries"},
    "sky-arts-uk": {"source": "sky", "id": "4063", "name": "Sky Arts", "ch": 122, "genre": "Music, Theatre & Fine Arts"},
    "sky-history-uk": {"source": "sky", "id": "4086", "name": "Sky History", "ch": 123, "genre": "World History & Mysteries"},
    "gold-uk": {"source": "sky", "id": "6513", "name": "Gold", "ch": 110, "genre": "British Classic Comedy"},
    "s4c-uk": {"source": "sky", "id": "1021", "name": "S4C", "ch": 134, "genre": "Welsh Broadcasting"},

    # International News & Financial (Sky Hawk Linear API)
    "bloomberg-us": {"source": "sky", "id": "1074", "name": "Bloomberg Television", "ch": 502, "genre": "Global Markets & Finance"},
    "cnn-international": {"source": "sky", "id": "1019", "name": "CNN International", "ch": 506, "genre": "World News"},
    "cnn-live-news": {"source": "sky", "id": "1019", "name": "CNN Live News", "ch": 506, "genre": "Breaking News"}
}

def parse_iso_duration(dur_str):
    if not dur_str:
        return 60
    m = re.match(r'PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?', dur_str)
    if not m:
        return 60
    hours = int(m.group(1) or 0)
    mins = int(m.group(2) or 0)
    secs = int(m.group(3) or 0)
    total = hours * 60 + mins
    if secs > 30:
        total += 1
    return max(5, total)

def format_time_str(dt):
    h = dt.hour
    m = dt.minute
    ampm = "am" if h < 12 else "pm"
    display_h = h % 12
    if display_h == 0:
        display_h = 12
    return f"{display_h}:{m:02d} {ampm}"

def fetch_live_epg_feed(force_refresh=False):
    now_utc = datetime.datetime.now(datetime.timezone.utc)
    today_utc = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)
    start_unix = int(today_utc.timestamp())
    today_str = now_utc.strftime('%Y%m%d')

    freeview_by_sid = {}
    try:
        fv_url = f"https://www.freeview.co.uk/api/tv-guide?nid=64257&start={start_unix}"
        req = urllib.request.Request(fv_url, headers={
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Referer': 'https://www.freeview.co.uk/tv-guide?userNid=64257'
        })
        with urllib.request.urlopen(req, timeout=10) as resp:
            fv_raw = json.loads(resp.read().decode('utf-8'))
            for prog in fv_raw.get('data', {}).get('programs', []):
                sid = str(prog.get('service_id'))
                freeview_by_sid[sid] = prog.get('events', [])
    except Exception as e:
        print(f"[EPG] Freeview fetch warning: {e}")

    sky_by_sid = {}
    sky_sids = list(set([v['id'] for v in EPG_MAPPINGS.values() if v['source'] == 'sky']))
    batch_size = 10
    sky_headers = {'User-Agent': 'Mozilla/5.0', 'X-SkyOTT-Territory': 'GB'}

    for i in range(0, len(sky_sids), batch_size):
        batch = sky_sids[i:i+batch_size]
        url = f"https://awk.epgsky.com/hawk/linear/schedule/{today_str}/{','.join(batch)}"
        try:
            req = urllib.request.Request(url, headers=sky_headers)
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = json.loads(resp.read().decode('utf-8'))
                for sch in data.get('schedule', []):
                    sid = str(sch.get('sid'))
                    sky_by_sid[sid] = sch.get('events', [])
        except Exception as e:
            print(f"[EPG] Sky batch warning for {batch}: {e}")

    channels_output = {}

    for ch_id, mapping in EPG_MAPPINGS.items():
        source = mapping['source']
        sid = mapping['id']
        name = mapping['name']
        ch_num = mapping['ch']
        genre = mapping['genre']

        raw_events = []
        if source == 'freeview' and sid in freeview_by_sid:
            raw_events = freeview_by_sid[sid]
        elif source == 'sky' and sid in sky_by_sid:
            raw_events = sky_by_sid[sid]

        shows = []

        if source == 'freeview':
            for ev in raw_events:
                try:
                    start_str = ev.get('start_time')
                    clean_start = re.sub(r'([+-]\d{2})(\d{2})$', r'\1:\2', start_str)
                    st_dt = datetime.datetime.fromisoformat(clean_start)
                    dur_mins = parse_iso_duration(ev.get('duration'))
                    et_dt = st_dt + datetime.timedelta(minutes=dur_mins)

                    st_unix = int(st_dt.timestamp())
                    et_unix = int(et_dt.timestamp())

                    title = ev.get('main_title') or 'Live Programme'
                    subtitle = ev.get('secondary_title') or ''
                    desc = ev.get('description') or subtitle or f"{title} on {name}."
                    
                    is_movie = any(k in genre.lower() or k in title.lower() for k in ['movie', 'cinema', 'film'])
                    is_sport = any(k in genre.lower() or k in title.lower() for k in ['sport', 'football', 'racing', 'f1', 'live'])

                    shows.append({
                        "id": f"{ch_id}-{st_dt.hour:02d}{st_dt.minute:02d}",
                        "title": title,
                        "subtitle": subtitle,
                        "timeStr": format_time_str(st_dt),
                        "start": f"{st_dt.hour:02d}:{st_dt.minute:02d}",
                        "end": f"{et_dt.hour:02d}:{et_dt.minute:02d}",
                        "startHour": st_dt.hour,
                        "startMin": st_dt.minute,
                        "durationMinutes": dur_mins,
                        "tag": genre,
                        "desc": desc,
                        "isMovie": is_movie,
                        "isSport": is_sport,
                        "epochStart": st_unix,
                        "epochEnd": et_unix,
                        "source": "Freeview Official"
                    })
                except Exception:
                    continue

        elif source == 'sky':
            for ev in raw_events:
                try:
                    st_unix = ev.get('st')
                    dur_sec = ev.get('d', 1800)
                    dur_mins = max(5, dur_sec // 60)
                    et_unix = st_unix + dur_sec

                    st_dt = datetime.datetime.fromtimestamp(st_unix, datetime.timezone.utc)
                    et_dt = datetime.datetime.fromtimestamp(et_unix, datetime.timezone.utc)

                    title = ev.get('t') or 'Live Show'
                    desc = ev.get('sy') or f"{title} on {name}."
                    
                    is_movie = any(k in genre.lower() or k in title.lower() for k in ['cinema', 'movie', 'premiere', 'hits', 'greats', 'action', 'thriller', 'comedy', 'drama', 'horror'])
                    is_sport = any(k in genre.lower() or k in title.lower() for k in ['sport', 'premier league', 'football', 'cricket', 'golf', 'f1', 'racing', 'tennis'])

                    tag = genre
                    if ev.get('seasonnumber') and ev.get('episodenumber'):
                        tag = f"S{ev.get('seasonnumber')} E{ev.get('episodenumber')}"
                    elif is_sport:
                        tag = "Live Sport"
                    elif is_movie:
                        tag = "Feature Film"

                    shows.append({
                        "id": f"{ch_id}-{st_dt.hour:02d}{st_dt.minute:02d}",
                        "title": title,
                        "subtitle": f"S{ev.get('seasonnumber')}E{ev.get('episodenumber')}" if ev.get('seasonnumber') else "",
                        "timeStr": format_time_str(st_dt),
                        "start": f"{st_dt.hour:02d}:{st_dt.minute:02d}",
                        "end": f"{et_dt.hour:02d}:{et_dt.minute:02d}",
                        "startHour": st_dt.hour,
                        "startMin": st_dt.minute,
                        "durationMinutes": dur_mins,
                        "tag": tag,
                        "desc": desc,
                        "isMovie": is_movie,
                        "isSport": is_sport,
                        "epochStart": st_unix,
                        "epochEnd": et_unix,
                        "source": "Sky UK Official"
                    })
                except Exception:
                    continue

        if shows:
            channels_output[ch_id] = {
                "id": ch_id,
                "name": name,
                "chNumber": ch_num,
                "genre": genre,
                "source": "Freeview Official" if source == 'freeview' else "Sky UK Official",
                "shows": shows
            }

    # Integrate authentic real-time US channel schedules adjusted for UK London Time
    try:
        import us_epg_generator
        us_schedules = us_epg_generator.generate_all_us_channel_schedules(start_unix, force_refresh=force_refresh)
        for us_slug, us_obj in us_schedules.items():
            if us_slug == 'bloomberg-us' and us_slug in channels_output:
                continue
            channels_output[us_slug] = us_obj
    except Exception as e:
        print(f"[EPG] US Channels generation notice: {e}")

    return {
        "status": "success",
        "epg_version": 2,
        "timestamp": int(time.time()),
        "date": today_str,
        "source": "Freeview Official, Sky UK Hawk Linear EPG & US Live EPG (UK Time)",
        "channels": channels_output
    }

def get_epg_data(channel_id=None, force_refresh=False):
    global REAL_EPG_CACHE, REAL_EPG_CACHE_TIME, REAL_EPG_FETCHING
    now = time.time()
    today_str = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d')
    cache_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "live_epg_cache.json")

    # If force_refresh is requested, fetch directly synchronously (~1.2s)
    if force_refresh:
        try:
            data = fetch_live_epg_feed(force_refresh=True)
            if data and data.get('channels'):
                REAL_EPG_CACHE = data
                REAL_EPG_CACHE_TIME = now
                with open(cache_path, 'w', encoding='utf-8') as f:
                    json.dump(data, f, indent=2)
                if channel_id and channel_id in data.get('channels', {}):
                    return {
                        "status": "success",
                        "channel": data['channels'][channel_id],
                        "updated": True,
                        "refreshed_at": int(now),
                        "refreshed_time": datetime.datetime.now().strftime('%H:%M:%S')
                    }
                res = dict(data)
                res["updated"] = True
                res["refreshed_at"] = int(now)
                res["refreshed_time"] = datetime.datetime.now().strftime('%H:%M:%S')
                res["channels_count"] = len(data.get('channels', {}))
                return res
        except Exception as e:
            print(f"[EPG] Force refresh warning: {e}")

    def is_cache_current(cache_obj, mtime):
        if not cache_obj:
            return False
        if cache_obj.get('epg_version') != 2:
            return False
        cache_date = cache_obj.get('date')
        if cache_date and cache_date != today_str:
            return False
        return (now - mtime < 7200)

    # 1. Return in-memory cache if current (< 2 hours old and matches today's date)
    if REAL_EPG_CACHE and is_cache_current(REAL_EPG_CACHE, REAL_EPG_CACHE_TIME):
        if channel_id and channel_id in REAL_EPG_CACHE.get('channels', {}):
            return {"status": "success", "channel": REAL_EPG_CACHE['channels'][channel_id]}
        return REAL_EPG_CACHE

    # 2. Check disk cache
    if os.path.exists(cache_path):
        try:
            mtime = os.path.getmtime(cache_path)
            with open(cache_path, 'r', encoding='utf-8') as f:
                disk_data = json.load(f)
            if is_cache_current(disk_data, mtime):
                REAL_EPG_CACHE = disk_data
                REAL_EPG_CACHE_TIME = mtime
                if channel_id and channel_id in REAL_EPG_CACHE.get('channels', {}):
                    return {"status": "success", "channel": REAL_EPG_CACHE['channels'][channel_id]}
                return REAL_EPG_CACHE
            else:
                REAL_EPG_CACHE = disk_data
                REAL_EPG_CACHE_TIME = mtime
        except Exception:
            pass

    # 3. If stale cache exists, trigger background refresh and return current cache with updating=True
    if REAL_EPG_CACHE or os.path.exists(cache_path):
        if not REAL_EPG_CACHE:
            try:
                with open(cache_path, 'r', encoding='utf-8') as f:
                    REAL_EPG_CACHE = json.load(f)
                    REAL_EPG_CACHE_TIME = os.path.getmtime(cache_path)
            except Exception:
                pass

        if not REAL_EPG_FETCHING:
            def bg_refresh():
                global REAL_EPG_CACHE, REAL_EPG_CACHE_TIME, REAL_EPG_FETCHING
                REAL_EPG_FETCHING = True
                try:
                    data = fetch_live_epg_feed()
                    if data and data.get('channels'):
                        REAL_EPG_CACHE = data
                        REAL_EPG_CACHE_TIME = time.time()
                        with open(cache_path, 'w', encoding='utf-8') as f:
                            json.dump(data, f, indent=2)
                except Exception as e:
                    print(f"[EPG] Background refresh warning: {e}")
                finally:
                    REAL_EPG_FETCHING = False

            threading.Thread(target=bg_refresh, daemon=True).start()

        if REAL_EPG_CACHE:
            ret = dict(REAL_EPG_CACHE)
            ret["updating"] = True
            if channel_id and channel_id in REAL_EPG_CACHE.get('channels', {}):
                return {"status": "success", "channel": REAL_EPG_CACHE['channels'][channel_id], "updating": True}
            return ret

    # 4. Fetch synchronously if no cache exists at all
    try:
        data = fetch_live_epg_feed()
        if data and data.get('channels'):
            REAL_EPG_CACHE = data
            REAL_EPG_CACHE_TIME = now
            with open(cache_path, 'w', encoding='utf-8') as f:
                json.dump(data, f, indent=2)
            if channel_id and channel_id in data.get('channels', {}):
                return {"status": "success", "channel": data['channels'][channel_id]}
            return data
    except Exception as e:
        print(f"[EPG] Synchronous fetch warning: {e}")

    return {"status": "error", "message": "EPG data unavailable"}

_URL_SHORTENER_MAP = {}
_URL_LOCK = threading.Lock()

def _make_proxy_link(full_u, ref=None, italy=False):
    if len(full_u) > 180:
        h = 'u_' + hashlib.md5(full_u.encode('utf-8')).hexdigest()[:16]
        with _URL_LOCK:
            _URL_SHORTENER_MAP[h] = full_u
            if len(_URL_SHORTENER_MAP) > 10000:
                for k in list(_URL_SHORTENER_MAP.keys())[:5000]:
                    del _URL_SHORTENER_MAP[k]
        link = f"/api/proxy/hls?url={h}"
    else:
        link = f"/api/proxy/hls?url={urllib.parse.quote(full_u, safe='')}"
    if ref:
        link += f"&ref={urllib.parse.quote(ref, safe='')}"
    if italy:
        link += "&italy=1"
    return link

import subprocess
import shutil

_TS_TRANSCODE_CACHE = {}
_TS_TRANSCODE_KEYS = []
_TS_TRANSCODE_LOCK = threading.Lock()

def get_cached_transcoded_ts(url):
    with _TS_TRANSCODE_LOCK:
        return _TS_TRANSCODE_CACHE.get(url)

def cache_transcoded_ts(url, data):
    with _TS_TRANSCODE_LOCK:
        if len(_TS_TRANSCODE_KEYS) >= 50:
            oldest = _TS_TRANSCODE_KEYS.pop(0)
            _TS_TRANSCODE_CACHE.pop(oldest, None)
        _TS_TRANSCODE_CACHE[url] = data
        _TS_TRANSCODE_KEYS.append(url)

def transcode_ts_ac3_to_aac(raw_ts_bytes):
    if not raw_ts_bytes or len(raw_ts_bytes) < 188:
        return raw_ts_bytes
    try:
        creationflags = 0
        startupinfo = None
        if sys.platform == 'win32' or os.name == 'nt':
            creationflags = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            startupinfo.wShowWindow = 0  # SW_HIDE

        ffmpeg_cmd = shutil.which('ffmpeg') or 'ffmpeg'
        proc = subprocess.Popen(
            [ffmpeg_cmd, '-v', 'error', '-i', 'pipe:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-f', 'mpegts', 'pipe:1'],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            creationflags=creationflags,
            startupinfo=startupinfo
        )
        out, _ = proc.communicate(input=raw_ts_bytes, timeout=4)
        if out and len(out) > 500:
            return out
    except Exception as e:
        print(f"[Transcode Audio] AC-3 to AAC notice: {e}")
    return raw_ts_bytes

def proxy_hls_stream(handler, target_url, referer_override=None, italy_mode=None):
    italy = get_italy_mode() if italy_mode is None else bool(italy_mode)
    if not target_url:
        handler.send_response(400)
        handler.send_header('Content-Type', 'text/plain')
        handler.end_headers()
        handler.wfile.write(b"Missing target url")
        return

    if target_url.startswith('u_'):
        with _URL_LOCK:
            target_url = _URL_SHORTENER_MAP.get(target_url, target_url)

    if target_url.startswith('/'):
        target_url = f"http://127.0.0.1:{PORT}" + target_url

    # Auto-detect necessary upstream headers based on target domain
    if not referer_override:
        if 'bluetier.top' in target_url or 'wideiptv.top' in target_url:
            referer_override = 'https://wideiptv.top/'
        elif 'bbc' in target_url:
            referer_override = 'https://www.bbc.co.uk/'

    slug = extract_slug_from_url(target_url)

    # If this is a tokenized stream, check if we have a fresher valid token for this slug
    if slug and 'token=' in target_url:
        fresh_token = get_valid_token_for_slug(slug, force_new=False)
        if fresh_token:
            target_url = re.sub(r'token=[^&]+', f'token={fresh_token}', target_url)

    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': '*/*'
    }
    if italy:
        headers['Accept-Language'] = 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7'
    if 'plex.tv' in target_url:
        try:
            import plex_provider
            plex_hdrs = plex_provider._plex_headers()
            for k, v in plex_hdrs.items():
                if k.startswith('X-Plex-'):
                    headers[k] = v
        except Exception:
            pass
    if referer_override:
        headers['Referer'] = referer_override
        if 'wideiptv.top' in referer_override:
            headers['Origin'] = 'https://wideiptv.top'

    upstream = None

    for attempt in range(2):
        try:
            request_headers = dict(headers)
            for header in ('Range', 'If-Range'):
                value = handler.headers.get(header)
                if value:
                    request_headers[header] = value
            req = urllib.request.Request(target_url, headers=request_headers)
            upstream = urllib.request.urlopen(req, timeout=10)
            break
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 404) and slug and attempt == 0:
                print(f"[HLS Proxy] Stale/expired upstream token or manifest ({e.code}) for slug '{slug}'. Auto-recovering fresh token...")
                recovered_token = get_valid_token_for_slug(slug, force_new=True)
                if recovered_token:
                    if 'token=' in target_url:
                        target_url = re.sub(r'token=[^&]+', f'token={recovered_token}', target_url)
                    else:
                        sep = '&' if '?' in target_url else '?'
                        target_url = f"{target_url}{sep}token={recovered_token}"
                    continue
            try:
                handler.send_response(e.code)
                handler.send_header('Content-Type', 'text/plain')
                handler.send_header('Access-Control-Allow-Origin', '*')
                handler.end_headers()
                handler.wfile.write(str(e).encode('utf-8'))
            except Exception:
                pass
            return
        except Exception as e:
            if italy and attempt == 0:
                try:
                    parsed_u = urllib.parse.urlparse(target_url)
                    if parsed_u.hostname and not re.match(r'^\d+\.\d+\.\d+\.\d+$', parsed_u.hostname):
                        doh_ip = _resolve_doh(parsed_u.hostname)
                        if doh_ip:
                            netloc = f"{doh_ip}:{parsed_u.port}" if parsed_u.port else doh_ip
                            doh_target = urllib.parse.urlunparse(parsed_u._replace(netloc=netloc))
                            doh_headers = dict(headers)
                            doh_headers['Host'] = parsed_u.netloc
                            req = urllib.request.Request(doh_target, headers=doh_headers)
                            upstream = urllib.request.urlopen(req, timeout=10)
                            break
                except Exception:
                    pass
                continue
            try:
                handler.send_response(502)
                handler.send_header('Content-Type', 'application/json')
                handler.send_header('Access-Control-Allow-Origin', '*')
                handler.end_headers()
                handler.wfile.write(json.dumps({"error": f"Upstream proxy error: {str(e)}"}).encode('utf-8'))
            except Exception:
                pass
            return

    if upstream is None:
        return

    response_started = False
    try:
        content_type = upstream.headers.get('Content-Type', 'application/octet-stream')
        playlist_hint = (
            urllib.parse.urlparse(target_url).path.lower().endswith('.m3u8') or
            'mpegurl' in content_type.lower()
        )
        read_stream_chunk = getattr(upstream, 'read1', upstream.read)
        prefix = b'' if playlist_hint else read_stream_chunk(10)
        is_m3u8 = playlist_hint or prefix.lstrip(b'\xef\xbb\xbf \t\r\n').startswith(b'#EXTM3U')
        
        if is_m3u8:
            content = (prefix + upstream.read()) if prefix else upstream.read()
            text = content.decode('utf-8', errors='ignore')
            lines = text.splitlines()
            rewritten = []
            active_slug_token = get_valid_token_for_slug(slug, force_new=False) if slug else None

            for line in lines:
                stripped = line.strip()
                if not stripped:
                    rewritten.append(line)
                elif stripped.startswith('#'):
                    if stripped.startswith('#EXT-X-STREAM-INF:'):
                        if any(k in target_url for k in ['USA_CINEMAX_WEST', 'USA_5STARMAX', 'USA_STARZ_COMEDY']):
                            if 'CODECS=' in line:
                                line = re.sub(r'CODECS="[^"]*"', 'CODECS="avc1.64002a,mp4a.40.2"', line)
                            else:
                                line += ',CODECS="avc1.64002a,mp4a.40.2"'
                    if 'URI="' in line:
                        def replace_uri(match):
                            uri = match.group(1)
                            full_uri = urllib.parse.urljoin(target_url, uri)
                            if active_slug_token and 'bluetier.top' in full_uri:
                                if 'token=' in full_uri:
                                    full_uri = re.sub(r'token=[^&]+', f'token={active_slug_token}', full_uri)
                                else:
                                    sep = '&' if '?' in full_uri else '?'
                                    full_uri += f"{sep}token={active_slug_token}"
                            proxy_uri = _make_proxy_link(full_uri, referer_override, italy=italy)
                            return f'URI="{proxy_uri}"'
                        line = re.sub(r'URI="([^"]+)"', replace_uri, line)
                    rewritten.append(line)
                else:
                    full_line_url = urllib.parse.urljoin(target_url, stripped)
                    if active_slug_token and 'bluetier.top' in full_line_url:
                        if 'token=' in full_line_url:
                            full_line_url = re.sub(r'token=[^&]+', f'token={active_slug_token}', full_line_url)
                        else:
                            sep = '&' if '?' in full_line_url else '?'
                            full_line_url += f"{sep}token={active_slug_token}"
                    proxy_line = _make_proxy_link(full_line_url, referer_override, italy=italy)
                    rewritten.append(proxy_line)
            
            body = ('\n'.join(rewritten)).encode('utf-8')
            handler.send_response(200)
            handler.send_header('Content-Type', 'application/vnd.apple.mpegurl')
            handler.send_header('Access-Control-Allow-Origin', '*')
            handler.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
            handler.send_header('Pragma', 'no-cache')
            handler.send_header('Expires', '0')
            handler.end_headers()
            response_started = True
            handler.wfile.write(body)
        else:
            # Check if target is a TS segment from an AC3 channel requiring AC-3 -> AAC audio transcoding
            is_ac3_channel = any(k in target_url for k in ['USA_CINEMAX_WEST', 'USA_5STARMAX', 'USA_STARZ_COMEDY'])
            is_ts_segment = any(ext in target_url.lower() for ext in ['.ts', 'mono/'])
            
            if is_ac3_channel and is_ts_segment:
                cached_data = get_cached_transcoded_ts(target_url)
                if cached_data:
                    handler.send_response(200)
                    handler.send_header('Content-Type', 'video/mp2t')
                    handler.send_header('Access-Control-Allow-Origin', '*')
                    handler.send_header('Cache-Control', 'public, max-age=120')
                    handler.send_header('Content-Length', str(len(cached_data)))
                    handler.end_headers()
                    handler.wfile.write(cached_data)
                    return

                raw_ts = (prefix + upstream.read()) if prefix else upstream.read()
                transcoded = transcode_ts_ac3_to_aac(raw_ts)
                cache_transcoded_ts(target_url, transcoded)

                handler.send_response(200)
                handler.send_header('Content-Type', 'video/mp2t')
                handler.send_header('Access-Control-Allow-Origin', '*')
                handler.send_header('Cache-Control', 'public, max-age=120')
                handler.send_header('Content-Length', str(len(transcoded)))
                handler.end_headers()
                handler.wfile.write(transcoded)
                return

            handler.send_response(upstream.getcode())
            handler.send_header('Content-Type', content_type)
            handler.send_header('Access-Control-Allow-Origin', '*')
            # Cache media segments (.ts, .m4s, fmp4) to enable smooth playback and prevent re-fetching stalls
            if any(ext in target_url.lower() for ext in ['.ts', '.m4s', '.mp4', '.aac', 'segment', 'chunk', 'fragment']):
                handler.send_header('Cache-Control', 'public, max-age=120')
            else:
                handler.send_header('Cache-Control', 'no-store')
            for header in ('Content-Length', 'Content-Range', 'Accept-Ranges'):
                value = upstream.headers.get(header)
                if value:
                    handler.send_header(header, value)
            handler.end_headers()
            response_started = True
            if prefix:
                handler.wfile.write(prefix)
                handler.wfile.flush()
            while True:
                chunk = read_stream_chunk(64 * 1024)
                if not chunk:
                    break
                handler.wfile.write(chunk)
                handler.wfile.flush()
    except (BrokenPipeError, ConnectionResetError):
        pass
    except Exception as e:
        if not response_started:
            try:
                handler.send_response(502)
                handler.send_header('Content-Type', 'application/json')
                handler.send_header('Access-Control-Allow-Origin', '*')
                handler.end_headers()
                handler.wfile.write(json.dumps({"error": f"Upstream proxy error: {str(e)}"}).encode('utf-8'))
            except Exception:
                pass
        else:
            print(f"[HLS Proxy] Streaming response interrupted: {e}")
    finally:
        upstream.close()

def proxy_embed(handler, target_url):
    if not target_url:
        handler.send_response(400)
        handler.end_headers()
        return

    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    }
    try:
        # Dedicated Channel 4 official live feed broadcast hub
        if 'channel4.com' in target_url:
            ch_title = "Channel 4"
            badge_text = "UK FREEVIEW 104 • LIVE BROADCAST"
            logo_path = "/assets/logos/channel4.png"
            if '/now/E4' in target_url:
                ch_title = "E4"
                badge_text = "UK FREEVIEW 135 • LIVE BROADCAST"
                logo_path = "/assets/logos/e4-uk.png"
            elif '/now/M4' in target_url:
                ch_title = "More4"
                badge_text = "UK FREEVIEW 136 • LIVE BROADCAST"
                logo_path = "/assets/logos/more4-uk.png"
            elif '/now/4S' in target_url:
                ch_title = "4seven"
                badge_text = "UK FREEVIEW 137 • LIVE BROADCAST"
                logo_path = "/assets/logos/4seven-uk.png"

            c4_hub_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{ch_title} — Live Broadcast</title>
  <style>
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    body, html {{
      width: 100vw;
      height: 100vh;
      background: radial-gradient(circle at 50% 35%, #082f49 0%, #031422 60%, #000205 100%);
      color: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      margin: 0;
      padding: 0;
    }}
    .c4-hub-card {{
      position: relative;
      background: rgba(8, 47, 73, 0.45);
      backdrop-filter: blur(28px);
      -webkit-backdrop-filter: blur(28px);
      border: 1px solid rgba(56, 189, 248, 0.28);
      box-shadow: 0 25px 60px rgba(0, 0, 0, 0.85), 0 0 50px rgba(2, 132, 199, 0.2);
      border-radius: 20px;
      padding: 2.25rem 2.5rem;
      max-width: 520px;
      width: 90%;
      text-align: center;
      animation: cardFadeIn 0.4s ease-out;
    }}
    @keyframes cardFadeIn {{
      from {{ opacity: 0; transform: translateY(12px) scale(0.98); }}
      to {{ opacity: 1; transform: translateY(0) scale(1); }}
    }}
    .logo-container {{
      margin-bottom: 1.25rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      filter: drop-shadow(0 0 20px rgba(56, 189, 248, 0.4));
    }}
    .badge-row {{
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      background: rgba(2, 132, 199, 0.18);
      border: 1px solid rgba(56, 189, 248, 0.45);
      padding: 0.35rem 0.85rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #38bdf8;
      margin-bottom: 1.15rem;
    }}
    .live-dot {{
      width: 7px;
      height: 7px;
      background: #00f076;
      border-radius: 50%;
      box-shadow: 0 0 10px #00f076;
      animation: pulseDot 1.4s ease-in-out infinite;
    }}
    @keyframes pulseDot {{
      0%, 100% {{ transform: scale(1); opacity: 1; }}
      50% {{ transform: scale(1.35); opacity: 0.6; }}
    }}
    h1 {{
      font-size: 1.75rem;
      font-weight: 800;
      margin-bottom: 0.5rem;
      color: #ffffff;
      letter-spacing: -0.02em;
    }}
    p {{
      color: #94a3b8;
      font-size: 0.92rem;
      line-height: 1.5;
      margin-bottom: 1.75rem;
    }}
    .actions {{
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      align-items: center;
      width: 100%;
    }}
    .c4-watch-btn, a[href*="channel4.com"] {{
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.65rem;
      background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
      color: #ffffff !important;
      text-decoration: none !important;
      font-size: 1.05rem;
      font-weight: 700;
      padding: 0.9rem 1.8rem;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.25);
      box-shadow: 0 8px 25px rgba(2, 132, 199, 0.45);
      transition: all 0.2s ease;
      cursor: pointer;
      width: 100%;
    }}
    .c4-watch-btn:hover, a[href*="channel4.com"]:hover {{
      background: linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%);
      transform: translateY(-2px);
      box-shadow: 0 12px 32px rgba(2, 132, 199, 0.65);
    }}
    .secondary-btn {{
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #cbd5e1;
      padding: 0.6rem 1rem;
      border-radius: 10px;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      transition: all 0.2s ease;
      width: 100%;
    }}
    .secondary-btn:hover {{
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
      border-color: rgba(255, 255, 255, 0.25);
    }}
  </style>
</head>
<body>
  <div class="c4-hub-card">
    <div class="badge-row">
      <span class="live-dot"></span>
      <span>{badge_text}</span>
    </div>
    <div class="logo-container">
      <img src="{logo_path}" alt="{ch_title}" style="height: 54px; object-fit: contain;">
    </div>
    <h1>{ch_title} Live</h1>
    <p>Official UK Public Service broadcast with crystal-clear 1080p HD live playback. Click below to stream live directly.</p>
    <div class="actions">
      <a href="{target_url}" target="_blank" class="c4-watch-btn" id="c4-live-link">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
        <span>Watch {ch_title} Live</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
      </a>
      <button class="secondary-btn" onclick="window.open('{target_url}', '_blank', 'width=1080,height=680,scrollbars=yes,resizable=yes')">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        <span>Pop-out Floating Window</span>
      </button>
    </div>
  </div>
</body>
</html>"""
            handler.send_response(200)
            handler.send_header('Content-Type', 'text/html; charset=utf-8')
            handler.send_header('Access-Control-Allow-Origin', '*')
            handler.end_headers()
            handler.wfile.write(c4_hub_html.encode('utf-8'))
            return

        # Check if target is a FreeInterTV channel page
        if 'freeintertv.com/view/id-' in target_url:
            cookie_jar = urllib.request.HTTPCookieProcessor()
            opener = urllib.request.build_opener(cookie_jar)
            req = urllib.request.Request(target_url, headers=headers)
            with opener.open(req, timeout=8) as upstream:
                html = upstream.read().decode('utf-8', errors='ignore')
                
            m = re.search(r'src=["\']([^"\']*modules/View/screen\.php[^"\']*)["\']', html)
            if m:
                screen_url = urllib.parse.urljoin(target_url, m.group(1))
                req2 = urllib.request.Request(screen_url, headers={
                    'User-Agent': headers['User-Agent'],
                    'Referer': target_url
                })
                with opener.open(req2, timeout=8) as upstream2:
                    screen_html = upstream2.read().decode('utf-8', errors='ignore')

                injected = """
                <base href="http://www.freeintertv.com/modules/View/">
                <style>
                  html, body, .container, .main, #output, #player-wrapper, .player, video, [data-player], .clappr-player, table, tr, td, .myShow, #myW, .loading-video {
                    width: 100vw !important;
                    height: 100vh !important;
                    max-width: 100vw !important;
                    max-height: 100vh !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    border: 0 !important;
                    overflow: hidden !important;
                    background: #000 !important;
                  }
                  .footer, .header, #header, #footer, .ad, .ads, [id*="ad_"], [class*="banner"], iframe {
                    display: none !important;
                    opacity: 0 !important;
                    pointer-events: none !important;
                  }
                </style>
                <script>
                  window.open = function() { return null; };
                  window.alert = function() {};
                  window.confirm = function() { return false; };
                  window.prompt = function() { return null; };
                  window.onbeforeunload = null;
                  try { Object.defineProperty(window, 'top', { get: () => window.self }); } catch(e){}
                </script>
                """
                modified_html = screen_html.replace('<head>', f'<head>{injected}', 1) if '<head>' in screen_html else (injected + screen_html)
                handler.send_response(200)
                handler.send_header('Content-Type', 'text/html; charset=utf-8')
                handler.send_header('Access-Control-Allow-Origin', '*')
                handler.end_headers()
                handler.wfile.write(modified_html.encode('utf-8'))
                return

        # Check if target is a freeshot.live embed -> resolve inner wideiptv player directly to eliminate banner wrappers
        actual_url = target_url
        if 'freeshot.live/embed/' in target_url:
            try:
                req_fs = urllib.request.Request(target_url, headers=headers)
                with urllib.request.urlopen(req_fs, timeout=6) as resp_fs:
                    fs_html = resp_fs.read().decode('utf-8', errors='ignore')
                    m_frame = re.search(r'<iframe[^>]+src=["\'](//wideiptv\.top/player/[^"\']+)["\']', fs_html)
                    if m_frame:
                        actual_url = "https:" + m_frame.group(1)
            except Exception as e:
                print(f"[Embed Proxy] Inner player resolve fallback: {e}")

        if 'freeintertv.com/view/id-' in target_url:
            try:
                req_fitv = urllib.request.Request(target_url, headers=headers)
                with urllib.request.urlopen(req_fitv, timeout=6) as resp_fitv:
                    fitv_html = resp_fitv.read().decode('utf-8', errors='ignore')
                    m_screen = re.search(r'iframe[^>]+src=["\']([^"\']*screen\.php[^"\']*)["\']', fitv_html)
                    if m_screen:
                        scr_url = m_screen.group(1)
                        if scr_url.startswith('/'):
                            scr_url = 'http://www.freeintertv.com' + scr_url
                        actual_url = scr_url
            except Exception as e:
                print(f"[Embed Proxy] Freeintertv screen resolve fallback: {e}")

        # Generic embed proxy with full ad sanitization
        req_headers = dict(headers)
        if 'wideiptv.top' in actual_url:
            req_headers['Referer'] = 'https://freeshot.live/'
        if 'freeintertv.com' in actual_url:
            req_headers['Referer'] = target_url

        req = urllib.request.Request(actual_url, headers=req_headers)
        with urllib.request.urlopen(req, timeout=8) as upstream:
            html = upstream.read().decode('utf-8', errors='ignore')

            # 1. Remove framebusting top.location redirect
            html = re.sub(r'<script[^>]*>\s*if\s*\(self\s*==\s*top\)[^<]*</script>', '', html, flags=re.IGNORECASE)
            # 2. Remove external ad script tags (aclib, adbpage, histats, popups, etc.)
            html = re.sub(r'<script[^>]+(?:adbpage|aclib|histats|popcash|adsterra|popads|propeller|syndication|monetag|alwingulla)[^>]*>.*?</script>', '', html, flags=re.IGNORECASE | re.DOTALL)
            html = re.sub(r'<script[^>]+src=["\'][^"\']*(?:adbpage|aclib|histats|popcash|adsterra|popads|propeller|syndication|monetag|alwingulla|UK300)[^"\']*["\'][^>]*>.*?</script>', '', html, flags=re.IGNORECASE | re.DOTALL)
            # 3. Remove inline ad calls (aclib.runAutoTag, Histats, CreateTimer, popunder scripts)
            html = re.sub(r'<script[^>]*>(?:(?!</script>).)*?(?:aclib|adbpage|histats|fixedban|UK300|urlToShow|popCookieName)(?:(?!</script>).)*?</script>', '', html, flags=re.IGNORECASE | re.DOTALL)
            # 4. Remove ad iframes and ad wrappers
            html = re.sub(r'<iframe[^>]+(?:ad|banner|UK300|syndication|click|pop)[^>]*>.*?</iframe>', '', html, flags=re.IGNORECASE | re.DOTALL)
            html = re.sub(r'<div[^>]+id=["\'](?:fixedban|ad_container|ad_overlay)["\'][^>]*>.*?</div>', '', html, flags=re.IGNORECASE | re.DOTALL)

            injected = f"""
            <base href="{actual_url}">
            <style>
              body, html, #videoPlayer, video {{
                margin: 0 !important;
                padding: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                max-width: 100vw !important;
                max-height: 100vh !important;
                overflow: hidden !important;
                background: #000 !important;
              }}
              #loadingOverlay {{ background: rgba(0,0,0,0.6) !important; }}
              #header, #footer, .footer, .header, .ad, .ads, .advertisement, [id*="ad_"], [id*="fixedban"], [class*="banner"], [id*="banner"], [class*="ad-"], div[style*="z-index: 999999"], div[style*="z-index:999999"], div[style*="z-index: 999"], div[style*="z-index:999"], iframe[src*="UK300"] {{
                display: none !important;
                opacity: 0 !important;
                pointer-events: none !important;
                visibility: hidden !important;
                width: 0 !important;
                height: 0 !important;
              }}
              video, #player, #player-wrapper, .clappr-player, [data-player] {{
                width: 100vw !important;
                height: 100vh !important;
                max-width: 100vw !important;
                max-height: 100vh !important;
              }}
            </style>
            <script>
              window.open = function() {{ return null; }};
              window.alert = function() {{}};
              window.confirm = function() {{ return false; }};
              window.prompt = function() {{ return null; }};
              window.onbeforeunload = null;
              try {{ Object.defineProperty(window, 'top', {{ get: () => window.self }}); }} catch(e){{}}
              setInterval(function() {{
                try {{
                  var ads = document.querySelectorAll('iframe[src*="ad"], iframe[src*="UK300"], div[class*="ad-overlay"], div[id*="fixedban"], div[id*="ad_"]');
                  for (var i = 0; i < ads.length; i++) {{
                    ads[i].remove();
                  }}
                }} catch(e) {{}}
              }}, 800);
            </script>
            """
            modified_html = html.replace('<head>', f'<head>{injected}', 1) if '<head>' in html else (injected + html)
            handler.send_response(200)
            handler.send_header('Content-Type', 'text/html; charset=utf-8')
            handler.send_header('Access-Control-Allow-Origin', '*')
            handler.end_headers()
            handler.wfile.write(modified_html.encode('utf-8'))
    except (BrokenPipeError, ConnectionResetError):
        pass
    except Exception as e:
        try:
            handler.send_response(502)
            handler.send_header('Content-Type', 'text/html; charset=utf-8')
            handler.end_headers()
            handler.wfile.write(f"<h3>Proxy Error: {e}</h3>".encode('utf-8'))
        except Exception:
            pass

class IVTVRequestHandler(http.server.SimpleHTTPRequestHandler):
    def send_json(self, data, status=200):
        try:
            self.send_response(status)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(data).encode('utf-8'))
        except (BrokenPipeError, ConnectionResetError):
            pass

    def get_auth_token(self):
        auth_header = self.headers.get('Authorization', '')
        if auth_header.startswith('Bearer '):
            return auth_header[7:].strip()
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        if 'token' in params:
            return params['token'][0]
        return None

    def read_json_body(self):
        content_length = int(self.headers.get('Content-Length', 0))
        if content_length > 0:
            body = self.rfile.read(content_length)
            return json.loads(body.decode('utf-8'))
        return {}

    def end_headers(self):
        buf = getattr(self, '_headers_buffer', [])
        has_cors = any(h.lower().startswith(b'access-control-allow-origin:') for h in buf)
        if not has_cors:
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        has_cache = any(h.lower().startswith(b'cache-control:') for h in buf)
        if not has_cache:
            self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
            self.send_header('Pragma', 'no-cache')
            self.send_header('Expires', '0')
        super().end_headers()

    def do_HEAD(self):
        if self.path.startswith('/api/'):
            return self.do_GET()
        return super().do_HEAD()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        
        # Universal HLS/CORS Reverse Proxy: /api/proxy/hls?url=...&ref=...
        if parsed.path == '/api/proxy/hls':
            params = urllib.parse.parse_qs(parsed.query)
            target_url = params.get('url', [''])[0]
            referer = params.get('ref', [None])[0]
            italy_param = params.get('italy', [None])[0]
            italy_flag = (italy_param in ['1', 'true', 'yes']) if italy_param is not None else None
            proxy_hls_stream(self, target_url, referer, italy_mode=italy_flag)
            return

        # Clean Webview Proxy Embed: /api/proxy/embed?url=...
        if parsed.path == '/api/proxy/embed':
            params = urllib.parse.parse_qs(parsed.query)
            target_url = params.get('url', [''])[0]
            proxy_embed(self, target_url)
            return

        # Italy Mode Setting Endpoint: GET /api/settings/italy-mode
        if parsed.path == '/api/settings/italy-mode':
            self.send_json({"success": True, "enabled": get_italy_mode()})
            return

        # API Stream Endpoint: /api/stream?channel=sky-sports-premier-league-uk
        if parsed.path == '/api/stream':
            params = urllib.parse.parse_qs(parsed.query)
            channel_id = params.get('channel', [''])[0]
            force = params.get('refresh', ['0'])[0] in ['1', 'true', 'yes'] or params.get('force', ['0'])[0] in ['1', 'true', 'yes']
            use_backup = params.get('backup', ['0'])[0] in ['1', 'true', 'yes'] or params.get('source', [''])[0] in ['backup', 'secondary']
            italy_param = params.get('italy', [None])[0]
            italy_flag = (italy_param in ['1', 'true', 'yes']) if italy_param is not None else None
            
            result = get_clean_stream(channel_id, force_refresh=force, use_backup=use_backup, italy_mode=italy_flag)
            
            self.send_json(result)
            return

        # API EPG Listings Endpoint: /api/epg and /api/epg/refresh
        if parsed.path in ['/api/epg', '/api/epg/refresh']:
            params = urllib.parse.parse_qs(parsed.query)
            channel_id = params.get('channel', [None])[0]
            force = (parsed.path == '/api/epg/refresh') or (params.get('refresh', ['0'])[0] in ['1', 'true', 'yes'])
            data = get_epg_data(channel_id, force_refresh=force)
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0' if force else 'public, max-age=120')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps(data).encode('utf-8'))
            return

        # Plex & Custom M3U Sources Endpoints
        if parsed.path == '/api/sources':
            try:
                import plex_provider
                self.send_json({"success": True, "config": plex_provider.get_source_config()})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        if parsed.path == '/api/plex/channels':
            try:
                import plex_provider
                params = urllib.parse.parse_qs(parsed.query)
                force = params.get('refresh', ['0'])[0] in ['1', 'true', 'yes']
                channels = plex_provider.get_all_external_channels(force_refresh=force)
                self.send_json({
                    "success": True,
                    "channels": channels,
                    "count": len(channels),
                    "config": plex_provider.get_source_config()
                })
            except Exception as e:
                self.send_json({"success": False, "channels": [], "error": str(e)}, 500)
            return

        # UK Radio Studio Endpoints
        if parsed.path == '/api/radio/stations':
            try:
                import radio_provider
                params = urllib.parse.parse_qs(parsed.query)
                genre = params.get('genre', ['hip-hop'])[0]
                q = params.get('q', [''])[0]
                self.send_json(radio_provider.get_stations(genre=genre, query=q))
            except Exception as e:
                self.send_json({"success": False, "stations": [], "error": str(e)}, 500)
            return

        if parsed.path == '/api/radio/nowplaying':
            try:
                import radio_provider
                params = urllib.parse.parse_qs(parsed.query)
                target = params.get('url', [''])[0]
                self.send_json(radio_provider.fetch_icy_now_playing(target))
            except Exception as e:
                self.send_json({"success": False, "title": "", "artist": "", "error": str(e)})
            return

        # HydraHD Movies & Series Endpoints
        if parsed.path == '/api/hydra/browse':
            try:
                import hydra_provider
                params = urllib.parse.parse_qs(parsed.query)
                cat = params.get('cat', ['trending'])[0]
                q = params.get('q', [''])[0]
                self.send_json(hydra_provider.browse(category=cat, query=q))
            except Exception as e:
                self.send_json({"success": False, "items": [], "error": str(e)}, 500)
            return

        if parsed.path == '/api/hydra/resolve':
            try:
                import hydra_provider
                params = urllib.parse.parse_qs(parsed.query)
                target = params.get('url', [''])[0]
                season = int(params.get('season', ['1'])[0] or 1)
                episode = int(params.get('episode', ['1'])[0] or 1)
                if not target:
                    self.send_json({"success": False, "error": "Missing url parameter"}, 400)
                    return
                self.send_json(hydra_provider.resolve(target, season=season, episode=episode))
            except Exception as e:
                self.send_json({"success": False, "servers": [], "error": str(e)}, 500)
            return

        if parsed.path == '/api/hydra/stream':
            try:
                import hydra_provider
                params = urllib.parse.parse_qs(parsed.query)
                embed_url = params.get('url', [''])[0]
                if not embed_url:
                    self.send_json({"success": False, "error": "Missing url parameter"}, 400)
                    return
                res = hydra_provider.extract_stream(embed_url)
                if res.get("success") and res.get("streamUrl"):
                    stream_u = res["streamUrl"]
                    ref_u = res.get("referer") or ""
                    if res.get("type") == "mp4":
                        res["proxiedUrl"] = stream_u
                    else:
                        res["proxiedUrl"] = (
                            f"/api/proxy/hls?url={urllib.parse.quote(stream_u, safe='')}"
                            + (f"&ref={urllib.parse.quote(ref_u, safe='')}" if ref_u else "")
                        )
                self.send_json(res)
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        if parsed.path == '/api/app/update/check':
            try:
                self.send_json(_check_app_update())
            except Exception as e:
                self.send_json({"success": False, "updateAvailable": False, "error": str(e)}, 500)
            return

        # Zero-Key YouTube Search Endpoint: GET /api/youtube/search?q=...
        if parsed.path == '/api/youtube/search':
            try:
                params = urllib.parse.parse_qs(parsed.query)
                q = (params.get('q', [''])[0] or '').strip()
                if not q:
                    self.send_json({"success": True, "items": []})
                    return

                cache_key = f"yt_search:{q.lower()}"
                cached = STREAM_CACHE.get(cache_key)
                if cached and (time.time() - cached.get("ts", 0)) < 180:
                    self.send_json({"success": True, "items": cached["items"]})
                    return

                yt_url = f"https://www.youtube.com/results?search_query={urllib.parse.quote_plus(q)}"
                req = urllib.request.Request(yt_url, headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                    "Accept-Language": "en-GB,en;q=0.9"
                })
                with urllib.request.urlopen(req, timeout=8) as resp:
                    html = resp.read().decode('utf-8', errors='ignore')

                m = re.search(r'var ytInitialData\s*=\s*(\{.*?\});\s*</script>', html, re.S)
                if not m:
                    m = re.search(r'window\["ytInitialData"\]\s*=\s*(\{.*?\});', html, re.S)

                items = []
                if m:
                    data = json.loads(m.group(1))
                    seen_ids = set()

                    def walk(node):
                        if len(items) >= 20:
                            return
                        if isinstance(node, dict):
                            vr = node.get("videoRenderer")
                            if isinstance(vr, dict):
                                vid = vr.get("videoId")
                                if vid and vid not in seen_ids:
                                    seen_ids.add(vid)
                                    title_runs = (vr.get("title") or {}).get("runs") or []
                                    title = "".join(r.get("text", "") for r in title_runs) or (vr.get("title") or {}).get("simpleText", "YouTube Video")
                                    owner_runs = (vr.get("ownerText") or {}).get("runs") or []
                                    channel = "".join(r.get("text", "") for r in owner_runs) or "YouTube"
                                    duration = (vr.get("lengthText") or {}).get("simpleText", "")
                                    badges = vr.get("badges") or []
                                    is_live = not duration and any("LIVE" in json.dumps(b).upper() for b in badges)
                                    items.append({
                                        "videoId": vid,
                                        "title": title,
                                        "channel": channel,
                                        "duration": "LIVE" if is_live else duration,
                                        "isLive": is_live,
                                        "thumbnail": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                                    })
                                    return
                            for v in node.values():
                                walk(v)
                        elif isinstance(node, list):
                            for v in node:
                                walk(v)

                    walk(data)

                STREAM_CACHE[cache_key] = {"ts": time.time(), "items": items}
                self.send_json({"success": True, "items": items})
            except Exception as e:
                self.send_json({"success": False, "items": [], "error": str(e)})
            return

        # YouTube Account Status: GET /api/youtube/account
        if parsed.path == '/api/youtube/account':
            try:
                import youtube_provider
                self.send_json({"success": True, "account": youtube_provider.public_account_status()})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # YouTube Music Home / Library / Charts: GET /api/ytmusic/home?tab=home|liked|playlists|charts
        if parsed.path == '/api/ytmusic/home':
            try:
                import youtube_provider
                params = urllib.parse.parse_qs(parsed.query)
                tab = (params.get('tab', ['home'])[0] or 'home').strip()
                self.send_json(youtube_provider.get_ytmusic_home(tab=tab))
            except Exception as e:
                self.send_json({"ok": False, "error": str(e), "tracks": [], "playlists": []}, 500)
            return

        # YouTube Music Search: GET /api/ytmusic/search?q=...
        if parsed.path == '/api/ytmusic/search':
            try:
                import youtube_provider
                params = urllib.parse.parse_qs(parsed.query)
                q = (params.get('q', [''])[0] or '').strip()
                self.send_json(youtube_provider.search_ytmusic(q))
            except Exception as e:
                self.send_json({"ok": False, "error": str(e), "tracks": [], "playlists": []}, 500)
            return

        # YouTube Personal Library (Liked Music LM + My Playlists): GET /api/youtube/library
        if parsed.path == '/api/youtube/library':
            try:
                import youtube_provider
                params = urllib.parse.parse_qs(parsed.query)
                force = (params.get('refresh', [''])[0] or '').lower() in ('1', 'true', 'yes')
                self.send_json(youtube_provider.get_personal_library(force_refresh=force))
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # YouTube Playlist Track List: GET /api/youtube/playlist?list=...
        if parsed.path == '/api/youtube/playlist':
            try:
                import youtube_provider
                params = urllib.parse.parse_qs(parsed.query)
                list_id = (params.get('list', [''])[0] or '').strip()
                self.send_json(youtube_provider.get_playlist_tracks(list_id))
            except Exception as e:
                self.send_json({"success": False, "items": [], "error": str(e)}, 400)
            return

        # Zero-"Video Unavailable" Direct Stream Resolver: GET /api/youtube/stream?v=...
        if parsed.path == '/api/youtube/stream':
            try:
                import youtube_provider
                params = urllib.parse.parse_qs(parsed.query)
                vid = (params.get('v', [''])[0] or '').strip()
                self.send_json(youtube_provider.resolve_direct_stream(vid))
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 400)
            return

        # HTTP 206 Range Proxy for Direct YouTube MP4/M4A Media: GET /api/youtube/media?url=...
        if parsed.path == '/api/youtube/media':
            params = urllib.parse.parse_qs(parsed.query)
            target_url = (params.get('url', [''])[0] or '').strip()
            if not target_url.startswith('https://'):
                self.send_response(400)
                self.end_headers()
                return
            upstream = None
            try:
                import youtube_provider
                req_headers = {
                    'User-Agent': youtube_provider.VR_UA,
                    'Accept': '*/*'
                }
                if self.headers.get('Range'):
                    req_headers['Range'] = self.headers.get('Range')
                req = urllib.request.Request(target_url, headers=req_headers)
                upstream = urllib.request.urlopen(req, timeout=15)
                status = getattr(upstream, 'status', 200) or 200
                self.send_response(status)
                self.send_header('Content-Type', upstream.headers.get('Content-Type') or 'video/mp4')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.send_header('Accept-Ranges', 'bytes')
                if upstream.headers.get('Content-Length'):
                    self.send_header('Content-Length', upstream.headers.get('Content-Length'))
                if upstream.headers.get('Content-Range'):
                    self.send_header('Content-Range', upstream.headers.get('Content-Range'))
                self.end_headers()
                while True:
                    chunk = upstream.read(131072)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass
            except urllib.error.HTTPError as he:
                try:
                    self.send_response(he.code)
                    self.end_headers()
                except Exception:
                    pass
            except Exception:
                try:
                    self.send_response(502)
                    self.end_headers()
                except Exception:
                    pass
            finally:
                if upstream is not None:
                    try:
                        upstream.close()
                    except Exception:
                        pass
            return

        # Official Google OAuth 2.0 Popup Callback Page: GET /api/youtube/oauth-callback
        if parsed.path == '/api/youtube/oauth-callback':
            callback_html = """<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>YouTube Connected — IVTV</title>
<style>body{background:#090d12;color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center}</style>
</head><body><div><h3>Connecting YouTube Account…</h3><p>Syncing your Liked Music &amp; Playlists…</p></div>
<script>
(async function(){
  var hash = window.location.hash ? window.location.hash.substring(1) : '';
  var params = new URLSearchParams(hash);
  var token = params.get('access_token');
  var expiresIn = parseInt(params.get('expires_in') || '3600', 10);
  var err = params.get('error');
  if (token) {
    try {
      await fetch('/api/youtube/oauth-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: token, expiresIn: expiresIn })
      });
    } catch (e) {}
  }
  if (window.opener) {
    window.opener.postMessage({ type: 'ivtv-yt-oauth', accessToken: token || '', expiresIn: expiresIn, error: err || '' }, window.location.origin);
  }
  setTimeout(function(){ window.close(); }, 350);
})();
</script></body></html>"""
            body = callback_html.encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        # YouTube Channel / @Handle Videos Endpoint: GET /api/youtube/channel?handle=@MKBHD
        if parsed.path == '/api/youtube/channel':
            try:
                params = urllib.parse.parse_qs(parsed.query)
                raw = (params.get('handle', [''])[0] or '').strip()
                if not raw:
                    self.send_json({"success": False, "items": [], "error": "Enter a YouTube @handle or channel URL"}, 400)
                    return

                if raw.startswith(('http://', 'https://')):
                    ch_url = raw.rstrip('/') + '/videos'
                elif raw.startswith('@'):
                    ch_url = f"https://www.youtube.com/{urllib.parse.quote(raw, safe='@_-')}/videos"
                else:
                    ch_url = f"https://www.youtube.com/@{urllib.parse.quote(raw, safe='_-')}/videos"

                req = urllib.request.Request(ch_url, headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                    "Accept-Language": "en-GB,en;q=0.9",
                    "Cookie": "SOCS=CAI"
                })
                with urllib.request.urlopen(req, timeout=8) as resp:
                    html = resp.read().decode('utf-8', errors='ignore')

                m = re.search(r'var ytInitialData\s*=\s*(\{.*?\});\s*</script>', html, re.S)
                if not m:
                    m = re.search(r'window\["ytInitialData"\]\s*=\s*(\{.*?\});', html, re.S)
                items = []
                ch_title = raw.lstrip('@')
                if m:
                    data = json.loads(m.group(1))
                    meta_title = (((data.get("metadata") or {}).get("channelMetadataRenderer") or {}).get("title"))
                    if meta_title:
                        ch_title = meta_title
                    seen_ids = set()

                    def walk_ch(node):
                        if len(items) >= 20:
                            return
                        if isinstance(node, dict):
                            vr = node.get("videoRenderer") or node.get("gridVideoRenderer")
                            if isinstance(vr, dict):
                                vid = vr.get("videoId")
                                if vid and vid not in seen_ids:
                                    seen_ids.add(vid)
                                    t_runs = (vr.get("title") or {}).get("runs") or []
                                    title = "".join(r.get("text", "") for r in t_runs) or (vr.get("title") or {}).get("simpleText", "YouTube Video")
                                    duration = (vr.get("lengthText") or {}).get("simpleText", "")
                                    items.append({
                                        "videoId": vid,
                                        "title": title,
                                        "channel": ch_title,
                                        "duration": duration or "VIDEO",
                                        "isLive": False,
                                        "thumbnail": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                                    })
                                    return
                            for v in node.values():
                                walk_ch(v)
                        elif isinstance(node, list):
                            for v in node:
                                walk_ch(v)

                    walk_ch(data)

                # Fallback: if channel tab required JS hydration, fetch channel's videos via YouTube search
                if not items:
                    fb_url = f"https://www.youtube.com/results?search_query={urllib.parse.quote_plus(ch_title)}"
                    fb_req = urllib.request.Request(fb_url, headers={
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                        "Accept-Language": "en-GB,en;q=0.9",
                        "Cookie": "SOCS=CAI"
                    })
                    with urllib.request.urlopen(fb_req, timeout=8) as fb_resp:
                        fb_html = fb_resp.read().decode('utf-8', errors='ignore')
                    fb_m = re.search(r'var ytInitialData\s*=\s*(\{.*?\});\s*</script>', fb_html, re.S)
                    if fb_m:
                        fb_data = json.loads(fb_m.group(1))
                        seen_fb = set()

                        def walk_fb(node):
                            if len(items) >= 20:
                                return
                            if isinstance(node, dict):
                                vr = node.get("videoRenderer")
                                if isinstance(vr, dict):
                                    vid = vr.get("videoId")
                                    if vid and vid not in seen_fb:
                                        seen_fb.add(vid)
                                        t_runs = (vr.get("title") or {}).get("runs") or []
                                        title = "".join(r.get("text", "") for r in t_runs) or "YouTube Video"
                                        o_runs = (vr.get("ownerText") or {}).get("runs") or []
                                        owner = "".join(r.get("text", "") for r in o_runs) or ch_title
                                        duration = (vr.get("lengthText") or {}).get("simpleText", "")
                                        items.append({
                                            "videoId": vid,
                                            "title": title,
                                            "channel": owner,
                                            "duration": duration or "VIDEO",
                                            "isLive": not bool(duration),
                                            "thumbnail": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                                        })
                                        return
                                for v in node.values():
                                    walk_fb(v)
                            elif isinstance(node, list):
                                for v in node:
                                    walk_fb(v)

                        walk_fb(fb_data)

                self.send_json({"success": True, "channelTitle": ch_title, "items": items})
            except Exception as e:
                self.send_json({"success": False, "items": [], "error": str(e)})
            return

        # Persistent Local App State (Last Channel & Hard-Drive Media Folder): GET /api/app-state
        if parsed.path == '/api/app-state':
            app_root = os.path.dirname(os.path.abspath(__file__))
            state_path = os.path.join(app_root, 'ivtv_app_state.json')
            st = {"lastChannelId": "", "lastFolder": ""}
            if os.path.isfile(state_path):
                try:
                    with open(state_path, 'r', encoding='utf-8') as sf:
                        loaded = json.load(sf)
                    if isinstance(loaded, dict):
                        st.update(loaded)
                except Exception:
                    pass
            self.send_json({
                "success": True,
                "appVersion": APP_VERSION,
                "serverRoot": app_root,
                **st
            })
            return

        # Local Media: user folder list: GET /api/local/folders
        if parsed.path == '/api/local/folders':
            try:
                import local_media
                self.send_json({"success": True, "folders": local_media.get_folders(), "ffmpeg": local_media.has_ffmpeg(), "platform": "windows" if os.name == 'nt' else "desktop"})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # Local Media Folder Scanner (recursive, depth 8, 5000 files): GET /api/local/browse?path=...
        if parsed.path == '/api/local/browse':
            try:
                import local_media
                params = urllib.parse.parse_qs(parsed.query)
                folder = (params.get('path', [''])[0] or '').strip().strip('"')
                if not folder:
                    self.send_json({"success": True, "folder": "", "items": []})
                    return
                folder = os.path.abspath(os.path.expanduser(folder))
                items, truncated = local_media.scan_folder(folder)
                self.send_json({"success": True, "folder": folder, "items": items, "truncated": truncated})
            except ValueError as e:
                self.send_json({"success": False, "items": [], "error": str(e)}, 400)
            except Exception as e:
                self.send_json({"success": False, "items": [], "error": str(e)}, 500)
            return

        # Local Media thumbnail (cached JPEG): GET /api/local/thumb?id=...
        if parsed.path == '/api/local/thumb':
            import local_media
            fid = (urllib.parse.parse_qs(parsed.query).get('id', [''])[0] or '').strip()
            data = local_media.thumbnail(fid)
            if not data:
                self.send_response(404)
                self.send_header('Content-Length', '0')
                self.send_header('Cache-Control', 'max-age=300')
                self.end_headers()
                return
            self.send_response(200)
            self.send_header('Content-Type', 'image/jpeg')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'max-age=86400')
            self.end_headers()
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass
            return

        # Local Media probe (duration, tracks, playability): GET /api/local/info?id=...
        if parsed.path == '/api/local/info':
            import local_media
            fid = (urllib.parse.parse_qs(parsed.query).get('id', [''])[0] or '').strip()
            info = local_media.media_info(fid)
            if not info:
                self.send_json({"success": False, "error": "Unknown file"}, 404)
                return
            self.send_json({"success": True, **info})
            return

        # Local Media subtitles as WebVTT: GET /api/local/subtitle?sid=... | ?id=...&track=N [&offset=sec]
        if parsed.path == '/api/local/subtitle':
            import local_media
            params = urllib.parse.parse_qs(parsed.query)
            try:
                offset = float(params.get('offset', ['0'])[0] or 0)
            except ValueError:
                offset = 0.0
            vtt = local_media.subtitle_vtt(
                sid=(params.get('sid', [''])[0] or None),
                fid=(params.get('id', [''])[0] or None),
                track=int(params.get('track', ['0'])[0] or 0),
                offset=offset)
            if vtt is None:
                self.send_response(404)
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            body = vtt.encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/vtt; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        # Local Media live transcode -> fragmented MP4: GET /api/local/transcode?id=...&t=sec&a=audioIndex
        if parsed.path == '/api/local/transcode':
            import local_media
            params = urllib.parse.parse_qs(parsed.query)
            fid = (params.get('id', [''])[0] or '').strip()
            try:
                start_t = max(0.0, float(params.get('t', ['0'])[0] or 0))
                a_idx = int(params.get('a', ['0'])[0] or 0)
            except ValueError:
                start_t, a_idx = 0.0, 0
            proc = local_media.start_transcode(fid, start_t, a_idx)
            if not proc:
                self.send_json({"success": False, "error": "Transcoding unavailable (ffmpeg missing or unknown file)"}, 404)
                return
            self.close_connection = True
            try:
                self.send_response(200)
                self.send_header('Content-Type', 'video/mp4')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Connection', 'close')
                self.end_headers()
                while True:
                    chunk = proc.stdout.read(65536)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass
            finally:
                try:
                    proc.kill()
                except Exception:
                    pass
                try:
                    proc.wait(timeout=5)
                except Exception:
                    pass
            return

        # Local Media File Streamer with HTTP 206 Range Seeking: GET /api/local/stream?id=...
        if parsed.path == '/api/local/stream':
            params = urllib.parse.parse_qs(parsed.query)
            fid = (params.get('id', [''])[0] or '').strip()
            import local_media
            file_path = local_media.FILES.get(fid) or LOCAL_MEDIA_FILES.get(fid)
            if not file_path or not os.path.isfile(file_path):
                self.send_response(404)
                self.end_headers()
                return

            ext = os.path.splitext(file_path)[1].lower()
            mime_map = {
                '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm',
                '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
                '.ogv': 'video/ogg', '.ts': 'video/mp2t', '.m2ts': 'video/mp2t',
                '.wmv': 'video/x-ms-wmv', '.flv': 'video/x-flv', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg',
                '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac',
                '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/opus', '.wma': 'audio/x-ms-wma'
            }
            content_type = local_media.MIME_MAP.get(ext) or mime_map.get(ext, 'application/octet-stream')
            file_size = os.path.getsize(file_path)
            range_header = self.headers.get('Range')

            start = 0
            end = file_size - 1
            status = 200
            if range_header and range_header.startswith('bytes='):
                try:
                    byte_range = range_header.replace('bytes=', '').split(',')[0].strip()
                    parts = byte_range.split('-')
                    if parts[0]:
                        start = int(parts[0])
                    if len(parts) > 1 and parts[1]:
                        end = min(int(parts[1]), file_size - 1)
                    if start <= end < file_size:
                        status = 206
                except Exception:
                    start, end, status = 0, file_size - 1, 200

            length = end - start + 1
            try:
                self.send_response(status)
                self.send_header('Content-Type', content_type)
                self.send_header('Accept-Ranges', 'bytes')
                self.send_header('Content-Length', str(length))
                self.send_header('Access-Control-Allow-Origin', '*')
                if status == 206:
                    self.send_header('Content-Range', f'bytes {start}-{end}/{file_size}')
                self.end_headers()

                with open(file_path, 'rb') as f:
                    f.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk = f.read(min(262144, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass
            return

        if parsed.path == '/api/proxy/audio':
            params = urllib.parse.parse_qs(parsed.query)
            target_url = params.get('url', [''])[0]
            italy_param = params.get('italy', [None])[0]
            italy = get_italy_mode() if italy_param is None else (italy_param in ['1', 'true', 'yes'])
            if not target_url or not target_url.startswith(('http://', 'https://')):
                self.send_response(400)
                self.send_header('Content-Type', 'text/plain')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(b'Invalid audio stream URL')
                return
            upstream = None
            last_err = None
            audio_headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
                'Accept': '*/*',
                'Icy-MetaData': '0',
            }
            if italy:
                audio_headers['Accept-Language'] = 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7'
            try:
                for attempt in range(2):
                    try:
                        req = urllib.request.Request(target_url, headers=audio_headers)
                        upstream = urllib.request.urlopen(req, timeout=12)
                        break
                    except Exception as e:
                        last_err = e
                        if italy and attempt == 0:
                            try:
                                parsed_u = urllib.parse.urlparse(target_url)
                                if parsed_u.hostname and not re.match(r'^\d+\.\d+\.\d+\.\d+$', parsed_u.hostname):
                                    doh_ip = _resolve_doh(parsed_u.hostname)
                                    if doh_ip:
                                        netloc = f"{doh_ip}:{parsed_u.port}" if parsed_u.port else doh_ip
                                        doh_target = urllib.parse.urlunparse(parsed_u._replace(netloc=netloc))
                                        doh_headers = dict(audio_headers)
                                        doh_headers['Host'] = parsed_u.netloc
                                        req = urllib.request.Request(doh_target, headers=doh_headers)
                                        upstream = urllib.request.urlopen(req, timeout=12)
                                        break
                            except Exception as doh_e:
                                last_err = doh_e
                            continue
                        raise last_err
                if upstream is None:
                    raise last_err or Exception('Upstream audio connection failed')
                ctype = upstream.headers.get('Content-Type') or 'audio/mpeg'
                self.send_response(200)
                self.send_header('Content-Type', ctype)
                self.send_header('Access-Control-Allow-Origin', '*')
                self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate')
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.end_headers()
                while True:
                    chunk = upstream.read(8192)
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                        self.wfile.flush()
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                        break
            except Exception as e:
                try:
                    self.send_response(502)
                    self.send_header('Content-Type', 'text/plain')
                    self.send_header('Access-Control-Allow-Origin', '*')
                    self.end_headers()
                    self.wfile.write(f'Radio proxy error: {e}'.encode('utf-8'))
                except Exception:
                    pass
            finally:
                if upstream is not None:
                    try:
                        upstream.close()
                    except Exception:
                        pass
            return

        if parsed.path == '/api/plex/pin':
            try:
                import plex_provider
                params = urllib.parse.parse_qs(parsed.query)
                pin_id = params.get('id', [''])[0]
                self.send_json(plex_provider.poll_plex_pin(pin_id))
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # Auto-Remember Session Recovery Endpoint: /api/auth/session
        if parsed.path == '/api/auth/session':
            token, user = user_db.get_remembered_session()
            if not user or not token:
                self.send_json({"success": True, "loggedIn": False})
                return
            favs = user_db.get_favorites(user["id"])
            recent = user_db.get_recent(user["id"])
            stats = user_db.get_stats(user["id"])
            self.send_json({
                "success": True,
                "loggedIn": True,
                "token": token,
                "user": user,
                "favorites": favs,
                "recent": recent,
                "stats": stats
            })
            return

        # User Profile & Stored Data Endpoint: /api/user/profile
        if parsed.path == '/api/user/profile':
            token = self.get_auth_token()
            user = user_db.get_user_by_token(token) if token else None
            if not user:
                self.send_json({"success": False, "error": "Unauthorized"}, 401)
                return
            favs = user_db.get_favorites(user["id"])
            recent = user_db.get_recent(user["id"])
            stats = user_db.get_stats(user["id"])
            self.send_json({
                "success": True,
                "user": user,
                "favorites": favs,
                "recent": recent,
                "stats": stats
            })
            return

        # User Stored Favorites: /api/user/favorites
        if parsed.path == '/api/user/favorites':
            token = self.get_auth_token()
            user = user_db.get_user_by_token(token) if token else None
            if not user:
                self.send_json({"success": False, "error": "Unauthorized"}, 401)
                return
            favs = user_db.get_favorites(user["id"])
            self.send_json({"success": True, "favorites": favs})
            return

        # User Recent Channels: /api/user/recent
        if parsed.path == '/api/user/recent':
            token = self.get_auth_token()
            user = user_db.get_user_by_token(token) if token else None
            if not user:
                self.send_json({"success": False, "error": "Unauthorized"}, 401)
                return
            recent = user_db.get_recent(user["id"])
            self.send_json({"success": True, "recent": recent})
            return
            
        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        
        # Italy Mode Setting Endpoint: POST /api/settings/italy-mode
        if parsed.path == '/api/settings/italy-mode':
            try:
                data = self.read_json_body()
                enabled = set_italy_mode(bool(data.get('enabled', False)))
                self.send_json({"success": True, "enabled": enabled})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 400)
            return

        # API Token Refresh Endpoint
        if parsed.path == '/api/refresh_token':
            try:
                data = self.read_json_body()
                slug = data.get('channel', '')
                current_token = data.get('current_token', '')
                
                # Use our resilient active token manager
                new_token = get_valid_token_for_slug(slug, current_token=current_token, force_new=True)
                
                if new_token:
                    self.send_json({
                        "success": True,
                        "token": new_token,
                        "expires_in": 300,
                        "message": "Token refreshed successfully"
                    })
                    return
                else:
                    raise Exception("Could not refresh token for channel")
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
                return

        # ======================================================================
        # USER AUTHENTICATION & CLOUD SYNC ENDPOINTS
        # ======================================================================

        # Clean Localhost Server Shutdown (used by IVTV.exe --stop and installer upgrades): POST /api/server/stop
        if parsed.path == '/api/server/stop':
            client_ip = self.client_address[0] if self.client_address else ''
            if client_ip not in ('127.0.0.1', '::1', 'localhost'):
                self.send_json({"success": False, "error": "Forbidden"}, 403)
                return
            self.send_json({"success": True, "stopping": True})
            threading.Timer(0.2, lambda: os._exit(0)).start()
            return

        if parsed.path == '/api/app/update/install':
            client_ip = self.client_address[0] if self.client_address else ''
            if client_ip not in ('127.0.0.1', '::1', 'localhost'):
                self.send_json({"success": False, "error": "Forbidden"}, 403)
                return
            try:
                info = _check_app_update()
                if not info.get("updateAvailable"):
                    self.send_json({"success": True, "started": False, "message": "Already up to date", **info})
                    return
                inst = info.get("installerPath")
                if inst and os.path.isfile(inst):
                    import subprocess
                    flags = getattr(subprocess, 'DETACHED_PROCESS', 0) | getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0)
                    subprocess.Popen([inst, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], creationflags=flags)
                    self.send_json({"success": True, "started": True, "mode": "local_installer", **info})
                    return
                self.send_json({"success": True, "started": False, "mode": "download_url", **info})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # Persist Last Channel & Local Folder State: POST /api/app-state
        if parsed.path == '/api/app-state':
            try:
                body = self.read_json_body()
                state_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ivtv_app_state.json')
                cur_st = {}
                if os.path.isfile(state_path):
                    try:
                        with open(state_path, 'r', encoding='utf-8') as sf:
                            cur_st = json.load(sf) or {}
                    except Exception:
                        cur_st = {}
                if 'lastChannelId' in body and body['lastChannelId']:
                    cur_st['lastChannelId'] = str(body['lastChannelId']).strip()
                if 'lastFolder' in body and body['lastFolder']:
                    cur_st['lastFolder'] = str(body['lastFolder']).strip()
                with open(state_path, 'w', encoding='utf-8') as sf:
                    json.dump(cur_st, sf, indent=2)
                self.send_json({"success": True, **cur_st})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # Local Media folder list management: POST /api/local/folders {action: add|remove, path}
        if parsed.path == '/api/local/folders':
            try:
                import local_media
                body = self.read_json_body() or {}
                action = (body.get('action') or 'add').lower()
                if action == 'remove':
                    local_media.remove_folder(body.get('path') or '')
                    added = None
                else:
                    added = local_media.add_folder(body.get('path') or '')
                self.send_json({"success": True, "added": added, "folders": local_media.get_folders()})
            except ValueError as e:
                self.send_json({"success": False, "error": str(e)}, 400)
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # Native OS Hard-Drive Folder Picker (Zero Browser "Upload to Site" Prompt!): POST /api/local/pick-folder
        if parsed.path == '/api/local/pick-folder':
            try:
                if os.name != 'nt':
                    self.send_json({"success": False, "unsupported": True, "error": "Native Windows picker unavailable"}, 400)
                    return

                import subprocess
                ps_script = (
                    "Add-Type -AssemblyName System.Windows.Forms; "
                    "[System.Windows.Forms.Application]::EnableVisualStyles(); "
                    "$owner = New-Object System.Windows.Forms.Form; "
                    "$owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.Width = 1; $owner.Height = 1; "
                    "$owner.StartPosition = 'CenterScreen'; $owner.Opacity = 0; "
                    "[void]$owner.Show(); [void]$owner.Activate(); "
                    "$dlg = New-Object System.Windows.Forms.FolderBrowserDialog; "
                    "$dlg.Description = 'Select a folder on your hard drive to play directly in IVTV Cinema'; "
                    "$dlg.ShowNewFolderButton = $false; "
                    "$res = $dlg.ShowDialog($owner); "
                    "$owner.Close(); "
                    "if ($res -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.SelectedPath) }"
                )
                creation_flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)
                proc = subprocess.run(
                    ['powershell', '-NoProfile', '-Sta', '-ExecutionPolicy', 'Bypass', '-Command', ps_script],
                    capture_output=True,
                    text=True,
                    timeout=180,
                    creationflags=creation_flags
                )
                if proc.returncode != 0:
                    detail = (proc.stderr or proc.stdout or '').strip()
                    self.send_json({
                        "success": False,
                        "error": detail[-1000:] or f"Folder picker exited with code {proc.returncode}"
                    }, 500)
                    return

                chosen = (proc.stdout or '').strip()
                if not chosen:
                    self.send_json({"success": False, "cancelled": True})
                    return

                self.send_json({"success": True, "folder": chosen})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # YouTube & Google Sign-In POST Endpoints
        if parsed.path == '/api/youtube/cookies':
            try:
                import youtube_provider
                body = self.read_json_body()
                acc = youtube_provider.save_cookie_session(body.get('cookie', ''))
                lib = youtube_provider.get_personal_library(force_refresh=True)
                self.send_json({"success": True, "account": acc, "library": lib})
            except ValueError as ve:
                self.send_json({"success": False, "error": str(ve)}, 400)
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        if parsed.path == '/api/youtube/oauth-config':
            try:
                import youtube_provider
                body = self.read_json_body()
                acc = youtube_provider.save_oauth_credentials(body.get('clientId', ''), body.get('clientSecret', ''))
                self.send_json({"success": True, "account": acc})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 400)
            return

        if parsed.path == '/api/youtube/oauth-token':
            try:
                import youtube_provider
                body = self.read_json_body()
                acc = youtube_provider.save_oauth_token(
                    body.get('accessToken', ''),
                    body.get('refreshToken', ''),
                    body.get('expiresIn', 3600)
                )
                self.send_json({"success": True, "account": acc})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 400)
            return

        if parsed.path == '/api/youtube/device/code':
            try:
                import youtube_provider
                body = self.read_json_body()
                res = youtube_provider.start_device_code_flow(body.get('clientId', ''), body.get('clientSecret', ''))
                self.send_json(res)
            except ValueError as ve:
                self.send_json({"success": False, "error": str(ve)}, 400)
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        if parsed.path == '/api/youtube/device/poll':
            try:
                import youtube_provider
                self.send_json(youtube_provider.poll_device_code_flow())
            except Exception as e:
                self.send_json({"success": False, "status": "error", "error": str(e)}, 500)
            return

        if parsed.path == '/api/youtube/signout':
            try:
                import youtube_provider
                acc = youtube_provider.sign_out()
                self.send_json({"success": True, "account": acc})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        # Plex & M3U Sources POST Endpoints
        if parsed.path == '/api/plex/pin':
            try:
                import plex_provider
                self.send_json(plex_provider.create_plex_pin())
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        if parsed.path == '/api/plex/token':
            try:
                import plex_provider
                body = self.read_json_body()
                cfg = plex_provider.set_plex_token(body.get('token', ''))
                self.send_json({"success": True, "config": cfg})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 400)
            return

        if parsed.path == '/api/plex/disconnect':
            try:
                import plex_provider
                cfg = plex_provider.disconnect_plex()
                self.send_json({"success": True, "config": cfg})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
            return

        if parsed.path == '/api/sources/m3u':
            try:
                import plex_provider
                body = self.read_json_body()
                cfg = plex_provider.save_m3u_config(body.get('m3uUrl', ''), body.get('epgUrl', ''))
                self.send_json({"success": True, "config": cfg})
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 400)
            return

        # Register User: POST /api/auth/register
        if parsed.path == '/api/auth/register':
            try:
                data = self.read_json_body()
                username = data.get('username')
                password = data.get('password')
                display_name = data.get('displayName')
                avatar = data.get('avatar', 'neon-star')
                initial_favs = data.get('initialFavorites', [])
                
                user, token, favorites = user_db.register_user(
                    username, password, display_name, avatar, initial_favs
                )
                self.send_json({
                    "success": True,
                    "user": user,
                    "token": token,
                    "favorites": favorites,
                    "recent": []
                })
                return
            except ValueError as ve:
                self.send_json({"success": False, "error": str(ve)}, 400)
                return
            except Exception as e:
                self.send_json({"success": False, "error": f"Registration failed: {e}"}, 500)
                return

        # Login User: POST /api/auth/login
        if parsed.path == '/api/auth/login':
            try:
                data = self.read_json_body()
                username = data.get('username')
                password = data.get('password')
                user, token, favorites, recent = user_db.login_user(username, password)
                self.send_json({
                    "success": True,
                    "user": user,
                    "token": token,
                    "favorites": favorites,
                    "recent": recent
                })
                return
            except ValueError as ve:
                self.send_json({"success": False, "error": str(ve)}, 401)
                return
            except Exception as e:
                self.send_json({"success": False, "error": f"Login failed: {e}"}, 500)
                return

        # Logout User: POST /api/auth/logout
        if parsed.path == '/api/auth/logout':
            try:
                data = self.read_json_body()
                token = data.get('token') or self.get_auth_token()
                if token:
                    user_db.logout_user(token)
                self.send_json({"success": True, "message": "Logged out successfully"})
                return
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
                return

        # Update User Profile: POST /api/user/profile
        if parsed.path == '/api/user/profile':
            token = self.get_auth_token()
            user = user_db.get_user_by_token(token) if token else None
            if not user:
                self.send_json({"success": False, "error": "Unauthorized"}, 401)
                return
            try:
                data = self.read_json_body()
                user_db.update_profile(
                    user["id"],
                    display_name=data.get('displayName'),
                    avatar=data.get('avatar'),
                    new_password=data.get('newPassword')
                )
                updated = user_db.get_user_by_token(token)
                self.send_json({"success": True, "user": updated})
                return
            except ValueError as ve:
                self.send_json({"success": False, "error": str(ve)}, 400)
                return
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
                return

        # Save or Toggle Favorites: POST /api/user/favorites
        if parsed.path == '/api/user/favorites':
            token = self.get_auth_token()
            user = user_db.get_user_by_token(token) if token else None
            if not user:
                self.send_json({"success": False, "error": "Unauthorized"}, 401)
                return
            try:
                data = self.read_json_body()
                if data.get('action') == 'toggle' and 'channelId' in data:
                    added, new_favs = user_db.toggle_favorite(user["id"], data['channelId'])
                    self.send_json({"success": True, "added": added, "favorites": new_favs})
                    return
                elif 'favorites' in data and isinstance(data['favorites'], list):
                    new_favs = user_db.set_favorites(user["id"], data['favorites'])
                    self.send_json({"success": True, "favorites": new_favs})
                    return
                else:
                    self.send_json({"success": False, "error": "Invalid favorites payload"}, 400)
                    return
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
                return

        # Sync Favorites (Merge local into account): POST /api/user/favorites/sync
        if parsed.path == '/api/user/favorites/sync':
            token = self.get_auth_token()
            user = user_db.get_user_by_token(token) if token else None
            if not user:
                self.send_json({"success": False, "error": "Unauthorized"}, 401)
                return
            try:
                data = self.read_json_body()
                local_favs = data.get('localFavorites', [])
                merged = user_db.sync_favorites(user["id"], local_favs)
                self.send_json({"success": True, "favorites": merged})
                return
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
                return

        # Save Recent Channel: POST /api/user/recent
        if parsed.path == '/api/user/recent':
            token = self.get_auth_token()
            user = user_db.get_user_by_token(token) if token else None
            if not user:
                self.send_json({"success": False, "error": "Unauthorized"}, 401)
                return
            try:
                data = self.read_json_body()
                ch_id = data.get('channelId')
                if ch_id:
                    recent = user_db.add_recent(user["id"], ch_id)
                    self.send_json({"success": True, "recent": recent})
                    return
                self.send_json({"success": False, "error": "Missing channelId"}, 400)
                return
            except Exception as e:
                self.send_json({"success": False, "error": str(e)}, 500)
                return

        # Channel Watch Stats: POST /api/user/stats
        if parsed.path == '/api/user/stats':
            token = self.get_auth_token()
            user = user_db.get_user_by_token(token) if token else None
            if user:
                try:
                    data = self.read_json_body()
                    user_db.track_stat(
                        user["id"],
                        data.get('channelId'),
                        clicks=data.get('clicks', 0),
                        seconds=data.get('seconds', 0)
                    )
                except Exception:
                    pass
            self.send_json({"success": True})
            return
                
        self.send_response(404)
        self.end_headers()


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

if __name__ == '__main__':
    try:
        web_dir = os.path.dirname(os.path.abspath(__file__))
        os.chdir(web_dir)
        with ThreadingHTTPServer(("", PORT), IVTVRequestHandler) as httpd:
            print(f"IVTV Clean Ad-Free Server running at http://localhost:{PORT}")
            if sys.stdout and hasattr(sys.stdout, 'flush'):
                try:
                    sys.stdout.flush()
                except Exception:
                    pass
            httpd.serve_forever()
    except Exception as e:
        import traceback
        traceback.print_exc()
        if sys.stderr and hasattr(sys.stderr, 'flush'):
            try:
                sys.stderr.flush()
            except Exception:
                pass
