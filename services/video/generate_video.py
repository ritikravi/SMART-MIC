#!/usr/bin/env python3
"""
generate_video.py
=================
Full pipeline: summary → scenes (LLaMA via Groq) → images (Stable Diffusion)
              → audio (gTTS) → video (MoviePy) → MP4

Usage:
    python3 generate_video.py --summary "..." --output /path/to/out.mp4 --lecture_id <id>

Environment:
    GROQ_API_KEY  — required for scene generation
"""

import argparse
import json
import os
import sys
import shutil
import time
import traceback

# ── Dependency check ──────────────────────────────────────────
def check_deps():
    missing = []
    for pkg in ["groq", "gtts", "moviepy", "PIL", "diffusers", "torch"]:
        try:
            __import__(pkg if pkg != "PIL" else "PIL.Image")
        except ImportError:
            missing.append(pkg)
    return missing

# ── Step 1: Generate scenes via LLaMA (Groq) ─────────────────
def generate_scenes(summary: str, api_key: str) -> list:
    from groq import Groq
    client = Groq(api_key=api_key)

    system_prompt = (
        "You are a cinematic storyteller. Convert educational summaries into exactly 5 scenes. "
        "Respond ONLY with a valid JSON array. No markdown, no explanation."
    )
    user_prompt = f"""Convert this lecture summary into exactly 5 cinematic scenes.
Return ONLY a JSON array with this exact structure:
[
  {{
    "scene": 1,
    "narration": "One short, clear sentence spoken by a narrator.",
    "visual": "Detailed visual description for image generation. Cinematic, educational style."
  }}
]

SUMMARY:
{summary}"""

    print("[1/4] Generating scenes with LLaMA...", flush=True)
    resp = client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user",   "content": user_prompt},
        ],
        temperature=0.5,
        max_tokens=1500,
    )

    raw = resp.choices[0].message.content.strip()
    # Strip markdown fences if present
    raw = raw.replace("```json", "").replace("```", "").strip()
    start = raw.find("[")
    end   = raw.rfind("]") + 1
    if start == -1 or end == 0:
        raise ValueError(f"No JSON array found in LLaMA response: {raw[:200]}")
    scenes = json.loads(raw[start:end])
    if not isinstance(scenes, list) or len(scenes) == 0:
        raise ValueError("LLaMA returned empty scenes array")
    print(f"    ✅ {len(scenes)} scenes generated", flush=True)
    return scenes[:5]  # cap at 5


# ── Step 2: Generate images via Stable Diffusion ─────────────
def generate_images(scenes: list, images_dir: str) -> list:
    import torch
    from diffusers import StableDiffusionPipeline

    print("[2/4] Loading Stable Diffusion model...", flush=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype  = torch.float16 if device == "cuda" else torch.float32
    print(f"    Device: {device.upper()}", flush=True)

    pipe = StableDiffusionPipeline.from_pretrained(
        "runwayml/stable-diffusion-v1-5",
        torch_dtype=dtype,
        safety_checker=None,
        requires_safety_checker=False,
    )
    pipe = pipe.to(device)
    if device == "cpu":
        pipe.enable_attention_slicing()  # reduce RAM on CPU

    image_paths = []
    for i, scene in enumerate(scenes):
        visual = scene.get("visual", f"Educational scene {i+1}")
        prompt = (
            f"{visual}, educational illustration, cinematic lighting, "
            "high quality, detailed, 4k, professional"
        )
        neg_prompt = "blurry, low quality, text, watermark, nsfw, ugly, distorted"

        print(f"    Generating image {i+1}/{len(scenes)}...", flush=True)
        result = pipe(
            prompt,
            negative_prompt=neg_prompt,
            num_inference_steps=20 if device == "cuda" else 15,
            guidance_scale=7.5,
            width=768,
            height=432,
        )
        img_path = os.path.join(images_dir, f"scene_{i+1:02d}.png")
        result.images[0].save(img_path)
        image_paths.append(img_path)
        print(f"    ✅ Image {i+1} saved: {os.path.basename(img_path)}", flush=True)

    # Free VRAM
    del pipe
    if device == "cuda":
        import gc
        torch.cuda.empty_cache()
        gc.collect()

    return image_paths


# ── Step 3: Generate voice via gTTS ──────────────────────────
def generate_audio(scenes: list, audio_dir: str) -> list:
    from gtts import gTTS

    print("[3/4] Generating narration audio...", flush=True)
    audio_paths = []
    for i, scene in enumerate(scenes):
        narration = scene.get("narration", "").strip()
        if not narration:
            narration = f"Scene {i+1}."
        tts = gTTS(text=narration, lang="en", slow=False)
        audio_path = os.path.join(audio_dir, f"scene_{i+1:02d}.mp3")
        tts.save(audio_path)
        audio_paths.append(audio_path)
        print(f"    ✅ Audio {i+1} saved: {os.path.basename(audio_path)}", flush=True)
    return audio_paths


# ── Step 4: Assemble video via MoviePy ───────────────────────
def assemble_video(image_paths: list, audio_paths: list, output_path: str):
    from moviepy.editor import (
        ImageClip, AudioFileClip, concatenate_videoclips, CompositeVideoClip
    )
    from moviepy.video.fx.fadein  import fadein
    from moviepy.video.fx.fadeout import fadeout

    print("[4/4] Assembling video...", flush=True)
    clips = []

    for i, (img_path, aud_path) in enumerate(zip(image_paths, audio_paths)):
        if not os.path.exists(img_path):
            print(f"    ⚠️  Missing image: {img_path}, skipping", flush=True)
            continue
        if not os.path.exists(aud_path):
            print(f"    ⚠️  Missing audio: {aud_path}, skipping", flush=True)
            continue

        audio_clip = AudioFileClip(aud_path)
        duration   = audio_clip.duration + 0.5  # small pause after narration

        img_clip = (
            ImageClip(img_path)
            .set_duration(duration)
            .set_audio(audio_clip)
            .fx(fadein, 0.3)
            .fx(fadeout, 0.3)
        )
        clips.append(img_clip)
        print(f"    ✅ Clip {i+1} assembled ({duration:.1f}s)", flush=True)

    if not clips:
        raise RuntimeError("No clips were assembled — check images and audio files")

    final = concatenate_videoclips(clips, method="compose")
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    final.write_videofile(
        output_path,
        fps=24,
        codec="libx264",
        audio_codec="aac",
        temp_audiofile=output_path + ".temp.m4a",
        remove_temp=True,
        logger=None,
    )
    final.close()
    for c in clips:
        c.close()

    print(f"    ✅ Video saved: {output_path}", flush=True)


# ── Cleanup ───────────────────────────────────────────────────
def cleanup(dirs: list):
    for d in dirs:
        if os.path.isdir(d):
            shutil.rmtree(d, ignore_errors=True)
            os.makedirs(d, exist_ok=True)


# ── Main ──────────────────────────────────────────────────────
def main():
    parser = argparse.ArgumentParser(description="LectureAI Video Generator")
    parser.add_argument("--summary",    required=True,  help="Lecture summary text")
    parser.add_argument("--output",     required=True,  help="Output MP4 path")
    parser.add_argument("--lecture_id", required=False, default="unknown")
    args = parser.parse_args()

    api_key = os.environ.get("GROQ_API_KEY", "")
    if not api_key:
        print(json.dumps({"error": "GROQ_API_KEY not set"}))
        sys.exit(1)

    # Paths relative to this script
    base      = os.path.dirname(os.path.abspath(__file__))
    img_dir   = os.path.join(base, "temp", "images",  args.lecture_id)
    aud_dir   = os.path.join(base, "temp", "audio",   args.lecture_id)
    out_dir   = os.path.join(base, "temp", "output")
    os.makedirs(img_dir, exist_ok=True)
    os.makedirs(aud_dir, exist_ok=True)
    os.makedirs(out_dir, exist_ok=True)

    try:
        scenes      = generate_scenes(args.summary, api_key)
        image_paths = generate_images(scenes, img_dir)
        audio_paths = generate_audio(scenes, aud_dir)
        assemble_video(image_paths, audio_paths, args.output)

        # Cleanup temp per-lecture dirs
        cleanup([img_dir, aud_dir])

        # Success — print JSON result for Node.js to parse
        print(json.dumps({"success": True, "output": args.output}))

    except Exception as e:
        traceback.print_exc(file=sys.stderr)
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
