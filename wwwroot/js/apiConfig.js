/**
 * Normalize an API base URL by trimming whitespace and stripping trailing slashes.
 * @param {string} url
 * @returns {string}
 */
export function normalizeApiBaseUrl(url) {
    if (typeof url !== "string") {
        return "";
    }
    return url.trim().replace(/\/+$/, "");
}

/**
 * Read the configured API base URL injected by Razor from appsettings.json.
 * @returns {string}
 */
export function getApiBaseUrl() {
    const rawUrl =
        typeof window !== "undefined" &&
        window.__APP_CONFIG__ &&
        typeof window.__APP_CONFIG__.apiBaseUrl === "string"
            ? window.__APP_CONFIG__.apiBaseUrl
            : "";

    return normalizeApiBaseUrl(rawUrl);
}

/**
 * Build a full endpoint URL from a path and the configured ApiBaseUrl
 * without producing duplicate slashes (e.g., //api).
 * @param {string} path
 * @param {string} [baseUrl]
 * @returns {string}
 */
export function buildApiUrl(path, baseUrl = getApiBaseUrl()) {
    const normalizedBase = normalizeApiBaseUrl(baseUrl);
    const normalizedPath = String(path || "").trim().replace(/^\/+/, "");

    if (!normalizedPath) {
        return normalizedBase;
    }

    return normalizedBase ? `${normalizedBase}/${normalizedPath}` : `/${normalizedPath}`;
}
