/** Read at request time: another provider or login may have rotated the cookie. */
export function csrfTokenForRequest(api: string, fallback: string): string {
    try {
        if (new URL(api, window.location.href).origin !== window.location.origin)
            return fallback;
        const cookie = document.cookie.split(';').map(value => value.trim())
            .find(value => value.startsWith('csrftoken='));
        return cookie ? decodeURIComponent(cookie.slice('csrftoken='.length)) || fallback : fallback;
    } catch {
        return fallback;
    }
}
