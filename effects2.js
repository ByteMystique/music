/* ====================================================================
   A-Frame Visual Effects — Part 2
   Components: spectrum-ring, waveform-tunnel, frequency-terrain, ambient-field

   These components create Three.js objects inside their entity's object3D.
   Audio data is read from the shared window.audioData each tick.
   ==================================================================== */

(function () {
    'use strict';
    var THREE = AFRAME.THREE;

    /* ================================================================
       spectrum-ring — Circular EQ bars arranged in a ring
       ================================================================ */
    AFRAME.registerComponent('spectrum-ring', {
        schema: {
            enabled: { type: 'boolean', default: true }
        },

        init: function () {
            this.barCount = 64;
            this.bars = [];
            var radius = 2.8;

            for (var i = 0; i < this.barCount; i++) {
                var angle = (i / this.barCount) * Math.PI * 2;
                var geo = new THREE.BoxGeometry(0.08, 0.1, 0.08);
                var hue = i / this.barCount;
                var mat = new THREE.MeshBasicMaterial({
                    color: new THREE.Color().setHSL(hue, 1.0, 0.55),
                    transparent: true,
                    opacity: 0.85
                });

                var bar = new THREE.Mesh(geo, mat);
                bar.position.set(
                    Math.cos(angle) * radius,
                    Math.sin(angle) * radius,
                    0
                );
                bar.rotation.z = angle;
                this.el.object3D.add(bar);
                this.bars.push(bar);
            }

            this._rotationOffset = 0;
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            var i;

            if (!this.data.enabled) {
                for (i = 0; i < this.bars.length; i++) { this.bars[i].visible = false; }
                return;
            }

            var freq = window.audioData.frequency;
            if (!freq) return;

            this._rotationOffset += dt * 0.15;
            var step = Math.floor(freq.length / this.barCount);

            for (i = 0; i < this.barCount; i++) {
                var bar = this.bars[i];
                bar.visible = true;

                // Map frequency bucket to bar height
                var idx = Math.min(i * step, freq.length - 1);
                var value = freq[idx] / 255;

                var height = 0.15 + value * 2.5;
                bar.scale.y = height;

                // Colour shift
                var hue = (i / this.barCount + this._rotationOffset * 0.3) % 1;
                bar.material.color.setHSL(hue, 0.9, 0.4 + value * 0.3);
                bar.material.opacity = 0.5 + value * 0.5;

                // Rotate the whole ring
                var angle = (i / this.barCount) * Math.PI * 2;
                var r = 2.8 + value * 0.5;
                bar.position.x = Math.cos(angle + this._rotationOffset) * r;
                bar.position.y = Math.sin(angle + this._rotationOffset) * r;
            }
        },

        remove: function () {
            for (var i = 0; i < this.bars.length; i++) {
                this.el.object3D.remove(this.bars[i]);
                this.bars[i].geometry.dispose();
                this.bars[i].material.dispose();
            }
        }
    });

    /* ================================================================
       waveform-tunnel — Concentric rings that pulse and form a tunnel
       ================================================================ */
    AFRAME.registerComponent('waveform-tunnel', {
        schema: {
            enabled: { type: 'boolean', default: true }
        },

        init: function () {
            this.ringCount = 12;
            this.rings = [];

            for (var i = 0; i < this.ringCount; i++) {
                var geo = new THREE.RingGeometry(1.5 + i * 0.15, 1.55 + i * 0.15, 64);
                var mat = new THREE.MeshBasicMaterial({
                    color: new THREE.Color().setHSL(0.55 + i * 0.03, 0.9, 0.5),
                    transparent: true,
                    opacity: 0.3,
                    side: THREE.DoubleSide
                });
                var ring = new THREE.Mesh(geo, mat);
                ring.position.z = -1 - i * 1.5;
                this.el.object3D.add(ring);
                this.rings.push({ mesh: ring, baseZ: -1 - i * 1.5 });
            }
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            var i;

            if (!this.data.enabled) {
                for (i = 0; i < this.rings.length; i++) { this.rings[i].mesh.visible = false; }
                return;
            }

            var freq = window.audioData.frequency;
            if (!freq) return;

            var step = Math.floor(freq.length / this.ringCount);

            for (i = 0; i < this.ringCount; i++) {
                var ring = this.rings[i];
                ring.mesh.visible = true;

                var idx = Math.min(i * step + 10, freq.length - 1);
                var value = freq[idx] / 255;

                // Scale based on frequency
                var scale = 1.0 + value * 2.0;
                ring.mesh.scale.set(scale, scale, 1);

                // Push rings with bass
                ring.mesh.position.z = ring.baseZ + window.audioData.bass * 1.5;

                // Alternate rotation direction
                ring.mesh.rotation.z += dt * (0.1 + value * 0.5) * (i % 2 === 0 ? 1 : -1);

                // Colour shift
                var hue = (0.55 + i * 0.04 + window.audioData.mid * 0.3) % 1;
                ring.mesh.material.color.setHSL(hue, 0.8, 0.35 + value * 0.3);
                ring.mesh.material.opacity = 0.15 + value * 0.45;
            }
        },

        remove: function () {
            for (var i = 0; i < this.rings.length; i++) {
                this.el.object3D.remove(this.rings[i].mesh);
                this.rings[i].mesh.geometry.dispose();
                this.rings[i].mesh.material.dispose();
            }
        }
    });

    /* ================================================================
       frequency-terrain — Wireframe grid deformed by frequency data
       ================================================================ */
    AFRAME.registerComponent('frequency-terrain', {
        schema: {
            enabled: { type: 'boolean', default: true }
        },

        init: function () {
            this.gridSize = 64;
            var geo = new THREE.PlaneGeometry(12, 6, this.gridSize, this.gridSize);
            var mat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(0.1, 0.6, 1.0),
                wireframe: true,
                transparent: true,
                opacity: 0.5
            });

            this.mesh = new THREE.Mesh(geo, mat);
            this.mesh.rotation.x = -Math.PI * 0.35;
            this.el.object3D.add(this.mesh);

            this.positionAttr = this.mesh.geometry.attributes.position;

            // Store original Y values
            this.originalY = new Float32Array(this.positionAttr.count);
            for (var i = 0; i < this.positionAttr.count; i++) {
                this.originalY[i] = this.positionAttr.getY(i);
            }

            this._time = 0;
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            if (!this.data.enabled) {
                this.mesh.visible = false;
                return;
            }
            this.mesh.visible = true;
            this._time += dt;

            var freq = window.audioData.frequency;
            if (!freq) return;

            var cols = this.gridSize + 1;
            var rows = this.gridSize + 1;

            for (var row = 0; row < rows; row++) {
                for (var col = 0; col < cols; col++) {
                    var idx = row * cols + col;

                    // Map column to frequency bin
                    var freqIdx = Math.floor((col / cols) * freq.length * 0.5);
                    var freqValue = freq[freqIdx] / 255;

                    // Height = frequency + subtle wave
                    var wave = Math.sin(this._time * 2 + col * 0.3) * 0.1;
                    var rowFade = 1.0 - Math.abs(row / rows - 0.5) * 1.5;
                    var height = this.originalY[idx] + freqValue * 2.0 * Math.max(0, rowFade) + wave;

                    this.positionAttr.setY(idx, height);
                }
            }

            this.positionAttr.needsUpdate = true;

            // Colour shift with energy
            var hue = (0.55 + window.audioData.bass * 0.2) % 1;
            this.mesh.material.color.setHSL(hue, 0.8, 0.4 + window.audioData.mid * 0.2);
            this.mesh.material.opacity = 0.3 + window.audioData.bass * 0.4;
        },

        remove: function () {
            this.el.object3D.remove(this.mesh);
            this.mesh.geometry.dispose();
            this.mesh.material.dispose();
        }
    });

    /* ================================================================
       ambient-field — Floating particles that drift and react to music
       ================================================================ */
    AFRAME.registerComponent('ambient-field', {
        schema: {
            enabled: { type: 'boolean', default: true }
        },

        init: function () {
            this.count = 300;

            this.positions = new Float32Array(this.count * 3);
            this.basePositions = new Float32Array(this.count * 3);
            this.sizes = new Float32Array(this.count);
            this.phases = new Float32Array(this.count);

            for (var i = 0; i < this.count; i++) {
                var i3 = i * 3;
                this.positions[i3]     = (Math.random() - 0.5) * 18;
                this.positions[i3 + 1] = (Math.random() - 0.5) * 12;
                this.positions[i3 + 2] = -3 - Math.random() * 12;

                this.basePositions[i3]     = this.positions[i3];
                this.basePositions[i3 + 1] = this.positions[i3 + 1];
                this.basePositions[i3 + 2] = this.positions[i3 + 2];

                this.sizes[i] = 0.3 + Math.random() * 0.5;
                this.phases[i] = Math.random() * Math.PI * 2;
            }

            var geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
            geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));

            var vertexShader = [
                'attribute float size;',
                'varying float vSize;',
                'void main() {',
                '  vSize = size;',
                '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
                '  gl_PointSize = size * (250.0 / -mvPosition.z);',
                '  gl_Position = projectionMatrix * mvPosition;',
                '}'
            ].join('\n');

            var fragmentShader = [
                'varying float vSize;',
                'void main() {',
                '  float d = length(gl_PointCoord - vec2(0.5));',
                '  if (d > 0.5) discard;',
                '  float glow = 1.0 - smoothstep(0.0, 0.5, d);',
                '  vec3 color = mix(vec3(0.3, 0.5, 1.0), vec3(0.8, 0.3, 1.0), vSize / 0.8);',
                '  gl_FragColor = vec4(color, glow * 0.7);',
                '}'
            ].join('\n');

            this.material = new THREE.ShaderMaterial({
                vertexShader: vertexShader,
                fragmentShader: fragmentShader,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            });

            this.points = new THREE.Points(geo, this.material);
            this.el.object3D.add(this.points);

            this._time = 0;
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            if (!this.data.enabled) {
                this.points.visible = false;
                return;
            }
            this.points.visible = true;
            this._time += dt;

            var bass = window.audioData.bass;
            var mid  = window.audioData.mid;
            var beat = window.audioData.beat;

            for (var i = 0; i < this.count; i++) {
                var i3 = i * 3;
                var phase = this.phases[i];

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

            // Hand / cursor attraction (position-based)
            var hp = window.handPositions;
            if (hp) {
                var attractors = [];
                if (hp.left) attractors.push(hp.left);
                if (hp.right) attractors.push(hp.right);
                if (hp.cursor) attractors.push(hp.cursor);
                var localHand = new THREE.Vector3();
                for (var h = 0; h < attractors.length; h++) {
                    localHand.copy(attractors[h]);
                    this.el.object3D.worldToLocal(localHand);
                    for (var j = 0; j < this.count; j++) {
                        var j3 = j * 3;
                        var dx = localHand.x - this.positions[j3];
                        var dy = localHand.y - this.positions[j3 + 1];
                        var dz = localHand.z - this.positions[j3 + 2];
                        var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                        if (dist < 4.0 && dist > 0.1) {
                            var strength = 1.0 - (dist / 4.0);
                            strength = strength * strength * 0.35;
                            this.positions[j3]     += dx * strength;
                            this.positions[j3 + 1] += dy * strength;
                            this.positions[j3 + 2] += dz * strength;
                        }
                    }
                }
            }

            this.points.geometry.attributes.position.needsUpdate = true;
            this.points.geometry.attributes.size.needsUpdate = true;
        },

        remove: function () {
            this.el.object3D.remove(this.points);
            this.points.geometry.dispose();
            this.material.dispose();
        }
    });

})();
