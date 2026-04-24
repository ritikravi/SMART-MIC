# Raspberry Pi Mic Setup

## Step 1 — Check your mic is detected

Run on Pi:
```bash
arecord -l
```
Look for your INMP441 card number. If it shows as card 3:
```
AUDIO_DEV = "plughw:3,0"   ✅ already set
```

## Step 2 — Test recording manually

```bash
arecord -D plughw:3,0 -f S16_LE -r 44100 -c 1 -d 5 test.wav
aplay test.wav
```
If you hear your voice, mic is working.

## Step 3 — Install Python dependency

```bash
pip3 install requests
```

## Step 4 — Set your PC's IP in the script

Open `lecture_service.py` and change:
```python
SERVER_URL = "http://YOUR_PC_IP:3000"
```

Find your PC IP:
- Mac/Linux: `ifconfig | grep inet`
- Windows: `ipconfig`

Both Pi and PC must be on the **same WiFi network**.

## Step 5 — Run the service

```bash
python3 lecture_service.py
```

Then:
1. Enter a lecture title
2. Press ENTER to start recording
3. Speak into the INMP441 mic
4. Press ENTER to stop
5. It uploads automatically → check your website dashboard

## Troubleshooting

| Problem | Fix |
|---|---|
| `arecord: no soundcards found` | Run `sudo modprobe snd-bcm2835` |
| Connection refused | Check SERVER_URL IP, make sure server is running |
| Empty audio | Try `plughw:1,0` or `plughw:2,0` in AUDIO_DEV |
| Permission denied on arecord | Add user to audio group: `sudo usermod -aG audio pi` |
