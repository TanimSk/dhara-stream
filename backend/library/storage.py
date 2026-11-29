"""Facts about a video's objects in its bucket."""

import re

from .models import Video

QUALITY_DIR = re.compile(r"^[0-9a-f-]{36}/(\d{3,4})p/")


def measure(video: Video, r2) -> tuple[int, dict[int, int]]:
    """Total bytes stored for the video and bytes per quality (playlist + segments), from a bucket listing."""
    total, per_height = 0, {}
    for key, size in r2.list_objects(video.prefix):
        total += size
        m = QUALITY_DIR.match(key)
        if m:
            h = int(m.group(1))
            per_height[h] = per_height.get(h, 0) + size
    return total, per_height


def apply_sizes(video: Video, total: int, per_height: dict[int, int]) -> None:
    video.size_bytes = total or video.size_bytes
    video.renditions = [{**r, "bytes": per_height.get(r["height"], 0)} for r in video.renditions or []]
