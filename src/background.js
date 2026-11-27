const SUPPORTED_HOSTS = [
    "xitter.sackettalum.net",
    "xitter.space",
];
const SUPPORTED_ORIGINS = SUPPORTED_HOSTS.map(h => `https://${h}`);
const TWEETDECK_URLS = SUPPORTED_ORIGINS.map(origin => `${origin}/i/tweetdeck`);

function isTweetDeckUrl(url) {
    return typeof url === "string" && TWEETDECK_URLS.some(td => url === td || url.startsWith(`${td}?`));
}

function isSupportedOriginUrl(url) {
    return typeof url === "string" && SUPPORTED_ORIGINS.some(origin => url.startsWith(`${origin}/`));
}

function resolveTargetOrigin(request, sender) {
    const candidate = request?.origin || sender?.url || "";
    try {
        const parsed = new URL(candidate);
        if (SUPPORTED_ORIGINS.includes(parsed.origin)) {
            return parsed.origin;
        }
    } catch (e) {}
    return SUPPORTED_ORIGINS[0];
}

const extraInfoSpec = ["blocking", "responseHeaders"];
if (chrome.webRequest.OnHeadersReceivedOptions.hasOwnProperty("EXTRA_HEADERS")) {
    extraInfoSpec.push("extraHeaders");
}

chrome.webRequest.onHeadersReceived.addListener(
    function(details) {
        let headers = details.responseHeaders.filter(
            header => header.name.toLowerCase() !== "content-security-policy" &&
                      header.name.toLowerCase() !== "x-frame-options" &&
                      header.name.toLowerCase() !== "location"
        );
        return {
            responseHeaders: headers
        };
    },
    { urls: TWEETDECK_URLS.flatMap(td => [td, `${td}?*`]) },
    extraInfoSpec
);

const isFirefox = typeof browser !== "undefined";

// Store the URL of the tab that initiated the request.
let urls = {};

const flushCache = chrome.webRequest.handlerBehaviorChanged;

chrome.webNavigation.onCommitted.addListener(
    function(details) {
        if (
            !isFirefox &&
            isSupportedOriginUrl(urls[details.tabId]?.[details.frameId]) &&
            details.transitionType !== "reload" &&
            isTweetDeckUrl(details.url)
        ) {
            flushCache();
        }
        if (details.tabId === -1 || details.frameId !== 0) {
            return;
        }
        if (!urls.hasOwnProperty(details.tabId)) {
            urls[details.tabId] = {};
        }
        urls[details.tabId][details.frameId] = details.url;
    },
    { url: SUPPORTED_HOSTS.map(host => ({ hostEquals: host })) }
);

// Block Xitter web app scripts when loading /i/tweetdeck so they don't boot over TweetDeck.
chrome.webRequest.onBeforeRequest.addListener(
    function(details) {
        try {
            let parsedUrl = new URL(details.url);
            let path = parsedUrl.pathname;
            let requestFrom = urls[details.tabId]?.[details.frameId] || "";
            if (
                (
                    path.startsWith("/abs/responsive-web/client-web-legacy/") ||
                    path.startsWith("/abs/responsive-web/client-web/") ||
                    path.startsWith("/i/xitter/boot-")
                ) &&
                isTweetDeckUrl(requestFrom)
            ) {
                return {
                    cancel: true
                };
            }
        } catch (e) {}
    },
    { urls: SUPPORTED_ORIGINS.flatMap(origin => [`${origin}/abs/*`, `${origin}/i/xitter/boot-*`]) },
    ["blocking"]
);

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "getcookie") {
        (async () => {
            try {
                const origin = resolveTargetOrigin(request, sender);
                const cookies = await chrome.cookies.getAll({ url: origin });
                sendResponse(cookies);
            } catch (error) {
                console.error("Failed to read Xitter cookies:", error);
                sendResponse([]);
            }
        })();
        return true;
    }
});
