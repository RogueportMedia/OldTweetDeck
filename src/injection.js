(() => {
const XITTER_INSTANCES = {
    "xitter.sackettalum.net": {
        name: "Sackett Alumni Xitter",
        origin: "https://xitter.sackettalum.net",
        clientId: "2126429378685435904",
        redirectUri: "https://xitter.sackettalum.net/i/tweetdeck",
    },
    "xitter.space": {
        name: "Xitter",
        origin: "https://xitter.space",
        clientId: "2126438964024836096",
        redirectUri: "https://xitter.space/i/tweetdeck",
    },
};

const ACTIVE_HOST = location.hostname.toLowerCase();
const ACTIVE_INSTANCE = XITTER_INSTANCES[ACTIVE_HOST] || {
    name: "Xitter",
    origin: location.origin,
    clientId: "",
    redirectUri: `${location.origin}/i/tweetdeck`,
};

const XITTER_ORIGIN = ACTIVE_INSTANCE.origin;
const XITTER_NAME = ACTIVE_INSTANCE.name;
const XITTER_API_BASE = `${XITTER_ORIGIN}/api/v1`;
const OAUTH_CLIENT_ID = ACTIVE_INSTANCE.clientId;
const OAUTH_REDIRECT_URI = ACTIVE_INSTANCE.redirectUri;
const OAUTH_AUTHORIZE_URL = `${XITTER_ORIGIN}/oauth/authorize`;
const OAUTH_TOKEN_URL = `${XITTER_ORIGIN}/oauth/token`;
const OAUTH_SCOPE = "write";
const OAUTH_PENDING_KEY = "xitterOAuthPending";

let extId;
let isFirefox = navigator.userAgent.indexOf("Firefox") > -1;
let cookie = null;
let storedTokenResolve = null;
let storedTokenPromise = new Promise(resolve => {
    storedTokenResolve = resolve;
});

if (!window.chrome) window.chrome = {};
if (!window.chrome.runtime) window.chrome.runtime = {};
window.chrome.runtime.getURL = url => {
    if (!url.startsWith("/")) url = `/${url}`;
    return `${isFirefox ? "moz-extension://" : "chrome-extension://"}${extId}${url}`;
};

window.addEventListener("message", e => {
    if (e.source !== window || !e.data) return;
    if (e.data.extensionId) {
        console.log("got extensionId", e.data.extensionId);
        extId = e.data.extensionId;
        main().catch(error => console.error("Unable to start OldTweetDeck for Xitter", error));
    } else if (e.data.cookie !== undefined) {
        cookie = e.data.cookie;
    } else if (e.data.xitterToken !== undefined) {
        if (storedTokenResolve) {
            storedTokenResolve(e.data.xitterToken || "");
            storedTokenResolve = null;
        }
    }
});

window.postMessage("extensionId", "*");
window.postMessage("cookie", "*");
window.postMessage("getxittertoken", "*");

function toBase64Url(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function generateRandomBase64Url(byteLength) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return toBase64Url(bytes);
}

async function sha256Base64Url(input) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", encoded);
    return toBase64Url(new Uint8Array(digest));
}

function saveOAuthPending(pending) {
    const raw = JSON.stringify(pending);
    try {
        sessionStorage.setItem(OAUTH_PENDING_KEY, raw);
    } catch (e) {}
    try {
        localStorage.setItem(OAUTH_PENDING_KEY, raw);
    } catch (e) {}
}

function consumeOAuthPending() {
    let raw = null;
    try {
        raw = sessionStorage.getItem(OAUTH_PENDING_KEY);
        sessionStorage.removeItem(OAUTH_PENDING_KEY);
    } catch (e) {}
    try {
        if (!raw) raw = localStorage.getItem(OAUTH_PENDING_KEY);
        localStorage.removeItem(OAUTH_PENDING_KEY);
    } catch (e) {}
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch (e) {
        return null;
    }
}

function saveXitterToken(token) {
    const clean = (token || "").trim();
    if (clean) {
        localStorage.setItem("xitterApiToken", clean);
        window.postMessage({ action: "setxittertoken", token: clean }, "*");
    } else {
        localStorage.removeItem("xitterApiToken");
        window.postMessage({ action: "clearxittertoken" }, "*");
    }
}

async function startXitterOAuth() {
    // 48 bytes -> 64 base64url chars (within PKCE 43-128 char requirement)
    const codeVerifier = generateRandomBase64Url(48);
    const codeChallenge = await sha256Base64Url(codeVerifier);
    const state = generateRandomBase64Url(24);

    saveOAuthPending({
        state,
        codeVerifier,
        createdAt: Date.now(),
    });

    const params = new URLSearchParams({
        response_type: "code",
        client_id: OAUTH_CLIENT_ID,
        redirect_uri: OAUTH_REDIRECT_URI,
        scope: OAUTH_SCOPE,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
    });

    window.location.assign(`${OAUTH_AUTHORIZE_URL}?${params.toString()}`);
}

window.startXitterOAuth = startXitterOAuth;

async function exchangeOAuthCode(code, codeVerifier) {
    const body = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: OAUTH_CLIENT_ID,
        redirect_uri: OAUTH_REDIRECT_URI,
        code,
        code_verifier: codeVerifier,
    });

    const response = await fetch(OAUTH_TOKEN_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
        },
        body: body.toString(),
        credentials: "omit",
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.access_token) {
        return {
            ok: false,
            status: response.status,
            error: payload.error_description || payload.error || `Token exchange failed (HTTP ${response.status}).`,
        };
    }

    return {
        ok: true,
        accessToken: payload.access_token,
        expiresIn: payload.expires_in,
        scope: payload.scope,
    };
}

async function verifyXitterToken(token) {
    const clean = (token || "").trim();
    if (!clean) {
        return { ok: false, status: 400, error: "Missing OAuth access token." };
    }
    try {
        const response = await fetch(`${XITTER_API_BASE}/me`, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${clean}`,
                Accept: "application/json",
            },
            credentials: "omit",
        });
        const payload = await response.json().catch(() => ({}));
        if (response.ok && payload.data) {
            return { ok: true, status: response.status, user: payload.data };
        }
        return {
            ok: false,
            status: response.status,
            error: payload.error || `API returned HTTP ${response.status}`,
        };
    } catch (error) {
        return { ok: false, status: 0, error: error.message || "Network error contacting Xitter API." };
    }
}

function escapeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function openXitterAuthModal({ required = false, initialError = "", currentUser = null } = {}) {
    return new Promise(resolve => {
        const existing = document.querySelector(".xitter-token-modal");
        if (existing && existing.closest(".otd-modal")) {
            existing.closest(".otd-modal").remove();
        }

        const currentToken = localStorage.getItem("xitterApiToken") || "";
        const connectedHtml = currentUser
            ? `<p>Signed in as <strong>@${escapeHtml(currentUser.screen_name)}</strong> (${escapeHtml(currentUser.name || currentUser.screen_name)}) via OAuth 2.</p>`
            : `<p>Sign in with your ${escapeHtml(XITTER_NAME)} account using OAuth 2 to load OldTweetDeck.</p>`;

        const html = `
            <div class="xitter-token-form">
                <h2>Sign in to ${escapeHtml(XITTER_NAME)}</h2>
                ${connectedHtml}
                <div class="xitter-token-actions">
                    <button type="button" class="xitter-token-btn" id="xitter-oauth-btn">${currentUser ? "Reauthorize with Xitter" : "Sign in with Xitter"}</button>
                    <a class="xitter-token-btn xitter-token-btn-secondary" href="${XITTER_ORIGIN}/account/apps" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;">Connected apps</a>
                    ${!required && currentToken ? `<button type="button" class="xitter-token-btn xitter-token-btn-danger" id="xitter-disconnect-btn">Sign out</button>` : ""}
                </div>
                <div class="xitter-token-status ${initialError ? "is-error" : ""}" id="xitter-token-status">${escapeHtml(initialError)}</div>
            </div>
        `;

        let settled = false;
        const finish = result => {
            if (settled) return;
            settled = true;
            resolve(result);
        };

        const modal = window.createModal(
            html,
            "xitter-token-modal",
            () => finish(null),
            required ? false : () => true
        );

        const statusEl = modal.querySelector("#xitter-token-status");
        const oauthBtn = modal.querySelector("#xitter-oauth-btn");
        const disconnectBtn = modal.querySelector("#xitter-disconnect-btn");

        const setStatus = (msg, kind = "") => {
            statusEl.textContent = msg;
            statusEl.className = `xitter-token-status${kind ? ` is-${kind}` : ""}`;
        };

        oauthBtn.addEventListener("click", async () => {
            oauthBtn.disabled = true;
            if (disconnectBtn) disconnectBtn.disabled = true;
            setStatus(`Redirecting to ${XITTER_NAME} authorization...`);
            try {
                await startXitterOAuth();
            } catch (error) {
                setStatus(error.message || "Failed to start OAuth 2 flow.", "error");
                oauthBtn.disabled = false;
                if (disconnectBtn) disconnectBtn.disabled = false;
            }
        });

        if (disconnectBtn) {
            disconnectBtn.addEventListener("click", () => {
                saveXitterToken("");
                localStorage.removeItem("OTDverifiedUser");
                modal.removeModal();
                location.reload();
            });
        }
    });
}

window.openXitterAuthModal = openXitterAuthModal;
window.openXitterTokenModal = openXitterAuthModal;

async function handleOAuthCallbackIfPresent() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const oauthError = params.get("error");
    const oauthErrorDesc = params.get("error_description");
    const reauth = params.get("reauth");

    if (!code && !oauthError && !reauth) {
        return { handled: false };
    }

    try {
        history.replaceState({}, "", OAUTH_REDIRECT_URI);
    } catch (e) {}

    if (reauth && !code && !oauthError) {
        saveXitterToken("");
        await startXitterOAuth();
        return { handled: true, redirecting: true };
    }

    if (oauthError) {
        consumeOAuthPending();
        return {
            handled: true,
            error: oauthErrorDesc || `Authorization failed: ${oauthError}`,
        };
    }

    const pending = consumeOAuthPending();
    if (!pending || !pending.codeVerifier || !pending.state) {
        return {
            handled: true,
            error: "OAuth session state was missing or expired. Please click Sign in with Xitter to try again.",
        };
    }

    if (state !== pending.state) {
        return {
            handled: true,
            error: "OAuth state mismatch. Please click Sign in with Xitter to try again.",
        };
    }

    const exchanged = await exchangeOAuthCode(code, pending.codeVerifier);
    if (!exchanged.ok) {
        return {
            handled: true,
            error: exchanged.error,
        };
    }

    const check = await verifyXitterToken(exchanged.accessToken);
    if (!check.ok) {
        return {
            handled: true,
            error: `Received OAuth token, but /me verification failed: ${check.error}`,
        };
    }

    saveXitterToken(exchanged.accessToken);
    window.__XITTER_INITIAL_ME__ = check.user;
    return {
        handled: true,
        token: exchanged.accessToken,
        user: check.user,
    };
}

async function ensureXitterOAuthToken() {
    const callbackResult = await handleOAuthCallbackIfPresent();
    if (callbackResult.redirecting) {
        return new Promise(() => {});
    }
    if (callbackResult.handled) {
        if (callbackResult.token) {
            return callbackResult.token;
        }
        await openXitterAuthModal({
            required: true,
            initialError: callbackResult.error || "Authorization failed. Please try again.",
        });
        return "";
    }

    const extToken = await Promise.race([
        storedTokenPromise,
        new Promise(resolve => setTimeout(() => resolve(""), 500)),
    ]);
    const localToken = localStorage.getItem("xitterApiToken") || "";
    const candidate = (extToken || localToken).trim();

    if (candidate) {
        const check = await verifyXitterToken(candidate);
        if (check.ok) {
            saveXitterToken(candidate);
            window.__XITTER_INITIAL_ME__ = check.user;
            return candidate;
        }
        if (check.status === 401) {
            saveXitterToken("");
            await openXitterAuthModal({
                required: true,
                initialError: "Your Xitter OAuth session expired or was revoked. Please sign in again.",
            });
            return "";
        }
        await openXitterAuthModal({
            required: true,
            initialError: `Could not verify your Xitter session (${check.error}).`,
        });
        return "";
    }

    await openXitterAuthModal({ required: true });
    return "";
}

async function fetchXitterPostLimits(token) {
    try {
        const headers = { Accept: "application/json" };
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch(`${XITTER_API_BASE}/posts/limits`, {
            method: "GET",
            headers,
            credentials: "omit",
        });
        const payload = await response.json().catch(() => ({}));
        if (response.ok && payload.data) {
            window.__XITTER_POST_LIMITS__ = payload.data;
            try {
                localStorage.setItem("xitterPostLimits", JSON.stringify(payload.data));
            } catch (e) {}
            return payload.data;
        }
    } catch (error) {
        console.warn("Could not fetch Xitter post limits:", error);
    }
    try {
        const cached = localStorage.getItem("xitterPostLimits");
        if (cached) {
            const parsed = JSON.parse(cached);
            window.__XITTER_POST_LIMITS__ = parsed;
            return parsed;
        }
    } catch (e) {}
    return null;
}

async function fetchStartupText(url, minLength = 1) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Unable to load ${url} (HTTP ${response.status})`);
    const text = await response.text();
    if (text.trim().length < minLength) throw new Error(`Incomplete startup file at ${url}`);
    return text;
}

async function loadStartupAssets() {
    const paths = [
        "/src/challenge.js",
        "/src/interception.js",
        "/files/vendor.js",
        "/files/bundle.js",
        "/files/bundle.css",
        "/files/twitter-text.js",
    ];
    return Promise.all(paths.map(path => fetchStartupText(chrome.runtime.getURL(path))));
}

function adaptAssetForHost(text) {
    if (ACTIVE_HOST === "xitter.sackettalum.net") return text;
    return text
        .replaceAll("xitter.sackettalum.net", ACTIVE_HOST)
        .replaceAll("Sackett Alumni Xitter", XITTER_NAME);
}

async function main() {
    const [rawHtml, [challenge_js, interception_js, rawVendorJs, rawBundleJs, bundle_css, rawTwitterText]] =
        await Promise.all([
            fetchStartupText(chrome.runtime.getURL("/files/index.html")),
            loadStartupAssets(),
        ]);

    const html = adaptAssetForHost(rawHtml);
    const vendor_js = adaptAssetForHost(rawVendorJs);
    const bundle_js = adaptAssetForHost(rawBundleJs);
    const twitter_text = adaptAssetForHost(rawTwitterText);

    document.documentElement.innerHTML = html;

    let bundle_css_style = document.createElement("style");
    bundle_css_style.textContent = bundle_css;
    document.head.appendChild(bundle_css_style);

    let challenge_js_script = document.createElement("script");
    challenge_js_script.textContent = challenge_js;
    document.head.appendChild(challenge_js_script);

    // Ensure a valid OAuth 2 access token is authorized before TweetDeck boots.
    const token = await ensureXitterOAuthToken();
    if (!token) return;

    await fetchXitterPostLimits(token);

    let interception_js_script = document.createElement("script");
    interception_js_script.textContent = interception_js;
    document.head.appendChild(interception_js_script);

    let vendor_js_script = document.createElement("script");
    vendor_js_script.textContent = vendor_js;
    document.head.appendChild(vendor_js_script);

    let bundle_js_script = document.createElement("script");
    bundle_js_script.textContent = bundle_js;
    document.head.appendChild(bundle_js_script);

    let twitter_text_script = document.createElement("script");
    twitter_text_script.textContent = twitter_text;
    document.head.appendChild(twitter_text_script);

    let cleanTimer = setInterval(function() {
        let badBody = document.querySelector("body:not(#injected-body)");
        if (badBody) {
            let badHead = document.querySelector("head:not(#injected-head)");
            clearInterval(cleanTimer);
            if (badHead) badHead.remove();
            badBody.remove();
        }
    }, 200);
    setTimeout(() => clearInterval(cleanTimer), 10000);

    let injInt = setInterval(function injectAccount() {
        let accountsBtn = document.querySelector('a[data-title="Accounts"]');
        if (!accountsBtn) return;
        clearInterval(injInt);

        accountsBtn.addEventListener("dblclick", function(e) {
            e.preventDefault();
            openXitterAuthModal({
                required: false,
                currentUser: window.__XITTER_INITIAL_ME__ || null,
            });
        });
        accountsBtn.title = "Accounts (double-click to manage Xitter OAuth session)";
    }, 1000);
}
})();
