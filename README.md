# Qwen3-TTS Stream for SillyTavern

SillyTavern third-party TTS extension for a local Qwen3-TTS 1.7B WebSocket bridge.
Every generated chunk is streamed and played immediately, instead of waiting for the whole WAV.

Works with SillyTavern 1.18.0+ (uses the built-in async generator `generateTts` queue). No core files are modified.

## 1. Start the TTS service on your PC

Double click one of these on the PC that has the GPU and models:

- Clone mode (custom voices, e.g. 步非烟 / 色沙拉):
  `D:\ollama_models\qwen3-tts-env\start_qwen3tts_clone.bat`
- Preset mode (9 built-in voices):
  `D:\ollama_models\qwen3-tts-env\start_qwen3tts.bat`

The service listens on `0.0.0.0:8005`. Wait until `Uvicorn running` appears.

Find the PC LAN IP (Windows: `ipconfig`, look for `IPv4 Address`, usually `192.168.x.x`).
Allow inbound TCP port **8005** in Windows Firewall if the phone cannot connect.

## 2. Install this extension in SillyTavern

Option A - Install from URL (recommended):
In SillyTavern: Extensions -> Install Extension -> paste
`https://github.com/weiye258/qwen-tts`
then enable `Qwen3-TTS Stream`.

Option B - Manual:
Download this repo as ZIP, extract `manifest.json` and `index.js` into
`SillyTavern/public/scripts/extensions/third-party/qwen-tts-stream/`, then restart / reload SillyTavern.

## 3. Configure endpoints on the phone

Open the extension settings (TTS Provider -> Qwen3-TTS Stream -> settings gear).

The default host automatically follows the hostname of the SillyTavern page. Set both fields explicitly if needed:

| Where SillyTavern runs | WebSocket Endpoint | HTTP Endpoint (voices) |
|---|---|---|
| Phone browser opening PC's SillyTavern via LAN IP | `ws://192.168.x.x:8005/ws/tts` | `http://192.168.x.x:8005` |
| SillyTavern running locally on the phone | `ws://192.168.x.x:8005/ws/tts` | `http://192.168.x.x:8005` |
| Both on the same PC | `ws://127.0.0.1:8005/ws/tts` | `http://127.0.0.1:8005` |

Replace `192.168.x.x` with the PC LAN IP. `127.0.0.1` on a phone means the phone itself, NOT the PC.

Then click "Refresh voices" and pick a speaker.

## 4. Add more clone voices

Put a clean, single-speaker 3-10s WAV into `D:\ollama_models\qwen3-tts-env\voices\`,
add `"VoiceName": "file.wav"` to `voices.json` in the same folder, and restart the clone service.

## Troubleshooting

- Voice list stays the same: the old PC service is still holding port 8005. Close it before starting `start_qwen3tts_clone.bat`.
- Phone cannot refresh voices: check PC LAN IP, Windows Firewall port 8005, and that both devices are on the same Wi-Fi.
- First request is slow (~30-40s): one-time CUDA Graph capture; subsequent chunks are fast.
