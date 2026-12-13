using System.Runtime.InteropServices;
using System.Text;
using Docnet.Core;
using Docnet.Core.Models;
using PdfSharpCore.Drawing;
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
}

public interface IPdfProcessingService
{
    Task<RenderResultDto> RenderPagesAsync(
        Stream pdfStream,
        CancellationToken cancellationToken = default);

    Task<byte[]> StampSignatureAsync(
        Stream pdfStream,
        byte[] signaturePngBytes,
        int pageIndex = -1,
        double sigX = 25,
        double sigY = 650,
        double sigWidth = 200,
        double sigHeight = 110,
        CancellationToken cancellationToken = default);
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
        CancellationToken cancellationToken = default)
    {
        byte[]? pdfBytes = null;
        try
        {
            if (pdfStream == null)
            {
                const string nullMsg = "ملف الـ PDF فارغ أو غير صالح.";
                _fileErrorLogger.LogError(
                    source: "PdfProcessingService.RenderPagesAsync",
                    message: nullMsg,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: "Length=0 (pdfStream is null)");
                return new RenderResultDto { Success = false, ErrorMessage = nullMsg };
            }

            using var memoryStream = new MemoryStream();
            await pdfStream.CopyToAsync(memoryStream, cancellationToken);
            pdfBytes = memoryStream.ToArray();

            if (!ValidatePdfBytes(pdfBytes, out var validationError, out var diagnostics))
            {
                _logger.LogWarning("Invalid PDF stream in RenderPagesAsync: {Diagnostics}", diagnostics);
                _fileErrorLogger.LogError(
                    source: "PdfProcessingService.RenderPagesAsync",
                    message: validationError,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: diagnostics);
                return new RenderResultDto { Success = false, ErrorMessage = validationError };
            }

            cancellationToken.ThrowIfCancellationRequested();

            var pointDimensions = new List<(double Width, double Height)>();
            using (var pdfSharpDoc = PdfReader.Open(new MemoryStream(pdfBytes), PdfDocumentOpenMode.Import))
            {
                for (int i = 0; i < pdfSharpDoc.Pages.Count; i++)
                {
                    pointDimensions.Add((pdfSharpDoc.Pages[i].Width.Point, pdfSharpDoc.Pages[i].Height.Point));
                }
            }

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
            _logger.LogError(ex, "Error rendering PDF pages via PDFium/PdfSharp.");
            _fileErrorLogger.LogError(
                source: "PdfProcessingService.RenderPagesAsync",
                message: ex.Message,
                exception: ex,
                httpContext: _httpContextAccessor?.HttpContext,
                details: BuildSafePdfDiagnostics(pdfBytes));
            return new RenderResultDto
            {
                Success = false,
                ErrorMessage = $"فشل في معالجة ملف الـ PDF: {ex.Message}"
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
        CancellationToken cancellationToken = default)
    {
        byte[]? originalPdfBytes = null;
        try
        {
            if (pdfStream == null)
            {
                const string nullMsg = "ملف الـ PDF فارغ أو غير صالح.";
                _fileErrorLogger.LogError(
                    source: "PdfProcessingService.StampSignatureAsync",
                    message: nullMsg,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: "Length=0 (pdfStream is null)");
                throw new InvalidDataException(nullMsg);
            }

            using var memoryStream = new MemoryStream();
            await pdfStream.CopyToAsync(memoryStream, cancellationToken);
            originalPdfBytes = memoryStream.ToArray();

            if (!ValidatePdfBytes(originalPdfBytes, out var validationError, out var diagnostics))
            {
                _logger.LogWarning("Invalid PDF stream in StampSignatureAsync: {Diagnostics}", diagnostics);
                _fileErrorLogger.LogError(
                    source: "PdfProcessingService.StampSignatureAsync",
                    message: validationError,
                    httpContext: _httpContextAccessor?.HttpContext,
                    details: diagnostics);
                throw new InvalidDataException(validationError);
            }

            cancellationToken.ThrowIfCancellationRequested();

            using var outputStream = new MemoryStream();
            using (var document = PdfReader.Open(new MemoryStream(originalPdfBytes), PdfDocumentOpenMode.Modify))
            {
                if (document.Pages.Count > 0 && signaturePngBytes.Length > 0)
                {
                    int targetIndex = (pageIndex < 0 || pageIndex >= document.Pages.Count)
                        ? document.Pages.Count - 1
                        : pageIndex;

                    var targetPage = document.Pages[targetIndex];
                    using var sigGfx = XGraphics.FromPdfPage(targetPage);
                    var sigXImage = XImage.FromStream(() => new MemoryStream(signaturePngBytes));
                    sigGfx.DrawImage(sigXImage, sigX, sigY, sigWidth, sigHeight);
                }

                document.Save(outputStream, false);
            }

            return outputStream.ToArray();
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
            _logger.LogError(ex, "Error stamping electronic signature onto PDF.");
            _fileErrorLogger.LogError(
                source: "PdfProcessingService.StampSignatureAsync",
                message: ex.Message,
                exception: ex,
                httpContext: _httpContextAccessor?.HttpContext,
                details: BuildSafePdfDiagnostics(originalPdfBytes));
            throw new InvalidDataException($"تعذر قراءة ملف الـ PDF أو أنه تالف: {ex.Message}", ex);
        }
    }

    private static bool ValidatePdfBytes(byte[]? pdfBytes, out string errorMessage, out string diagnostics)
    {
        diagnostics = BuildSafePdfDiagnostics(pdfBytes);

        if (pdfBytes == null || pdfBytes.Length == 0)
        {
            errorMessage = "ملف الـ PDF فارغ أو غير صالح.";
            return false;
        }

        if (!HasValidPdfHeader(pdfBytes))
        {
            errorMessage = "البيانات المستلمة ليست ملف PDF صالحاً (ترويسة %PDF- غير موجودة).";
            return false;
        }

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

        int previewLen = Math.Min(pdfBytes.Length, 24);
        string hex = BitConverter.ToString(pdfBytes, 0, previewLen);
        var asciiBuilder = new StringBuilder(previewLen);
        for (int i = 0; i < previewLen; i++)
        {
            byte b = pdfBytes[i];
            asciiBuilder.Append(b >= 0x20 && b <= 0x7E ? (char)b : '.');
        }

        return $"Length={pdfBytes.Length}, HeaderHex={hex}, HeaderAscii=\"{asciiBuilder}\"";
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
