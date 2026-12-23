import { registerTtsProvider, saveTtsProviderSettings } from '../../tts/index.js';

/**
 * Streaming TTS provider for the local Qwen3-TTS 1.7B WebSocket bridge.
 * generateTts is an async generator: every chunk yielded is enqueued by
 * SillyTavern's built-in audio job queue as soon as it arrives, giving real
 * chunk-by-chunk playback instead of waiting for the entire WAV.
 */
const DEFAULT_HOST = (typeof location !== 'undefined' && location.hostname && location.hostname !== 'localhost')
    ? location.hostname
    : '127.0.0.1';

class Qwen3TTSStreamProvider {
    settings;
    voices = [];
    separator = '。';

    defaultSettings = {
        ws_endpoint: `ws://${DEFAULT_HOST}:8005/ws/tts`,
        http_endpoint: `http://${DEFAULT_HOST}:8005`,
        speaker: 'aiden',
        instruct: '',
        max_chars: 32,
    };

    get settingsHtml() {
        return `
        <label for="qwen3_ws_endpoint">WebSocket Endpoint:</label>
        <input id="qwen3_ws_endpoint" type="text" class="text_pole" value="${this.defaultSettings.ws_endpoint}" placeholder="ws://192.168.x.x:8005/ws/tts" />
        <label for="qwen3_http_endpoint">HTTP Endpoint (voices):</label>
        <input id="qwen3_http_endpoint" type="text" class="text_pole" value="${this.defaultSettings.http_endpoint}" placeholder="http://192.168.x.x:8005" />
        <label for="qwen3_speaker">Speaker:</label>
        <select id="qwen3_speaker" class="text_pole"></select>
        <label for="qwen3_instruct">Instruct (optional):</label>
        <input id="qwen3_instruct" type="text" class="text_pole" placeholder="e.g. gentle and warm" />
        <label for="qwen3_max_chars">Chunk size (chars):</label>
        <input id="qwen3_max_chars" type="number" class="text_pole" min="4" max="128" value="32" />
        <br/><small>Streams WAV chunk-by-chunk over WebSocket. Run start_qwen3tts_clone.bat on PC. On phone, replace 127.0.0.1 with the PC LAN IP (e.g. 192.168.x.x).</small>
        `;
    }

    onSettingsChange() {
        this.settings.ws_endpoint = $('#qwen3_ws_endpoint').val().trim();
        this.settings.http_endpoint = $('#qwen3_http_endpoint').val().trim().replace(/\/+$/, '');
        this.settings.speaker = $('#qwen3_speaker').val();
        this.settings.instruct = $('#qwen3_instruct').val().trim();
        this.settings.max_chars = Math.max(4, Number($('#qwen3_max_chars').val()) || 32);
        saveTtsProviderSettings();
    }

    async loadSettings(settings) {
        this.settings = { ...this.defaultSettings };
        for (const key in settings) {
            if (key in this.settings) {
                this.settings[key] = settings[key];
            }
        }
        $('#qwen3_ws_endpoint').val(this.settings.ws_endpoint).on('change', () => this.onSettingsChange());
        $('#qwen3_http_endpoint').val(this.settings.http_endpoint).on('change', () => this.onSettingsChange());
        $('#qwen3_instruct').val(this.settings.instruct).on('change', () => this.onSettingsChange());
        $('#qwen3_max_chars').val(this.settings.max_chars).on('change', () => this.onSettingsChange());
        $('#qwen3_speaker').on('change', () => this.onSettingsChange());
        await this.checkReady();
    }

    async checkReady() {
        await this.fetchTtsVoiceObjects();
    }

    async onRefreshClick() {
        return await this.checkReady();
    }

    async fetchTtsVoiceObjects() {
        const response = await fetch(`${this.settings.http_endpoint}/speakers`);
        if (!response.ok) {
            throw new Error(`Qwen3-TTS /speakers HTTP ${response.status}`);
        }
        const list = await response.json();
        this.voices = list.map(v => ({ name: v.name, voice_id: v.name, lang: 'auto' }));
        const select = $('#qwen3_speaker');
        select.empty();
        for (const voice of this.voices) {
            select.append($('<option />').val(voice.name).text(voice.name));
        }
        if (this.voices.some(v => v.name === this.settings.speaker)) {
            select.val(this.settings.speaker);
        }
        return this.voices;
    }

    async getVoice(voiceId) {
        if (!this.voices.length) {
            await this.fetchTtsVoiceObjects();
        }
        return this.voices.find(v => v.name === voiceId) || this.voices[0];
    }

    async *generateTts(text, voiceId) {
        const speaker = voiceId || this.settings.speaker || 'aiden';
        const ws = new WebSocket(this.settings.ws_endpoint);
        const queue = [];
        let wake = null;
        let finished = false;
        let fatal = null;

        const push = (item) => {
            if (wake) {
                const fn = wake;
                wake = null;
                fn(item);
            } else {
                queue.push(item);
            }
        };

        await new Promise((resolve, reject) => {
            ws.onopen = () => {
                ws.send(JSON.stringify({
                    text: text,
                    speaker: speaker,
                    instruct: this.settings.instruct || null,
                    max_chars: this.settings.max_chars || 32,
                }));
                resolve();
            };
            ws.onerror = () => reject(new Error('Qwen3-TTS WebSocket connection failed'));
            ws.onclose = () => {
                finished = true;
                push({ done: true });
            };
            ws.onmessage = (ev) => {
                let msg;
                try {
                    msg = JSON.parse(ev.data);
                } catch {
                    return;
                }
                if (msg.type === 'chunk' && msg.audio) {
                    const binary = atob(msg.audio);
                    const bytes = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i++) {
                        bytes[i] = binary.charCodeAt(i);
                    }
                    const blob = new Blob([bytes], { type: 'audio/wav' });
                    push({ value: new Response(blob, { headers: { 'Content-Type': 'audio/wav' } }) });
                } else if (msg.type === 'done') {
                    finished = true;
                    push({ done: true });
                } else if (msg.type === 'error') {
                    fatal = new Error(msg.message || 'Qwen3-TTS error');
                    finished = true;
                    push({ done: true });
                }
            };
        });

        try {
            while (true) {
                let item;
                if (queue.length) {
                    item = queue.shift();
                } else if (finished) {
                    break;
                } else {
                    item = await new Promise((res) => { wake = res; });
                }
                if (item.done) break;
                yield item.value;
            }
            if (fatal) throw fatal;
        } finally {
            if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                try {
                    ws.send(JSON.stringify({ type: 'cancel' }));
                } catch {
                    // ignore
                }
            }
            ws.close();
        }
    }
}

export function init() {
    registerTtsProvider('Qwen3-TTS Stream', Qwen3TTSStreamProvider);
    console.info('Qwen3-TTS Stream provider registered');
}
