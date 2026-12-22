"""Image quality analysis using OpenCV for Eternals pre-OCR checks.

Outputs strict JSON describing:
- blurScore (Laplacian variance)
- width / height
- meanBrightness / contrastStd
- obscuredRatio (large uniform occluded/clipped regions)
- exifOrientation (if present) / rotationSuggested
- issues[] and overall status ('good' | 'warning' | 'poor')

Never mutates or deletes the input image.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import cv2
import numpy as np


def read_exif_orientation(path: Path) -> int | None:
    """Minimal EXIF orientation parser without extra dependencies."""
    try:
        from struct import unpack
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


def analyze(image_path: str, blur_threshold: float, min_width: int, min_height: int, min_contrast: float) -> dict:
    path = Path(image_path)
    img = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if img is None:
        return {
            "status": "poor",
            "needsReview": True,
            "blurScore": 0.0,
            "width": 0,
            "height": 0,
            "contrastStd": 0.0,
            "meanBrightness": 0.0,
            "obscuredRatio": 0.0,
            "orientation": None,
            "issues": [
                {
                    "code": "unreadable_image",
                    "severity": "error",
                    "message": "Image quality is insufficient for reliable extraction. The image could not be decoded for quality inspection.",
                }
            ],
        }

    height, width = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

    # Blur detection via Laplacian variance
    laplacian = cv2.Laplacian(gray, cv2.CV_64F)
    blur_score = float(laplacian.var())

    # Brightness & contrast
    mean_brightness = float(np.mean(gray))
    contrast_std = float(np.std(gray))

    # Partially obscured detection:
    # Split into a 4x4 grid and count cells that are almost completely uniform dark/occluded
    # while the rest of the image has document texture.
    grid_rows, grid_cols = 4, 4
    cell_h = max(1, height // grid_rows)
    cell_w = max(1, width // grid_cols)
    dark_flat_cells = 0
    bright_flat_cells = 0
    textured_cells = 0
    total_cells = grid_rows * grid_cols
    for r in range(grid_rows):
        for c in range(grid_cols):
            cell = gray[r * cell_h:(r + 1) * cell_h, c * cell_w:(c + 1) * cell_w]
            if cell.size == 0:
                continue
            cell_mean = float(np.mean(cell))
            cell_std = float(np.std(cell))
            if cell_std > 18.0:
                textured_cells += 1
            elif cell_mean < 35.0 and cell_std < 8.0:
                dark_flat_cells += 1
            elif cell_mean > 248.0 and cell_std < 2.0:
                bright_flat_cells += 1

    # Only flag dark occlusion when there is both dark flat region (>= 25%) and actual content (>= 25%).
    obscured_ratio = float(dark_flat_cells) / float(total_cells)
    has_occlusion = obscured_ratio >= 0.25 and textured_cells >= 4

    # Orientation check (EXIF tag 3/6/8 indicates rotated camera capture)
    exif_orientation = read_exif_orientation(path)
    rotation_degrees = None
    if exif_orientation == 3:
        rotation_degrees = 180
    elif exif_orientation == 6:
        rotation_degrees = 90
    elif exif_orientation == 8:
        rotation_degrees = 270

    issues = []

    if width < min_width or height < min_height:
        issues.append({
            "code": "low_resolution",
            "severity": "warning",
            "metric": round(min(width, height), 1),
            "threshold": min(min_width, min_height),
            "message": f"Image resolution ({width}×{height}px) is below the recommended minimum ({min_width}×{min_height}px).",
        })

    if blur_score < blur_threshold:
        severity = "error" if blur_score < blur_threshold * 0.45 else "warning"
        issues.append({
            "code": "blur",
            "severity": severity,
            "metric": round(blur_score, 2),
            "threshold": round(blur_threshold, 2),
            "message": f"Image appears blurry (sharpness score {blur_score:.1f}, minimum recommended {blur_threshold:.1f}).",
        })

    if contrast_std < min_contrast or mean_brightness < 45.0 or mean_brightness > 248.0:
        issues.append({
            "code": "poor_readability",
            "severity": "warning",
            "metric": round(contrast_std, 2),
            "threshold": round(min_contrast, 2),
            "message": f"Poor image readability detected (brightness {mean_brightness:.0f}/255, contrast {contrast_std:.1f}).",
        })

    if has_occlusion:
        issues.append({
            "code": "partially_obscured",
            "severity": "warning",
            "metric": round(obscured_ratio * 100, 1),
            "threshold": 25.0,
            "message": f"Document image appears partially obscured or heavily shadowed (~{obscured_ratio * 100:.0f}% dark flat area).",
        })

    if rotation_degrees is not None:
        issues.append({
            "code": "orientation",
            "severity": "warning",
            "metric": rotation_degrees,
            "threshold": 0,
            "message": f"Image orientation metadata indicates it may be rotated {rotation_degrees}°.",
        })

    has_error = any(item["severity"] == "error" for item in issues)
    status = "poor" if has_error else ("warning" if issues else "good")
    needs_review = len(issues) > 0

    return {
        "status": status,
        "needsReview": needs_review,
        "blurScore": round(blur_score, 2),
        "width": int(width),
        "height": int(height),
        "contrastStd": round(contrast_std, 2),
        "meanBrightness": round(mean_brightness, 2),
        "obscuredRatio": round(obscured_ratio, 3),
        "orientation": rotation_degrees,
        "blurThreshold": round(blur_threshold, 2),
        "issues": issues,
        "summary": (
            "Image quality is insufficient for reliable extraction."
            if needs_review
            else f"Image quality passed (sharpness {blur_score:.1f}, {width}×{height}px)."
        ),
    }


def main() -> int:
    if len(sys.argv) < 6:
        sys.stderr.write("Usage: image_quality.py <path> <blur_threshold> <min_width> <min_height> <min_contrast>\n")
        return 2
    result = analyze(
        image_path=sys.argv[1],
        blur_threshold=float(sys.argv[2]),
        min_width=int(sys.argv[3]),
        min_height=int(sys.argv[4]),
        min_contrast=float(sys.argv[5]),
    )
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
