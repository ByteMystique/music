import { AudioEngine } from './audio.js';

/* ====================================================================
   App — Audio engine + UI wiring for A-Frame VR/AR Music Visualizer

   A-Frame handles the render loop and WebXR session management.
   This module:
     1. Creates the AudioEngine and exposes it as window.audioEngine
        so the audio-driver A-Frame component can pump data each frame.
     2. Wires up the 2D overlay UI (song picker, controls, seek, etc.).
     3. Toggles A-Frame component attributes for effect on/off buttons.
   ==================================================================== */

class App {
    constructor() {
        this.audio = new AudioEngine();
        this._songLoaded = false;
    }

    /* ---------------------------------------------------------------- */
    /*  Bootstrap                                                        */
    /* ---------------------------------------------------------------- */

    async init() {
        // Expose audio engine globally — the audio-driver A-Frame component reads this
        window.audioEngine = this.audio;

        // UI bindings
        this._bindUI();

        // Song library
        this._loadSongLibrary();

        // Camera feed (fallback for non-WebXR browsers)
        this._startCamera().catch((err) =>
            console.warn('Camera init failed:', err)
        );

        // Listen for VR/AR mode changes
        var scene = document.getElementById('aframe-scene');
        if (scene) {
            scene.addEventListener('enter-vr', function () {
                console.log('[Visualizer] Entered immersive VR/AR mode');
                // Hide camera feed in immersive mode (WebXR handles passthrough in AR)
                document.getElementById('camera-feed').style.display = 'none';
            });
            scene.addEventListener('exit-vr', function () {
                console.log('[Visualizer] Exited immersive mode');
                document.getElementById('camera-feed').style.display = '';
            });
        }

        // Start HUD update loop (runs outside A-Frame tick for 2D overlay)
        this._startHUDLoop();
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
            songs.forEach((song) => {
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

            console.log(`[Visualizer] Loaded ${songs.length} songs from library`);
        } catch (err) {
            console.warn('[Visualizer] Could not load songs.json:', err);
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
    /*  Camera (non-WebXR fallback)                                      */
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
    /*  HUD / time updates (via requestAnimationFrame, not A-Frame tick) */
    /* ---------------------------------------------------------------- */

    _startHUDLoop() {
        const loop = () => {
            requestAnimationFrame(loop);
            if (this._songLoaded) {
                this._updateTimeUI();
                this._updateDebugHUD(window.audioData);
            }
        };
        requestAnimationFrame(loop);
    }

    _updateDebugHUD(data) {
        if (!data) return;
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
            const n = Math.round((v || 0) * 20);
            return '█'.repeat(n) + '░'.repeat(20 - n);
        };
        hud.innerHTML =
            `🎵 BASS  ${bar(data.bass)} ${(data.bass || 0).toFixed(2)}<br>` +
            `🎶 MID   ${bar(data.mid)} ${(data.mid || 0).toFixed(2)}<br>` +
            `✨ HIGH  ${bar(data.high)} ${(data.high || 0).toFixed(2)}<br>` +
            `💥 BEAT  ${data.beat ? '<span style="color:#22c55e">● HIT</span>' : '<span style="color:#555">○ ---</span>'}`;
    }

    /* ---------------------------------------------------------------- */
    /*  UI Bindings                                                      */
    /* ---------------------------------------------------------------- */

    _bindUI() {
        const fileInput = document.getElementById('file-input');
        const dropZone = document.getElementById('drop-zone');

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

        // --- Effect toggles (toggle A-Frame component 'enabled' property) ---
        const effectMap = {
            'btn-bass':     { entity: '#fx-bass',     component: 'bass-pulse' },
            'btn-sparks':   { entity: '#fx-sparks',   component: 'high-sparks' },
            'btn-rings':    { entity: '#fx-rings',    component: 'beat-ring' },
            'btn-spectrum': { entity: '#fx-spectrum',  component: 'spectrum-ring' },
            'btn-tunnel':   { entity: '#fx-tunnel',   component: 'waveform-tunnel' },
            'btn-terrain':  { entity: '#fx-terrain',  component: 'frequency-terrain' },
            'btn-field':    { entity: '#fx-field',    component: 'ambient-field' },
        };

        Object.entries(effectMap).forEach(([btnId, { entity, component }]) => {
            const btn = document.getElementById(btnId);
            if (btn) {
                btn.addEventListener('click', (e) => {
                    const el = document.querySelector(entity);
                    if (!el) return;
                    const compData = el.getAttribute(component);
                    const currentlyEnabled = compData && compData.enabled !== undefined
                        ? compData.enabled
                        : true;
                    const newEnabled = !currentlyEnabled;
                    el.setAttribute(component, 'enabled', newEnabled);
                    e.currentTarget.classList.toggle('active', newEnabled);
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
