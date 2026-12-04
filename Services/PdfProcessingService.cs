using System.Runtime.InteropServices;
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

    public PdfProcessingService(ILogger<PdfProcessingService> logger)
    {
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    public async Task<RenderResultDto> RenderPagesAsync(
        Stream pdfStream,
        CancellationToken cancellationToken = default)
    {
        try
        {
            using var memoryStream = new MemoryStream();
            await pdfStream.CopyToAsync(memoryStream, cancellationToken);
            byte[] pdfBytes = memoryStream.ToArray();

            if (pdfBytes.Length == 0)
            {
                return new RenderResultDto { Success = false, ErrorMessage = "الملف فارغ أو غير صالح." };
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
            _logger.LogError(ex, "Error rendering PDF pages via PDFium engine.");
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
        try
        {
            using var memoryStream = new MemoryStream();
            await pdfStream.CopyToAsync(memoryStream, cancellationToken);
            byte[] originalPdfBytes = memoryStream.ToArray();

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
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error stamping electronic signature onto PDF.");
            throw;
        }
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
