import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';

/**
 * Renderer — Three.js scene with transparent background (camera feed shows through).
 * Manages the animation loop and post-processing (bloom).
 */
export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;

        this.renderer = new THREE.WebGLRenderer({
            canvas,
            alpha: true,
            antialias: true,
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setClearColor(0x000000, 0);

        this.scene = new THREE.Scene();

        this.camera = new THREE.PerspectiveCamera(
            60,
            window.innerWidth / window.innerHeight,
            0.1,
            100
        );
        this.camera.position.set(0, 0, 0);

        // Ambient light so objects aren't in total darkness
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.6));

        // Post-processing — subtle bloom for glow effects
        this.composer = new EffectComposer(this.renderer);
        this.composer.addPass(new RenderPass(this.scene, this.camera));

        const bloom = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            1.2,   // strength
            0.4,   // radius
            0.2    // threshold
        );
        this.composer.addPass(bloom);

        // Resize handler
        this._onResize = () => {
            const w = window.innerWidth;
            const h = window.innerHeight;
            this.camera.aspect = w / h;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(w, h);
            this.composer.setSize(w, h);
        };
        window.addEventListener('resize', this._onResize);

        this.clock = new THREE.Clock();
        this._animating = false;
        this._onFrame = null;
    }

    /** Start the render loop. onFrame(dt) is invoked each frame. */
    start(onFrame) {
        this._onFrame = onFrame;
        this._animating = true;
        this._loop();
    }

    stop() {
        this._animating = false;
    }

    _loop() {
        if (!this._animating) return;
        requestAnimationFrame(() => this._loop());
        const dt = this.clock.getDelta();
        if (this._onFrame) this._onFrame(dt);
        this.composer.render();
    }

    dispose() {
        this.stop();
        window.removeEventListener('resize', this._onResize);
        this.renderer.dispose();
    }
}
