export function normalizeApiBaseUrl(url) {
    if (typeof url !== "string") {
        return "";
    }
    return url.trim().replace(/\/+$/, "");
}

export function getApiBaseUrl() {
    const rawUrl =
        typeof window !== "undefined" &&
        window.__APP_CONFIG__ &&
        typeof window.__APP_CONFIG__.apiBaseUrl === "string"
            ? window.__APP_CONFIG__.apiBaseUrl
            : "";

    return normalizeApiBaseUrl(rawUrl);
}

export function buildApiUrl(path, baseUrl = getApiBaseUrl()) {
    const normalizedBase = normalizeApiBaseUrl(baseUrl);
    const normalizedPath = String(path || "").trim().replace(/^\/+/, "");

    if (!normalizedPath) {
        return normalizedBase;
    }

    return normalizedBase ? `${normalizedBase}/${normalizedPath}` : `/${normalizedPath}`;
}

export function getAppBaseUrl() {
    const config = typeof window !== "undefined" ? window.__APP_CONFIG__ : undefined;
    const rawBase =
        config && typeof config.appBaseUrl === "string"
            ? config.appBaseUrl
            : (config && typeof config.appBasePath === "string" ? config.appBasePath : "");

    return normalizeApiBaseUrl(rawBase);
}

export function buildAppUrl(relativePath, baseUrl = getAppBaseUrl()) {
    return buildApiUrl(relativePath, baseUrl);
}
