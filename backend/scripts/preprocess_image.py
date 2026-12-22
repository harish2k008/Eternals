"""Handwriting-safe image preprocessing helper for Eternals.

Reads an uploaded image and writes a SEPARATE enhanced copy for recognition.
Never modifies or deletes the original uploaded image.

Applies only gentle, detail-preserving steps when needed:
- EXIF orientation correction (for rotated phone photos)
- Resolution upscale (only when smaller than 900px on longest side)
- Mild deskew (only when detected skew is between 1.5 and 15 degrees)
- Gentle denoising (only when high-frequency noise is detected)
- CLAHE contrast enhancement on luminance channel (preserves ink vs paper shading)

Never blindly applies binary hard thresholding, which destroys thin handwriting strokes.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from struct import unpack

import cv2
import numpy as np


def read_exif_orientation(path: Path) -> int | None:
    try:
        data = path.read_bytes()
        if data[:2] != b"\xff\xd8":
            return None
        pos = 2
        length = len(data)
        while pos + 4 < length:
            if data[pos] != 0xFF:
                break
            marker = data[pos + 1]
            pos += 2
            if marker in (0xD8, 0xD9):
                continue
            seg_len = unpack(">H", data[pos:pos + 2])[0]
            if marker == 0xE1 and data[pos + 2:pos + 8] == b"Exif\x00\x00":
                tiff = data[pos + 8:pos + seg_len]
                if len(tiff) < 8:
                    return None
                endian = "<" if tiff[:2] == b"II" else ">"
                ifd_offset = unpack(endian + "I", tiff[4:8])[0]
                if ifd_offset + 2 > len(tiff):
                    return None
                num_entries = unpack(endian + "H", tiff[ifd_offset:ifd_offset + 2])[0]
                for i in range(num_entries):
                    entry = ifd_offset + 2 + i * 12
                    if entry + 12 > len(tiff):
                        break
                    tag = unpack(endian + "H", tiff[entry:entry + 2])[0]
                    if tag == 0x0112:
                        return int(unpack(endian + "H", tiff[entry + 8:entry + 10])[0])
                return None
            pos += seg_len
    except Exception:
        return None
    return None


def apply_exif_orientation(img: np.ndarray, orientation: int | None) -> tuple[np.ndarray, bool]:
    if orientation == 3:
        return cv2.rotate(img, cv2.ROTATE_180), True
    if orientation == 6:
        return cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE), True
    if orientation == 8:
        return cv2.rotate(img, cv2.ROTATE_90_COUNTERCLOCKWISE), True
    return img, False


def mild_deskew(img: np.ndarray) -> tuple[np.ndarray, float]:
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    thresh = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]
    coords = np.column_stack(np.where(thresh > 0))
    if coords.shape[0] < 500:
        return img, 0.0
    angle = cv2.minAreaRect(coords)[-1]
    if angle < -45:
        angle = -(90 + angle)
    elif angle > 45:
        angle = 90 - angle
    else:
        angle = -angle
    if abs(angle) < 1.5 or abs(angle) > 15.0:
        return img, 0.0
    h, w = img.shape[:2]
    center = (w // 2, h // 2)
    matrix = cv2.getRotationMatrix2D(center, angle, 1.0)
    rotated = cv2.warpAffine(img, matrix, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    return rotated, round(float(angle), 2)


def preprocess(input_path: str, output_path: str) -> dict:
    src = Path(input_path)
    dst = Path(output_path)
    img = cv2.imread(str(src), cv2.IMREAD_COLOR)
    if img is None:
        return {"ok": False, "steps": [], "error": "Unable to decode image."}

    steps: list[str] = []

    # 1. EXIF orientation fix (rotated smartphone photos)
    orientation = read_exif_orientation(src)
    img, rotated = apply_exif_orientation(img, orientation)
    if rotated:
        steps.append(f"orientation_fix_{orientation}")

    # 2. Upscale small/low-res images gently for clearer handwriting strokes
    h, w = img.shape[:2]
    max_dim = max(h, w)
    if max_dim < 1000 and max_dim >= 120:
        scale = min(2.5, 1400.0 / float(max_dim))
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        steps.append(f"upscale_{scale:.2f}x")

    # 3. Gentle deskew only if meaningfully tilted (1.5 - 15 deg)
    img, deskew_angle = mild_deskew(img)
    if deskew_angle != 0.0:
        steps.append(f"deskew_{deskew_angle}deg")

    # 4. Mild contrast enhancement on luminance channel (CLAHE) when contrast is low
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l_chan, a_chan, b_chan = cv2.split(lab)
    contrast_std = float(np.std(l_chan))
    if contrast_std < 55.0:
        clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
        l_chan = clahe.apply(l_chan)
        img = cv2.cvtColor(cv2.merge((l_chan, a_chan, b_chan)), cv2.COLOR_LAB2BGR)
        steps.append("clahe_contrast")

    # 5. Gentle edge-preserving denoising only on noisy photos (preserves pen strokes)
    lap_var = float(cv2.Laplacian(l_chan, cv2.CV_64F).var())
    if lap_var > 1800.0:
        img = cv2.fastNlMeansDenoisingColored(img, None, 4, 4, 7, 15)
        steps.append("gentle_denoise")

    dst.parent.mkdir(parents=True, exist_ok=True)
    ok = cv2.imwrite(str(dst), img)
    if not ok:
        return {"ok": False, "steps": steps, "error": "Unable to write preprocessed copy."}

    out_h, out_w = img.shape[:2]
    return {
        "ok": True,
        "steps": steps,
        "width": int(out_w),
        "height": int(out_h),
        "outputPath": str(dst),
    }


def main() -> int:
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "steps": [], "error": "Missing input/output path"}))
        return 1
    result = preprocess(sys.argv[1], sys.argv[2])
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
