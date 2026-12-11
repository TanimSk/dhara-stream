from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework import serializers

from .hls import CODECS_RE
from .models import Category, ShareLink, Video

SHARE_MIN = timedelta(minutes=5)
SHARE_MAX = timedelta(days=365)


class CategorySerializer(serializers.ModelSerializer):
    video_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Category
        fields = ["id", "name", "description", "visibility", "video_count", "created_at"]
        read_only_fields = ["id", "video_count", "created_at"]

    def validate_name(self, value):
        client = self.context["client"]
        qs = Category.objects.filter(client=client, name__iexact=value.strip())
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("You already have a category with this name.")
        return value.strip()


class CategoryField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        return Category.objects.filter(client=self.context["client"])


class VideoSerializer(serializers.ModelSerializer):
    category = CategoryField(allow_null=True, required=False)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    effective_visibility = serializers.SerializerMethodField()
    qualities = serializers.SerializerMethodField()
    rendition_info = serializers.SerializerMethodField()
    thumbnail_url = serializers.SerializerMethodField()

    class Meta:
        model = Video
        fields = [
            "id", "title", "description", "visibility", "effective_visibility", "category", "category_name",
            "status", "source", "uploaded_via", "original_filename", "duration", "width", "height",
            "size_bytes", "qualities", "rendition_info", "share_enabled", "thumbnail_url", "created_at", "ready_at",
        ]
        read_only_fields = [
            "id", "effective_visibility", "category_name", "status", "source", "uploaded_via",
            "original_filename", "duration", "width", "height", "size_bytes", "qualities", "rendition_info",
            "thumbnail_url", "created_at", "ready_at",
        ]

    def get_effective_visibility(self, obj):
        return "private" if obj.is_private else "public"

    def get_qualities(self, obj):
        return sorted((r["height"] for r in obj.renditions or []), reverse=True)

    def get_rendition_info(self, obj):
        """Per quality: label, real pixel size, target bitrate and stored bytes (None if never measured)."""
        out = [
            {
                "quality": r["height"],
                "width": r.get("width", 0),
                "height": r.get("pixel_height") or r["height"],
                "bitrate": r.get("bandwidth", 0),
                "bytes": r.get("bytes"),
            }
            for r in obj.renditions or []
        ]
        return sorted(out, key=lambda r: r["quality"], reverse=True)

    def update(self, instance, validated_data):
        video = super().update(instance, validated_data)
        if "share_enabled" in validated_data and not video.share_enabled:
            # Turning sharing off kills every link; turning it back on starts from a clean slate.
            video.share_links.all().delete()
        return video

    def get_thumbnail_url(self, obj):
        r2 = self.context.get("r2")
        if not (r2 and obj.has_thumbnail):
            return None
        return r2.presign_get_shared(f"{obj.id}/thumb.jpg", settings.THUMBNAIL_URL_TTL)


class VideoCreateSerializer(serializers.ModelSerializer):
    category = CategoryField(allow_null=True, required=False)

    class Meta:
        model = Video
        fields = ["title", "description", "category", "visibility", "source", "uploaded_via", "original_filename"]


class UploadUrlsSerializer(serializers.Serializer):
    files = serializers.ListField(
        child=serializers.CharField(max_length=64), min_length=1, max_length=settings.MAX_PRESIGN_BATCH
    )


class RenditionSerializer(serializers.Serializer):
    # Quality label (the short side: a 1080x1920 portrait video is "1080p").
    height = serializers.ChoiceField(choices=settings.ALLOWED_HEIGHTS)
    # Real pixel size of this rendition.
    width = serializers.IntegerField(min_value=16, max_value=8192)
    pixel_height = serializers.IntegerField(min_value=16, max_value=8192, required=False)
    bandwidth = serializers.IntegerField(min_value=1000, max_value=200_000_000)
    codecs = serializers.CharField(required=False, allow_blank=True, default="")
    playlist = serializers.CharField(trim_whitespace=False)

    def validate_codecs(self, value):
        if value and not CODECS_RE.match(value):
            raise serializers.ValidationError("Invalid codecs string.")
        return value


class CompleteSerializer(serializers.Serializer):
    duration = serializers.FloatField(min_value=0.1, max_value=24 * 3600)
    width = serializers.IntegerField(min_value=16, max_value=8192)
    height = serializers.IntegerField(min_value=16, max_value=8192)
    size_bytes = serializers.IntegerField(min_value=0, required=False, default=0)
    has_thumbnail = serializers.BooleanField(default=False)
    renditions = RenditionSerializer(many=True, required=False, default=list)

    def validate_renditions(self, value):
        heights = [r["height"] for r in value]
        if len(heights) != len(set(heights)):
            raise serializers.ValidationError("Each quality may appear once.")
        return value


class ShareLinkSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = ShareLink
        fields = ["id", "url", "expires_at", "created_at"]

    def get_url(self, obj):
        return f"{settings.PLAYER_ORIGIN}/embed/share/{obj.code}"


class ShareLinkCreateSerializer(serializers.Serializer):
    """A preset lifetime in seconds, an exact moment (custom), or never (unlimited)."""

    never = serializers.BooleanField(required=False, default=False)
    expires_in = serializers.IntegerField(required=False, min_value=int(SHARE_MIN.total_seconds()),
                                          max_value=int(SHARE_MAX.total_seconds()))
    expires_at = serializers.DateTimeField(required=False)

    def validate(self, attrs):
        now = timezone.now()
        if attrs.get("never"):
            return {"expires_at": None}
        if "expires_in" in attrs:
            at = now + timedelta(seconds=attrs["expires_in"])
        elif "expires_at" in attrs:
            at = attrs["expires_at"]
            if at < now + SHARE_MIN:
                raise serializers.ValidationError({"expires_at": "Pick a time at least 5 minutes from now."})
            if at > now + SHARE_MAX:
                raise serializers.ValidationError({"expires_at": "Links can last up to a year."})
        else:
            raise serializers.ValidationError("Choose when the link expires.")
        return {"expires_at": at}


class BulkSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.UUIDField(), min_length=1, max_length=100)
    action = serializers.ChoiceField(choices=["delete", "move"])
    category = CategoryField(allow_null=True, required=False)

    def validate(self, attrs):
        if attrs["action"] == "move" and "category" not in attrs:
            raise serializers.ValidationError({"category": "Choose a category (or none)."})
        return attrs
