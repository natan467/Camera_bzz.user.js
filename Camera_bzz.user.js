// ==UserScript==
// @name         System Core - Camera Provider Pro (No Cache + Live FX)
// @namespace    https://viayoo.com/
// @version      13.1.1-LIVE
// @description  Instant media injection without cache or reload, with live pan, zoom, noise, and motion controls
// @author       System
// @match        *
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    if (window.__sys_cam_fx_live) return;
    window.__sys_cam_fx_live = true;

    const _config = {
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
        vendor: 'Apple Computer, Inc.'
    };

    const _controls = {
        offsetX: 0,
        offsetY: 0,
        zoom: 1.0,
        noise: 0.006,
        autoMotion: true,
        motionAmp: 1.0
    };

    const _hide = (fn, name) => {
        try {
            Object.defineProperty(fn, 'name', { value: name, configurable: true });
        } catch (e) {}

        const nativeString = `function ${name}() { [native code] }`;
        try {
            Object.defineProperty(fn, 'toString', {
                value: () => nativeString,
                configurable: true,
                enumerable: false,
                writable: true
            });
        } catch (e) {}
    };

    const applyStealth = () => {
        try {
            const nav = navigator;
            const props = {
                userAgent: _config.ua,
                appVersion: _config.ua.replace('Mozilla/', ''),
                platform: 'iPhone',
                vendor: _config.vendor,
                deviceMemory: 8,
                hardwareConcurrency: 6,
                maxTouchPoints: 5,
                languages: ['en-US', 'en', 'pt-BR', 'pt']
            };

            for (const [key, val] of Object.entries(props)) {
                try {
                    Object.defineProperty(nav, key, { get: () => val, configurable: true });
                } catch (e) {}
            }

            if (nav.webdriver) {
                try {
                    Object.defineProperty(nav, 'webdriver', { get: () => false, configurable: true });
                } catch (e) {}
            }
        } catch (e) {}
    };

    function createSilentAudioTrack() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return null;

            const ctx = new AudioCtx();
            if (ctx.state === 'suspended') {
                ctx.resume().catch(() => {});
            }

            const oscillator = ctx.createOscillator();
            const dst = ctx.createMediaStreamDestination();
            oscillator.connect(dst);
            oscillator.start();

            const track = dst.stream.getAudioTracks()[0] || null;
            if (track) track.enabled = false;
            return track;
        } catch (e) {
            return null;
        }
    }

    function drawNoiseLayer(ctx, width, height, intensity) {
        if (intensity <= 0.0001) return;

        const alpha = Math.min(0.25, intensity + Math.random() * intensity * 0.6);
        ctx.fillStyle = `rgba(128, 128, 128, ${alpha.toFixed(4)})`;
        ctx.fillRect(0, 0, width, height);

        const grainCount = Math.min(450, Math.floor(intensity * 28000));
        for (let i = 0; i < grainCount; i++) {
            const gx = (Math.random() * width) | 0;
            const gy = (Math.random() * height) | 0;
            const isLight = Math.random() > 0.5;
            const gAlpha = Math.min(0.35, intensity * 14 * Math.random());

            ctx.fillStyle = isLight
                ? `rgba(255, 255, 255, ${gAlpha.toFixed(3)})`
                : `rgba(0, 0, 0, ${gAlpha.toFixed(3)})`;
            ctx.fillRect(gx, gy, 2, 2);
        }
    }

    let _activeMediaEl = null;
    let _activeObjectUrl = null;
    let _activeIsVideo = false;
    let _stream = null;
    let _canvas = null;

    function clearPreviousMedia(keepUrl) {
        if (_activeMediaEl) {
            try {
                if (_activeMediaEl.tagName === 'VIDEO') {
                    _activeMediaEl.pause();
                    _activeMediaEl.removeAttribute('src');
                    _activeMediaEl.load();
                    _activeMediaEl.remove();
                } else if (_activeMediaEl.tagName === 'IMG') {
                    _activeMediaEl.src = '';
                }
            } catch (e) {}
            _activeMediaEl = null;
        }

        if (_activeObjectUrl && _activeObjectUrl !== keepUrl) {
            try {
                URL.revokeObjectURL(_activeObjectUrl);
            } catch (e) {}
            _activeObjectUrl = null;
        }
    }

    function hookMediaDevices(stream) {
        const getUserMediaMock = async function (constraints) {
            if (constraints && (constraints.video || constraints.audio)) {
                return stream;
            }
            throw new DOMException('Permission denied', 'NotAllowedError');
        };
        _hide(getUserMediaMock, 'getUserMedia');

        const enumerateDevicesMock = async function () {
            return [
                { kind: 'videoinput', label: 'FaceTime HD Camera', deviceId: 'default', groupId: 'default' },
                { kind: 'audioinput', label: 'Default Microphone', deviceId: 'default', groupId: 'default' }
            ];
        };
        _hide(enumerateDevicesMock, 'enumerateDevices');

        try {
            if (!navigator.mediaDevices) {
                navigator.mediaDevices = {};
            }
            navigator.mediaDevices.getUserMedia = getUserMediaMock;
            navigator.mediaDevices.enumerateDevices = enumerateDevicesMock;
            _hide(navigator.mediaDevices.getUserMedia, 'getUserMedia');
            _hide(navigator.mediaDevices.enumerateDevices, 'enumerateDevices');
        } catch (e) {}
    }

    async function _init_stream_(sourceUrl, isVideo) {
        if (!sourceUrl) return;

        clearPreviousMedia(sourceUrl);
        _activeIsVideo = Boolean(isVideo);
        _activeObjectUrl = sourceUrl;

        let mediaEl;

        if (_activeIsVideo) {
            mediaEl = document.createElement('video');
            mediaEl.src = sourceUrl;
            mediaEl.loop = true;
            mediaEl.muted = true;
            mediaEl.autoplay = true;
            mediaEl.setAttribute('playsinline', '');
            mediaEl.setAttribute('webkit-playsinline', '');
            mediaEl.crossOrigin = 'anonymous';
            mediaEl.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;';

            (document.body || document.documentElement).appendChild(mediaEl);

            try {
                await mediaEl.play();
            } catch (e) {
                window.addEventListener('touchstart', async () => {
                    try {
                        await mediaEl.play();
                    } catch (err) {}
                }, { once: true });
            }
        } else {
            mediaEl = new Image();
            mediaEl.decoding = 'sync';
            mediaEl.src = sourceUrl;
            await new Promise((resolve) => {
                if (mediaEl.complete) return resolve();
                mediaEl.onload = resolve;
                mediaEl.onerror = resolve;
            });
        }

        _activeMediaEl = mediaEl;

        if (_stream && _canvas) {
            hookMediaDevices(_stream);
            return;
        }

        const TARGET_WIDTH = 720;
        const TARGET_HEIGHT = 1280;

        const canvas = document.createElement('canvas');
        canvas.width = TARGET_WIDTH;
        canvas.height = TARGET_HEIGHT;
        _canvas = canvas;

        const ctx = canvas.getContext('2d', { alpha: false });

        let frameCount = 0;
        let lastDrawTime = 0;
        const frameInterval = 1000 / 30;

        const renderFrame = (now) => {
            requestAnimationFrame(renderFrame);
            if (now - lastDrawTime < frameInterval) return;
            lastDrawTime = now;

            const currentEl = _activeMediaEl;
            if (!currentEl) return;

            const mediaWidth = currentEl.videoWidth || currentEl.width || TARGET_WIDTH;
            const mediaHeight = currentEl.videoHeight || currentEl.height || TARGET_HEIGHT;

            const scale = Math.max(TARGET_WIDTH / mediaWidth, TARGET_HEIGHT / mediaHeight);
            const drawWidth = mediaWidth * scale;
            const drawHeight = mediaHeight * scale;
            const baseOffsetX = (TARGET_WIDTH - drawWidth) / 2;
            const baseOffsetY = (TARGET_HEIGHT - drawHeight) / 2;

            frameCount++;
            ctx.save();
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            const exposureGain = frameCount < 15 ? 0.7 + (frameCount / 15) * 0.3 : 1.0;

            let liveX = Math.cos(frameCount * 0.05) * 1.5;
            let liveY = Math.sin(frameCount * 0.05) * 1.5;
            let liveZoom = 1.0;

            if (!_activeIsVideo && _controls.autoMotion) {
                const amp = _controls.motionAmp;
                liveX = (Math.cos(frameCount * 0.05) * 2.2 + Math.sin(frameCount * 0.017) * 1.5) * amp;
                liveY = (Math.sin(frameCount * 0.05) * 2.2 + Math.cos(frameCount * 0.021) * 1.6) * amp;
                liveZoom = 1.0 + Math.sin(frameCount * 0.025) * 0.012 * amp;
            }

            const totalX = (canvas.width / 2) + liveX + _controls.offsetX;
            const totalY = (canvas.height / 2) + liveY + _controls.offsetY;
            const totalScale = Math.max(0.25, _controls.zoom) * liveZoom;

            ctx.translate(totalX, totalY);
            ctx.scale(totalScale, totalScale);
            ctx.translate(-canvas.width / 2, -canvas.height / 2);

            ctx.filter = `brightness(${exposureGain})`;
            try {
                ctx.drawImage(currentEl, baseOffsetX, baseOffsetY, drawWidth, drawHeight);
            } catch (e) {}
            ctx.restore();

            drawNoiseLayer(ctx, canvas.width, canvas.height, _controls.noise);
        };

        requestAnimationFrame(renderFrame);

        if (typeof canvas.captureStream !== 'function') return;
        const stream = canvas.captureStream(30);
        if (!stream) return;

        const silentAudio = createSilentAudioTrack();
        if (silentAudio) {
            try {
                stream.addTrack(silentAudio);
            } catch (e) {}
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
            videoTrack.getSettings = () => ({
                width: TARGET_WIDTH,
                height: TARGET_HEIGHT,
                frameRate: 30,
                facingMode: 'user',
                aspectRatio: TARGET_WIDTH / TARGET_HEIGHT,
                deviceId: 'default'
            });
            _hide(videoTrack.getSettings, 'getSettings');

            videoTrack.getCapabilities = () => ({
                aspectRatio: { max: TARGET_WIDTH, min: 0.01 },
                facingMode: ['user'],
                frameRate: { max: 30, min: 1 },
                height: { max: TARGET_HEIGHT, min: 1 },
                width: { max: TARGET_WIDTH, min: 1 }
            });
            _hide(videoTrack.getCapabilities, 'getCapabilities');

            videoTrack.applyConstraints = async () => Promise.resolve();
            _hide(videoTrack.applyConstraints, 'applyConstraints');
        }

        _stream = stream;
        hookMediaDevices(_stream);
    }

    const triggerMediaUpload = (dotEl) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*,video/*';

        input.onchange = async (ev) => {
            const file = ev.target.files && ev.target.files[0];
            if (!file) return;

            const isVideo = file.type.startsWith('video/');
            const objectUrl = URL.createObjectURL(file);

            if (dotEl) dotEl.style.background = '#34C759';
            await _init_stream_(objectUrl, isVideo);
            input.value = '';
        };

        input.click();
    };

    const injectUI = () => {
        if (document.getElementById('_sys_upload_btn')) return;

        const targetContainer = document.body || document.documentElement;
        if (!targetContainer) return;

        const hasMedia = Boolean(_activeMediaEl);

        const btn = document.createElement('div');
        btn.id = '_sys_upload_btn';
        btn.title = 'Carregar Mídia de Injeção';
        btn.style.cssText = 'position:fixed !important;bottom:25px !important;right:25px !important;width:44px !important;height:44px !important;background:rgba(0,0,0,0.7) !important;z-index:2147483647 !important;border-radius:50% !important;cursor:pointer !important;display:flex !important;align-items:center !important;justify-content:center !important;backdrop-filter:blur(8px) !important;border:1.5px solid rgba(255,255,255,0.4) !important;box-shadow:0 6px 16px rgba(0,0,0,0.4) !important;';

        const dot = document.createElement('div');
        dot.style.cssText = `width:16px !important;height:16px !important;background:${hasMedia ? '#34C759' : '#FF3B30'} !important;border-radius:50% !important;pointer-events:none !important;`;
        btn.appendChild(dot);

        btn.onclick = (e) => {
            e.stopPropagation();
            triggerMediaUpload(dot);
        };

        const panelToggle = document.createElement('div');
        panelToggle.id = '_sys_panel_toggle';
        panelToggle.textContent = 'FX';
        panelToggle.title = 'Ajustar Posição, Zoom, Ruído e Movimento ao Vivo';
        panelToggle.style.cssText = 'position:fixed !important;bottom:25px !important;right:78px !important;height:44px !important;padding:0 12px !important;background:rgba(0,0,0,0.72) !important;color:#fff !important;font-family:-apple-system,BlinkMacSystemFont,sans-serif !important;font-size:12px !important;font-weight:700 !important;letter-spacing:0.5px !important;z-index:2147483647 !important;border-radius:22px !important;cursor:pointer !important;display:flex !important;align-items:center !important;justify-content:center !important;backdrop-filter:blur(8px) !important;border:1.5px solid rgba(255,255,255,0.35) !important;box-shadow:0 6px 16px rgba(0,0,0,0.4) !important;user-select:none !important;';

        const panel = document.createElement('div');
        panel.id = '_sys_control_panel';
        panel.style.cssText = 'position:fixed !important;bottom:80px !important;right:25px !important;width:255px !important;background:rgba(15,15,18,0.92) !important;color:#f5f5f7 !important;font-family:-apple-system,BlinkMacSystemFont,sans-serif !important;font-size:12px !important;z-index:2147483647 !important;border-radius:14px !important;padding:12px !important;backdrop-filter:blur(12px) !important;border:1px solid rgba(255,255,255,0.2) !important;box-shadow:0 10px 28px rgba(0,0,0,0.6) !important;display:none !important;';

        panelToggle.onclick = (e) => {
            e.stopPropagation();
            panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
        };

        const makeRow = (labelText, min, max, step, initialVal, onInput) => {
            const wrap = document.createElement('div');
            wrap.style.cssText = 'margin-bottom:10px !important;';

            const top = document.createElement('div');
            top.style.cssText = 'display:flex !important;justify-content:space-between !important;margin-bottom:4px !important;font-size:11px !important;';

            const lbl = document.createElement('span');
            lbl.textContent = labelText;

            const valSpan = document.createElement('span');
            valSpan.textContent = step < 0.01 ? Number(initialVal).toFixed(3) : String(initialVal);
            valSpan.style.cssText = 'color:#64d2ff !important;font-weight:600 !important;';

            const slider = document.createElement('input');
            slider.type = 'range';
            slider.min = String(min);
            slider.max = String(max);
            slider.step = String(step);
            slider.value = String(initialVal);
            slider.style.cssText = 'width:100% !important;accent-color:#34C759 !important;cursor:pointer !important;margin:0 !important;';

            slider.oninput = (ev) => {
                ev.stopPropagation();
                const num = parseFloat(slider.value);
                valSpan.textContent = step < 0.01 ? num.toFixed(3) : String(num);
                onInput(num);
            };

            top.appendChild(lbl);
            top.appendChild(valSpan);
            wrap.appendChild(top);
            wrap.appendChild(slider);
            return { wrap, slider, valSpan };
        };

        const titleBar = document.createElement('div');
        titleBar.textContent = 'Controle ao Vivo';
        titleBar.style.cssText = 'font-weight:700 !important;font-size:12px !important;margin-bottom:10px !important;padding-bottom:6px !important;border-bottom:1px solid rgba(255,255,255,0.12) !important;';
        panel.appendChild(titleBar);

        const xCtrl = makeRow('Lados (Esq / Dir)', -220, 220, 2, _controls.offsetX, (v) => {
            _controls.offsetX = v;
        });

        const yCtrl = makeRow('Cima / Baixo', -320, 320, 2, _controls.offsetY, (v) => {
            _controls.offsetY = v;
        });

        const zoomCtrl = makeRow('Zoom', 0.5, 2.5, 0.05, _controls.zoom, (v) => {
            _controls.zoom = v;
        });

        const noiseCtrl = makeRow('Ruído', 0, 0.06, 0.001, _controls.noise, (v) => {
            _controls.noise = v;
        });

        const motionCtrl = makeRow('Movimento ao Vivo', 0, 3, 0.1, _controls.motionAmp, (v) => {
            _controls.motionAmp = v;
            _controls.autoMotion = v > 0;
        });

        panel.appendChild(xCtrl.wrap);
        panel.appendChild(yCtrl.wrap);
        panel.appendChild(zoomCtrl.wrap);
        panel.appendChild(noiseCtrl.wrap);
        panel.appendChild(motionCtrl.wrap);

        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.textContent = 'Centralizar / Resetar';
        resetBtn.style.cssText = 'width:100% !important;padding:6px 8px !important;border-radius:8px !important;border:1px solid rgba(255,255,255,0.2) !important;background:rgba(255,255,255,0.1) !important;color:#fff !important;font-size:11px !important;font-weight:600 !important;cursor:pointer !important;';
        resetBtn.onclick = (e) => {
            e.stopPropagation();
            _controls.offsetX = 0;
            _controls.offsetY = 0;
            _controls.zoom = 1.0;
            _controls.noise = 0.006;
            _controls.motionAmp = 1.0;
            _controls.autoMotion = true;

            xCtrl.slider.value = '0';
            xCtrl.valSpan.textContent = '0';
            yCtrl.slider.value = '0';
            yCtrl.valSpan.textContent = '0';
            zoomCtrl.slider.value = '1';
            zoomCtrl.valSpan.textContent = '1';
            noiseCtrl.slider.value = '0.006';
            noiseCtrl.valSpan.textContent = '0.006';
            motionCtrl.slider.value = '1';
            motionCtrl.valSpan.textContent = '1';
        };
        panel.appendChild(resetBtn);

        targetContainer.appendChild(btn);
        targetContainer.appendChild(panelToggle);
        targetContainer.appendChild(panel);
    };

    applyStealth();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectUI, { once: true });
    } else {
        injectUI();
    }

    const observer = new MutationObserver(() => {
        if (!document.getElementById('_sys_upload_btn')) {
            injectUI();
        }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
})();
