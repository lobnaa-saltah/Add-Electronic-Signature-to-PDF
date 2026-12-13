using System.Text;

namespace AddSignature.Services;

public interface IServerErrorLogger
{
    void LogError(
        string source,
        string message,
        Exception? exception = null,
        HttpContext? httpContext = null,
        string? key = null,
        string? requestUrl = null,
        int? httpStatus = null,
        string? details = null,
        string severity = "ERROR");
}

public sealed class ServerErrorLogger : IServerErrorLogger
{
    public const string LogDirectoryPath = @"C:\Logs";
    public const string LogFilePath = @"C:\Logs\pdfstamp.txt";
    private static readonly object FileLock = new();

    public void LogError(
        string source,
        string message,
        Exception? exception = null,
        HttpContext? httpContext = null,
        string? key = null,
        string? requestUrl = null,
        int? httpStatus = null,
        string? details = null,
        string severity = "ERROR")
    {
        try
        {
            Directory.CreateDirectory(LogDirectoryPath);

            var sb = new StringBuilder();
            sb.AppendLine("========================================================================");
            sb.AppendLine($"Timestamp : {DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss.fff zzz}");
            sb.AppendLine($"Severity  : {(string.IsNullOrWhiteSpace(severity) ? "ERROR" : severity.Trim().ToUpperInvariant())}");
            sb.AppendLine($"Source    : {(string.IsNullOrWhiteSpace(source) ? "Unknown" : source.Trim())}");
            sb.AppendLine($"Message   : {message}");

            if (httpContext != null)
            {
                var req = httpContext.Request;
                var fullPath = $"{req.PathBase}{req.Path}{req.QueryString}";
                sb.AppendLine($"ServerReq : {req.Method} {fullPath}");

                if (string.IsNullOrWhiteSpace(key) && req.Query.TryGetValue("key", out var queryKey))
                {
                    key = queryKey.ToString();
                }
            }

            if (!string.IsNullOrWhiteSpace(key))
            {
                sb.AppendLine($"Key       : {key.Trim()}");
            }

            if (!string.IsNullOrWhiteSpace(requestUrl))
            {
                sb.AppendLine($"TargetUrl : {requestUrl.Trim()}");
            }

            if (httpStatus.HasValue)
            {
                sb.AppendLine($"HttpStatus: {httpStatus.Value}");
            }

            if (!string.IsNullOrWhiteSpace(details))
            {
                sb.AppendLine($"Details   : {details}");
            }

            if (exception != null)
            {
                sb.AppendLine("Exception :");
                sb.AppendLine(exception.ToString());
            }

            sb.AppendLine();

            lock (FileLock)
            {
                File.AppendAllText(LogFilePath, sb.ToString(), Encoding.UTF8);
            }
        }
        catch
        {
        }
    }
}
