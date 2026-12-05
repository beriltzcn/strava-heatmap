namespace StravaHeatmap.Api.Services;

// Our own exception type, so Strava failures can be told apart from other errors.
public class StravaAuthException : Exception
{
    public int StatusCode { get; }

    public StravaAuthException(string message, int statusCode = StatusCodes.Status400BadRequest)
        : base(message)
    {
        StatusCode = statusCode;
    }
}
