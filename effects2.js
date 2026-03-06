import * as THREE from 'three';

/* ====================================================================
   Spectrum Ring — Circular EQ bars around the bass pulse
   Always active. Each bar = one frequency bucket mapped to a ring segment.
   ==================================================================== */

export class SpectrumRing {
    constructor(scene) {
        this.scene = scene;
        this.enabled = true;
        this.barCount = 64;
        this.bars = [];

        const radius = 2.8;

        for (let i = 0; i < this.barCount; i++) {
            const angle = (i / this.barCount) * Math.PI * 2;
            const geo = new THREE.BoxGeometry(0.08, 0.1, 0.08);
            const hue = i / this.barCount;
            const mat = new THREE.MeshBasicMaterial({
                color: new THREE.Color().setHSL(hue, 1.0, 0.55),
                transparent: true,
                opacity: 0.85,
            });

            const bar = new THREE.Mesh(geo, mat);
            bar.position.set(
                Math.cos(angle) * radius,
                Math.sin(angle) * radius,
                -5
            );
            bar.rotation.z = angle;
            this.scene.add(bar);
            this.bars.push(bar);
        }

        this._rotationOffset = 0;
    }

    update(audioData, dt) {
        if (!this.enabled) {
            this.bars.forEach(b => b.visible = false);
            return;
        }

        const freq = audioData.frequency;
        if (!freq) return;

        this._rotationOffset += dt * 0.15;
        const step = Math.floor(freq.length / this.barCount);

        for (let i = 0; i < this.barCount; i++) {
            const bar = this.bars[i];
            bar.visible = true;

            // Map frequency bucket to bar height
            const idx = Math.min(i * step, freq.length - 1);
            const value = freq[idx] / 255;

            const height = 0.15 + value * 2.5;
            bar.scale.y = height;

            // Color shift with intensity
            const hue = (i / this.barCount + this._rotationOffset * 0.3) % 1;
            bar.material.color.setHSL(hue, 0.9, 0.4 + value * 0.3);
            bar.material.opacity = 0.5 + value * 0.5;

            // Pulse outward slightly with intensity
            const angle = (i / this.barCount) * Math.PI * 2;
            const r = 2.8 + value * 0.5;
            bar.position.x = Math.cos(angle + this._rotationOffset) * r;
            bar.position.y = Math.sin(angle + this._rotationOffset) * r;
        }
    }

    dispose() {
        this.bars.forEach(b => {
            this.scene.remove(b);
            b.geometry.dispose();
            b.material.dispose();
        });
    }
}

/* ====================================================================
   WaveformTunnel — Concentric rings forming a tunnel that pulses
   Always active. Rings breathe in/out based on frequency bands.
   ==================================================================== */

export class WaveformTunnel {
    constructor(scene) {
        this.scene = scene;
        this.enabled = true;
        this.ringCount = 12;
        this.rings = [];

        for (let i = 0; i < this.ringCount; i++) {
            const geo = new THREE.RingGeometry(1.5 + i * 0.15, 1.55 + i * 0.15, 64);
            const mat = new THREE.MeshBasicMaterial({
                color: new THREE.Color().setHSL(0.55 + i * 0.03, 0.9, 0.5),
                transparent: true,
                opacity: 0.3,
                side: THREE.DoubleSide,
            });
            const ring = new THREE.Mesh(geo, mat);
            ring.position.z = -6 - i * 1.5;
            this.scene.add(ring);
            this.rings.push({ mesh: ring, baseZ: -6 - i * 1.5 });
        }
    }

    update(audioData, dt) {
        if (!this.enabled) {
            this.rings.forEach(r => r.mesh.visible = false);
            return;
        }

        const freq = audioData.frequency;
        if (!freq) return;

        const step = Math.floor(freq.length / this.ringCount);

        for (let i = 0; i < this.ringCount; i++) {
            const ring = this.rings[i];
            ring.mesh.visible = true;

            const idx = Math.min(i * step + 10, freq.length - 1);
            const value = freq[idx] / 255;

            // Scale based on frequency
            const scale = 1.0 + value * 2.0;
            ring.mesh.scale.set(scale, scale, 1);

            // Push rings forward/back with bass
            ring.mesh.position.z = ring.baseZ + audioData.bass * 1.5;

            // Rotate each ring slightly
            ring.mesh.rotation.z += dt * (0.1 + value * 0.5) * (i % 2 === 0 ? 1 : -1);

            // Color shift
            const hue = (0.55 + i * 0.04 + audioData.mid * 0.3) % 1;
            ring.mesh.material.color.setHSL(hue, 0.8, 0.35 + value * 0.3);
            ring.mesh.material.opacity = 0.15 + value * 0.45;
        }
    }

    dispose() {
        this.rings.forEach(r => {
            this.scene.remove(r.mesh);
            r.mesh.geometry.dispose();
            r.mesh.material.dispose();
        });
    }
}

/* ====================================================================
   FrequencyTerrain — Rippling grid mesh deformed by frequency data
   Always active. Creates a mountain-landscape-like surface.
   ==================================================================== */

export class FrequencyTerrain {
    constructor(scene) {
        this.scene = scene;
        this.enabled = true;

        this.gridSize = 64;
        const geo = new THREE.PlaneGeometry(12, 6, this.gridSize, this.gridSize);
        const mat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(0.1, 0.6, 1.0),
            wireframe: true,
            transparent: true,
            opacity: 0.5,
        });

        this.mesh = new THREE.Mesh(geo, mat);
        this.mesh.position.set(0, -3.5, -7);
        this.mesh.rotation.x = -Math.PI * 0.35;
        this.scene.add(this.mesh);

        this.positionAttr = this.mesh.geometry.attributes.position;
        // Store original Y values
        this.originalY = new Float32Array(this.positionAttr.count);
        for (let i = 0; i < this.positionAttr.count; i++) {
            this.originalY[i] = this.positionAttr.getY(i);
        }

        this._time = 0;
    }

    update(audioData, dt) {
        if (!this.enabled) {
            this.mesh.visible = false;
            return;
        }
        this.mesh.visible = true;
        this._time += dt;

        const freq = audioData.frequency;
        if (!freq) return;

        const cols = this.gridSize + 1;
        const rows = this.gridSize + 1;

        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const idx = row * cols + col;

                // Map column to frequency bin
                const freqIdx = Math.floor((col / cols) * freq.length * 0.5);
                const freqValue = freq[freqIdx] / 255;

                // Height = frequency value + subtle wave
                const wave = Math.sin(this._time * 2 + col * 0.3) * 0.1;
                const rowFade = 1.0 - Math.abs(row / rows - 0.5) * 1.5;
                const height = this.originalY[idx] + freqValue * 2.0 * Math.max(0, rowFade) + wave;

                this.positionAttr.setY(idx, height);
            }
        }

        this.positionAttr.needsUpdate = true;

        // Color shift with overall energy
        const hue = (0.55 + audioData.bass * 0.2) % 1;
        this.mesh.material.color.setHSL(hue, 0.8, 0.4 + audioData.mid * 0.2);
        this.mesh.material.opacity = 0.3 + audioData.bass * 0.4;
    }

    dispose() {
        this.scene.remove(this.mesh);
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}

/* ====================================================================
   AmbientField — Floating particles that drift and react to music
   Always active. Creates a starfield / firefly feel.
   ==================================================================== */

export class AmbientField {
    constructor(scene) {
        this.scene = scene;
        this.enabled = true;
        this.count = 300;

        this.positions = new Float32Array(this.count * 3);
        this.basePositions = new Float32Array(this.count * 3);
        this.sizes = new Float32Array(this.count);
        this.phases = new Float32Array(this.count); // random phase for each particle

        for (let i = 0; i < this.count; i++) {
            const i3 = i * 3;
            this.positions[i3] = (Math.random() - 0.5) * 18;
            this.positions[i3 + 1] = (Math.random() - 0.5) * 12;
            this.positions[i3 + 2] = -3 - Math.random() * 12;

            this.basePositions[i3] = this.positions[i3];
            this.basePositions[i3 + 1] = this.positions[i3 + 1];
            this.basePositions[i3 + 2] = this.positions[i3 + 2];

            this.sizes[i] = 0.3 + Math.random() * 0.5;
            this.phases[i] = Math.random() * Math.PI * 2;
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));

        const vertexShader = `
            attribute float size;
            varying float vSize;
            void main() {
                vSize = size;
                vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                gl_PointSize = size * (250.0 / -mvPosition.z);
                gl_Position = projectionMatrix * mvPosition;
            }
        `;
        const fragmentShader = `
            varying float vSize;
            void main() {
                float d = length(gl_PointCoord - vec2(0.5));
                if (d > 0.5) discard;
                float glow = 1.0 - smoothstep(0.0, 0.5, d);
                vec3 color = mix(vec3(0.3, 0.5, 1.0), vec3(0.8, 0.3, 1.0), vSize / 0.8);
                gl_FragColor = vec4(color, glow * 0.7);
            }
        `;

        this.material = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });

        this.points = new THREE.Points(geo, this.material);
        this.scene.add(this.points);

        this._time = 0;
    }

    update(audioData, dt) {
        if (!this.enabled) {
            this.points.visible = false;
            return;
        }
        this.points.visible = true;
        this._time += dt;

        const bass = audioData.bass;
        const mid = audioData.mid;
        const beat = audioData.beat;

        for (let i = 0; i < this.count; i++) {
            const i3 = i * 3;
            const phase = this.phases[i];

            // Gentle floating motion
            this.positions[i3] = this.basePositions[i3] +
                Math.sin(this._time * 0.5 + phase) * (0.3 + bass * 1.5);
            this.positions[i3 + 1] = this.basePositions[i3 + 1] +
                Math.cos(this._time * 0.3 + phase * 1.3) * (0.3 + mid * 1.0);
            this.positions[i3 + 2] = this.basePositions[i3 + 2] +
                Math.sin(this._time * 0.4 + phase * 0.7) * 0.5;

            // Size pulse on beat
            this.sizes[i] = 0.3 + Math.random() * 0.3 + (beat ? 0.6 : 0) + bass * 0.4;
        }

        this.points.geometry.attributes.position.needsUpdate = true;
        this.points.geometry.attributes.size.needsUpdate = true;
    }

    dispose() {
        this.scene.remove(this.points);
        this.points.geometry.dispose();
        this.material.dispose();
    }
}
