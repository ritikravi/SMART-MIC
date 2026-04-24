#!/usr/bin/env python3
"""
LectureAI — Raspberry Pi GUI
Click START → records mic → click STOP → uploads → AI processes → shows on website

Run: python3 lecture_gui.py
Requires: pip3 install requests
"""

import os
import time
import threading
import subprocess
import requests
import tkinter as tk
from tkinter import font as tkfont

# ── CONFIG ────────────────────────────────────────────────────
SERVER_URL  = "http://10.165.101.91:3000"
PI_API_KEY  = ""
AUDIO_DEV   = "plughw:3,0"
SAMPLE_RATE = 44100
CHANNELS    = 1
FORMAT      = "S16_LE"
TEMP_WAV    = "/tmp/lecture_temp.wav"
# ─────────────────────────────────────────────────────────────

recording_process = None
is_recording = False

class LectureApp:
    def __init__(self, root):
        self.root = root
        self.root.title("LectureAI")
        self.root.configure(bg="#0f172a")
        self.root.geometry("480x520")
        self.root.resizable(False, False)

        # ── Fonts ─────────────────────────────────────────────
        title_font  = tkfont.Font(family="Helvetica", size=22, weight="bold")
        label_font  = tkfont.Font(family="Helvetica", size=11)
        btn_font    = tkfont.Font(family="Helvetica", size=14, weight="bold")
        status_font = tkfont.Font(family="Helvetica", size=12)
        small_font  = tkfont.Font(family="Helvetica", size=9)

        # ── Header ────────────────────────────────────────────
        tk.Label(root, text="🎙️ LectureAI", font=title_font,
                 bg="#0f172a", fg="#f8fafc").pack(pady=(24, 2))
        tk.Label(root, text="Raspberry Pi Smart Mic", font=small_font,
                 bg="#0f172a", fg="#64748b").pack(pady=(0, 18))

        # ── Title input ───────────────────────────────────────
        tk.Label(root, text="Lecture Title", font=label_font,
                 bg="#0f172a", fg="#94a3b8", anchor="w").pack(padx=40, fill="x")
        self.title_var = tk.StringVar(value="")
        self.title_entry = tk.Entry(root, textvariable=self.title_var,
                                    font=label_font, bg="#1e293b", fg="#f1f5f9",
                                    insertbackground="#f1f5f9", relief="flat",
                                    highlightthickness=1, highlightbackground="#334155",
                                    highlightcolor="#7c3aed")
        self.title_entry.pack(padx=40, pady=(4, 16), fill="x", ipady=8)

        # ── Big record button ─────────────────────────────────
        self.btn = tk.Button(root, text="⏺  START RECORDING",
                             font=btn_font, bg="#7c3aed", fg="white",
                             activebackground="#6d28d9", activeforeground="white",
                             relief="flat", cursor="hand2", bd=0,
                             command=self.toggle_recording)
        self.btn.pack(padx=40, pady=(0, 20), fill="x", ipady=16)

        # ── Status label ──────────────────────────────────────
        self.status_var = tk.StringVar(value="Ready — enter a title and press Start")
        self.status_lbl = tk.Label(root, textvariable=self.status_var,
                                   font=status_font, bg="#0f172a", fg="#94a3b8",
                                   wraplength=400, justify="center")
        self.status_lbl.pack(pady=(0, 10))

        # ── Timer label ───────────────────────────────────────
        self.timer_var = tk.StringVar(value="")
        tk.Label(root, textvariable=self.timer_var,
                 font=tkfont.Font(family="Helvetica", size=28, weight="bold"),
                 bg="#0f172a", fg="#7c3aed").pack(pady=(0, 10))

        # ── Log box ───────────────────────────────────────────
        self.log = tk.Text(root, height=7, bg="#1e293b", fg="#94a3b8",
                           font=small_font, relief="flat", state="disabled",
                           wrap="word", padx=10, pady=8)
        self.log.pack(padx=40, pady=(0, 20), fill="x")

        # ── Timer state ───────────────────────────────────────
        self.seconds = 0
        self.timer_job = None

    # ── Logging ───────────────────────────────────────────────
    def log_msg(self, msg):
        self.log.config(state="normal")
        self.log.insert("end", f"{time.strftime('%H:%M:%S')}  {msg}\n")
        self.log.see("end")
        self.log.config(state="disabled")

    def set_status(self, msg, color="#94a3b8"):
        self.status_var.set(msg)
        self.status_lbl.config(fg=color)

    # ── Timer ─────────────────────────────────────────────────
    def start_timer(self):
        self.seconds = 0
        self._tick()

    def _tick(self):
        m = self.seconds // 60
        s = self.seconds % 60
        self.timer_var.set(f"{m:02d}:{s:02d}")
        self.seconds += 1
        self.timer_job = self.root.after(1000, self._tick)

    def stop_timer(self):
        if self.timer_job:
            self.root.after_cancel(self.timer_job)
            self.timer_job = None
        self.timer_var.set("")

    # ── Toggle recording ──────────────────────────────────────
    def toggle_recording(self):
        global is_recording
        if not is_recording:
            self.start_recording()
        else:
            self.btn.config(state="disabled", text="⏳  Uploading…", bg="#334155")
            threading.Thread(target=self.stop_and_upload, daemon=True).start()

    def start_recording(self):
        global recording_process, is_recording
        title = self.title_var.get().strip()
        if not title:
            self.set_status("⚠️  Please enter a lecture title first!", "#ef4444")
            self.title_entry.focus()
            return

        # Remove old temp file
        if os.path.exists(TEMP_WAV):
            os.remove(TEMP_WAV)

        cmd = ["arecord", "-D", AUDIO_DEV, "-f", FORMAT,
               "-r", str(SAMPLE_RATE), "-c", str(CHANNELS), TEMP_WAV]
        recording_process = subprocess.Popen(cmd, stderr=subprocess.DEVNULL)
        is_recording = True

        self.btn.config(text="⏹  STOP & UPLOAD", bg="#dc2626",
                        activebackground="#b91c1c")
        self.set_status("🔴  Recording…", "#ef4444")
        self.start_timer()
        self.log_msg(f"Recording started — '{title}'")

    def stop_and_upload(self):
        global recording_process, is_recording
        # Stop arecord
        if recording_process:
            recording_process.terminate()
            recording_process.wait()
            recording_process = None
        is_recording = False

        self.root.after(0, self.stop_timer)
        self.root.after(0, lambda: self.set_status("⏫  Uploading to server…", "#f59e0b"))
        self.log_msg("Recording stopped. Uploading…")

        self.upload_audio()

    # ── Upload ────────────────────────────────────────────────
    def upload_audio(self):
        if not os.path.exists(TEMP_WAV):
            self.root.after(0, lambda: self.set_status("❌  No audio file found.", "#ef4444"))
            self.root.after(0, self.reset_btn)
            return

        size_kb = os.path.getsize(TEMP_WAV) / 1024
        self.log_msg(f"File size: {size_kb:.1f} KB")

        title = self.title_var.get().strip() or f"Pi Lecture {time.strftime('%b %d %H:%M')}"
        headers = {}
        if PI_API_KEY:
            headers["x-api-key"] = PI_API_KEY

        try:
            with open(TEMP_WAV, "rb") as f:
                resp = requests.post(
                    f"{SERVER_URL}/api/lecture/upload-live",
                    headers=headers,
                    files={"audioFile": ("lecture.wav", f, "audio/wav")},
                    data={"title": title, "subject": "General",
                          "language": "en", "source": "raspberry-pi"},
                    timeout=60,
                )

            if resp.status_code == 201:
                data = resp.json()
                lid = data.get("lectureId", "")
                self.log_msg(f"✅ Uploaded! ID: {lid}")
                self.log_msg("⚙️  AI processing started on server…")
                self.root.after(0, lambda: self.set_status(
                    "✅  Uploaded! AI is processing… check the dashboard.", "#22c55e"))
                self.root.after(0, lambda: self.title_var.set(""))
            else:
                msg = f"Upload failed: {resp.status_code}"
                self.log_msg(f"❌ {msg}")
                self.root.after(0, lambda: self.set_status(f"❌  {msg}", "#ef4444"))

        except requests.exceptions.ConnectionError:
            self.log_msg(f"❌ Cannot reach {SERVER_URL}")
            self.root.after(0, lambda: self.set_status(
                f"❌  Cannot reach server. Check WiFi.", "#ef4444"))
        except Exception as e:
            self.log_msg(f"❌ Error: {e}")
            self.root.after(0, lambda: self.set_status(f"❌  {e}", "#ef4444"))
        finally:
            try:
                os.remove(TEMP_WAV)
            except Exception:
                pass
            self.root.after(0, self.reset_btn)

    def reset_btn(self):
        self.btn.config(state="normal", text="⏺  START RECORDING",
                        bg="#7c3aed", activebackground="#6d28d9")


# ── Main ──────────────────────────────────────────────────────
if __name__ == "__main__":
    root = tk.Tk()
    app = LectureApp(root)
    root.mainloop()
