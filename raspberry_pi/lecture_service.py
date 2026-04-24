#!/usr/bin/env python3
"""
LectureAI — Raspberry Pi Mic Service (Minimal)
INMP441 I2S Mic → record audio → send to backend

Usage:
  python3 lecture_service.py

Controls:
  Press ENTER to start recording
  Press ENTER again to stop and upload

Requirements:
  pip3 install requests
"""

import os
import time
import subprocess
import requests

# ── CONFIG — edit these ───────────────────────────────────────
SERVER_URL  = "http://10.165.101.91:3000"
PI_API_KEY  = ""                          # leave blank if not set in .env
AUDIO_DEV   = "plughw:3,0"               # your arecord device (plughw:3,0)
SAMPLE_RATE = 44100
CHANNELS    = 1
FORMAT      = "S16_LE"
TEMP_WAV    = "/tmp/lecture_temp.wav"
SUBJECT     = "General"
LANGUAGE    = "en"
# ─────────────────────────────────────────────────────────────

recording_process = None

def start_recording():
    global recording_process
    print("\n🎙️  Recording started... (press ENTER to stop)")
    cmd = [
        "arecord",
        "-D", AUDIO_DEV,
        "-f", FORMAT,
        "-r", str(SAMPLE_RATE),
        "-c", str(CHANNELS),
        TEMP_WAV,
    ]
    recording_process = subprocess.Popen(cmd, stderr=subprocess.DEVNULL)

def stop_recording():
    global recording_process
    if recording_process:
        recording_process.terminate()
        recording_process.wait()
        recording_process = None
    print("⏹️  Recording stopped.")

def upload_audio(title):
    if not os.path.exists(TEMP_WAV):
        print("❌ No audio file found.")
        return

    size_kb = os.path.getsize(TEMP_WAV) / 1024
    print(f"⏫ Uploading {size_kb:.1f} KB to {SERVER_URL} ...")

    headers = {}
    if PI_API_KEY:
        headers["x-api-key"] = PI_API_KEY

    try:
        with open(TEMP_WAV, "rb") as f:
            resp = requests.post(
                f"{SERVER_URL}/api/lecture/upload-live",
                headers=headers,
                files={"audioFile": ("lecture.wav", f, "audio/wav")},
                data={
                    "title":    title,
                    "subject":  SUBJECT,
                    "language": LANGUAGE,
                    "source":   "raspberry-pi",
                },
                timeout=60,
            )

        if resp.status_code == 201:
            data = resp.json()
            print(f"✅ Uploaded! Lecture ID: {data.get('lectureId')}")
            print(f"   View at: {SERVER_URL}/lectures/{data.get('lectureId')}")
        else:
            print(f"❌ Upload failed: {resp.status_code} — {resp.text[:200]}")

    except requests.exceptions.ConnectionError:
        print(f"❌ Cannot reach server at {SERVER_URL}")
        print("   Make sure your PC and Pi are on the same WiFi network.")
    except Exception as e:
        print(f"❌ Error: {e}")

    # cleanup
    try:
        os.remove(TEMP_WAV)
    except Exception:
        pass

def main():
    print("=" * 45)
    print("  LectureAI — Raspberry Pi Mic Service")
    print(f"  Server : {SERVER_URL}")
    print(f"  Device : {AUDIO_DEV}")
    print("=" * 45)

    # Quick test: check if arecord device exists
    test = subprocess.run(["arecord", "-l"], capture_output=True, text=True)
    if AUDIO_DEV.replace("plughw:", "") not in test.stdout and "card" not in test.stdout:
        print("⚠️  Warning: Could not verify audio device. Check 'arecord -l' output.")
    else:
        print("✅ Audio device found.")

    while True:
        print("\n─────────────────────────────────────")
        title = input("📝 Enter lecture title (or 'q' to quit): ").strip()
        if title.lower() == 'q':
            print("Bye!")
            break
        if not title:
            title = f"Pi Lecture {time.strftime('%b %d %H:%M')}"

        input("🎙️  Press ENTER to START recording...")
        start_recording()

        input("⏹️  Press ENTER to STOP recording...")
        stop_recording()

        upload_audio(title)

if __name__ == "__main__":
    main()
