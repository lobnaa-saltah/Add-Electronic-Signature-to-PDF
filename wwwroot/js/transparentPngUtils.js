function hasExistingTransparency(imageData) {
    const data = imageData.data;
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 250) {
            return true;
        }
    }
    return false;
}

function isCornerWhite(data, width, height) {
    const coords = [
        [0, 0],
        [Math.max(0, width - 1), 0],
        [0, Math.max(0, height - 1)],
        [Math.max(0, width - 1), Math.max(0, height - 1)]
    ];

    let whiteCorners = 0;
    for (const [x, y] of coords) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if (r >= 228 && g >= 228 && b >= 228) {
            whiteCorners++;
        }
    }
    return whiteCorners >= 2;
}

function loadImageElement(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = (err) => reject(err);
        img.src = src;
    });
}

export async function ensureTransparentPngDataUrl(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return dataUrl;
    const trimmed = dataUrl.trim();
    if (!trimmed) return null;

    if (typeof document === 'undefined') return trimmed;

    let img;
    try {
        img = await loadImageElement(trimmed);
    } catch {
        return trimmed;
    }

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return trimmed;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return trimmed;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    let imageData;
    try {
        imageData = ctx.getImageData(0, 0, w, h);
    } catch {
        return trimmed;
    }

    const data = imageData.data;
    if (hasExistingTransparency(imageData)) {
        if (/^data:image\/png/i.test(trimmed)) {
            return trimmed;
        }
        return canvas.toDataURL('image/png');
    }

    if (!isCornerWhite(data, w, h)) {
        return canvas.toDataURL('image/png');
    }

    for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const chroma = max - min;

        if (min >= 225 && chroma <= 22) {
            const lum = (r + g + b) / 3;
            if (lum >= 245 && chroma <= 16) {
                data[i + 3] = 0;
            } else if (lum > 225) {
                const whiteFactor = (lum - 225) / (245 - 225);
                const chromaFactor = 1 - Math.min(1, chroma / 22);
                const alphaRatio = Math.max(0.08, 1 - whiteFactor * chromaFactor);
                data[i] = Math.max(0, Math.min(255, Math.round((r - 255 * (1 - alphaRatio)) / alphaRatio)));
                data[i + 1] = Math.max(0, Math.min(255, Math.round((g - 255 * (1 - alphaRatio)) / alphaRatio)));
                data[i + 2] = Math.max(0, Math.min(255, Math.round((b - 255 * (1 - alphaRatio)) / alphaRatio)));
                data[i + 3] = Math.round(255 * alphaRatio);
            }
        }
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL('image/png');
}
