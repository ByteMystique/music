import { AudioEngine } from './audio.js';
import { Renderer } from './renderer.js';
import { BassPulse, HighPitchSparks, BeatRing } from './effects.js';
import { SpectrumRing, WaveformTunnel, FrequencyTerrain, AmbientField } from './effects2.js';

/* ====================================================================
   App — Wires audio ↔ renderer ↔ effects ↔ UI
   ==================================================================== */

class App {
    constructor() {
        this.audio = new AudioEngine();
        this.renderer = null;
        this.effects = {};
        this._songLoaded = false;
    }

    /* ---------------------------------------------------------------- */
    /*  Bootstrap                                                        */
    /* ---------------------------------------------------------------- */

    async init() {
        // --- UI bindings first (so clicks work immediately) ---
        this._bindUI();

        // --- Load song library ---
        this._loadSongLibrary();

        // --- Three.js renderer ---
        const canvas = document.getElementById('visualizer');
        this.renderer = new Renderer(canvas);

        // --- Effects ---
        const scene = this.renderer.scene;
        this.effects = {
            bass: new BassPulse(scene),
            sparks: new HighPitchSparks(scene),
            rings: new BeatRing(scene),
            spectrum: new SpectrumRing(scene),
            tunnel: new WaveformTunnel(scene),
            terrain: new FrequencyTerrain(scene),
            field: new AmbientField(scene),
        };

        // --- Render loop ---
        this.renderer.start((dt) => this._frame(dt));

        // --- Camera (non-blocking — runs in background) ---
        this._startCamera().catch((err) =>
            console.warn('Camera init failed:', err)
        );
    }

    /* ---------------------------------------------------------------- */
    /*  Song Library                                                      */
    /* ---------------------------------------------------------------- */

    async _loadSongLibrary() {
        const songList = document.getElementById('song-list');
        try {
            const res = await fetch('./songs.json');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const songs = await res.json();

            if (!songs.length) {
                songList.innerHTML = '<div class="song-loading">No songs available</div>';
                return;
            }

            songList.innerHTML = '';
            songs.forEach((song, i) => {
                const card = document.createElement('div');
                card.className = 'song-card';
                card.innerHTML = `
                    <div class="song-card-icon">🎵</div>
                    <div class="song-card-info">
                        <div class="song-card-title">${song.title}</div>
                        <div class="song-card-meta">${song.file.split('/').pop()}</div>
                    </div>
                    <div class="song-card-play">▶</div>
                `;
                card.addEventListener('click', () => {
                    this._loadSongFromURL(song.file, song.title);
                });
                songList.appendChild(card);
            });

            console.log(`[AR Visualizer] Loaded ${songs.length} songs from library`);
        } catch (err) {
            console.warn('[AR Visualizer] Could not load songs.json:', err);
            songList.innerHTML = '<div class="song-loading">Could not load song library</div>';
        }
    }

    _loadSongFromURL(url, title) {
        this.audio.loadURL(url);
        this.audio.play();
        this._songLoaded = true;
        this._showPlayer(title);
    }

    /* ---------------------------------------------------------------- */
    /*  Camera                                                           */
    /* ---------------------------------------------------------------- */

    async _startCamera() {
        const video = document.getElementById('camera-feed');
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false,
            });
            video.srcObject = stream;
            await video.play();
        } catch (err) {
            console.warn('Camera not available, using dark background.', err);
            video.style.background = 'linear-gradient(135deg, #0a0a1e, #1a0a2e)';
        }
    }

    /* ---------------------------------------------------------------- */
    /*  Per-frame                                                        */
    /* ---------------------------------------------------------------- */

    _frame(dt) {
        this.audio.update();

        const audioData = {
            bass: this.audio.getBassEnergy(),
            mid: this.audio.getMidEnergy(),
            high: this.audio.getHighEnergy(),
            beat: this.audio.getBeatDetected(),
            frequency: this.audio.getFrequencyData(),
        };

        for (const fx of Object.values(this.effects)) {
            fx.update(audioData, dt);
        }

        // Update seek bar & time display
        this._updateTimeUI();

        // Debug HUD — shows live audio values
        this._updateDebugHUD(audioData);
    }

    _updateDebugHUD(data) {
        let hud = document.getElementById('debug-hud');
        if (!hud) {
            hud = document.createElement('div');
            hud.id = 'debug-hud';
            hud.style.cssText = `
                position:fixed; top:16px; right:16px; z-index:200;
                padding:10px 14px; border-radius:10px;
                background:rgba(0,0,0,0.7); backdrop-filter:blur(10px);
                color:#fff; font:11px/1.6 monospace;
                pointer-events:none; min-width:160px;
            `;
            document.body.appendChild(hud);
        }
        const bar = (v) => {
            const n = Math.round(v * 20);
            return '█'.repeat(n) + '░'.repeat(20 - n);
        };
        hud.innerHTML =
            `🎵 BASS  ${bar(data.bass)} ${(data.bass).toFixed(2)}<br>` +
            `🎶 MID   ${bar(data.mid)} ${(data.mid).toFixed(2)}<br>` +
            `✨ HIGH  ${bar(data.high)} ${(data.high).toFixed(2)}<br>` +
            `💥 BEAT  ${data.beat ? '<span style="color:#22c55e">● HIT</span>' : '<span style="color:#555">○ ---</span>'}`;
    }

    /* ---------------------------------------------------------------- */
    /*  UI                                                               */
    /* ---------------------------------------------------------------- */

    _bindUI() {
        const fileInput = document.getElementById('file-input');
        const dropZone = document.getElementById('drop-zone');
        const welcome = document.getElementById('welcome-screen');
        const controls = document.getElementById('controls');
        const songInfo = document.getElementById('song-info');
        const songName = document.getElementById('song-name');
        const seekWrap = document.getElementById('seek-bar-wrap');
        const badge = document.getElementById('viz-badge');

        // --- File select ---
        dropZone.addEventListener('click', () => fileInput.click());

        fileInput.addEventListener('change', (e) => {
            if (e.target.files.length) this._loadSong(e.target.files[0]);
        });

        // --- Drag & drop ---
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('drag-over');
        });
        dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('drag-over');
            if (e.dataTransfer.files.length) this._loadSong(e.dataTransfer.files[0]);
        });

        // --- Play / Pause ---
        document.getElementById('btn-play').addEventListener('click', () => {
            this.audio.toggle();
            this._updatePlayBtn();
        });

        // --- Volume ---
        document.getElementById('volume-slider').addEventListener('input', (e) => {
            this.audio.setVolume(parseFloat(e.target.value));
        });

        // --- Seek ---
        const seekBar = document.getElementById('seek-bar');
        seekBar.addEventListener('input', (e) => {
            if (this.audio.audioElement) {
                this.audio.audioElement.currentTime =
                    (parseFloat(e.target.value) / 100) * this.audio.duration;
            }
        });

        // --- Effect toggles (generic for all effects) ---
        const effectMap = {
            'btn-bass': 'bass',
            'btn-sparks': 'sparks',
            'btn-rings': 'rings',
            'btn-spectrum': 'spectrum',
            'btn-tunnel': 'tunnel',
            'btn-terrain': 'terrain',
            'btn-field': 'field',
        };
        Object.entries(effectMap).forEach(([btnId, fxKey]) => {
            const btn = document.getElementById(btnId);
            if (btn) {
                btn.addEventListener('click', (e) => {
                    const fx = this.effects[fxKey];
                    if (fx) {
                        fx.enabled = !fx.enabled;
                        e.currentTarget.classList.toggle('active', fx.enabled);
                    }
                });
            }
        });

        // --- New song button ---
        document.getElementById('btn-new').addEventListener('click', () => {
            fileInput.click();
        });
    }

    _loadSong(file) {
        this.audio.loadFile(file);
        this.audio.play();
        this._songLoaded = true;

        const name = file.name.replace(/\.[^.]+$/, '');
        this._showPlayer(name);
    }

    _showPlayer(title) {
        document.getElementById('welcome-screen').classList.add('hidden');
        document.getElementById('controls').classList.add('visible');
        document.getElementById('song-info').classList.add('visible');
        document.getElementById('seek-bar-wrap').classList.add('visible');
        document.getElementById('viz-badge').classList.add('visible');
        document.getElementById('effects-tray').classList.add('visible');

        document.getElementById('song-name').textContent = title;
        this._updatePlayBtn();
    }

    _updatePlayBtn() {
        const btn = document.getElementById('btn-play');
        btn.textContent = this.audio.isPlaying ? '⏸' : '▶';
    }

    _updateTimeUI() {
        if (!this._songLoaded) return;
        const cur = this.audio.currentTime;
        const dur = this.audio.duration || 1;
        document.getElementById('seek-bar').value = (cur / dur) * 100;
        document.getElementById('song-time').textContent =
            `${this._fmt(cur)} / ${this._fmt(dur)}`;
    }

    _fmt(s) {
        if (!isFinite(s)) return '0:00';
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, '0')}`;
    }
}

/* ---- Boot ---- */
const app = new App();
app.init().catch(console.error);
