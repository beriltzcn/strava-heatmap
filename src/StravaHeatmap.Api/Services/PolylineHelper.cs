namespace StravaHeatmap.Api.Services;

// Decodes coordinates from Strava's Google-encoded polyline format.
internal static class PolylineHelper
{
    public static bool TryDecodeFirstPoint(string? encoded, out double lat, out double lng)
    {
        lat = 0;
        lng = 0;

        if (string.IsNullOrEmpty(encoded))
        {
            return false;
        }

        var index = 0;
        if (!TryReadDelta(encoded, ref index, out var rawLat) ||
            !TryReadDelta(encoded, ref index, out var rawLng))
        {
            return false;
        }

        lat = rawLat / 1e5;
        lng = rawLng / 1e5;
        return true;
    }

    private static bool TryReadDelta(string encoded, ref int index, out int delta)
    {
        var result = 0;
        var shift = 0;

        while (index < encoded.Length)
        {
            var b = encoded[index++] - 63;
            result |= (b & 0x1f) << shift;
            shift += 5;

            if (b < 0x20)
            {
                delta = (result & 1) != 0 ? ~(result >> 1) : (result >> 1);
                return true;
            }
        }

        delta = 0;
        return false;
    }
}
