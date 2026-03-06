/**
 * AudioEngine — Real-time audio analysis using the Web Audio API.
 *
 * Provides per-frame accessors for bass / mid / high energy and beat detection.
 */
export class AudioEngine {
    constructor() {
        this.ctx = null;
        this.analyser = null;
        this.source = null;
        this.audioElement = null;
        this.frequencyData = null;
        this.timeDomainData = null;
        this.isPlaying = false;

        // Beat detection state
        this._energyHistory = [];
        this._historyLength = 30; // ~0.5 second window at 60 fps (more responsive)
        this._beatCooldown = 0;
        this._beatThreshold = 1.25; // lower = more sensitive

        // FFT bins
        this.fftSize = 2048;
    }

    /* ------------------------------------------------------------------ */
    /*  Lifecycle                                                          */
    /* ------------------------------------------------------------------ */

    /** Initialise the AudioContext (must be called from a user gesture). */
    init() {
        if (this.ctx) return;
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = this.fftSize;
        this.analyser.smoothingTimeConstant = 0.55; // lower = more reactive to transients
        this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
        this.timeDomainData = new Uint8Array(this.analyser.frequencyBinCount);
    }

    /**
     * Load an audio file (File or Blob) and wire it through the analyser.
     * @param {File} file
     */
    loadFile(file) {
        this.init();
        this._teardown();

        this.audioElement = new Audio();
        this.audioElement.crossOrigin = 'anonymous';
        this.audioElement.src = URL.createObjectURL(file);

        this._wireSource();
    }

    /**
     * Load audio from a URL (for server-hosted songs).
     * @param {string} url
     */
    loadURL(url) {
        this.init();
        this._teardown();

        this.audioElement = new Audio();
        this.audioElement.crossOrigin = 'anonymous';
        this.audioElement.src = url;

        this._wireSource();
    }

    /** Tear down previous audio source. */
    _teardown() {
        if (this.source) {
            this.source.disconnect();
        }
        if (this.audioElement) {
            this.audioElement.pause();
            if (this.audioElement.src.startsWith('blob:')) {
                URL.revokeObjectURL(this.audioElement.src);
            }
        }
    }

    /** Connect the audio element to the analyser graph. */
    _wireSource() {
        this.source = this.ctx.createMediaElementSource(this.audioElement);
        this.source.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);

        // Reset beat detection
        this._energyHistory = [];
        this._beatCooldown = 0;
    }

    play() {
        if (!this.audioElement) return;
        if (this.ctx.state === 'suspended') this.ctx.resume();
        this.audioElement.play();
        this.isPlaying = true;
    }

    pause() {
        if (!this.audioElement) return;
        this.audioElement.pause();
        this.isPlaying = false;
    }

    toggle() {
        this.isPlaying ? this.pause() : this.play();
    }

    setVolume(v) {
        if (this.audioElement) this.audioElement.volume = Math.max(0, Math.min(1, v));
    }

    get currentTime() {
        return this.audioElement ? this.audioElement.currentTime : 0;
    }

    get duration() {
        return this.audioElement ? this.audioElement.duration : 0;
    }

    /* ------------------------------------------------------------------ */
    /*  Per-frame analysis                                                 */
    /* ------------------------------------------------------------------ */

    /** Call once per frame before reading any energy values. */
    update() {
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(this.frequencyData);
        this.analyser.getByteTimeDomainData(this.timeDomainData);
    }

    /** Helper: average amplitude in a bin range (0-255 scale → 0-1). */
    _avgRange(start, end) {
        if (!this.frequencyData) return 0;
        const nyquist = this.ctx.sampleRate / 2;
        const binHz = nyquist / this.analyser.frequencyBinCount;
        const lo = Math.floor(start / binHz);
        const hi = Math.min(Math.ceil(end / binHz), this.frequencyData.length - 1);
        let sum = 0;
        let count = 0;
        for (let i = lo; i <= hi; i++) {
            sum += this.frequencyData[i];
            count++;
        }
        return count > 0 ? sum / count / 255 : 0;
    }

    /** 20-250 Hz */
    getBassEnergy() {
        return this._avgRange(20, 250);
    }

    /** 250-2000 Hz */
    getMidEnergy() {
        return this._avgRange(250, 2000);
    }

    /** 2000-20000 Hz */
    getHighEnergy() {
        return this._avgRange(2000, 20000);
    }

    /** Overall energy (used for beat detection). */
    getOverallEnergy() {
        if (!this.frequencyData) return 0;
        let sum = 0;
        for (let i = 0; i < this.frequencyData.length; i++) sum += this.frequencyData[i];
        return sum / this.frequencyData.length / 255;
    }

    /**
     * Simple onset / beat detection.
     * Returns true when overall energy spikes above rolling average × threshold.
     */
    getBeatDetected() {
        const energy = this.getOverallEnergy();
        this._energyHistory.push(energy);
        if (this._energyHistory.length > this._historyLength) this._energyHistory.shift();

        if (this._beatCooldown > 0) {
            this._beatCooldown--;
            return false;
        }

        const avg =
            this._energyHistory.reduce((a, b) => a + b, 0) / this._energyHistory.length;

        if (energy > avg * this._beatThreshold && energy > 0.04) {
            this._beatCooldown = 5; // ~83 ms cooldown at 60 fps
            return true;
        }
        return false;
    }

    /** Raw frequency data (Uint8Array). */
    getFrequencyData() {
        return this.frequencyData;
    }
}
