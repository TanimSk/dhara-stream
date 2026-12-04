"""Fill in per-quality sizes for videos uploaded before they were recorded: `manage.py measure_sizes`."""

from django.core.management.base import BaseCommand

from library.models import Video
from library.storage import apply_sizes, measure
from utils.r2 import R2, R2Error


class Command(BaseCommand):
    help = "Measure stored bytes per quality for ready videos (from bucket listings)."

    def add_arguments(self, parser):
        parser.add_argument("--all", action="store_true", help="Re-measure videos that already have sizes.")

    def handle(self, *args, **opts):
        done = skipped = failed = 0
        for video in Video.objects.select_related("client__bucket").filter(status=Video.Status.READY):
            if not opts["all"] and video.renditions and all("bytes" in r for r in video.renditions):
                skipped += 1
                continue
            bucket = getattr(video.client, "bucket", None)
            if not (bucket and bucket.is_ready):
                skipped += 1
                continue
            try:
                total, per_height = measure(video, R2.for_bucket(bucket))
            except R2Error as exc:
                self.stderr.write(f"{video.id}: {exc}")
                failed += 1
                continue
            apply_sizes(video, total, per_height)
            video.save(update_fields=["size_bytes", "renditions", "updated_at"])
            done += 1
        self.stdout.write(f"measured {done}, skipped {skipped}, failed {failed}")
