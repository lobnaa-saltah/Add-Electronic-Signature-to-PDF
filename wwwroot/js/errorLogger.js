import { buildAppUrl } from './apiConfig.js?v=20261206_v3';

export async function reportClientError({
    severity = 'ERROR',
    source = 'Client',
    message = '',
    requestUrl = '',
    key = '',
    httpStatus = null,
    details = '',
    stack = ''
} = {}) {
    if (typeof fetch !== 'function') return;

    try {
        const endpoint = buildAppUrl('api/error-log');
        await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json'
            },
            body: JSON.stringify({
                severity,
                source,
                message: String(message || ''),
                requestUrl: String(requestUrl || ''),
                pageUrl: typeof window !== 'undefined' && window.location ? window.location.href : '',
                key: String(key || ''),
                httpStatus: typeof httpStatus === 'number' ? httpStatus : null,
                details: String(details || ''),
                stack: String(stack || '')
            }),
            keepalive: true
        });
    } catch {
    }
}
