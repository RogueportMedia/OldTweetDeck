const HOST = location.hostname.toLowerCase();
const TOKEN_STORAGE_KEY = `xitter_api_token:${HOST}`;
const LEGACY_TOKEN_KEY = "xitter_api_token";

window.addEventListener("message", async e => {
    if (e.source !== window) return;

    if (e.data === "extensionId") {
        const extId = chrome.runtime.getURL("/injection.js").split("/")[2];
        window.postMessage({ extensionId: extId }, "*");
    } else if (e.data === "cookie") {
        try {
            const cookie = await chrome.runtime.sendMessage({ action: "getcookie", origin: location.origin });
            window.postMessage({ cookie }, "*");
        } catch (error) {
            console.error("Failed to fetch Xitter cookies:", error);
            window.postMessage({ cookie: null }, "*");
        }
    } else if (e.data?.action === "setxittertoken") {
        try {
            await chrome.storage.local.set({ [TOKEN_STORAGE_KEY]: e.data.token || "" });
            window.postMessage({ xitterTokenSaved: true }, "*");
        } catch (error) {
            console.error("Failed to save Xitter OAuth token:", error);
            window.postMessage({ xitterTokenSaved: false }, "*");
        }
    } else if (e.data?.action === "clearxittertoken") {
        try {
            const keys = [TOKEN_STORAGE_KEY];
            if (HOST === "xitter.sackettalum.net") keys.push(LEGACY_TOKEN_KEY);
            await chrome.storage.local.remove(keys);
            window.postMessage({ xitterTokenCleared: true }, "*");
        } catch (error) {
            console.error("Failed to clear Xitter OAuth token:", error);
        }
    } else if (e.data === "getxittertoken") {
        try {
            const keys = HOST === "xitter.sackettalum.net" ? [TOKEN_STORAGE_KEY, LEGACY_TOKEN_KEY] : [TOKEN_STORAGE_KEY];
            const result = await chrome.storage.local.get(keys);
            const token = result[TOKEN_STORAGE_KEY] || (HOST === "xitter.sackettalum.net" ? result[LEGACY_TOKEN_KEY] : "") || "";
            window.postMessage({ xitterToken: token }, "*");
        } catch (error) {
            console.error("Failed to read Xitter OAuth token:", error);
            window.postMessage({ xitterToken: "" }, "*");
        }
    }
});
