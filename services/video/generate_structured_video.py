#!/usr/bin/env python3
"""
generate_structured_video.py
=============================
Pipeline:
  1. LLaMA (Groq)   → 4-5 structured steps (title + flow + explanation)
  2. Mermaid.ink API → flowchart PNG per step (instant, no local render)
  3. gTTS            → narration .wav per step (fast, offline-capable)
  4. MoviePy         → Ken Burns zoom + fade transitions → final MP4

Usage:
    python3 generate_structured_video.py \
        --summary "..." --output /abs/path/out.mp4 --lecture_id <id>

Env:
    GROQ_API_KEY  — required
"""

import argparse, base64, json, os, sys, shutil, traceback, time, textwrap
import urllib.request, urllib.parse

# ── helpers ───────────────────────────────────────────────────

def log(msg):
    print(msg, flush=True)

def extract_json(raw: str):
    raw = raw.replace("```json","").replace("```","").strip()
    s = raw.find("[")
    e = raw.rfind("]") + 1
    if s == -1 or e == 0:
        raise ValueError(f"No JSON array in response: {raw[:300]}")
    return json.loads(raw[s:e])

# ── Step 1: Generate structured steps via LLaMA ───────────────

def generate_steps(summary: str, api_key: str) -> list:
    from groq import Groq
    client = Groq(api_key=api_key)

    system = (
        "You are an expert educational content creator. "
        "Always respond with ONLY a valid JSON array. No markdown, no explanation."
    )
    user = f"""Convert this lecture summary into exactly 5 structured educational steps.
Return ONLY a JSON array with this exact structure:
[
  {{
    "step": 1,
    "title": "Short step title (max 5 words)",
    "flow": "A --> B --> C",
    "explanation": "One clear sentence explaining this step."
  }}
]

Rules:
- "flow" must use --> arrows between 2-4 short node labels (max 3 words each)
- Keep titles and explanations concise
- Make it educational and logical

SUMMARY:
{summary}"""

    log("[1/4] Generating structured steps with LLaMA...")
    resp = client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        messages=[{"role":"system","content":system},{"role":"user","content":user}],
        temperature=0.4,
        max_tokens=1200,
    )
    raw    = resp.choices[0].message.content.strip()
    steps  = extract_json(raw)
    if not isinstance(steps, list) or len(steps) == 0:
        raise ValueError("LLaMA returned empty steps")
    log(f"    ✅ {len(steps)} steps generated")
    return steps[:5]

# ── Step 2: Generate flowchart images via Mermaid.ink ─────────

def flow_to_mermaid(flow_str: str, title: str) -> str:
    """Convert 'A --> B --> C' into a Mermaid graph TD block."""
    parts = [p.strip() for p in flow_str.split("-->")]
    lines = []
    for i in range(len(parts) - 1):
        a = parts[i].replace(" ", "_").replace("-","_")
        b = parts[i+1].replace(" ", "_").replace("-","_")
        la = parts[i]
        lb = parts[i+1]
        lines.append(f'    {a}["{la}"] --> {b}["{lb}"]')
    mermaid = "graph TD\n" + "\n".join(lines)
    return mermaid

def render_mermaid(mermaid_code: str, out_path: str) -> bool:
    """Render via mermaid.ink API — returns True on success."""
    try:
        encoded = base64.urlsafe_b64encode(mermaid_code.encode()).decode()
        url     = f"https://mermaid.ink/img/{encoded}?bgColor=1e1e2e&theme=dark"
        req     = urllib.request.Request(url, headers={"User-Agent": "LectureAI/1.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = resp.read()
        if len(data) < 500:
            return False
        with open(out_path, "wb") as f:
            f.write(data)
        return True
    except Exception as e:
        log(f"    ⚠️  Mermaid.ink failed: {e}")
        return False

def make_fallback_image(title: str, explanation: str, out_path: str, step_num: int):
    """Fallback: plain text slide using Pillow."""
    from PIL import Image, ImageDraw, ImageFont
    W, H = 1280, 720
    img  = Image.new("RGB", (W, H), color=(30, 30, 46))
    draw = ImageDraw.Draw(img)

    # Accent bar
    draw.rectangle([0, 0, W, 8], fill=(99, 102, 241))

    # Step number
    draw.text((60, 40), f"STEP {step_num}", fill=(99, 102, 241))

    # Title
    title_lines = textwrap.wrap(title.upper(), width=40)
    y = 120
    for line in title_lines:
        draw.text((60, y), line, fill=(255, 255, 255))
        y += 60

    # Explanation
    exp_lines = textwrap.wrap(explanation, width=70)
    y += 30
    for line in exp_lines:
        draw.text((60, y), line, fill=(180, 180, 200))
        y += 40

    img.save(out_path)

def generate_images(steps: list, images_dir: str) -> list:
    from PIL import Image, ImageDraw, ImageFont
    log("[2/4] Generating flowchart images...")
    image_paths = []

    for i, step in enumerate(steps):
        title       = step.get("title", f"Step {i+1}")
        flow        = step.get("flow", "")
        explanation = step.get("explanation", "")
        out_path    = os.path.join(images_dir, f"step_{i+1:02d}.png")

        success = False
        if flow and "-->" in flow:
            mermaid = flow_to_mermaid(flow, title)
            log(f"    Rendering step {i+1} via Mermaid.ink...")
            success = render_mermaid(mermaid, out_path)

        if success:
            # Composite: overlay title + explanation onto the mermaid diagram
            try:
                base = Image.open(out_path).convert("RGB")
                base = base.resize((1280, 720), Image.LANCZOS)
                draw = ImageDraw.Draw(base)
                # Dark overlay strip at bottom
                draw.rectangle([0, 580, 1280, 720], fill=(0, 0, 0, 180))
                draw.rectangle([0, 0, 1280, 8], fill=(99, 102, 241))
                draw.text((20, 590), f"Step {i+1}: {title}", fill=(255,255,255))
                draw.text((20, 640), explanation[:100], fill=(180,180,200))
                base.save(out_path)
            except Exception as e:
                log(f"    ⚠️  Overlay failed: {e}")
        else:
            log(f"    Fallback text slide for step {i+1}")
            make_fallback_image(title, explanation, out_path, i+1)

        image_paths.append(out_path)
        log(f"    ✅ Image {i+1} ready")

    return image_paths

# ── Step 3: Generate voice via gTTS ──────────────────────────

def generate_audio(steps: list, audio_dir: str) -> list:
    from gtts import gTTS
    log("[3/4] Generating narration audio...")
    audio_paths = []

    for i, step in enumerate(steps):
        title       = step.get("title", "")
        explanation = step.get("explanation", "").strip() or f"Step {i+1}."
        narration   = f"Step {i+1}. {title}. {explanation}"

        out_path = os.path.join(audio_dir, f"step_{i+1:02d}.mp3")
        try:
            gTTS(text=narration, lang="en", slow=False).save(out_path)
            log(f"    ✅ Audio {i+1} saved")
        except Exception as e:
            log(f"    ⚠️  TTS failed for step {i+1}: {e} — continuing without audio")
            out_path = None

        audio_paths.append(out_path)

    return audio_paths

# ── Step 4: Assemble video with Ken Burns + fades ─────────────

def ken_burns(clip, zoom_ratio=0.04):
    """Slow zoom-in effect (Ken Burns) using resize + crop."""
    from moviepy.editor import VideoClip
    import numpy as np

    W, H = clip.size
    dur  = clip.duration

    def make_frame(t):
        progress = t / dur
        scale    = 1.0 + zoom_ratio * progress
        frame    = clip.get_frame(t)
        from PIL import Image
        img = Image.fromarray(frame)
        nw  = int(W * scale)
        nh  = int(H * scale)
        img = img.resize((nw, nh), Image.LANCZOS)
        x   = (nw - W) // 2
        y   = (nh - H) // 2
        img = img.crop((x, y, x + W, y + H))
        return np.array(img)

    return VideoClip(make_frame, duration=dur).set_fps(24)

def assemble_video(image_paths: list, audio_paths: list, output_path: str):
    from moviepy.editor import ImageClip, AudioFileClip, concatenate_videoclips
    from moviepy.video.fx.fadein  import fadein
    from moviepy.video.fx.fadeout import fadeout

    log("[4/4] Assembling video with Ken Burns + fades...")
    clips = []

    for i, (img_path, aud_path) in enumerate(zip(image_paths, audio_paths)):
        if not img_path or not os.path.exists(img_path):
            log(f"    ⚠️  Missing image {i+1}, skipping")
            continue

        # Duration: audio length + 0.8s pause, or 4s if no audio
        duration = 4.0
        audio_clip = None
        if aud_path and os.path.exists(aud_path):
            try:
                audio_clip = AudioFileClip(aud_path)
                duration   = audio_clip.duration + 0.8
            except Exception as e:
                log(f"    ⚠️  Audio load failed: {e}")

        # Base image clip
        img_clip = ImageClip(img_path).set_duration(duration)

        # Ken Burns zoom
        try:
            img_clip = ken_burns(img_clip, zoom_ratio=0.03)
            img_clip = img_clip.set_duration(duration)
        except Exception as e:
            log(f"    ⚠️  Ken Burns failed: {e}")
            img_clip = ImageClip(img_path).set_duration(duration)

        # Attach audio
        if audio_clip:
            img_clip = img_clip.set_audio(audio_clip)

        # Fade in/out
        img_clip = img_clip.fx(fadein, 0.4).fx(fadeout, 0.4)
        clips.append(img_clip)
        log(f"    ✅ Clip {i+1} assembled ({duration:.1f}s)")

    if not clips:
        raise RuntimeError("No clips assembled — check images and audio")

    final = concatenate_videoclips(clips, method="compose")
    os.makedirs(os.path.dirname(output_path), exist_ok=True)

    final.write_videofile(
        output_path,
        fps=24,
        codec="libx264",
        audio_codec="aac",
        temp_audiofile=output_path + ".tmp.m4a",
        remove_temp=True,
        logger=None,
    )
    final.close()
    for c in clips:
        c.close()

    log(f"    ✅ Video saved: {output_path}")

# ── Cleanup ───────────────────────────────────────────────────

def cleanup(*dirs):
    for d in dirs:
        if os.path.isdir(d):
            shutil.rmtree(d, ignore_errors=True)
            os.makedirs(d, exist_ok=True)

# ── Main ──────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--summary",    required=True)
    parser.add_argument("--output",     required=True)
    parser.add_argument("--lecture_id", default="unknown")
    args = parser.parse_args()

    api_key = os.environ.get("GROQ_API_KEY", "")
    if not api_key:
        print(json.dumps({"error": "GROQ_API_KEY not set"}))
        sys.exit(1)

    base    = os.path.dirname(os.path.abspath(__file__))
    lid     = args.lecture_id
    img_dir = os.path.join(base, "temp", "images",  f"sv_{lid}")
    aud_dir = os.path.join(base, "temp", "audio",   f"sv_{lid}")
    os.makedirs(img_dir, exist_ok=True)
    os.makedirs(aud_dir, exist_ok=True)
    os.makedirs(os.path.dirname(args.output), exist_ok=True)

    try:
        steps       = generate_steps(args.summary, api_key)
        image_paths = generate_images(steps, img_dir)
        audio_paths = generate_audio(steps, aud_dir)
        assemble_video(image_paths, audio_paths, args.output)
        cleanup(img_dir, aud_dir)
        print(json.dumps({"success": True, "output": args.output}))
    except Exception as e:
        traceback.print_exc(file=sys.stderr)
        print(json.dumps({"error": str(e)}))
        sys.exit(1)

if __name__ == "__main__":
    main()
