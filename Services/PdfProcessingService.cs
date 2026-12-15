using System.Runtime.InteropServices;
using System.Text;
using Docnet.Core;
using Docnet.Core.Models;
using PdfSharpCore.Drawing;
using PdfSharpCore.Pdf;
using PdfSharpCore.Pdf.IO;
using SkiaSharp;

namespace AddSignature.Services;

public class RenderedPageDto
{
    public int PageIndex { get; set; }
    public int PixelWidth { get; set; }
    public int PixelHeight { get; set; }
    public double PointWidth { get; set; }
    public double PointHeight { get; set; }
    public string ImageBase64 { get; set; } = string.Empty;
}

public class RenderResultDto
{
    public bool Success { get; set; }
    public int PageCount { get; set; }
    public List<RenderedPageDto> Pages { get; set; } = new();
    public string? ErrorMessage { get; set; }
    public string? ErrorCode { get; set; }
    public string? Step { get; set; }
}

public sealed class PdfRequestDiagnostics
{
    public string? ControllerAction { get; set; }
    public string? Endpoint { get; set; }
    public string? FileName { get; set; }
    public string? ContentType { get; set; }
    public string? Parameters { get; set; }
}

public sealed record PdfOverlayPlacement(
    byte[] ImageBytes,
    double X,
    double Y,
    double Width,
    double Height,
    int TargetPageIndex);

public interface IPdfProcessingService
{
    Task<RenderResultDto> RenderPagesAsync(
        Stream pdfStream,
        PdfRequestDiagnostics? requestInfo = null,
        CancellationToken cancellationToken = default);

    Task<byte[]> StampSignatureAsync(
        Stream pdfStream,
        byte[] signaturePngBytes,
        int pageIndex = -1,
        double sigX = 25,
        double sigY = 650,
        double sigWidth = 200,
        double sigHeight = 110,
        PdfRequestDiagnostics? requestInfo = null,
        CancellationToken cancellationToken = default,
        byte[]? stampPngBytes = null,
        double stampX = 0,
        double stampY = 0,
        double stampWidth = 0,
        double stampHeight = 0,
        int? stampPageIndex = null);
}

public class PdfProcessingService : IPdfProcessingService
{
    private readonly ILogger<PdfProcessingService> _logger;
    private readonly IServerErrorLogger _fileErrorLogger;
    private readonly IHttpContextAccessor? _httpContextAccessor;

    public PdfProcessingService(
        ILogger<PdfProcessingService> logger,
        IServerErrorLogger fileErrorLogger,
        IHttpContextAccessor? httpContextAccessor = null)
    {
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
        _fileErrorLogger = fileErrorLogger ?? throw new ArgumentNullException(nameof(fileErrorLogger));
        _httpContextAccessor = httpContextAccessor;
    }

    public async Task<RenderResultDto> RenderPagesAsync(
        Stream pdfStream,
        PdfRequestDiagnostics? requestInfo = null,
        CancellationToken cancellationToken = default)
    {
        const string step = "render-pages";
        string stage = "StreamRead";
        string streamState = DescribeStreamState(pdfStream);
        byte[]? pdfBytes = null;
        try
        {
            if (pdfStream == null)
            {
                const string nullMsg = "ملف الـ PDF فارغ أو غير صالح.";
                _fileErrorLogger.LogError(
                    source: FormatLogSource(requestInfo, "PdfProcessingService.RenderPagesAsync", stage),
                    message: nullMsg,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: BuildFullDiagnostics(null, streamState, requestInfo, "PDF_EMPTY_STREAM"));
                return new RenderResultDto
                {
                    Success = false,
                    Step = step,
                    ErrorCode = "PDF_EMPTY_STREAM",
                    ErrorMessage = nullMsg
                };
            }

            using var memoryStream = new MemoryStream();
            await pdfStream.CopyToAsync(memoryStream, cancellationToken);
            pdfBytes = memoryStream.ToArray();

            stage = "ValidatePdfBytes";
            if (!ValidatePdfBytes(pdfBytes, out var validationError, out var errorCode, out var pdfDiagnostics))
            {
                string fullDetails = CombineDiagnostics(pdfDiagnostics, streamState, requestInfo, errorCode);
                _logger.LogWarning("Invalid PDF stream in RenderPagesAsync: {Diagnostics}", fullDetails);
                _fileErrorLogger.LogError(
                    source: FormatLogSource(requestInfo, "PdfProcessingService.RenderPagesAsync", stage),
                    message: validationError,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: fullDetails);
                return new RenderResultDto
                {
                    Success = false,
                    Step = step,
                    ErrorCode = errorCode,
                    ErrorMessage = validationError
                };
            }

            cancellationToken.ThrowIfCancellationRequested();

            var pointDimensions = new List<(double Width, double Height)>();
            stage = "PdfReader.Open";
            try
            {
                using var pdfSharpDoc = OpenPdfWithRecovery(pdfBytes, PdfDocumentOpenMode.Import);
                for (int i = 0; i < pdfSharpDoc.Pages.Count; i++)
                {
                    pointDimensions.Add((pdfSharpDoc.Pages[i].Width.Point, pdfSharpDoc.Pages[i].Height.Point));
                }
            }
            catch (Exception pdfSharpEx)
            {
                _logger.LogWarning(
                    pdfSharpEx,
                    "PdfReader.Open failed in RenderPagesAsync; falling back to PDFium page dimensions.");
                _fileErrorLogger.LogError(
                    source: FormatLogSource(requestInfo, "PdfProcessingService.RenderPagesAsync", stage),
                    message: $"PdfReader.Open fallback to PDFium: {pdfSharpEx.Message}",
                    exception: pdfSharpEx,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: BuildFullDiagnostics(pdfBytes, streamState, requestInfo, "PDF_READER_FALLBACK"),
                    severity: "WARNING");
            }

            stage = "DocLib.GetDocReader";
            var pages = new List<RenderedPageDto>();
            using (var docReader = DocLib.Instance.GetDocReader(pdfBytes, new PageDimensions(2.0)))
            {
                int pageCount = docReader.GetPageCount();

                for (int i = 0; i < pageCount; i++)
                {
                    cancellationToken.ThrowIfCancellationRequested();

                    using var pageReader = docReader.GetPageReader(i);
                    int pixelWidth = pageReader.GetPageWidth();
                    int pixelHeight = pageReader.GetPageHeight();
                    byte[] bgraBytes = pageReader.GetImage();

                    byte[] pngBytes = ConvertBgraToPng(bgraBytes, pixelWidth, pixelHeight);
                    string base64Url = "data:image/png;base64," + Convert.ToBase64String(pngBytes);

                    double ptWidth = i < pointDimensions.Count ? pointDimensions[i].Width : (pixelWidth / 2.0);
                    double ptHeight = i < pointDimensions.Count ? pointDimensions[i].Height : (pixelHeight / 2.0);

                    pages.Add(new RenderedPageDto
                    {
                        PageIndex = i,
                        PixelWidth = pixelWidth,
                        PixelHeight = pixelHeight,
                        PointWidth = ptWidth,
                        PointHeight = ptHeight,
                        ImageBase64 = base64Url
                    });
                }
            }

            return new RenderResultDto
            {
                Success = true,
                PageCount = pages.Count,
                Pages = pages
            };
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            string errorCode = stage == "PdfReader.Open" ? "PDF_READER_ERROR" : "PDF_RENDER_ERROR";
            _logger.LogError(ex, "Error in RenderPagesAsync at stage {Stage}.", stage);
            _fileErrorLogger.LogError(
                source: FormatLogSource(requestInfo, "PdfProcessingService.RenderPagesAsync", stage),
                message: ex.Message,
                exception: ex,
                httpContext: _httpContextAccessor?.HttpContext,
                details: BuildFullDiagnostics(pdfBytes, streamState, requestInfo, errorCode));
            return new RenderResultDto
            {
                Success = false,
                Step = step,
                ErrorCode = errorCode,
                ErrorMessage = $"فشل في مرحلة عرض الصفحات ({stage}): تعذر قراءة ملف الـ PDF أو أنه تالف."
            };
        }
    }

    public async Task<byte[]> StampSignatureAsync(
        Stream pdfStream,
        byte[] signaturePngBytes,
        int pageIndex = -1,
        double sigX = 25,
        double sigY = 650,
        double sigWidth = 200,
        double sigHeight = 110,
        PdfRequestDiagnostics? requestInfo = null,
        CancellationToken cancellationToken = default,
        byte[]? stampPngBytes = null,
        double stampX = 0,
        double stampY = 0,
        double stampWidth = 0,
        double stampHeight = 0,
        int? stampPageIndex = null)
    {
        string stage = "StreamRead";
        string streamState = DescribeStreamState(pdfStream);
        byte[]? originalPdfBytes = null;
        try
        {
            if (pdfStream == null)
            {
                const string nullMsg = "ملف الـ PDF فارغ أو غير صالح.";
                _fileErrorLogger.LogError(
                    source: FormatLogSource(requestInfo, "PdfProcessingService.StampSignatureAsync", stage),
                    message: nullMsg,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: BuildFullDiagnostics(null, streamState, requestInfo, "PDF_EMPTY_STREAM"));
                throw CreatePdfProcessingException(nullMsg, "stamp-signature", "PDF_EMPTY_STREAM");
            }

            using var memoryStream = new MemoryStream();
            await pdfStream.CopyToAsync(memoryStream, cancellationToken);
            originalPdfBytes = memoryStream.ToArray();

            stage = "ValidatePdfBytes";
            if (!ValidatePdfBytes(originalPdfBytes, out var validationError, out var errorCode, out var pdfDiagnostics))
            {
                string fullDetails = CombineDiagnostics(pdfDiagnostics, streamState, requestInfo, errorCode);
                _logger.LogWarning("Invalid PDF stream in StampSignatureAsync: {Diagnostics}", fullDetails);
                _fileErrorLogger.LogError(
                    source: FormatLogSource(requestInfo, "PdfProcessingService.StampSignatureAsync", stage),
                    message: validationError,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: fullDetails);
                throw CreatePdfProcessingException(validationError, "stamp-signature", errorCode);
            }

            cancellationToken.ThrowIfCancellationRequested();

            var overlays = BuildOverlayPlacements(
                signaturePngBytes,
                sigX,
                sigY,
                sigWidth,
                sigHeight,
                pageIndex,
                stampPngBytes,
                stampX,
                stampY,
                stampWidth,
                stampHeight,
                stampPageIndex ?? pageIndex);

            using var outputStream = new MemoryStream();
            stage = "PdfReader.Open";
            PdfDocument? document = null;
            try
            {
                document = OpenPdfWithRecovery(originalPdfBytes, PdfDocumentOpenMode.Modify);
            }
            catch (Exception pdfSharpEx)
            {
                _logger.LogWarning(
                    pdfSharpEx,
                    "PdfReader.Open failed in StampSignatureAsync; falling back to PDFium rebuild.");
                _fileErrorLogger.LogError(
                    source: FormatLogSource(requestInfo, "PdfProcessingService.StampSignatureAsync", stage),
                    message: $"PdfReader.Open fallback to PDFium rebuild: {pdfSharpEx.Message}",
                    exception: pdfSharpEx,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: BuildFullDiagnostics(originalPdfBytes, streamState, requestInfo, "PDF_READER_FALLBACK"),
                    severity: "WARNING");
            }

            if (document != null)
            {
                using (document)
                {
                    if (document.Pages.Count > 0 && overlays.Count > 0)
                    {
                        var pageGroups = GroupOverlaysByResolvedPage(overlays, document.Pages.Count);
                        foreach (var group in pageGroups)
                        {
                            var targetPage = document.Pages[group.Key];
                            stage = "XGraphics.FromPdfPage";
                            using var sigGfx = XGraphics.FromPdfPage(targetPage);
                            stage = "XImage.FromStream";
                            DrawOverlaysOnGraphics(sigGfx, group.Value, ref stage);
                        }
                    }

                    stage = "PdfDocument.Save";
                    document.Save(outputStream, false);
                }

                return outputStream.ToArray();
            }

            stage = "PdfiumFallbackStamp";
            return StampViaPdfiumRebuild(
                originalPdfBytes,
                overlays,
                cancellationToken);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (InvalidDataException)
        {
            throw;
        }
        catch (Exception ex)
        {
            string errorCode = stage switch
            {
                "PdfReader.Open" => "PDF_READER_ERROR",
                "XImage.FromStream" => "SIGNATURE_IMAGE_ERROR",
                _ => "PDF_STAMP_ERROR"
            };
            _logger.LogError(ex, "Error stamping electronic signature onto PDF at stage {Stage}.", stage);
            _fileErrorLogger.LogError(
                source: FormatLogSource(requestInfo, "PdfProcessingService.StampSignatureAsync", stage),
                message: ex.Message,
                exception: ex,
                httpContext: _httpContextAccessor?.HttpContext,
                details: BuildFullDiagnostics(originalPdfBytes, streamState, requestInfo, errorCode));
            throw CreatePdfProcessingException(
                $"فشل في مرحلة تثبيت التوقيع ({stage}): تعذر قراءة ملف الـ PDF أو صورة التوقيع.",
                "stamp-signature",
                errorCode,
                ex);
        }
    }

    private static PdfDocument OpenPdfWithRecovery(
        byte[] pdfBytes,
        PdfDocumentOpenMode openMode)
    {
        try
        {
            return PdfReader.Open(new MemoryStream(pdfBytes), openMode);
        }
        catch (Exception)
        {
            var eofOffsets = FindEofEndOffsets(pdfBytes);
            for (int i = eofOffsets.Count - 2; i >= 0; i--)
            {
                int candidateLen = eofOffsets[i];
                if (candidateLen < 32 || candidateLen >= pdfBytes.Length)
                {
                    continue;
                }

                try
                {
                    var candidate = new byte[candidateLen];
                    Buffer.BlockCopy(pdfBytes, 0, candidate, 0, candidateLen);
                    return PdfReader.Open(new MemoryStream(candidate), openMode);
                }
                catch
                {
                }
            }

            throw;
        }
    }

    private static List<int> FindEofEndOffsets(byte[] pdfBytes)
    {
        var offsets = new List<int>();
        ReadOnlySpan<byte> marker = "%%EOF"u8;
        ReadOnlySpan<byte> span = pdfBytes;
        int searchStart = 0;

        while (searchStart <= span.Length - marker.Length)
        {
            int idx = span.Slice(searchStart).IndexOf(marker);
            if (idx < 0)
            {
                break;
            }
            int endOffset = searchStart + idx + marker.Length;
            offsets.Add(endOffset);
            searchStart = endOffset;
        }

        return offsets;
    }

    private static int ResolveTargetPageIndex(int requestedIndex, int pageCount)
    {
        if (pageCount <= 0)
        {
            return 0;
        }
        return (requestedIndex < 0 || requestedIndex >= pageCount)
            ? pageCount - 1
            : requestedIndex;
    }

    private static Dictionary<int, List<PdfOverlayPlacement>> GroupOverlaysByResolvedPage(
        IReadOnlyList<PdfOverlayPlacement> overlays,
        int pageCount)
    {
        var grouped = new Dictionary<int, List<PdfOverlayPlacement>>();
        foreach (var overlay in overlays)
        {
            int targetIdx = ResolveTargetPageIndex(overlay.TargetPageIndex, pageCount);
            if (!grouped.TryGetValue(targetIdx, out var list))
            {
                list = new List<PdfOverlayPlacement>();
                grouped[targetIdx] = list;
            }
            list.Add(overlay);
        }
        return grouped;
    }

    private static List<PdfOverlayPlacement> BuildOverlayPlacements(
        byte[]? signaturePngBytes,
        double sigX,
        double sigY,
        double sigWidth,
        double sigHeight,
        int sigPageIndex,
        byte[]? stampPngBytes,
        double stampX,
        double stampY,
        double stampWidth,
        double stampHeight,
        int stampPageIndex)
    {
        var overlays = new List<PdfOverlayPlacement>(2);

        if (signaturePngBytes != null && signaturePngBytes.Length > 0 && sigWidth > 0 && sigHeight > 0)
        {
            overlays.Add(new PdfOverlayPlacement(signaturePngBytes, sigX, sigY, sigWidth, sigHeight, sigPageIndex));
        }

        if (stampPngBytes != null && stampPngBytes.Length > 0 && stampWidth > 0 && stampHeight > 0)
        {
            overlays.Add(new PdfOverlayPlacement(stampPngBytes, stampX, stampY, stampWidth, stampHeight, stampPageIndex));
        }

        return overlays;
    }

    private static void DrawOverlaysOnGraphics(
        XGraphics gfx,
        IReadOnlyList<PdfOverlayPlacement> overlays,
        ref string stage)
    {
        foreach (var overlay in overlays)
        {
            stage = "XImage.FromStream";
            var imageBytes = overlay.ImageBytes;
            var xImg = XImage.FromStream(() => new MemoryStream(imageBytes));
            stage = "XGraphics.DrawImage";
            gfx.DrawImage(xImg, overlay.X, overlay.Y, overlay.Width, overlay.Height);
        }
    }

    private static byte[] StampViaPdfiumRebuild(
        byte[] originalPdfBytes,
        IReadOnlyList<PdfOverlayPlacement> overlays,
        CancellationToken cancellationToken)
    {
        using var outputStream = new MemoryStream();
        using var rebuiltDoc = new PdfDocument();
        using var docReader = DocLib.Instance.GetDocReader(originalPdfBytes, new PageDimensions(2.0));
        int pageCount = docReader.GetPageCount();
        var overlaysByPage = GroupOverlaysByResolvedPage(overlays, pageCount);

        for (int i = 0; i < pageCount; i++)
        {
            cancellationToken.ThrowIfCancellationRequested();

            using var pageReader = docReader.GetPageReader(i);
            int pixelWidth = pageReader.GetPageWidth();
            int pixelHeight = pageReader.GetPageHeight();
            byte[] bgraBytes = pageReader.GetImage();
            byte[] pagePngBytes = ConvertBgraToPng(bgraBytes, pixelWidth, pixelHeight);

            double ptWidth = pixelWidth / 2.0;
            double ptHeight = pixelHeight / 2.0;

            var page = rebuiltDoc.AddPage();
            page.Width = XUnit.FromPoint(ptWidth);
            page.Height = XUnit.FromPoint(ptHeight);

            using var gfx = XGraphics.FromPdfPage(page);
            var pageXImage = XImage.FromStream(() => new MemoryStream(pagePngBytes));
            gfx.DrawImage(pageXImage, 0, 0, ptWidth, ptHeight);

            if (overlaysByPage.TryGetValue(i, out var pageOverlays) && pageOverlays.Count > 0)
            {
                string stage = "XImage.FromStream";
                DrawOverlaysOnGraphics(gfx, pageOverlays, ref stage);
            }
        }

        rebuiltDoc.Save(outputStream, false);
        return outputStream.ToArray();
    }

    private static InvalidDataException CreatePdfProcessingException(
        string message,
        string step,
        string errorCode,
        Exception? innerException = null)
    {
        var ex = innerException != null
            ? new InvalidDataException(message, innerException)
            : new InvalidDataException(message);
        ex.Data["Step"] = step;
        ex.Data["ErrorCode"] = errorCode;
        return ex;
    }

    private static string FormatLogSource(PdfRequestDiagnostics? requestInfo, string fallbackSource, string stage)
    {
        if (requestInfo == null || string.IsNullOrWhiteSpace(requestInfo.ControllerAction))
        {
            return $"{fallbackSource} [{stage}]";
        }
        return $"{requestInfo.ControllerAction} -> {fallbackSource} [{stage}]";
    }

    private static string DescribeStreamState(Stream? stream)
    {
        if (stream == null)
        {
            return "StreamState=[null]";
        }

        string pos = "N/A";
        string len = "N/A";
        try
        {
            if (stream.CanSeek)
            {
                pos = stream.Position.ToString();
                len = stream.Length.ToString();
            }
        }
        catch
        {
        }

        return $"StreamState=[CanRead={stream.CanRead}, CanSeek={stream.CanSeek}, Position={pos}, Length={len}]";
    }

    private static string BuildFullDiagnostics(
        byte[]? pdfBytes,
        string streamState,
        PdfRequestDiagnostics? requestInfo,
        string errorCode)
    {
        return CombineDiagnostics(BuildSafePdfDiagnostics(pdfBytes), streamState, requestInfo, errorCode);
    }

    private static string CombineDiagnostics(
        string pdfDiagnostics,
        string streamState,
        PdfRequestDiagnostics? requestInfo,
        string errorCode)
    {
        var sb = new StringBuilder();
        sb.Append($"ErrorCode={errorCode}");
        if (!string.IsNullOrWhiteSpace(requestInfo?.Endpoint))
        {
            sb.Append($", Endpoint={requestInfo.Endpoint}");
        }
        if (!string.IsNullOrWhiteSpace(requestInfo?.FileName))
        {
            sb.Append($", FileName={requestInfo.FileName}");
        }
        if (!string.IsNullOrWhiteSpace(requestInfo?.ContentType))
        {
            sb.Append($", ContentType={requestInfo.ContentType}");
        }
        if (!string.IsNullOrWhiteSpace(requestInfo?.Parameters))
        {
            sb.Append($", Params=[{requestInfo.Parameters}]");
        }
        sb.Append($", {streamState}");
        sb.Append($", {pdfDiagnostics}");
        return sb.ToString();
    }

    private static bool ValidatePdfBytes(
        byte[]? pdfBytes,
        out string errorMessage,
        out string errorCode,
        out string diagnostics)
    {
        diagnostics = BuildSafePdfDiagnostics(pdfBytes);

        if (pdfBytes == null || pdfBytes.Length == 0)
        {
            errorCode = "PDF_EMPTY_STREAM";
            errorMessage = "ملف الـ PDF فارغ أو غير صالح.";
            return false;
        }

        if (!HasValidPdfHeader(pdfBytes))
        {
            errorCode = "PDF_INVALID_STREAM";
            errorMessage = "البيانات المستلمة ليست ملف PDF صالحاً (ترويسة %PDF- غير موجودة).";
            return false;
        }

        errorCode = string.Empty;
        errorMessage = string.Empty;
        return true;
    }

    private static bool HasValidPdfHeader(byte[] pdfBytes)
    {
        if (pdfBytes.Length < 5)
        {
            return false;
        }

        int offset = 0;
        if (pdfBytes.Length >= 3 && pdfBytes[0] == 0xEF && pdfBytes[1] == 0xBB && pdfBytes[2] == 0xBF)
        {
            offset = 3;
        }

        int maxScan = Math.Min(pdfBytes.Length - 5, 64);
        while (offset <= maxScan)
        {
            byte b = pdfBytes[offset];
            if (b == 0x20 || b == 0x09 || b == 0x0D || b == 0x0A)
            {
                offset++;
                continue;
            }
            break;
        }

        if (offset + 5 > pdfBytes.Length)
        {
            return false;
        }

        return pdfBytes[offset] == 0x25
            && pdfBytes[offset + 1] == 0x50
            && pdfBytes[offset + 2] == 0x44
            && pdfBytes[offset + 3] == 0x46
            && pdfBytes[offset + 4] == 0x2D;
    }

    private static string BuildSafePdfDiagnostics(byte[]? pdfBytes)
    {
        if (pdfBytes == null)
        {
            return "Length=0 (null)";
        }

        if (pdfBytes.Length == 0)
        {
            return "Length=0";
        }

        int previewLen = Math.Min(pdfBytes.Length, 32);
        string hex = BitConverter.ToString(pdfBytes, 0, previewLen);
        var asciiBuilder = new StringBuilder(previewLen);
        for (int i = 0; i < previewLen; i++)
        {
            byte b = pdfBytes[i];
            asciiBuilder.Append(b >= 0x20 && b <= 0x7E ? (char)b : '.');
        }

        string classification = ClassifyBytes(pdfBytes);
        return $"Length={pdfBytes.Length}, Classification={classification}, HeaderHex={hex}, HeaderAscii=\"{asciiBuilder}\"";
    }

    private static string ClassifyBytes(byte[] pdfBytes)
    {
        if (HasValidPdfHeader(pdfBytes))
        {
            return "HasPdfHeader";
        }

        int previewLen = Math.Min(pdfBytes.Length, 64);
        string textPrefix = Encoding.UTF8.GetString(pdfBytes, 0, previewLen).TrimStart('\uFEFF', ' ', '\t', '\r', '\n');
        if (textPrefix.StartsWith("null", StringComparison.OrdinalIgnoreCase))
        {
            return "LiteralNullText";
        }
        if (textPrefix.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
        {
            return "DataUriPrefixNotDecoded";
        }
        if (textPrefix.StartsWith("{", StringComparison.Ordinal) || textPrefix.StartsWith("[", StringComparison.Ordinal))
        {
            return "JsonTextInsteadOfPdf";
        }
        if (textPrefix.StartsWith("<", StringComparison.Ordinal))
        {
            return "HtmlOrXmlInsteadOfPdf";
        }
        return "MissingPdfHeader";
    }

    private static byte[] ConvertBgraToPng(byte[] bgraBytes, int width, int height)
    {
        var info = new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Premul);
        using var bitmap = new SKBitmap();
        var gcHandle = GCHandle.Alloc(bgraBytes, GCHandleType.Pinned);
        try
        {
            bitmap.InstallPixels(info, gcHandle.AddrOfPinnedObject(), info.RowBytes);
            using var image = SKImage.FromBitmap(bitmap);
            using var data = image.Encode(SKEncodedImageFormat.Png, 100);
            return data.ToArray();
        }
        finally
        {
            if (gcHandle.IsAllocated)
            {
                gcHandle.Free();
            }
        }
    }
}
