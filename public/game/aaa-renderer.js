/* POLY MILITIA — WebGL2 post-processing renderer.
 * Keeps the original Canvas2D game renderer as the authoritative scene and
 * composites a screen-space material/lighting pipeline over it. This keeps
 * collisions, movement, weapons, AI and all gameplay code unchanged.
 */
(function () {
  'use strict';

  const SHADERS = window.AAAShaders;

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) || 'Unknown shader compilation error';
      gl.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  }

  function createProgram(gl, vertexSource, fragmentSource) {
    const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) || 'Unknown WebGL program link error';
      gl.deleteProgram(program);
      throw new Error(message);
    }
    return program;
  }

  function uniform(gl, program, name) {
    return gl.getUniformLocation(program, name);
  }

  function makeEnvironmentMap(width, height) {
    // Procedural equirectangular HDRI-style studio environment. Radiance is
    // stored in a 4x range and decoded in the lighting shader.
    const pixels = new Uint8Array(width * height * 4);
    const clamp01 = (v) => Math.max(0, Math.min(1, v));
    const smooth = (a, b, x) => {
      const t = clamp01((x - a) / (b - a));
      return t * t * (3 - 2 * t);
    };

    for (let y = 0; y < height; y++) {
      const latitude = (y / (height - 1)) * Math.PI;
      const vertical = Math.cos(latitude);
      const horizon = Math.exp(-Math.pow((vertical - 0.03) / 0.27, 2));
      for (let x = 0; x < width; x++) {
        const longitude = (x / width) * Math.PI * 2;
        const sunLongitude = 1.16;
        let angular = Math.abs(longitude - sunLongitude);
        angular = Math.min(angular, Math.PI * 2 - angular);
        const sunDistance = Math.sqrt(
          Math.pow(angular * Math.cos(latitude), 2) +
          Math.pow(latitude - 1.18, 2)
        );
        const sunDisk = Math.exp(-Math.pow(sunDistance / 0.035, 2)) * 10.0;
        const sunHalo = Math.exp(-Math.pow(sunDistance / 0.19, 2)) * 1.4;
        const upper = smooth(-0.12, 0.9, vertical);
        const lower = smooth(0.08, -0.7, vertical);

        let r = 0.035 + upper * 0.16 + horizon * 0.30 + lower * 0.035;
        let g = 0.075 + upper * 0.27 + horizon * 0.22 + lower * 0.055;
        let b = 0.13 + upper * 0.48 + horizon * 0.18 + lower * 0.075;

        const warm = sunHalo + sunDisk;
        r += warm * 1.0;
        g += warm * 0.67;
        b += warm * 0.34;

        // A soft cool fill-card on the opposite side gives glossy surfaces a
        // second reflection lobe instead of a single hard hotspot.
        const fillDistance = Math.abs(angular - 2.25);
        const fill = Math.exp(-Math.pow(fillDistance / 0.42, 2)) *
                     Math.exp(-Math.pow((vertical + 0.02) / 0.43, 2)) * 0.7;
        r += fill * 0.20;
        g += fill * 0.48;
        b += fill * 0.72;

        const index = (y * width + x) * 4;
        pixels[index] = Math.round(clamp01(r / 4.0) * 255);
        pixels[index + 1] = Math.round(clamp01(g / 4.0) * 255);
        pixels[index + 2] = Math.round(clamp01(b / 4.0) * 255);
        pixels[index + 3] = 255;
      }
    }
    return pixels;
  }

  class AAARenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = null;
      this.active = false;
      this.historyValid = false;
      this.historyIndex = 0;
      this.sceneIndex = 0;
      this.previousSceneIndex = 0;
      this.width = 0;
      this.height = 0;
      this.sourceWidth = 0;
      this.sourceHeight = 0;
      this.frameCount = 0;
      this.lastRenderTime = 0;
      this.debugErrors = !!window.__POLY_MILITIA_AAA_DEBUG__;
      this.frameErrors = [];
      this.initErrors = [];
      this.maxPixels = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
        ? 1050000
        : 1850000;
      // Upload a GPU-budgeted downsample instead of the full DPR canvas.
      // This keeps texSubImage2D dimensions aligned with the adaptive targets.
      this.downsampleCanvas = document.createElement('canvas');
      this.downsampleContext = this.downsampleCanvas.getContext('2d', {
        alpha: false,
        desynchronized: true
      });

      this.canvas.style.display = 'none';
      this.canvas.style.pointerEvents = 'none';
      this.canvas.setAttribute('aria-hidden', 'true');

      try {
        if (!SHADERS) throw new Error('AAA shader bundle was not loaded.');
        const gl = canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: false,
          powerPreference: 'high-performance'
        });
        if (!gl) throw new Error('WebGL2 is unavailable in this browser.');
        this.gl = gl;
        this.initialize();
        this.active = true;
        this.canvas.style.display = 'block';
        this.canvas.style.position = 'fixed';
        this.canvas.style.inset = '0';
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';
        this.canvas.style.zIndex = '2';
        this.canvas.style.pointerEvents = 'none';
        this.canvas.addEventListener('webglcontextlost', (event) => {
          event.preventDefault();
          this.active = false;
          this.canvas.style.display = 'none';
          console.warn('[Poly Militia AAA] WebGL context lost; using the original Canvas2D renderer.');
        });
      } catch (error) {
        this.deactivate(error);
      }
    }

    deactivate(error) {
      this.active = false;
      this.error = String(error && (error.stack || error.message) || error);
      this.canvas.style.display = 'none';
      console.warn('[Poly Militia AAA] Falling back to the original Canvas2D renderer:', error);
    }

    captureErrors(phase, destination) {
      if (!this.debugErrors || !this.gl) return;
      const errors = destination || this.frameErrors;
      let code = this.gl.getError();
      while (code !== this.gl.NO_ERROR && errors.length < 32) {
        errors.push({ phase, code });
        code = this.gl.getError();
      }
    }

    initialize() {
      const gl = this.gl;
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);

      this.materialProgram = createProgram(gl, SHADERS.fullscreenVertex, SHADERS.materialFragment);
      this.postProgram = createProgram(gl, SHADERS.fullscreenVertex, SHADERS.postFragment);
      this.presentProgram = createProgram(gl, SHADERS.fullscreenVertex, SHADERS.presentFragment);
      this.materialUniforms = {
        scene: uniform(gl, this.materialProgram, 'uScene'),
        texel: uniform(gl, this.materialProgram, 'uTexel')
      };
      this.presentUniforms = {
        frame: uniform(gl, this.presentProgram, 'uFrame')
      };
      this.postUniforms = {
        scene: uniform(gl, this.postProgram, 'uScene'),
        material: uniform(gl, this.postProgram, 'uMaterial'),
        history: uniform(gl, this.postProgram, 'uHistory'),
        previousScene: uniform(gl, this.postProgram, 'uPreviousScene'),
        environment: uniform(gl, this.postProgram, 'uEnvironment'),
        texel: uniform(gl, this.postProgram, 'uTexel'),
        time: uniform(gl, this.postProgram, 'uTime'),
        delta: uniform(gl, this.postProgram, 'uDelta'),
        exposure: uniform(gl, this.postProgram, 'uExposure'),
        historyValid: uniform(gl, this.postProgram, 'uHistoryValid')
      };

      this.materialTexture = gl.createTexture();
      this.sceneTextures = [gl.createTexture(), gl.createTexture()];
      this.historyTextures = [gl.createTexture(), gl.createTexture()];
      this.historyFramebuffers = [gl.createFramebuffer(), gl.createFramebuffer()];
      this.environmentTexture = gl.createTexture();
      this.materialFramebuffer = gl.createFramebuffer();

      this.configureTexture(this.environmentTexture, gl.LINEAR_MIPMAP_LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, this.environmentTexture);
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA, 256, 128, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, makeEnvironmentMap(256, 128)
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      this.captureErrors('environment map generation', this.initErrors);

      this.configureTexture(this.materialTexture, gl.LINEAR);
      this.sceneTextures.forEach((texture) => this.configureTexture(texture, gl.LINEAR));
      this.historyTextures.forEach((texture) => this.configureTexture(texture, gl.LINEAR));

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.materialFramebuffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D,
        this.materialTexture, 0
      );
      // Texture storage is allocated by resize() after the constructor has
      // measured the source canvas. Check completeness after that allocation.

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.bindVertexArray(this.vao);
    }

    configureTexture(texture, filter) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER,
        filter === gl.LINEAR_MIPMAP_LINEAR ? gl.LINEAR : filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    allocateTargets(sourceWidth, sourceHeight) {
      const gl = this.gl;
      this.sourceWidth = sourceWidth;
      this.sourceHeight = sourceHeight;

      const requestedPixels = sourceWidth * sourceHeight;
      const scale = Math.min(1, Math.sqrt(this.maxPixels / Math.max(1, requestedPixels)));
      this.width = Math.max(1, Math.round(sourceWidth * scale));
      this.height = Math.max(1, Math.round(sourceHeight * scale));

      this.canvas.width = this.width;
      this.canvas.height = this.height;
      this.downsampleCanvas.width = this.width;
      this.downsampleCanvas.height = this.height;
      this.downsampleContext.imageSmoothingEnabled = true;
      this.downsampleContext.imageSmoothingQuality = 'high';

      const allocate = (texture) => {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(
          gl.TEXTURE_2D, 0, gl.RGBA, this.width, this.height, 0,
          gl.RGBA, gl.UNSIGNED_BYTE, null
        );
      };

      allocate(this.materialTexture);
      this.sceneTextures.forEach(allocate);
      this.historyTextures.forEach(allocate);
      this.captureErrors('render target texture allocation', this.initErrors);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.materialFramebuffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D,
        this.materialTexture, 0
      );
      const materialStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (materialStatus !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        throw new Error('WebGL material buffer is incomplete after allocation: ' + materialStatus);
      }
      this.captureErrors('material framebuffer setup', this.initErrors);

      this.historyFramebuffers.forEach((framebuffer, index) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D,
          this.historyTextures[index], 0
        );
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          throw new Error('WebGL history framebuffer ' + index + ' is incomplete: ' + status);
        }
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.captureErrors('temporal history framebuffer setup', this.initErrors);
      gl.viewport(0, 0, this.width, this.height);
      this.historyValid = false;
      this.historyIndex = 0;
      this.sceneIndex = 0;
      this.previousSceneIndex = 0;
    }

    resize(sourceWidth, sourceHeight) {
      if (!this.active || !sourceWidth || !sourceHeight) return;
      if (sourceWidth === this.sourceWidth && sourceHeight === this.sourceHeight) return;
      try {
        this.allocateTargets(sourceWidth, sourceHeight);
      } catch (error) {
        this.deactivate(error);
      }
    }

    bindTexture(unit, texture) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    }

    render(sourceCanvas, frameInfo) {
      if (!this.active || !this.gl || !sourceCanvas) return;
      const gl = this.gl;
      const sourceWidth = sourceCanvas.width;
      const sourceHeight = sourceCanvas.height;
      if (!sourceWidth || !sourceHeight) return;

      if (sourceWidth !== this.sourceWidth || sourceHeight !== this.sourceHeight) {
        this.resize(sourceWidth, sourceHeight);
        if (!this.active) return;
      }

      const started = performance.now();
      // Keep debug errors for the full smoke-test session; don't lose a one-frame fault.
      const currentSceneIndex = this.sceneIndex;
      const previousSceneIndex = this.historyValid
        ? this.previousSceneIndex
        : currentSceneIndex;
      const nextHistoryIndex = 1 - this.historyIndex;
      const dt = Math.min(0.05, Math.max(0.001, Number(frameInfo && frameInfo.dt) || 1 / 60));
      const time = Number(frameInfo && frameInfo.time) || 0;

      gl.bindVertexArray(this.vao);
      this.downsampleContext.setTransform(1, 0, 0, 1, 0, 0);
      this.downsampleContext.clearRect(0, 0, this.width, this.height);
      this.downsampleContext.drawImage(sourceCanvas, 0, 0, this.width, this.height);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      this.bindTexture(0, this.sceneTextures[currentSceneIndex]);
      gl.texSubImage2D(
        gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.downsampleCanvas
      );
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      this.captureErrors('scene texture upload');

      // Pass 1: derive screen-space normal, roughness and metallic maps.
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.materialFramebuffer);
      gl.viewport(0, 0, this.width, this.height);
      gl.useProgram(this.materialProgram);
      // Do not leave the material render target bound as a sampled texture
      // while writing into it on the next frame (WebGL feedback-loop guard).
      this.bindTexture(1, null);
      this.bindTexture(0, this.sceneTextures[currentSceneIndex]);
      gl.uniform1i(this.materialUniforms.scene, 0);
      gl.uniform2f(this.materialUniforms.texel, 1 / this.width, 1 / this.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.captureErrors('material normal roughness pass');

      // Pass 2: environment lighting, screen-space reflections/AO, bloom,
      // motion blur, temporal accumulation and the filmic output transform.
      // Render directly into the alternate history target, then present it.
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.historyFramebuffers[nextHistoryIndex]);
      gl.viewport(0, 0, this.width, this.height);
      gl.useProgram(this.postProgram);

      this.bindTexture(0, this.sceneTextures[currentSceneIndex]);
      this.bindTexture(1, this.materialTexture);
      this.bindTexture(2, this.historyTextures[this.historyIndex]);
      this.bindTexture(3, this.sceneTextures[previousSceneIndex]);
      this.bindTexture(4, this.environmentTexture);

      gl.uniform1i(this.postUniforms.scene, 0);
      gl.uniform1i(this.postUniforms.material, 1);
      gl.uniform1i(this.postUniforms.history, 2);
      gl.uniform1i(this.postUniforms.previousScene, 3);
      gl.uniform1i(this.postUniforms.environment, 4);
      gl.uniform2f(this.postUniforms.texel, 1 / this.width, 1 / this.height);
      gl.uniform1f(this.postUniforms.time, time);
      gl.uniform1f(this.postUniforms.delta, dt);
      gl.uniform1f(this.postUniforms.exposure, 1.02);
      gl.uniform1f(this.postUniforms.historyValid, this.historyValid ? 1 : 0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.captureErrors('final postprocess pass');

      // Present the resolved history target into the visible canvas. The
      // previous history texture remains untouched for the next TAA sample.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      gl.useProgram(this.presentProgram);
      this.bindTexture(0, this.historyTextures[nextHistoryIndex]);
      gl.uniform1i(this.presentUniforms.frame, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.captureErrors('final present pass');

      this.historyIndex = nextHistoryIndex;
      this.previousSceneIndex = currentSceneIndex;
      this.sceneIndex = 1 - currentSceneIndex;
      this.historyValid = true;
      this.frameCount++;

      // Keep the visible WebGL layer opaque and let pointer input pass through
      // to the original Canvas2D surface beneath it.
      if (this.canvas.style.display !== 'block') this.canvas.style.display = 'block';
      gl.flush();

      const elapsed = performance.now() - started;
      this.lastRenderTime = elapsed;
    }
  }

  window.AAARenderer = AAARenderer;
})();
