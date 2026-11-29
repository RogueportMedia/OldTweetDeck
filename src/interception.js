(() => {
const XITTER_ORIGIN = location.origin;
const XITTER_HOST = location.hostname.toLowerCase();
const XITTER_API = `${XITTER_ORIGIN}/api/v1`;
const DEFAULT_AVATAR_URL = `${XITTER_ORIGIN}/public/icon-light.png`;

const cursors = {};
const seenFeedIds = {};
const postCache = new Map();
const MAX_POST_CACHE = 500;

const userCacheById = new Map();
const userCacheByName = new Map();

function loadUserCache() {
    try {
        const raw = localStorage.OTDuserCache;
        if (!raw) return;
        const list = JSON.parse(raw);
        if (!Array.isArray(list)) return;
        for (const u of list) {
            if (u && u.id_str && u.screen_name) {
                userCacheById.set(String(u.id_str), u);
                userCacheByName.set(String(u.screen_name).toLowerCase(), u);
            }
        }
    } catch (e) {
        console.warn("Error loading OTDuserCache:", e);
    }
}

let userCacheSaveTimer = null;
function scheduleUserCacheSave() {
    if (userCacheSaveTimer) return;
    userCacheSaveTimer = setTimeout(() => {
        userCacheSaveTimer = null;
        try {
            const entries = Array.from(userCacheById.values()).slice(-300).map(u => ({
                id_str: u.id_str,
                screen_name: u.screen_name,
                name: u.name,
                profile_image_url_https: u.profile_image_url_https,
            }));
            localStorage.OTDuserCache = JSON.stringify(entries);
        } catch (e) {}
    }, 1500);
}

function cacheUser(legacyUser) {
    if (!legacyUser || !legacyUser.id_str || !legacyUser.screen_name) return;
    userCacheById.set(String(legacyUser.id_str), legacyUser);
    userCacheByName.set(String(legacyUser.screen_name).toLowerCase(), legacyUser);
    if (userCacheById.size > 1000) {
        const oldestKey = userCacheById.keys().next().value;
        const oldest = userCacheById.get(oldestKey);
        userCacheById.delete(oldestKey);
        if (oldest?.screen_name) {
            userCacheByName.delete(oldest.screen_name.toLowerCase());
        }
    }
    scheduleUserCacheSave();
}

function cacheRawPost(post) {
    if (!post || !post.id) return;
    postCache.set(String(post.id), post);
    if (postCache.size > MAX_POST_CACHE) {
        postCache.delete(postCache.keys().next().value);
    }
}

loadUserCache();

const generateID = () => {
    return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
};

let verifiedUser = null;
if (localStorage.OTDverifiedUser) {
    try {
        verifiedUser = JSON.parse(localStorage.OTDverifiedUser);
        if (verifiedUser) {
            cacheUser(verifiedUser);
            window.__XITTER_CURRENT_USER__ = verifiedUser;
        }
    } catch (e) {
        console.warn("Error parsing OTDverifiedUser.", e);
        verifiedUser = null;
    }
}

function getPositiveNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}

function getActivePostLimitsData() {
    if (window.__XITTER_POST_LIMITS__ && typeof window.__XITTER_POST_LIMITS__ === "object") {
        return window.__XITTER_POST_LIMITS__;
    }
    try {
        const raw = localStorage.getItem("xitterPostLimits");
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
                window.__XITTER_POST_LIMITS__ = parsed;
                return parsed;
            }
        }
    } catch (e) {}
    return null;
}

function resolvePostCharacterLimit(user, limitsData) {
    const limits = limitsData?.limits && typeof limitsData.limits === "object" ? limitsData.limits : {};
    const shortLimit = getPositiveNumber(limits.none) || getPositiveNumber(limitsData?.short_post) || 280;

    const findFallbackVerifiedLimit = () => {
        for (const key of ["blue", "business", "government", "government_individual"]) {
            const v = getPositiveNumber(limits[key]);
            if (v) return v;
        }
        for (const [key, val] of Object.entries(limits)) {
            if (key.toLowerCase() === "none") continue;
            const v = getPositiveNumber(val);
            if (v) return v;
        }
        return shortLimit;
    };

    const rawType = typeof user?.verified_type === "string" ? user.verified_type.trim() : "";
    if (rawType && rawType.toLowerCase() !== "none") {
        const exact = getPositiveNumber(limits[rawType]);
        if (exact) return exact;
        const lower = rawType.toLowerCase();
        for (const [key, val] of Object.entries(limits)) {
            if (key.toLowerCase() === lower) {
                const matched = getPositiveNumber(val);
                if (matched) return matched;
            }
        }
        return findFallbackVerifiedLimit();
    }

    if (user?.verified === true) {
        return findFallbackVerifiedLimit();
    }

    return shortLimit;
}

function getCurrentPostCharacterLimit() {
    const user = verifiedUser || window.__XITTER_CURRENT_USER__ || window.__XITTER_INITIAL_ME__ || null;
    const limitsData = getActivePostLimitsData();
    return resolvePostCharacterLimit(user, limitsData);
}

function getPostLimitTwitterTextConfig(baseConfig) {
    const base = baseConfig || {
        version: 3,
        maxWeightedTweetLength: 280,
        scale: 100,
        defaultWeight: 200,
        emojiParsingEnabled: true,
        transformedURLLength: 23,
        ranges: [],
    };
    const limitsData = getActivePostLimitsData();
    const maxLen = getCurrentPostCharacterLimit();
    const weights = limitsData?.weights || {};
    const scale = getPositiveNumber(base.scale) || 100;
    const linkLen = getPositiveNumber(weights.link) || base.transformedURLLength;
    const wideWeight = getPositiveNumber(weights.wide);
    const defaultCharWeight = getPositiveNumber(weights.default);

    const nextDefaultWeight = wideWeight ? wideWeight * scale : base.defaultWeight;
    const nextRanges = defaultCharWeight && Array.isArray(base.ranges) && defaultCharWeight * scale !== 100
        ? base.ranges.map(r => ({ ...r, weight: defaultCharWeight * scale }))
        : base.ranges;

    if (
        maxLen === base.maxWeightedTweetLength &&
        linkLen === base.transformedURLLength &&
        nextDefaultWeight === base.defaultWeight &&
        nextRanges === base.ranges
    ) {
        return base;
    }

    return {
        ...base,
        maxWeightedTweetLength: maxLen,
        transformedURLLength: linkLen,
        defaultWeight: nextDefaultWeight,
        ranges: nextRanges,
    };
}

window.__XITTER_GET_CHAR_LIMIT__ = getCurrentPostCharacterLimit;
window.__XITTER_GET_POST_LIMIT_CONFIG__ = getPostLimitTwitterTextConfig;

let feeds = {};
if (localStorage.OTDfeeds) {
    try {
        feeds = JSON.parse(localStorage.OTDfeeds);
    } catch (e) {
        console.warn("Error parsing OTDfeeds.", e);
        feeds = {};
    }
}

let columns = {};
if (localStorage.OTDcolumns) {
    try {
        columns = JSON.parse(localStorage.OTDcolumns);
    } catch (e) {
        console.warn("Error parsing OTDcolumns.", e);
        columns = {};
    }
}

let settings = null;
if (localStorage.OTDsettings) {
    try {
        settings = JSON.parse(localStorage.OTDsettings);
    } catch (e) {
        console.warn("Error parsing OTDsettings.", e);
        settings = null;
    }
}

function exportState() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({
        feeds,
        columns,
        settings,
        columnIds: localStorage.OTDcolumnIds ? JSON.parse(localStorage.OTDcolumnIds) : [],
    })], { type: "application/json" }));
    a.download = "OTDState.json";
    a.click();
}

function importState() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async e => {
            try {
                const data = JSON.parse(e.target.result);
                if (!data.feeds || !data.columns || !data.settings || !data.columnIds) {
                    throw new Error("Invalid file");
                }
                localStorage.OTDfeeds = JSON.stringify(data.feeds);
                localStorage.OTDcolumns = JSON.stringify(data.columns);
                localStorage.OTDsettings = JSON.stringify(data.settings);
                localStorage.OTDcolumnIds = JSON.stringify(data.columnIds);
                location.reload();
            } catch (err) {
                alert("Error parsing file");
            }
        };
        reader.readAsText(file);
    };
    input.click();
}

function cleanUp() {
    const ids = localStorage.OTDcolumnIds ? JSON.parse(localStorage.OTDcolumnIds) : [];
    for (const columnId in columns) {
        if (!ids.includes(columnId)) {
            delete columns[columnId];
        }
    }
    localStorage.OTDcolumns = JSON.stringify(columns);
    for (const id in feeds) {
        if (!localStorage.OTDcolumns.includes(id)) {
            delete feeds[id];
        }
    }
    localStorage.OTDfeeds = JSON.stringify(feeds);
}

function getCurrentUserId() {
    try {
        const accounts = TD?.storage?.accountController?.getAll?.() || [];
        const screen_name = TD?.storage?.accountController?.getUserIdentifier?.();
        const account = accounts.find(acc => acc.state.username === screen_name);
        if (account?.state?.userId) return String(account.state.userId);
    } catch (e) {}
    return verifiedUser?.id_str ?? window.__XITTER_INITIAL_ME__?.id ?? localStorage.twitterAccountID ?? "";
}

function getCurrentScreenName() {
    try {
        const name = TD?.storage?.accountController?.getUserIdentifier?.();
        if (name) return name;
    } catch (e) {}
    return verifiedUser?.screen_name ?? window.__XITTER_INITIAL_ME__?.screen_name ?? "";
}

function resolveScreenNameById(userId) {
    if (!userId) return getCurrentScreenName();
    const idStr = String(userId);
    if (verifiedUser?.id_str === idStr && verifiedUser.screen_name) {
        return verifiedUser.screen_name;
    }
    const cached = userCacheById.get(idStr);
    if (cached?.screen_name) return cached.screen_name;
    try {
        const tdUser = TD?.cache?.twitterUsers?.getById?.(idStr);
        if (tdUser?.screenName) return tdUser.screenName;
    } catch (e) {}
    try {
        const accounts = TD?.storage?.accountController?.getAll?.() || [];
        const acc = accounts.find(a => String(a?.state?.userId) === idStr);
        if (acc?.state?.username) return acc.state.username;
    } catch (e) {}
    return null;
}

function getXitterToken() {
    return (localStorage.getItem("xitterApiToken") || "").trim();
}

function formatTwitterStyle(dateInput) {
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
    if (Number.isNaN(date.getTime())) {
        return formatTwitterStyle(new Date());
    }
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const day = days[date.getUTCDay()];
    const month = months[date.getUTCMonth()];
    const dayNum = String(date.getUTCDate()).padStart(2, "0");
    const hours = String(date.getUTCHours()).padStart(2, "0");
    const mins = String(date.getUTCMinutes()).padStart(2, "0");
    const secs = String(date.getUTCSeconds()).padStart(2, "0");
    const year = date.getUTCFullYear();
    return `${day} ${month} ${dayNum} ${hours}:${mins}:${secs} +0000 ${year}`;
}

function toAbsoluteUrl(url) {
    if (!url) return "";
    if (/^https?:\/\//i.test(url)) return url;
    if (url.startsWith("//")) return `https:${url}`;
    if (url.startsWith("/")) return `${XITTER_ORIGIN}${url}`;
    return `${XITTER_ORIGIN}/${url}`;
}

function utf16OffsetToCodePoint(str, utf16Offset) {
    return Array.from(str.slice(0, utf16Offset)).length;
}

function extractUrlEntities(text) {
    const urls = [];
    if (!text) return urls;
    const urlRegex = /https?:\/\/[^\s<>"')\]]+/gi;
    for (const match of text.matchAll(urlRegex)) {
        let raw = match[0];
        while (/[.,!?;:]$/.test(raw)) {
            raw = raw.slice(0, -1);
        }
        if (!raw) continue;
        const start = utf16OffsetToCodePoint(text, match.index);
        const end = start + Array.from(raw).length;
        const stripped = raw.replace(/^https?:\/\//i, "");
        const display = stripped.slice(0, 32) + (stripped.length > 32 ? "…" : "");
        urls.push({
            url: raw,
            expanded_url: raw,
            display_url: display,
            indices: [start, end],
        });
    }
    return urls;
}

function extractTextEntities(text) {
    const str = typeof text === "string" ? text : "";
    const urls = extractUrlEntities(str);
    const urlRanges = urls.map(u => u.indices);
    const insideUrl = (start, end) => urlRanges.some(([uStart, uEnd]) => start >= uStart && end <= uEnd);

    const user_mentions = [];
    const mentionRegex = /(^|[^\w@])@([A-Za-z0-9_]{1,32})/g;
    for (const match of str.matchAll(mentionRegex)) {
        const prefixLen = match[1].length;
        const handle = match[2];
        const utf16Start = match.index + prefixLen;
        const start = utf16OffsetToCodePoint(str, utf16Start);
        const end = start + 1 + Array.from(handle).length;
        if (insideUrl(start, end)) continue;
        const cached = userCacheByName.get(handle.toLowerCase());
        user_mentions.push({
            screen_name: handle,
            name: cached?.name || handle,
            id_str: cached?.id_str || "0",
            id: cached?.id || 0,
            indices: [start, end],
        });
    }

    const hashtags = [];
    const hashtagRegex = /(^|[^\w&#])#([A-Za-z0-9_]+)/g;
    for (const match of str.matchAll(hashtagRegex)) {
        const prefixLen = match[1].length;
        const tag = match[2];
        if (/^\d+$/.test(tag)) continue;
        const utf16Start = match.index + prefixLen;
        const start = utf16OffsetToCodePoint(str, utf16Start);
        const end = start + 1 + Array.from(tag).length;
        if (insideUrl(start, end)) continue;
        hashtags.push({
            text: tag,
            indices: [start, end],
        });
    }

    const symbols = [];
    const cashtagRegex = /(^|[^\w$])\$([A-Za-z]{1,6})(?![A-Za-z0-9_])/g;
    for (const match of str.matchAll(cashtagRegex)) {
        const prefixLen = match[1].length;
        const sym = match[2];
        const utf16Start = match.index + prefixLen;
        const start = utf16OffsetToCodePoint(str, utf16Start);
        const end = start + 1 + Array.from(sym).length;
        if (insideUrl(start, end)) continue;
        symbols.push({
            text: sym,
            indices: [start, end],
        });
    }

    return { urls, user_mentions, hashtags, symbols };
}

function xitterUserToLegacy(u) {
    if (!u) return null;
    const idStr = String(u.id ?? "0");
    const avatar = u.avatar_url ? toAbsoluteUrl(u.avatar_url) : DEFAULT_AVATAR_URL;
    const banner = u.banner_url ? toAbsoluteUrl(u.banner_url) : undefined;
    const bio = u.bio ?? "";
    const website = u.website || null;
    const websiteUrls = website
        ? [{
            url: website,
            expanded_url: website,
            display_url: website.replace(/^https?:\/\//i, ""),
            indices: [0, Array.from(website).length],
        }]
        : [];

    const legacy = {
        id: Number(idStr) || 0,
        id_str: idStr,
        name: u.name || u.screen_name || "",
        screen_name: u.screen_name || "",
        location: u.location || "",
        description: bio,
        url: website,
        entities: {
            url: { urls: websiteUrls },
            description: { urls: extractUrlEntities(bio) },
        },
        protected: Boolean(u.protected),
        followers_count: u.counts?.followers ?? 0,
        friends_count: u.counts?.following ?? 0,
        listed_count: 0,
        created_at: formatTwitterStyle(u.created_at),
        favourites_count: u.counts?.likes ?? 0,
        utc_offset: null,
        time_zone: null,
        geo_enabled: false,
        verified: Boolean(u.verified),
        verified_type: u.verified_type || undefined,
        statuses_count: u.counts?.posts ?? 0,
        lang: null,
        contributors_enabled: false,
        is_translator: false,
        is_translation_enabled: false,
        profile_background_color: "F5F8FA",
        profile_background_image_url: null,
        profile_background_image_url_https: null,
        profile_background_tile: false,
        profile_image_url: avatar,
        profile_image_url_https: avatar,
        profile_banner_url: banner,
        profile_link_color: "1DA1F2",
        profile_sidebar_border_color: "C0DEED",
        profile_sidebar_fill_color: "DDEEF6",
        profile_text_color: "333333",
        profile_use_background_image: true,
        has_extended_profile: false,
        default_profile: !u.avatar_url,
        default_profile_image: !u.avatar_url,
        following: Boolean(u.viewer?.following),
        follow_request_sent: false,
        followed_by: Boolean(u.viewer?.followed_by),
        notifications: false,
        muting: false,
        blocking: false,
        blocked_by: false,
        can_dm: false,
        translator_type: "none",
        pinned_tweet_ids_str: [],
        pronouns: u.pronouns || null,
        xitter_url: u.url || `${XITTER_ORIGIN}/${u.screen_name}`,
    };
    cacheUser(legacy);
    return legacy;
}

function xitterMediaToLegacy(mediaList, postUrl, textLen) {
    if (!Array.isArray(mediaList) || mediaList.length === 0) return [];
    return mediaList.map((m, idx) => {
        const mediaId = String(m.id || idx + 1);
        const mediaUrl = toAbsoluteUrl(m.url);
        const posterUrl = m.poster_url ? toAbsoluteUrl(m.poster_url) : mediaUrl;
        const w = Number(m.width) || 800;
        const h = Number(m.height) || 600;
        const isVideo = m.type === "video";
        const isMp4Gif = m.type === "gif" && /\.(mp4|webm|m3u8)(\?|$)/i.test(mediaUrl);
        const legacyType = isVideo ? "video" : isMp4Gif ? "animated_gif" : "photo";
        const contentType = /\.webm(\?|$)/i.test(mediaUrl)
            ? "video/webm"
            : /\.m3u8(\?|$)/i.test(mediaUrl)
                ? "application/x-mpegURL"
                : "video/mp4";

        const entity = {
            id: Number(mediaId) || idx + 1,
            id_str: mediaId,
            indices: [textLen, textLen],
            media_url: isVideo ? posterUrl : mediaUrl,
            media_url_https: isVideo ? posterUrl : mediaUrl,
            url: mediaUrl,
            display_url: (postUrl || mediaUrl).replace(/^https?:\/\//i, ""),
            expanded_url: postUrl || mediaUrl,
            type: legacyType,
            sizes: {
                thumb: { w: Math.min(w, 150), h: Math.min(h, 150), resize: "crop" },
                small: { w: Math.min(w, 680), h: Math.min(h, 680), resize: "fit" },
                medium: { w: Math.min(w, 1200), h: Math.min(h, 1200), resize: "fit" },
                large: { w, h, resize: "fit" },
            },
            ext_alt_text: m.alt_text || null,
        };

        if (isVideo || isMp4Gif) {
            entity.video_info = {
                aspect_ratio: [w, h],
                duration_millis: 0,
                variants: [
                    {
                        bitrate: 832000,
                        content_type: contentType,
                        url: mediaUrl,
                    },
                ],
            };
        }

        return entity;
    });
}

function buildCoreLegacyTweet(p, quotedMap) {
    if (!p) return null;
    cacheRawPost(p);

    const idStr = String(p.id);
    const author = xitterUserToLegacy(p.author) || {
        id: 0,
        id_str: "0",
        name: "Unknown",
        screen_name: "unknown",
        profile_image_url: DEFAULT_AVATAR_URL,
        profile_image_url_https: DEFAULT_AVATAR_URL,
    };

    const fullText = typeof p.text === "string" ? p.text : "";
    const textCodePoints = Array.from(fullText).length;
    const baseEntities = extractTextEntities(fullText);
    const postUrl = p.url || `${XITTER_ORIGIN}/${author.screen_name}/status/${idStr}`;
    const mediaEntities = xitterMediaToLegacy(p.media, postUrl, textCodePoints);

    const entities = {
        hashtags: baseEntities.hashtags,
        symbols: baseEntities.symbols,
        user_mentions: baseEntities.user_mentions,
        urls: baseEntities.urls,
    };
    if (mediaEntities.length > 0) {
        entities.media = mediaEntities;
    }

    const parentPost = p.reply_to ? postCache.get(String(p.reply_to)) : null;
    const quoteIdStr = p.quote_of ? String(p.quote_of) : null;
    const quotedRaw = quoteIdStr ? (quotedMap?.get(quoteIdStr) || postCache.get(quoteIdStr)) : null;
    const quotedLegacy = quotedRaw && String(quotedRaw.id) !== idStr
        ? buildCoreLegacyTweet(quotedRaw, null)
        : null;

    const rawSource = typeof p.source === "string" ? p.source.trim() : "";
    const sourceHtml = rawSource
        ? (/^<a\b/i.test(rawSource) ? rawSource : `<a href="${XITTER_ORIGIN}" rel="nofollow">${rawSource}</a>`)
        : `<a href="${XITTER_ORIGIN}" rel="nofollow">Xitter</a>`;

    const tweet = {
        created_at: formatTwitterStyle(p.created_at),
        id: Number(idStr) || 0,
        id_str: idStr,
        full_text: fullText,
        text: fullText,
        truncated: false,
        display_text_range: [0, textCodePoints],
        entities,
        extended_entities: mediaEntities.length > 0 ? { media: mediaEntities } : undefined,
        source: sourceHtml,
        in_reply_to_status_id: p.reply_to ? Number(p.reply_to) : null,
        in_reply_to_status_id_str: p.reply_to ? String(p.reply_to) : null,
        in_reply_to_user_id: parentPost?.author?.id ? Number(parentPost.author.id) : null,
        in_reply_to_user_id_str: parentPost?.author?.id ? String(parentPost.author.id) : null,
        in_reply_to_screen_name: parentPost?.author?.screen_name || null,
        user: author,
        user_id: author.id,
        user_id_str: author.id_str,
        geo: null,
        coordinates: null,
        place: null,
        contributors: null,
        is_quote_status: Boolean(quoteIdStr),
        quoted_status_id: quoteIdStr ? Number(quoteIdStr) : undefined,
        quoted_status_id_str: quoteIdStr || undefined,
        quoted_status: quotedLegacy || undefined,
        retweet_count: p.counts?.reposts ?? 0,
        favorite_count: p.counts?.likes ?? 0,
        reply_count: p.counts?.replies ?? 0,
        quote_count: p.counts?.quotes ?? 0,
        bookmark_count: p.counts?.bookmarks ?? 0,
        favorited: Boolean(p.viewer?.liked),
        retweeted: Boolean(p.viewer?.reposted),
        bookmarked: Boolean(p.viewer?.bookmarked),
        possibly_sensitive: Boolean(p.sensitive),
        lang: "en",
        conversation_id_str: idStr,
        conversation_id: Number(idStr) || 0,
        conversation_muted: false,
        ext: {
            views: { r: { ok: { count: p.counts?.views ?? 0 } } },
        },
    };

    if (tweet.favorited && tweet.favorite_count === 0) tweet.favorite_count = 1;
    if (tweet.retweeted && tweet.retweet_count === 0) tweet.retweet_count = 1;

    return tweet;
}

function makeRepostId(postId, repostedAt) {
    const ts = repostedAt ? new Date(repostedAt).getTime() : Date.now();
    const safeTs = Number.isFinite(ts) && ts > 0 ? Math.floor(ts) : Date.now();
    const suffix = String(postId).replace(/\D/g, "").slice(-6).padStart(6, "0");
    return `${safeTs}${suffix}`;
}

function xitterPostToLegacy(p, quotedMap, { unwrapRepost = false } = {}) {
    if (!p) return null;
    const core = buildCoreLegacyTweet(p, quotedMap);
    if (!core) return null;

    if (!unwrapRepost && p.reposted_by) {
        const reposter = xitterUserToLegacy(p.reposted_by);
        const wrapperId = makeRepostId(p.id, p.reposted_at || p.created_at);
        const rtPrefix = `RT @${core.user.screen_name}: `;
        const rtText = `${rtPrefix}${core.full_text}`;
        return {
            created_at: formatTwitterStyle(p.reposted_at || p.created_at),
            id: Number(wrapperId) || core.id,
            id_str: wrapperId,
            full_text: rtText,
            text: rtText,
            truncated: false,
            display_text_range: [0, Array.from(rtText).length],
            entities: core.entities,
            extended_entities: core.extended_entities,
            source: core.source,
            in_reply_to_status_id: null,
            in_reply_to_status_id_str: null,
            in_reply_to_user_id: null,
            in_reply_to_user_id_str: null,
            in_reply_to_screen_name: null,
            user: reposter,
            user_id: reposter.id,
            user_id_str: reposter.id_str,
            geo: null,
            coordinates: null,
            place: null,
            contributors: null,
            retweeted_status: core,
            is_quote_status: core.is_quote_status,
            quoted_status_id: core.quoted_status_id,
            quoted_status_id_str: core.quoted_status_id_str,
            quoted_status: core.quoted_status,
            retweet_count: core.retweet_count,
            favorite_count: core.favorite_count,
            reply_count: core.reply_count,
            quote_count: core.quote_count,
            favorited: core.favorited,
            retweeted: core.retweeted,
            possibly_sensitive: core.possibly_sensitive,
            lang: core.lang,
            conversation_id_str: core.conversation_id_str,
            conversation_id: core.conversation_id,
            conversation_muted: false,
            xitter_original_id: String(p.id),
        };
    }

    return core;
}

const nativeFetch = window.fetch.bind(window);
let authModalOpen = false;

async function xitterApiFetch(path, { method = "GET", body = undefined, headers = {}, signal = undefined } = {}) {
    const token = getXitterToken();
    const reqHeaders = {
        Accept: "application/json",
        ...headers,
    };
    if (token) {
        reqHeaders["Authorization"] = `Bearer ${token}`;
    }

    const res = await nativeFetch(`${XITTER_API}${path}`, {
        method,
        headers: reqHeaders,
        body,
        credentials: "omit",
        signal,
    });

    const rateHeaders = {};
    for (const h of ["x-rate-limit-limit", "x-rate-limit-remaining", "x-rate-limit-reset", "retry-after"]) {
        const val = res.headers.get(h);
        if (val !== null) rateHeaders[h] = val;
    }

    let json = null;
    const text = await res.text();
    if (text) {
        try {
            json = JSON.parse(text);
        } catch (e) {
            json = null;
        }
    }

    if (res.status === 401 && typeof window.openXitterAuthModal === "function" && !authModalOpen) {
        authModalOpen = true;
        window.openXitterAuthModal({
            required: false,
            initialError: json?.error || "Your Xitter OAuth session expired or was revoked. Please sign in again.",
        }).finally(() => {
            authModalOpen = false;
        });
    }

    return { ok: res.ok, status: res.status, statusText: res.statusText, json, text, headers: rateHeaders };
}

async function hydrateQuotes(posts, signal) {
    const quotedMap = new Map();
    if (!Array.isArray(posts) || posts.length === 0) return quotedMap;

    const missingIds = [];
    const seen = new Set();
    for (const p of posts) {
        if (!p?.quote_of) continue;
        const qid = String(p.quote_of);
        if (seen.has(qid)) continue;
        seen.add(qid);
        if (postCache.has(qid)) {
            quotedMap.set(qid, postCache.get(qid));
        } else {
            missingIds.push(qid);
        }
    }

    if (missingIds.length === 0) return quotedMap;

    await Promise.all(
        missingIds.slice(0, 15).map(async qid => {
            try {
                const res = await xitterApiFetch(`/posts/${encodeURIComponent(qid)}`, { signal });
                if (res.ok && res.json?.data) {
                    cacheRawPost(res.json.data);
                    quotedMap.set(qid, res.json.data);
                }
            } catch (e) {}
        })
    );

    return quotedMap;
}

function parseFormOrQueryBody(body) {
    if (!body) return new URLSearchParams();
    if (body instanceof URLSearchParams) return body;
    if (typeof body === "string") return new URLSearchParams(body);
    if (body instanceof FormData) {
        const params = new URLSearchParams();
        for (const [k, v] of body.entries()) {
            if (typeof v === "string") params.append(k, v);
        }
        return params;
    }
    return new URLSearchParams();
}

function filterNewerThanSinceId(tweets, sinceId, feedKey) {
    const seen = feedKey ? (seenFeedIds[feedKey] ||= new Set()) : null;
    let out = tweets;
    if (sinceId) {
        const idx = tweets.findIndex(t => t.id_str === sinceId);
        if (idx !== -1) {
            out = tweets.slice(0, idx);
        } else if (seen) {
            out = tweets.filter(t => !seen.has(t.id_str));
        }
    }
    if (seen) {
        for (const t of tweets) {
            seen.add(t.id_str);
            if (seen.size > 1000) {
                seen.delete(seen.values().next().value);
            }
        }
    }
    return out;
}

function lookupCursorForMaxId(prefix, maxId) {
    if (!maxId) return null;
    if (cursors[`${prefix}-${maxId}`]) return cursors[`${prefix}-${maxId}`];
    try {
        const plusOne = (BigInt(maxId) + BigInt(1)).toString();
        if (cursors[`${prefix}-${plusOne}`]) return cursors[`${prefix}-${plusOne}`];
    } catch (e) {}
    return null;
}

function storeCursorForTail(prefix, tweets, nextCursor) {
    if (!nextCursor || !Array.isArray(tweets) || tweets.length === 0) return;
    const lastId = tweets[tweets.length - 1]?.id_str;
    if (lastId) {
        cursors[`${prefix}-${lastId}`] = nextCursor;
    }
}

function extractPostIdFromUrl(urlStr) {
    if (!urlStr || typeof urlStr !== "string") return null;
    const m = urlStr.match(/\/status(?:es)?\/(\d{1,19})\b/);
    return m ? m[1] : null;
}

function xitterErrorToTwitter(res) {
    const msg = res?.json?.error || res?.statusText || "Request failed";
    return {
        status: res?.status || 500,
        body: { errors: [{ code: res?.status || 131, message: msg }] },
        headers: res?.headers || {},
    };
}

function buildDeciderPayload() {
    return {
        decider: {
            tweetdeck_subsequent_follows: true,
            scheduler_write: true,
            in_reply_to_indicator: true,
            enable_cors_firefox: true,
            create_moment: true,
            simplified_edit_collection_flow: true,
            suggest_refresh: true,
            poll_streamed_feed_favorites: true,
            disable_oauth_echo: true,
            scheduler_read_visible: true,
            upload_big_gifs: true,
            cookie_force_migrate: true,
            action_retweeted_retweet: true,
            native_animated_gifs: true,
            touchdeck_sidebar_v2: true,
            account_settings_join_team_flow: true,
            enable_rewrite_columns: true,
            touchdeck_font_size_v2: true,
            touchdeck_search_v2: true,
            disable_typeahead_search_with_feather_v2: true,
            dataminr_proxied_auth_flow: true,
            disable_streaming: true,
            abuse_emergency_filter_info: true,
            poll_streamed_feed_home: true,
            compose_quoted_tweet_as_attachment: true,
            send_twitter_auth_type_header: true,
            dataminr: true,
            heartfave_animation: true,
            touchdeck_column_options_v2: true,
            tweets_emoji: true,
            column_unread_bar: true,
            with_video_upload: true,
            continuous_pipeline_staging: true,
            universal_search_timelines: true,
            machine_translated_tweets: false,
            hashflags: true,
            scheduler_read_background: true,
            cookie_streaming: true,
            poll_streamed_feed_usertweets: true,
            faster_notifications: true,
            disable_scheduled_messages: true,
            streamed_chirp_lookup_metrics: true,
            tweet_up_to_four_images: true,
            sample_failed_requests: false,
            iq_tweets: true,
            add_column_by_url_query_param: true,
            use_twitter_api_sync: true,
            track_search_engagement: true,
            quote_tweet_read: true,
            cookie_access_tweetdeck: true,
            account_settings_redesign: true,
            windows_migration_logged_in_2: true,
            tweetstorms: true,
            action_favorited_retweet: true,
            tweetdeck_subsequent_likes: true,
            touchdeck_tweet_controls_v3: true,
            trends_tailored: false,
            live_video_timelines: true,
            slow_collection_refresh: true,
            fetch_entire_blocklist: false,
            report_flow_iframe: true,
            tweet_hide_suffix: true,
            windows_migration_warning_2: true,
            version_poll_force_upgrade: false,
            quote_tweet_write: true,
            poll_cards_enabled: true,
            version_poll: false,
            migrate_chrome_app_session_to_web: true,
            add_account: true,
            disable_quote_tweet_unavailable_msg: true,
            convert_new_oauth_account_to_contributor: true,
            iq_rts: true,
            migrate_mac_app_session_to_web_gt_3_9_482: true,
            enable_cors_2: true,
            windows_migration_logged_out_2: true,
            simplified_replies: true,
            scheduler_write_media: true,
            multi_photo_media_grid: true,
            touchdeck_modals_v2: true,
            non_destructive_chirp_rerender: true,
            touchdeck_dropdowns_v2: true,
            umf_prompts: true,
            cramming: true,
            trends_regional: false,
            cookie_td_cookie_migration: true,
            universal_search_timelines_by_id: true,
            add_account_via_xauth_2: true,
            native_video: true,
            chirp_lateness_metric: true,
            upload_use_sru: true,
            mute_conversation: true,
            action_quoted_tweet: true,
            dm_rounded_avatars: true,
            compose_character_limit_do_not_count_attachments: true,
            touchdeck_compose_v2: true,
            autocomplete_remote_sources: true,
            cards_enabled_detail_view: true,
        },
    };
}

function toLegacyMediaProcessing(d) {
    const out = {
        media_id: Number(d.media_id) || 0,
        media_id_string: String(d.media_id),
        expires_after_secs: d.expires_after_secs ?? 3600,
    };
    if (d.processing && d.processing !== "succeeded") {
        out.processing_info = {
            state: d.processing,
            ...(d.check_after_secs !== undefined ? { check_after_secs: d.check_after_secs } : { check_after_secs: 1 }),
            ...(d.progress_percent !== undefined ? { progress_percent: d.progress_percent } : {}),
            ...(d.error ? { error: { code: 1, name: "InvalidMedia", message: String(d.error) } } : {}),
        };
    } else if (d.processing === "succeeded") {
        out.processing_info = { state: "succeeded" };
    }
    return out;
}

const notifTimestampByPos = new Map();
const mentionTimestampByTweetId = new Map();
const notificationState = {
    unreadCount: 0,
    mentionsUnreadCount: 0,
    lastSeenAt: null,
    newestCreatedAt: null,
    newestMentionCreatedAt: null,
    inFlightUnread: { all: null, mentions: null },
};

function rememberBounded(map, key, value, maxSize = 500) {
    if (!key || value === undefined || value === null) return;
    const strKey = String(key);
    if (map.has(strKey)) map.delete(strKey);
    map.set(strKey, value);
    if (map.size > maxSize) {
        map.delete(map.keys().next().value);
    }
}

function escapeNotificationHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function getCurrentLegacyUser() {
    if (verifiedUser && verifiedUser.id_str) return verifiedUser;
    if (window.__XITTER_INITIAL_ME__) {
        const legacy = xitterUserToLegacy(window.__XITTER_INITIAL_ME__);
        if (legacy) return legacy;
    }
    const idStr = String(getCurrentUserId() || "0");
    const screenName = getCurrentScreenName() || "";
    const cached = (idStr && userCacheById.get(idStr)) || (screenName && userCacheByName.get(screenName.toLowerCase()));
    if (cached) return cached;
    return {
        id: Number(idStr) || 0,
        id_str: idStr,
        name: screenName || "You",
        screen_name: screenName,
        profile_image_url: DEFAULT_AVATAR_URL,
        profile_image_url_https: DEFAULT_AVATAR_URL,
    };
}

function isNewerIsoTimestamp(candidate, current) {
    if (!candidate || typeof candidate !== "string") return false;
    const candidateMs = Date.parse(candidate);
    if (!Number.isFinite(candidateMs)) return false;
    if (!current) return true;
    const currentMs = Date.parse(current);
    return !Number.isFinite(currentMs) || candidateMs > currentMs;
}

function updateNewestNotificationTimestamp(field, iso) {
    if (isNewerIsoTimestamp(iso, notificationState[field])) {
        notificationState[field] = iso;
    }
}

function formatNotificationUnreadBadge(count) {
    const n = Number(count) || 0;
    if (n <= 0) return "0";
    return String(n);
}

function broadcastNotificationUnreadCounts() {
    const jq = window.jQuery || window.$;
    if (typeof jq !== "function") return;
    const allCount = formatNotificationUnreadBadge(notificationState.unreadCount);
    const mentionsCount = formatNotificationUnreadBadge(notificationState.mentionsUnreadCount);
    document.querySelectorAll(".js-column.column-type-interactions[data-column]").forEach(el => {
        const key = el.getAttribute("data-column");
        if (key) {
            jq(document).trigger("uiMessageUnreadCount", { columnKey: key, count: allCount });
        }
    });
    document.querySelectorAll(".js-column.column-type-mention[data-column]").forEach(el => {
        const key = el.getAttribute("data-column");
        if (key) {
            jq(document).trigger("uiMessageUnreadCount", { columnKey: key, count: mentionsCount });
        }
    });
}

async function refreshNotificationUnreadCount(type = "all", signal = undefined) {
    const kind = type === "mentions" ? "mentions" : "all";
    if (notificationState.inFlightUnread[kind]) {
        return notificationState.inFlightUnread[kind];
    }
    const query = kind === "mentions" ? "?type=mentions" : "";
    const promise = (async () => {
        try {
            const res = await xitterApiFetch(`/notifications/unread${query}`, { signal });
            if (!res.ok || !res.json?.data) return;
            const d = res.json.data;
            const count = Number(d.unread_count);
            if (Number.isFinite(count) && count >= 0) {
                if (kind === "mentions") {
                    notificationState.mentionsUnreadCount = count;
                } else {
                    notificationState.unreadCount = count;
                }
            }
            if (d.last_seen_at) {
                notificationState.lastSeenAt = d.last_seen_at;
            }
            broadcastNotificationUnreadCounts();
        } catch (e) {}
    })().finally(() => {
        notificationState.inFlightUnread[kind] = null;
    });
    notificationState.inFlightUnread[kind] = promise;
    return promise;
}

async function markNotificationsRead(_columnKey, colType) {
    try {
        const upTo = colType === "col_mentions"
            ? (notificationState.newestMentionCreatedAt || notificationState.newestCreatedAt)
            : notificationState.newestCreatedAt;
        const init = { method: "POST" };
        if (upTo) {
            init.headers = { "Content-Type": "application/json" };
            init.body = JSON.stringify({ up_to: upTo });
        }
        const res = await xitterApiFetch("/notifications/read", init);
        if (!res.ok) return;
        const d = res.json?.data || {};
        const remaining = Number(d.unread_count);
        notificationState.unreadCount = Number.isFinite(remaining) && remaining >= 0 ? remaining : 0;
        if (d.last_seen_at) {
            notificationState.lastSeenAt = d.last_seen_at;
        }
        if (notificationState.unreadCount === 0) {
            notificationState.mentionsUnreadCount = 0;
            broadcastNotificationUnreadCounts();
        } else {
            broadcastNotificationUnreadCounts();
            refreshNotificationUnreadCount("mentions").catch(() => {});
        }
    } catch (e) {
        console.warn("[Xitter OTD] Failed to mark notifications as read:", e);
    }
}

function getNotificationsUnreadForColumn(colType) {
    if (colType === "col_mentions") {
        return formatNotificationUnreadBadge(notificationState.mentionsUnreadCount);
    }
    return formatNotificationUnreadBadge(notificationState.unreadCount);
}

let cachedXitterNotificationActionCtor = null;
function getXitterActionConstructor(actionName) {
    if (actionName !== "xitter_notification") return null;
    if (cachedXitterNotificationActionCtor) return cachedXitterNotificationActionCtor;
    if (!window.TD?.services?.TwitterAction || !window.TD?.services?.TwitterActionOnTweet) {
        return null;
    }

    const TwitterAction = window.TD.services.TwitterAction;
    const TwitterActionOnTweet = window.TD.services.TwitterActionOnTweet;

    function TwitterActionXitterNotification(account) {
        this.account = account;
    }
    TwitterActionXitterNotification.prototype = new TwitterAction();
    TwitterActionXitterNotification.prototype.action = "xitter_notification";
    TwitterActionXitterNotification.prototype.iconClass = "icon-notifications color-twitter-blue";
    TwitterActionXitterNotification.prototype.sourceUser = null;
    TwitterActionXitterNotification.prototype.targetTweet = null;
    TwitterActionXitterNotification.prototype.xitterId = "";
    TwitterActionXitterNotification.prototype.xitterType = "staff";
    TwitterActionXitterNotification.prototype.xitterText = "";
    TwitterActionXitterNotification.prototype.xitterUrl = "";

    TwitterActionXitterNotification.prototype.fromRESTData = function (e, source, target) {
        this.xitterId = String(e.xitter_id || e.max_position || "");
        this.xitterType = e.xitter_type || "staff";
        this.xitterText = typeof e.xitter_text === "string" ? e.xitter_text : "";
        this.xitterUrl = typeof e.xitter_url === "string" ? e.xitter_url : "";
        this.targetTweet = target
            ? new window.TD.services.TwitterStatus(this.account).fromJSONObject(target)
            : null;
        this.sourceUser = source
            ? new window.TD.services.TwitterUser(this.account).fromJSONObject(source)
            : (this.targetTweet ? this.targetTweet.user : null);
        if (this.xitterType === "bell") {
            this.iconClass = "icon-notifications color-twitter-blue";
        } else if (this.xitterType === "money") {
            this.iconClass = "icon-flash color-twitter-blue";
        } else {
            this.iconClass = "icon-info color-twitter-darker-gray";
        }
    };

    TwitterActionXitterNotification.prototype.generateInternalID = function () {
        const fallback = this.targetTweet ? this.targetTweet.id : (this.created ? this.created.getTime() : "0");
        this.id = [this.action, this.xitterType, this.xitterId || fallback].join("_");
    };

    TwitterActionXitterNotification.prototype.generateText = function () {
        const safeUrl = /^https?:\/\//i.test(this.xitterUrl) ? this.xitterUrl : "";
        if (this.xitterType === "bell" && this.sourceUser) {
            const label = this.xitterText || `${this.sourceUser.name} posted`;
            this.text = label;
            const userLink = window.TD.ui.template.render("text/user_link_fullname", {
                name: this.sourceUser.name,
                profileUrl: this.sourceUser.getProfileURL(),
                withBold: true,
            });
            if (!this.xitterText) {
                this.htmlText = `${userLink} posted`;
            } else {
                const escaped = escapeNotificationHtml(label);
                this.htmlText = safeUrl
                    ? `<a href="${escapeNotificationHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escaped}</a>`
                    : escaped;
            }
            return;
        }
        const label = this.xitterText || (this.sourceUser ? `${this.sourceUser.name}` : "Notification");
        this.text = label;
        const escaped = escapeNotificationHtml(label);
        this.htmlText = safeUrl
            ? `<a href="${escapeNotificationHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escaped}</a>`
            : escaped;
    };

    TwitterActionXitterNotification.prototype.isAboutYou = function () {
        return true;
    };
    TwitterActionXitterNotification.prototype.isOwnChirp = function () {
        return this.sourceUser ? this.sourceUser.id == this.account.getUserID() : false;
    };
    TwitterActionXitterNotification.prototype.getRelatedTweet = function () {
        return this.targetTweet;
    };
    TwitterActionXitterNotification.prototype.getCreator = function () {
        return this.sourceUser || { screenName: "", isVerified: false };
    };
    TwitterActionXitterNotification.prototype.getSenders = function () {
        return this.sourceUser ? [this.sourceUser.screenName] : [];
    };
    TwitterActionXitterNotification.prototype.isFromVerifiedUser = function () {
        return Boolean(this.sourceUser && this.sourceUser.isVerified);
    };
    TwitterActionXitterNotification.prototype.getTargetUsers = function () {
        return this.targetTweet ? [this.targetTweet.user] : [];
    };
    TwitterActionXitterNotification.prototype.getChirpURL = function () {
        if (this.xitterUrl) return this.xitterUrl;
        if (this.targetTweet) return this.targetTweet.getChirpURL();
        return TwitterAction.prototype.getChirpURL.call(this);
    };
    TwitterActionXitterNotification.prototype.getMedia = function () {
        return this.targetTweet ? this.targetTweet.getMedia() : [];
    };
    TwitterActionXitterNotification.prototype.passFilters = function (e) {
        if (this.targetTweet) {
            return TwitterActionOnTweet.prototype.passFilters.call(this, e);
        }
        return window.TD.controller.filterManager.pass(this, e);
    };
    TwitterActionXitterNotification.prototype.getNotificationData = function () {
        const jq = window.jQuery || window.$;
        const bodyText = this.targetTweet
            ? (typeof jq === "function" ? jq("<div>" + this.targetTweet.htmlText + "</div>").text() : this.targetTweet.text)
            : "";
        return {
            title: this.text,
            img: this.sourceUser ? this.sourceUser.profileImageURL : null,
            text: bodyText,
        };
    };
    TwitterActionXitterNotification.prototype.render = function (e, t) {
        if (this.targetTweet) {
            return TwitterActionOnTweet.prototype.render.call(this, e, t);
        }
        const html = window.TD.ui.template.render("status/list_activity", {
            chirp: this,
            sourceAvatar: this.sourceUser ? this.sourceUser.miniProfileImageURL() : null,
        });
        const timestampHtml = window.TD.ui.template.render("status/tweet_activity_timestamp", this);
        return html
            .replace(
                "icon-list-filled txt-size--16 color-twitter-darker-gray",
                `${this.iconClass} txt-size--16`
            )
            .replace(
                /<\/div>\s*<\/div>\s*<\/div>\s*<\/article>\s*$/,
                `</div> ${timestampHtml} </div> </div> </article>`
            );
    };

    cachedXitterNotificationActionCtor = TwitterActionXitterNotification;
    return cachedXitterNotificationActionCtor;
}

window.__XITTER_GET_ACTION_CONSTRUCTOR__ = getXitterActionConstructor;
window.__XITTER_GET_NOTIFICATIONS_UNREAD__ = getNotificationsUnreadForColumn;
window.__XITTER_MARK_NOTIFICATIONS_READ__ = markNotificationsRead;

function xitterNotificationsToActivities(items, quotedMap, { followingOnly = false } = {}) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const currentUser = getCurrentLegacyUser();
    const currentUserId = String(currentUser?.id_str || getCurrentUserId() || "");
    const activities = [];
    let prevPos = Infinity;

    const allocPos = baseTs => {
        const safeBase = Number.isFinite(baseTs) && baseTs > 0 ? Math.floor(baseTs) : Date.now();
        const pos = safeBase < prevPos ? safeBase : prevPos - 1;
        prevPos = pos;
        return String(pos);
    };

    const isFollowedAccount = acc => Boolean(acc?.viewer?.following);

    for (const n of items) {
        if (!n || typeof n !== "object") continue;
        const type = String(n.type || "").toLowerCase();
        const baseTs = n.created_at ? Date.parse(n.created_at) : Date.now();
        const createdAt = formatTwitterStyle(Number.isFinite(baseTs) ? new Date(baseTs) : new Date());
        const rawActors = Array.isArray(n.actors) ? n.actors.filter(Boolean) : [];
        const rawPost = n.post || null;
        const legacyTweet = rawPost ? xitterPostToLegacy(rawPost, quotedMap, { unwrapRepost: true }) : null;

        const pushCustomNotification = (actorRaw = rawActors[0] || null, tweet = legacyTweet) => {
            if (followingOnly && !isFollowedAccount(actorRaw || rawPost?.author)) return;
            const actorLegacy = actorRaw ? xitterUserToLegacy(actorRaw) : (tweet ? tweet.user : null);
            const pos = allocPos(baseTs);
            if (n.created_at) rememberBounded(notifTimestampByPos, pos, n.created_at);
            activities.push({
                action: "xitter_notification",
                max_position: pos,
                min_position: pos,
                created_at: createdAt,
                sources: [actorLegacy],
                sources_size: 1,
                targets: tweet ? [tweet] : [],
                targets_size: tweet ? 1 : 0,
                target_objects: [],
                target_objects_size: 0,
                xitter_id: String(n.id ?? pos),
                xitter_type: type || "staff",
                xitter_text: typeof n.text === "string" ? n.text : "",
                xitter_url: n.url ? toAbsoluteUrl(n.url) : "",
                xitter_unread: Boolean(n.unread),
            });
        };

        if (type === "like" || type === "repost") {
            if (!legacyTweet) {
                if (n.text) pushCustomNotification();
                continue;
            }
            const actors = followingOnly ? rawActors.filter(isFollowedAccount) : rawActors;
            if (actors.length === 0) continue;
            const isOwnPost = !currentUserId || String(legacyTweet.user?.id_str || "") === currentUserId;

            for (const rawActor of actors) {
                const actor = xitterUserToLegacy(rawActor);
                if (!actor) continue;
                const pos = allocPos(baseTs);
                if (n.created_at) rememberBounded(notifTimestampByPos, pos, n.created_at);

                if (type === "like") {
                    if (isOwnPost) {
                        activities.push({
                            action: "favorite",
                            max_position: pos,
                            min_position: pos,
                            created_at: createdAt,
                            sources: [actor],
                            sources_size: 1,
                            targets: [legacyTweet],
                            targets_size: 1,
                            target_objects: [legacyTweet],
                            target_objects_size: 1,
                        });
                    } else {
                        activities.push({
                            action: "favorited_mention",
                            max_position: pos,
                            min_position: pos,
                            created_at: createdAt,
                            sources: [actor],
                            sources_size: 1,
                            targets: [legacyTweet],
                            targets_size: 1,
                            target_objects: [currentUser],
                            target_objects_size: 1,
                        });
                    }
                } else {
                    if (isOwnPost) {
                        // TweetDeck's processRESTAction checks `r[0].user.id != account.getUserID()`.
                        // Keep `id` as exact `id_str` so 64-bit snowflake user IDs match without precision loss.
                        const targetObj = {
                            ...legacyTweet,
                            user: {
                                ...legacyTweet.user,
                                id: legacyTweet.user.id_str,
                            },
                        };
                        const retweetWrapper = {
                            ...legacyTweet,
                            id_str: makeRepostId(legacyTweet.id_str, n.created_at),
                            user: actor,
                            user_id: actor.id,
                            user_id_str: actor.id_str,
                            retweeted_status: legacyTweet,
                        };
                        activities.push({
                            action: "retweet",
                            max_position: pos,
                            min_position: pos,
                            created_at: createdAt,
                            sources: [actor],
                            sources_size: 1,
                            targets: [retweetWrapper],
                            targets_size: 1,
                            target_objects: [targetObj],
                            target_objects_size: 1,
                        });
                    } else {
                        activities.push({
                            action: "retweeted_mention",
                            max_position: pos,
                            min_position: pos,
                            created_at: createdAt,
                            sources: [actor],
                            sources_size: 1,
                            targets: [legacyTweet],
                            targets_size: 1,
                            target_objects: [currentUser],
                            target_objects_size: 1,
                        });
                    }
                }
            }
            continue;
        }

        if (type === "follow") {
            const actors = followingOnly ? rawActors.filter(isFollowedAccount) : rawActors;
            for (const rawActor of actors) {
                const actor = xitterUserToLegacy(rawActor);
                if (!actor) continue;
                const pos = allocPos(baseTs);
                if (n.created_at) rememberBounded(notifTimestampByPos, pos, n.created_at);
                activities.push({
                    action: "follow",
                    max_position: pos,
                    min_position: pos,
                    created_at: createdAt,
                    sources: [actor],
                    sources_size: 1,
                    targets: [currentUser],
                    targets_size: 1,
                    target_objects: [],
                    target_objects_size: 0,
                });
            }
            continue;
        }

        if (type === "reply" || type === "mention") {
            if (!legacyTweet) {
                if (n.text) pushCustomNotification();
                continue;
            }
            const actorRaw = rawActors[0] || rawPost?.author || null;
            if (followingOnly && !isFollowedAccount(actorRaw)) continue;
            const actor = actorRaw ? xitterUserToLegacy(actorRaw) : legacyTweet.user;
            const pos = allocPos(baseTs);
            if (n.created_at) rememberBounded(notifTimestampByPos, pos, n.created_at);
            activities.push({
                action: type,
                max_position: pos,
                min_position: pos,
                created_at: createdAt,
                sources: [actor],
                sources_size: 1,
                targets: [legacyTweet],
                targets_size: 1,
                target_objects: [legacyTweet],
                target_objects_size: 1,
            });
            continue;
        }

        if (type === "quote") {
            if (!legacyTweet) {
                if (n.text) pushCustomNotification();
                continue;
            }
            const actorRaw = rawActors[0] || rawPost?.author || null;
            if (followingOnly && !isFollowedAccount(actorRaw)) continue;
            const actor = actorRaw ? xitterUserToLegacy(actorRaw) : legacyTweet.user;
            const quotedObj = legacyTweet.quoted_status && legacyTweet.quoted_status.user?.id_str === currentUserId
                ? legacyTweet.quoted_status
                : { ...legacyTweet, user: currentUser };
            const pos = allocPos(baseTs);
            if (n.created_at) rememberBounded(notifTimestampByPos, pos, n.created_at);
            activities.push({
                action: "quoted_tweet",
                max_position: pos,
                min_position: pos,
                created_at: createdAt,
                sources: [actor],
                sources_size: 1,
                targets: [legacyTweet],
                targets_size: 1,
                target_objects: [quotedObj],
                target_objects_size: 1,
            });
            continue;
        }

        // bell, staff, money, or any future Xitter notification type
        pushCustomNotification();
    }

    return activities;
}

const apiRoutes = [
    // Verify credentials -> GET /api/v1/me
    {
        method: "GET",
        path: "/1.1/account/verify_credentials.json",
        handle: async ({ signal }) => {
            if (window.__XITTER_INITIAL_ME__) {
                const rawMe = window.__XITTER_INITIAL_ME__;
                window.__XITTER_INITIAL_ME__ = null;
                const legacy = xitterUserToLegacy(rawMe);
                verifiedUser = legacy;
                window.__XITTER_CURRENT_USER__ = legacy;
                localStorage.OTDverifiedUser = JSON.stringify(legacy);
                if (settings && settings.default_account === "twitter:0") {
                    settings.account_whitelist = [`twitter:${legacy.id_str}`];
                    settings.default_account = `twitter:${legacy.id_str}`;
                    localStorage.OTDsettings = JSON.stringify(settings);
                }
                return { status: 200, body: legacy };
            }
            const res = await xitterApiFetch("/me", { signal });
            if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
            const legacy = xitterUserToLegacy(res.json.data);
            verifiedUser = legacy;
            window.__XITTER_CURRENT_USER__ = legacy;
            localStorage.OTDverifiedUser = JSON.stringify(legacy);
            if (settings && settings.default_account === "twitter:0") {
                settings.account_whitelist = [`twitter:${legacy.id_str}`];
                settings.default_account = `twitter:${legacy.id_str}`;
                localStorage.OTDsettings = JSON.stringify(settings);
            }
            return { status: 200, body: legacy, headers: res.headers };
        },
    },
    // Account settings
    {
        method: "GET",
        path: "/1.1/account/settings.json",
        handle: async () => ({
            status: 200,
            body: {
                protected: Boolean(verifiedUser?.protected),
                screen_name: getCurrentScreenName(),
                always_use_https: true,
                use_cookie_personalization: false,
                geo_enabled: false,
                language: "en",
                discoverable_by_email: false,
                allow_contributor_request: "none",
                allow_dms_from: "none",
            },
        }),
    },
    // Update profile -> PATCH /api/v1/me
    {
        method: "POST",
        path: "/1.1/account/update_profile.json",
        handle: async ({ body, signal }) => {
            const params = parseFormOrQueryBody(body);
            const payload = {};
            if (params.has("name")) payload.name = params.get("name");
            if (params.has("description")) payload.bio = params.get("description");
            if (params.has("location")) payload.location = params.get("location");
            if (params.has("url")) payload.website = params.get("url");
            const res = await xitterApiFetch("/me", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                signal,
            });
            if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
            const legacy = xitterUserToLegacy(res.json.data);
            verifiedUser = legacy;
            localStorage.OTDverifiedUser = JSON.stringify(legacy);
            return { status: 200, body: legacy, headers: res.headers };
        },
    },

    // Home timeline -> GET /api/v1/timeline
    {
        method: "GET",
        path: /^\/1\.1\/statuses\/(home_timeline|following_timeline)\.json$/,
        handle: async ({ searchParams, signal }) => {
            const userKey = getCurrentUserId() || "me";
            const maxId = searchParams.get("max_id");
            const sinceId = searchParams.get("since_id");
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "40", 10) || 40, 1), 100);
            const prefix = `home-${userKey}`;
            const query = new URLSearchParams({ limit: String(count) });
            if (maxId) {
                const cursor = lookupCursorForMaxId(prefix, maxId);
                if (!cursor) return { status: 200, body: [] };
                query.set("cursor", cursor);
            }
            const res = await xitterApiFetch(`/timeline?${query.toString()}`, { signal });
            if (!res.ok) return xitterErrorToTwitter(res);
            const items = Array.isArray(res.json?.data) ? res.json.data : [];
            const quotedMap = await hydrateQuotes(items, signal);
            let tweets = items.map(p => xitterPostToLegacy(p, quotedMap)).filter(Boolean);
            storeCursorForTail(prefix, tweets, res.json?.next_cursor);
            if (!maxId) {
                tweets = filterNewerThanSinceId(tweets, sinceId, prefix);
            }
            return { status: 200, body: tweets, headers: res.headers };
        },
    },

    // User timeline -> GET /api/v1/users/{screen_name}/posts
    {
        method: "GET",
        path: "/1.1/statuses/user_timeline.json",
        handle: async ({ searchParams, signal }) => {
            const screenName = searchParams.get("screen_name") || resolveScreenNameById(searchParams.get("user_id"));
            if (!screenName) return { status: 200, body: [] };
            const maxId = searchParams.get("max_id");
            const sinceId = searchParams.get("since_id");
            const excludeReplies = searchParams.get("exclude_replies") === "true" || searchParams.get("exclude_replies") === "1";
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "40", 10) || 40, 1), 100);
            const prefix = `user-${screenName.toLowerCase()}-${excludeReplies ? "noreplies" : "all"}`;
            const query = new URLSearchParams({ limit: String(count) });
            if (!excludeReplies) query.set("replies", "true");
            if (maxId) {
                const cursor = lookupCursorForMaxId(prefix, maxId);
                if (!cursor) return { status: 200, body: [] };
                query.set("cursor", cursor);
            }
            const res = await xitterApiFetch(`/users/${encodeURIComponent(screenName)}/posts?${query.toString()}`, { signal });
            if (!res.ok) return xitterErrorToTwitter(res);
            const items = Array.isArray(res.json?.data) ? res.json.data : [];
            const quotedMap = await hydrateQuotes(items, signal);
            let tweets = items.map(p => xitterPostToLegacy(p, quotedMap)).filter(Boolean);
            storeCursorForTail(prefix, tweets, res.json?.next_cursor);
            if (!maxId) {
                tweets = filterNewerThanSinceId(tweets, sinceId, prefix);
            }
            return { status: 200, body: tweets, headers: res.headers };
        },
    },

    // Mentions timeline -> GET /api/v1/notifications?type=mentions
    {
        method: "GET",
        path: "/1.1/statuses/mentions_timeline.json",
        handle: async ({ searchParams, signal }) => {
            const userKey = getCurrentUserId() || getCurrentScreenName() || "me";
            const maxId = searchParams.get("max_id");
            const sinceId = searchParams.get("since_id");
            const followingOnly = searchParams.get("filters") === "following";
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "40", 10) || 40, 1), 100);
            const prefix = `mentions-${userKey}-${followingOnly ? "following" : "all"}`;
            const baseQuery = new URLSearchParams({ type: "mentions", limit: String(count) });

            let cursor = null;
            if (maxId) {
                cursor = lookupCursorForMaxId(prefix, maxId);
                if (!cursor) return { status: 200, body: [] };
            } else if (sinceId) {
                const sinceIso = mentionTimestampByTweetId.get(sinceId);
                if (sinceIso) {
                    baseQuery.set("since", sinceIso);
                }
            }

            let res = null;
            let tweets = [];
            let nextCursor = null;
            const seenIds = new Set();
            const maxPages = followingOnly ? 3 : 1;

            for (let page = 0; page < maxPages; page++) {
                const query = new URLSearchParams(baseQuery);
                if (cursor) query.set("cursor", cursor);
                res = await xitterApiFetch(`/notifications?${query.toString()}`, { signal });
                if (!res.ok) return xitterErrorToTwitter(res);

                if (res.json?.last_seen_at) {
                    notificationState.lastSeenAt = res.json.last_seen_at;
                }
                const items = Array.isArray(res.json?.data) ? res.json.data : [];
                if (!maxId && page === 0 && items.length > 0 && items[0]?.created_at) {
                    updateNewestNotificationTimestamp("newestMentionCreatedAt", items[0].created_at);
                }

                const matching = followingOnly
                    ? items.filter(n => Boolean(n?.actors?.[0]?.viewer?.following || n?.post?.author?.viewer?.following))
                    : items;
                const rawPosts = matching.map(n => n?.post).filter(Boolean);
                const quotedMap = await hydrateQuotes(rawPosts, signal);

                for (const n of matching) {
                    if (!n?.post) continue;
                    const tweet = xitterPostToLegacy(n.post, quotedMap, { unwrapRepost: true });
                    if (!tweet || seenIds.has(tweet.id_str)) continue;
                    seenIds.add(tweet.id_str);
                    if (n.created_at) {
                        rememberBounded(mentionTimestampByTweetId, tweet.id_str, n.created_at);
                    }
                    tweets.push(tweet);
                }

                nextCursor = res.json?.next_cursor || null;
                if (tweets.length > 0 || !nextCursor) break;
                cursor = nextCursor;
            }

            if (tweets.length > 0 && nextCursor) {
                storeCursorForTail(prefix, tweets, nextCursor);
            }
            if (!maxId) {
                tweets = filterNewerThanSinceId(tweets, sinceId, prefix);
                refreshNotificationUnreadCount("mentions").catch(() => {});
            }
            return { status: 200, body: tweets, headers: res?.headers || {} };
        },
    },

    // Notifications / Activity -> GET /api/v1/notifications
    {
        method: "GET",
        path: "/1.1/activity/about_me.json",
        handle: async ({ searchParams, signal }) => {
            const userKey = getCurrentUserId() || getCurrentScreenName() || "me";
            const maxId = searchParams.get("max_id");
            const sinceId = searchParams.get("since_id");
            const followingOnly = searchParams.get("filters") === "following";
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "40", 10) || 40, 1), 100);
            const prefix = `notifications-${userKey}-${followingOnly ? "following" : "all"}`;
            const baseQuery = new URLSearchParams({ limit: String(count) });

            let cursor = null;
            if (maxId) {
                cursor = lookupCursorForMaxId(prefix, maxId);
                if (!cursor) return { status: 200, body: [] };
            } else if (sinceId) {
                let sinceIso = notifTimestampByPos.get(sinceId);
                if (!sinceIso && /^\d{13,}$/.test(sinceId)) {
                    const plusOne = String(Number(sinceId) + 1);
                    sinceIso = notifTimestampByPos.get(plusOne);
                    if (!sinceIso) {
                        const ms = Number(sinceId);
                        if (Number.isFinite(ms) && ms > 1e12) {
                            sinceIso = new Date(ms).toISOString();
                        }
                    }
                }
                if (sinceIso) {
                    baseQuery.set("since", sinceIso);
                }
            }

            let res = null;
            let activities = [];
            let nextCursor = null;
            const maxPages = followingOnly ? 3 : 1;

            for (let page = 0; page < maxPages; page++) {
                const query = new URLSearchParams(baseQuery);
                if (cursor) query.set("cursor", cursor);
                res = await xitterApiFetch(`/notifications?${query.toString()}`, { signal });
                if (!res.ok) return xitterErrorToTwitter(res);

                if (res.json?.last_seen_at) {
                    notificationState.lastSeenAt = res.json.last_seen_at;
                }
                const items = Array.isArray(res.json?.data) ? res.json.data : [];
                if (!maxId && page === 0 && items.length > 0 && items[0]?.created_at) {
                    updateNewestNotificationTimestamp("newestCreatedAt", items[0].created_at);
                }

                const rawPosts = items.map(n => n?.post).filter(Boolean);
                const quotedMap = await hydrateQuotes(rawPosts, signal);
                const converted = xitterNotificationsToActivities(items, quotedMap, { followingOnly });
                activities.push(...converted);

                nextCursor = res.json?.next_cursor || null;
                if (activities.length > 0 || !nextCursor) break;
                cursor = nextCursor;
            }

            if (activities.length > 0 && nextCursor) {
                const lastPos = activities[activities.length - 1]?.min_position;
                if (lastPos) {
                    cursors[`${prefix}-${lastPos}`] = nextCursor;
                }
            }
            if (!maxId) {
                refreshNotificationUnreadCount("all").catch(() => {});
            }
            return { status: 200, body: activities, headers: res?.headers || {} };
        },
    },

    // Search universal -> GET /api/v1/search/posts
    {
        method: "GET",
        path: "/1.1/search/universal.json",
        handle: async ({ searchParams, signal }) => {
            const q = (searchParams.get("q") || "").trim();
            if (!q) return { status: 200, body: { metadata: {}, modules: [] } };
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "40", 10) || 40, 1), 100);
            const maxId = searchParams.get("max_id");
            const sinceId = searchParams.get("since_id");
            const resultType = searchParams.get("result_type") || "recent";
            const prefix = `search-${q}-${resultType}`;
            const query = new URLSearchParams({ q, limit: String(count) });
            if (resultType === "popular" || resultType === "top") query.set("sort", "top");
            if (maxId) {
                const cursor = lookupCursorForMaxId(prefix, maxId);
                if (!cursor) return { status: 200, body: { metadata: {}, modules: [] } };
                query.set("cursor", cursor);
            }
            const res = await xitterApiFetch(`/search/posts?${query.toString()}`, { signal });
            if (!res.ok) return xitterErrorToTwitter(res);
            const items = Array.isArray(res.json?.data) ? res.json.data : [];
            const quotedMap = await hydrateQuotes(items, signal);
            let tweets = items.map(p => xitterPostToLegacy(p, quotedMap, { unwrapRepost: true })).filter(Boolean);
            storeCursorForTail(prefix, tweets, res.json?.next_cursor);
            if (!maxId) {
                tweets = filterNewerThanSinceId(tweets, sinceId, prefix);
            }
            return {
                status: 200,
                body: {
                    metadata: { refresh_interval_in_sec: 30 },
                    modules: tweets.map(t => ({ status: { data: t } })),
                },
                headers: res.headers,
            };
        },
    },

    // Search tweets -> GET /api/v1/search/posts
    {
        method: "GET",
        path: "/1.1/search/tweets.json",
        handle: async ({ searchParams, signal }) => {
            const q = (searchParams.get("q") || "").trim();
            if (!q) return { status: 200, body: { statuses: [], search_metadata: {} } };
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "40", 10) || 40, 1), 100);
            const query = new URLSearchParams({ q, limit: String(count) });
            const res = await xitterApiFetch(`/search/posts?${query.toString()}`, { signal });
            if (!res.ok) return xitterErrorToTwitter(res);
            const items = Array.isArray(res.json?.data) ? res.json.data : [];
            const quotedMap = await hydrateQuotes(items, signal);
            const statuses = items.map(p => xitterPostToLegacy(p, quotedMap, { unwrapRepost: true })).filter(Boolean);
            return {
                status: 200,
                body: { statuses, search_metadata: { count: statuses.length, query: q } },
                headers: res.headers,
            };
        },
    },

    // User search -> GET /api/v1/search/users
    {
        method: "GET",
        path: "/1.1/users/search.json",
        handle: async ({ searchParams, signal }) => {
            const q = (searchParams.get("q") || "").trim();
            if (!q) return { status: 200, body: [] };
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "20", 10) || 20, 1), 100);
            const res = await xitterApiFetch(`/search/users?${new URLSearchParams({ q, limit: String(count) })}`, { signal });
            if (!res.ok) return xitterErrorToTwitter(res);
            const users = (Array.isArray(res.json?.data) ? res.json.data : []).map(xitterUserToLegacy).filter(Boolean);
            return { status: 200, body: users, headers: res.headers };
        },
    },

    // Search typeahead -> GET /api/v1/search/users
    {
        method: "GET",
        path: "/1.1/search/typeahead.json",
        handle: async ({ searchParams, signal }) => {
            const q = (searchParams.get("q") || "").trim().replace(/^@/, "");
            if (!q) return { status: 200, body: { num_results: 0, users: [], topics: [], events: [], lists: [] } };
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "10", 10) || 10, 1), 20);
            const res = await xitterApiFetch(`/search/users?${new URLSearchParams({ q, limit: String(count) })}`, { signal });
            if (!res.ok) return { status: 200, body: { num_results: 0, users: [], topics: [], events: [], lists: [] } };
            const users = (Array.isArray(res.json?.data) ? res.json.data : []).map(u => {
                const legacy = xitterUserToLegacy(u);
                if (!legacy) return null;
                return {
                    ...legacy,
                    tokens: [{ token: legacy.screen_name }, { token: legacy.name }],
                    inline: false,
                };
            }).filter(Boolean);
            return {
                status: 200,
                body: { num_results: users.length, users, topics: [], events: [], lists: [] },
                headers: res.headers,
            };
        },
    },

    // User profile -> GET /api/v1/users/{screen_name}
    {
        method: "GET",
        path: "/1.1/users/show.json",
        handle: async ({ searchParams, signal }) => {
            const screenName = searchParams.get("screen_name") || resolveScreenNameById(searchParams.get("user_id"));
            if (!screenName) {
                return { status: 404, body: { errors: [{ code: 50, message: "User not found." }] } };
            }
            const res = await xitterApiFetch(`/users/${encodeURIComponent(screenName)}`, { signal });
            if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
            return { status: 200, body: xitterUserToLegacy(res.json.data), headers: res.headers };
        },
    },

    // User lookup -> GET /api/v1/users/{screen_name}
    {
        method: /^(GET|POST)$/,
        path: "/1.1/users/lookup.json",
        handle: async ({ searchParams, body, signal }) => {
            const params = parseFormOrQueryBody(body);
            const rawNames = (searchParams.get("screen_name") || params.get("screen_name") || "").split(",").map(s => s.trim()).filter(Boolean);
            const rawIds = (searchParams.get("user_id") || params.get("user_id") || "").split(",").map(s => s.trim()).filter(Boolean);

            const namesToFetch = new Set(rawNames);
            const fallbackUsers = [];
            for (const id of rawIds) {
                const name = resolveScreenNameById(id);
                if (name) {
                    namesToFetch.add(name);
                } else if (userCacheById.has(id)) {
                    fallbackUsers.push(userCacheById.get(id));
                }
            }

            const fetched = await Promise.all(
                Array.from(namesToFetch).slice(0, 20).map(async name => {
                    const res = await xitterApiFetch(`/users/${encodeURIComponent(name)}`, { signal });
                    return res.ok && res.json?.data ? xitterUserToLegacy(res.json.data) : null;
                })
            );
            return { status: 200, body: [...fetched.filter(Boolean), ...fallbackUsers] };
        },
    },

    // Follow -> POST /api/v1/users/{screen_name}/follow
    {
        method: "POST",
        path: "/1.1/friendships/create.json",
        handle: async ({ searchParams, body, signal }) => {
            const params = parseFormOrQueryBody(body);
            const screenName = searchParams.get("screen_name") || params.get("screen_name") || resolveScreenNameById(searchParams.get("user_id") || params.get("user_id"));
            if (!screenName) return { status: 400, body: { errors: [{ code: 50, message: "Missing user." }] } };
            const res = await xitterApiFetch(`/users/${encodeURIComponent(screenName)}/follow`, {
                method: "POST",
                signal,
            });
            if (!res.ok) return xitterErrorToTwitter(res);
            const userRes = await xitterApiFetch(`/users/${encodeURIComponent(screenName)}`, { signal });
            if (userRes.ok && userRes.json?.data) {
                const legacy = xitterUserToLegacy(userRes.json.data);
                legacy.following = true;
                return { status: 200, body: legacy, headers: res.headers };
            }
            return { status: 200, body: { screen_name: screenName, following: true }, headers: res.headers };
        },
    },

    // Unfollow -> DELETE /api/v1/users/{screen_name}/follow
    {
        method: "POST",
        path: "/1.1/friendships/destroy.json",
        handle: async ({ searchParams, body, signal }) => {
            const params = parseFormOrQueryBody(body);
            const screenName = searchParams.get("screen_name") || params.get("screen_name") || resolveScreenNameById(searchParams.get("user_id") || params.get("user_id"));
            if (!screenName) return { status: 400, body: { errors: [{ code: 50, message: "Missing user." }] } };
            const res = await xitterApiFetch(`/users/${encodeURIComponent(screenName)}/follow`, {
                method: "DELETE",
                signal,
            });
            if (!res.ok) return xitterErrorToTwitter(res);
            const userRes = await xitterApiFetch(`/users/${encodeURIComponent(screenName)}`, { signal });
            if (userRes.ok && userRes.json?.data) {
                const legacy = xitterUserToLegacy(userRes.json.data);
                legacy.following = false;
                return { status: 200, body: legacy, headers: res.headers };
            }
            return { status: 200, body: { screen_name: screenName, following: false }, headers: res.headers };
        },
    },

    // Friendship show -> GET /api/v1/users/{screen_name}
    {
        method: "GET",
        path: "/1.1/friendships/show.json",
        handle: async ({ searchParams, signal }) => {
            const targetScreen = searchParams.get("target_screen_name") || resolveScreenNameById(searchParams.get("target_id"));
            if (!targetScreen) {
                return { status: 404, body: { errors: [{ code: 50, message: "Target user not found." }] } };
            }
            const res = await xitterApiFetch(`/users/${encodeURIComponent(targetScreen)}`, { signal });
            if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
            const target = xitterUserToLegacy(res.json.data);
            return {
                status: 200,
                body: {
                    relationship: {
                        source: {
                            id: verifiedUser?.id || 0,
                            id_str: verifiedUser?.id_str || "0",
                            screen_name: getCurrentScreenName(),
                            following: Boolean(target.following),
                            followed_by: Boolean(target.followed_by),
                            blocking: false,
                            blocked_by: false,
                            muting: false,
                            want_retweets: true,
                            can_dm: false,
                        },
                        target: {
                            id: target.id,
                            id_str: target.id_str,
                            screen_name: target.screen_name,
                            following: Boolean(target.followed_by),
                            followed_by: Boolean(target.following),
                        },
                    },
                },
                headers: res.headers,
            };
        },
    },

    // Friends / Followers -> GET /api/v1/users/{screen_name}/following|followers
    {
        method: "GET",
        path: /^\/1\.1\/(friends\/ids|friends\/list|friends\/following\/list|followers\/ids|followers\/list)\.json$/,
        handle: async ({ pathname, searchParams, signal }) => {
            const isFollowers = pathname.includes("followers");
            const isIds = pathname.endsWith("/ids.json");
            const screenName = searchParams.get("screen_name") || resolveScreenNameById(searchParams.get("user_id")) || getCurrentScreenName();
            if (!screenName) {
                return {
                    status: 200,
                    body: isIds
                        ? { ids: [], next_cursor: 0, next_cursor_str: "0", previous_cursor: 0, previous_cursor_str: "0" }
                        : { users: [], next_cursor: 0, next_cursor_str: "0", previous_cursor: 0, previous_cursor_str: "0" },
                };
            }
            const count = Math.min(Math.max(parseInt(searchParams.get("count") || "100", 10) || 100, 1), 200);
            const query = new URLSearchParams({ limit: String(count) });
            const cursor = searchParams.get("cursor");
            if (cursor && cursor !== "-1" && cursor !== "0") query.set("cursor", cursor);
            const endpoint = isFollowers ? "followers" : "following";
            const res = await xitterApiFetch(`/users/${encodeURIComponent(screenName)}/${endpoint}?${query.toString()}`, { signal });
            if (!res.ok) return xitterErrorToTwitter(res);
            const users = (Array.isArray(res.json?.data) ? res.json.data : []).map(xitterUserToLegacy).filter(Boolean);
            const nextCursor = res.json?.next_cursor || "0";
            if (isIds) {
                return {
                    status: 200,
                    body: {
                        ids: users.map(u => u.id_str),
                        next_cursor: Number(nextCursor) || 0,
                        next_cursor_str: String(nextCursor),
                        previous_cursor: 0,
                        previous_cursor_str: "0",
                    },
                    headers: res.headers,
                };
            }
            return {
                status: 200,
                body: {
                    users,
                    next_cursor: Number(nextCursor) || 0,
                    next_cursor_str: String(nextCursor),
                    previous_cursor: 0,
                    previous_cursor_str: "0",
                },
                headers: res.headers,
            };
        },
    },

    // Create post -> POST /api/v1/posts
    {
        method: "POST",
        path: "/1.1/statuses/update.json",
        handle: async ({ body, signal }) => {
            const params = parseFormOrQueryBody(body);
            const text = params.get("status") || "";
            const replyTo = params.get("in_reply_to_status_id");
            const attachmentUrl = params.get("attachment_url");
            const mediaIdsRaw = params.get("media_ids") || "";
            const sensitive = params.get("possibly_sensitive") === "true" || params.get("possibly_sensitive") === "1";

            const payload = { text };
            if (replyTo) payload.reply_to = String(replyTo);
            const quoteId = extractPostIdFromUrl(attachmentUrl);
            if (quoteId) payload.quote = quoteId;
            const mediaIds = mediaIdsRaw.split(",").map(s => s.trim()).filter(Boolean);
            if (mediaIds.length > 0) payload.media_ids = mediaIds;
            if (sensitive) payload.sensitive = true;

            const res = await xitterApiFetch("/posts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                signal,
            });
            if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
            const quotedMap = await hydrateQuotes([res.json.data], signal);
            return { status: 200, body: xitterPostToLegacy(res.json.data, quotedMap, { unwrapRepost: true }), headers: res.headers };
        },
    },

    // Delete post -> DELETE /api/v1/posts/{id}
    {
        method: "POST",
        path: /^\/1\.1\/statuses\/destroy\/(\d+)\.json$/,
        handle: async ({ match, signal }) => {
            const postId = match[1];
            const res = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}`, {
                method: "DELETE",
                signal,
            });
            if (!res.ok) return xitterErrorToTwitter(res);
            return { status: 200, body: { id: Number(postId) || 0, id_str: String(postId) }, headers: res.headers };
        },
    },

    // Repost -> POST /api/v1/posts/{id}/repost
    {
        method: "POST",
        path: /^\/1\.1\/statuses\/retweet\/(\d+)\.json$/,
        handle: async ({ match, signal }) => {
            const postId = match[1];
            const res = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}/repost`, {
                method: "POST",
                signal,
            });
            if (!res.ok) return xitterErrorToTwitter(res);
            const postRes = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}`, { signal });
            if (postRes.ok && postRes.json?.data) {
                const tweet = xitterPostToLegacy(postRes.json.data, null, { unwrapRepost: true });
                tweet.retweeted = true;
                return { status: 200, body: tweet, headers: res.headers };
            }
            return { status: 200, body: { id: Number(postId) || 0, id_str: String(postId), retweeted: true }, headers: res.headers };
        },
    },

    // Unrepost -> DELETE /api/v1/posts/{id}/repost
    {
        method: "POST",
        path: /^\/1\.1\/statuses\/unretweet\/(\d+)\.json$/,
        handle: async ({ match, signal }) => {
            const postId = match[1];
            const res = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}/repost`, {
                method: "DELETE",
                signal,
            });
            if (!res.ok) return xitterErrorToTwitter(res);
            const postRes = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}`, { signal });
            if (postRes.ok && postRes.json?.data) {
                const tweet = xitterPostToLegacy(postRes.json.data, null, { unwrapRepost: true });
                tweet.retweeted = false;
                return { status: 200, body: tweet, headers: res.headers };
            }
            return { status: 200, body: { id: Number(postId) || 0, id_str: String(postId), retweeted: false }, headers: res.headers };
        },
    },

    // Like / Unlike -> POST/DELETE /api/v1/posts/{id}/like
    {
        method: "POST",
        path: /^\/1\.1\/favorites\/(create|destroy)\.json$/,
        handle: async ({ match, searchParams, body, signal }) => {
            const isCreate = match[1] === "create";
            const params = parseFormOrQueryBody(body);
            const postId = searchParams.get("id") || params.get("id");
            if (!postId) return { status: 400, body: { errors: [{ code: 144, message: "Missing post id." }] } };
            const res = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}/like`, {
                method: isCreate ? "POST" : "DELETE",
                signal,
            });
            if (!res.ok) return xitterErrorToTwitter(res);
            const postRes = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}`, { signal });
            if (postRes.ok && postRes.json?.data) {
                const tweet = xitterPostToLegacy(postRes.json.data, null, { unwrapRepost: true });
                tweet.favorited = isCreate;
                return { status: 200, body: tweet, headers: res.headers };
            }
            return { status: 200, body: { id: Number(postId) || 0, id_str: String(postId), favorited: isCreate }, headers: res.headers };
        },
    },

    // Bookmark / Unbookmark -> POST/DELETE /api/v1/posts/{id}/bookmark
    {
        method: "POST",
        path: /^\/(?:1\.1\/bookmarks\/(create|destroy)\.json|i\/api\/graphql\/[^/]+\/(CreateBookmark|DeleteBookmark))$/,
        handle: async ({ match, searchParams, body, signal }) => {
            const isCreate = match[1] === "create" || match[2] === "CreateBookmark";
            let postId = searchParams.get("id") || searchParams.get("tweet_id");
            if (!postId && typeof body === "string") {
                try {
                    const parsed = JSON.parse(body);
                    postId = parsed?.variables?.tweet_id || parsed?.tweet_id || parsed?.id;
                } catch (e) {
                    const params = parseFormOrQueryBody(body);
                    postId = params.get("id") || params.get("tweet_id");
                }
            }
            if (!postId) return { status: 400, body: { errors: [{ code: 144, message: "Missing post id." }] } };
            const res = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}/bookmark`, {
                method: isCreate ? "POST" : "DELETE",
                signal,
            });
            if (!res.ok) return xitterErrorToTwitter(res);
            return { status: 200, body: { data: { tweet_bookmark_put: "Done" } }, headers: res.headers };
        },
    },

    // Show single post -> GET /api/v1/posts/{id}
    {
        method: "GET",
        path: /^\/1\.1\/statuses\/show(?:\/(\d+))?\.json$/,
        handle: async ({ match, searchParams, signal }) => {
            const postId = match[1] || searchParams.get("id");
            if (!postId) return { status: 404, body: { errors: [{ code: 144, message: "Post not found." }] } };
            const res = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}`, { signal });
            if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
            const quotedMap = await hydrateQuotes([res.json.data], signal);
            return { status: 200, body: xitterPostToLegacy(res.json.data, quotedMap, { unwrapRepost: true }), headers: res.headers };
        },
    },

    // Lookup multiple posts -> GET /api/v1/posts/{id}
    {
        method: /^(GET|POST)$/,
        path: "/1.1/statuses/lookup.json",
        handle: async ({ searchParams, body, signal }) => {
            const params = parseFormOrQueryBody(body);
            const ids = (searchParams.get("id") || params.get("id") || "").split(",").map(s => s.trim()).filter(Boolean);
            const results = await Promise.all(
                ids.slice(0, 20).map(async id => {
                    const res = await xitterApiFetch(`/posts/${encodeURIComponent(id)}`, { signal });
                    return res.ok && res.json?.data ? res.json.data : null;
                })
            );
            const valid = results.filter(Boolean);
            const quotedMap = await hydrateQuotes(valid, signal);
            return { status: 200, body: valid.map(p => xitterPostToLegacy(p, quotedMap, { unwrapRepost: true })).filter(Boolean) };
        },
    },

    // Post activity summary (likes) -> GET /api/v1/posts/{id}/likes
    {
        method: "GET",
        path: /^\/1\.1\/statuses\/(\d+)\/activity\/summary\.json$/,
        handle: async ({ match, signal }) => {
            const postId = match[1];
            const res = await xitterApiFetch(`/posts/${encodeURIComponent(postId)}/likes?limit=20`, { signal });
            const likers = res.ok && Array.isArray(res.json?.data)
                ? res.json.data.map(xitterUserToLegacy).filter(Boolean)
                : [];
            return {
                status: 200,
                body: {
                    favoriters: likers.map(u => u.id_str),
                    favoriters_count: String(likers.length),
                    retweeters: [],
                    retweeters_count: "0",
                    repliers: [],
                    repliers_count: "0",
                },
                headers: res.headers,
            };
        },
    },

    // Conversation timeline -> GET /api/v1/posts/{id} + /replies
    {
        method: "GET",
        path: /^\/2\/timeline\/conversation\/(\d+)\.json$/,
        handle: async ({ match, signal }) => {
            const focalId = match[1];
            const [focalRes, repliesRes] = await Promise.all([
                xitterApiFetch(`/posts/${encodeURIComponent(focalId)}`, { signal }),
                xitterApiFetch(`/posts/${encodeURIComponent(focalId)}/replies?limit=100`, { signal }),
            ]);
            if (!focalRes.ok || !focalRes.json?.data) return xitterErrorToTwitter(focalRes);

            const focalRaw = focalRes.json.data;
            const repliesRaw = repliesRes.ok && Array.isArray(repliesRes.json?.data) ? repliesRes.json.data : [];

            const ancestors = [];
            let parentId = focalRaw.reply_to ? String(focalRaw.reply_to) : null;
            for (let depth = 0; parentId && depth < 5; depth++) {
                const pRes = await xitterApiFetch(`/posts/${encodeURIComponent(parentId)}`, { signal });
                if (!pRes.ok || !pRes.json?.data) break;
                ancestors.unshift(pRes.json.data);
                parentId = pRes.json.data.reply_to ? String(pRes.json.data.reply_to) : null;
            }

            const allPosts = [...ancestors, focalRaw, ...repliesRaw];
            const quotedMap = await hydrateQuotes(allPosts, signal);

            const tweets = {};
            const users = {};
            const register = raw => {
                const t = xitterPostToLegacy(raw, quotedMap, { unwrapRepost: true });
                if (!t) return null;
                tweets[t.id_str] = t;
                if (t.user?.id_str) users[t.user.id_str] = t.user;
                if (t.quoted_status) {
                    tweets[t.quoted_status.id_str] = t.quoted_status;
                    if (t.quoted_status.user?.id_str) users[t.quoted_status.user.id_str] = t.quoted_status.user;
                }
                return t;
            };

            const entries = [];
            let sortCounter = 1000000;
            for (const anc of ancestors) {
                const t = register(anc);
                if (!t) continue;
                entries.push({
                    entryId: `tweet-${t.id_str}`,
                    sortIndex: String(sortCounter--),
                    content: { item: { content: { tweet: { id: t.id_str, displayType: "Tweet" } } } },
                });
            }

            const focal = register(focalRaw);
            if (focal) {
                entries.push({
                    entryId: `tweet-${focal.id_str}`,
                    sortIndex: String(sortCounter--),
                    content: { item: { content: { tweet: { id: focal.id_str, displayType: "Tweet" } } } },
                });
            }

            for (const rep of repliesRaw) {
                const t = register(rep);
                if (!t) continue;
                entries.push({
                    entryId: `conversationThread-${t.id_str}`,
                    sortIndex: String(sortCounter--),
                    content: {
                        item: {
                            content: {
                                conversationThread: {
                                    conversationComponents: [
                                        {
                                            conversationTweetComponent: {
                                                tweet: { id: t.id_str, displayType: "Tweet" },
                                            },
                                        },
                                    ],
                                    showMoreCursor: null,
                                },
                            },
                        },
                    },
                });
            }

            return {
                status: 200,
                body: {
                    globalObjects: { tweets, users },
                    timeline: {
                        id: `Conversation-${focalId}`,
                        instructions: [{ addEntries: { entries } }],
                    },
                },
                headers: focalRes.headers,
            };
        },
    },

    // Legacy conversation show -> GET /api/v1/posts/{id}/replies
    {
        method: "GET",
        path: "/1.1/conversation/show.json",
        handle: async ({ searchParams, signal }) => {
            const id = searchParams.get("id");
            if (!id) return { status: 200, body: [] };
            const res = await xitterApiFetch(`/posts/${encodeURIComponent(id)}/replies?limit=100`, { signal });
            if (!res.ok) return { status: 200, body: [] };
            const items = Array.isArray(res.json?.data) ? res.json.data : [];
            const quotedMap = await hydrateQuotes(items, signal);
            return { status: 200, body: items.map(p => xitterPostToLegacy(p, quotedMap, { unwrapRepost: true })).filter(Boolean) };
        },
    },

    // Media upload (simple + chunked SRU) -> /api/v1/media & /api/v1/media/uploads
    {
        method: /^(GET|POST)$/,
        path: /^\/(1\.1|i)\/media\/upload\.json$/,
        handle: async ({ searchParams, body, signal }) => {
            const formParams = parseFormOrQueryBody(body);
            const command = (searchParams.get("command") || formParams.get("command") || "").toUpperCase();

            if (command === "INIT") {
                const mediaType = searchParams.get("media_type") || formParams.get("media_type") || "image/png";
                const totalBytes = Number(searchParams.get("total_bytes") || formParams.get("total_bytes") || 0);
                const res = await xitterApiFetch("/media/uploads", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ media_type: mediaType, total_bytes: totalBytes }),
                    signal,
                });
                if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
                const d = res.json.data;
                return {
                    status: 200,
                    body: {
                        media_id: Number(d.media_id) || 0,
                        media_id_string: String(d.media_id),
                        expires_after_secs: d.expires_after_secs ?? 3600,
                    },
                    headers: res.headers,
                };
            }

            if (command === "APPEND") {
                const mediaId = searchParams.get("media_id") || formParams.get("media_id");
                const segmentIndex = searchParams.get("segment_index") || formParams.get("segment_index") || "0";
                let chunk = null;
                if (body instanceof FormData) {
                    chunk = body.get("media");
                } else if (body instanceof Blob || body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
                    chunk = body;
                }
                if (!mediaId || !chunk) {
                    return { status: 400, body: { errors: [{ code: 131, message: "Missing media segment." }] } };
                }
                const res = await xitterApiFetch(`/media/${encodeURIComponent(mediaId)}/segments/${encodeURIComponent(segmentIndex)}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/octet-stream" },
                    body: chunk,
                    signal,
                });
                if (!res.ok) return xitterErrorToTwitter(res);
                return { status: 204, body: "", headers: res.headers };
            }

            if (command === "FINALIZE") {
                const mediaId = searchParams.get("media_id") || formParams.get("media_id");
                const res = await xitterApiFetch(`/media/${encodeURIComponent(mediaId)}/finalize`, {
                    method: "POST",
                    signal,
                });
                if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
                return { status: 200, body: toLegacyMediaProcessing(res.json.data), headers: res.headers };
            }

            if (command === "STATUS") {
                const mediaId = searchParams.get("media_id") || formParams.get("media_id");
                const res = await xitterApiFetch(`/media/${encodeURIComponent(mediaId)}`, {
                    method: "GET",
                    signal,
                });
                if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
                return { status: 200, body: toLegacyMediaProcessing(res.json.data), headers: res.headers };
            }

            // Simple single-request media upload -> POST /api/v1/media
            let file = null;
            if (body instanceof FormData) {
                file = body.get("media");
            } else if (body instanceof Blob) {
                file = body;
            }
            if (!file) {
                return { status: 400, body: { errors: [{ code: 131, message: "Missing media payload." }] } };
            }
            const mime = file.type || "image/png";
            const res = await xitterApiFetch("/media", {
                method: "POST",
                headers: { "Content-Type": mime },
                body: file,
                signal,
            });
            if (!res.ok || !res.json?.data) return xitterErrorToTwitter(res);
            const d = res.json.data;
            return {
                status: 200,
                body: {
                    media_id: Number(d.media_id) || 0,
                    media_id_string: String(d.media_id),
                    size: file.size || 0,
                    expires_after_secs: 3600,
                },
                headers: res.headers,
            };
        },
    },

    // Media metadata
    {
        method: "POST",
        path: "/1.1/media/metadata/create.json",
        handle: async () => ({ status: 200, body: {} }),
    },

    // TweetDeck local state persistence
    {
        method: "GET",
        path: "/1.1/tweetdeck/clients/blackbird/all",
        handle: async () => {
            const userId = String(getCurrentUserId() || "0");
            if (settings && userId !== "0" && settings.default_account === "twitter:0") {
                settings.account_whitelist = [`twitter:${userId}`];
                settings.default_account = `twitter:${userId}`;
                localStorage.OTDsettings = JSON.stringify(settings);
            }
            const state = {
                client: {
                    columns: localStorage.OTDcolumnIds ? JSON.parse(localStorage.OTDcolumnIds) : [],
                    mtime: new Date().toISOString(),
                    name: "blackbird",
                    settings: settings ?? {
                        account_whitelist: [`twitter:${userId}`],
                        default_account: `twitter:${userId}`,
                        recent_searches: [],
                        display_sensitive_media: false,
                        name_cache: {
                            customTimelines: {},
                            lists: {},
                            users: {},
                        },
                        navbar_width: "full-size",
                        previous_splash_version: "4.0.220811153004",
                        show_search_filter_callout: false,
                        show_trends_filter_callout: false,
                        theme: "light",
                        use_narrow_columns: null,
                        version: 2,
                    },
                },
                columns: columns ?? {},
                decider: {},
                feeds: feeds ?? {},
                messages: [],
                new: true,
            };
            if (!settings) {
                settings = state.client.settings;
                localStorage.OTDsettings = JSON.stringify(settings);
            }
            cleanUp();
            return { status: 200, body: state };
        },
    },
    {
        method: "POST",
        path: "/1.1/tweetdeck/clients/blackbird",
        handle: async ({ body }) => {
            try {
                const json = JSON.parse(body);
                if (json.columns) {
                    localStorage.OTDcolumnIds = JSON.stringify(json.columns);
                }
                if (json.settings && settings) {
                    for (const key in json.settings) {
                        settings[key] = json.settings[key];
                    }
                    localStorage.OTDsettings = JSON.stringify(settings);
                }
                cleanUp();
            } catch (e) {
                console.error("Failed to save TweetDeck state:", e);
            }
            return {
                status: 200,
                body: "",
                headers: { "x-td-mtime": new Date().toISOString() },
            };
        },
    },
    {
        method: "POST",
        path: "/1.1/tweetdeck/feeds",
        handle: async ({ body }) => {
            const ids = [];
            try {
                const json = JSON.parse(body);
                for (let i = 0; i < json.length; i++) {
                    const id = json[i].id ?? generateID();
                    ids.push(id);
                    feeds[id] = json[i];
                }
                localStorage.OTDfeeds = JSON.stringify(feeds);
            } catch (e) {
                console.error("Failed to save TweetDeck feeds:", e);
            }
            return {
                status: 200,
                body: ids,
                headers: { "x-td-mtime": new Date().toISOString() },
            };
        },
    },
    {
        method: "POST",
        path: "/1.1/tweetdeck/columns",
        handle: async ({ body }) => {
            const ids = [];
            try {
                const json = JSON.parse(body);
                for (let i = 0; i < json.length; i++) {
                    const id = json[i].id ?? generateID();
                    ids.push(id);
                    columns[id] = json[i];
                }
                localStorage.OTDcolumns = JSON.stringify(columns);
            } catch (e) {
                console.error("Failed to save TweetDeck columns:", e);
            }
            return {
                status: 200,
                body: ids,
                headers: { "x-td-mtime": new Date().toISOString() },
            };
        },
    },

    // TweetDeck static / config endpoints
    {
        method: "GET",
        path: "/decider",
        handle: async () => ({ status: 200, body: buildDeciderPayload() }),
    },
    {
        method: "GET",
        path: "/web/dist/version.json",
        handle: async () => ({ status: 200, body: { version: "4.0.220811153004", minimum: "4.0.190610153508" } }),
    },
    {
        method: "GET",
        path: "/1.1/help/settings.json",
        handle: async () => ({
            status: 200,
            body: {
                versions: {
                    feature_switches: "a6da3a3fb61e9c1423276a8df0da3258980b42cf",
                    experiments: "a6da3a3fb61e9c1423276a8df0da3258980b42cf",
                    settings: "a88b5266c59f52ccf8a8f1fd85f2b92a",
                },
                config: {
                    live_engagement_in_column_8020: { value: "live_engagement_enabled" },
                    tweetdeck_activity_streaming: { value: false },
                    tweetdeck_content_render_search_tweets: { value: true },
                    tweetdeck_live_engagements: { value: true },
                    tweetdeck_scheduled_new_api: { value: true },
                    tweetdeck_trends_column: { value: false },
                    twitter_text_emoji_counting_enabled: { value: true },
                },
                impression_pointers: {},
            },
        }),
    },
    {
        method: "GET",
        path: "/1.1/help/configuration.json",
        handle: async () => {
            const linkLen = getPositiveNumber(getActivePostLimitsData()?.weights?.link) || 23;
            return {
                status: 200,
                body: {
                    characters_reserved_per_media: 24,
                    dm_text_character_limit: 10000,
                    max_media_per_upload: 4,
                    photo_size_limit: 16777216,
                    short_url_length: linkLen,
                    short_url_length_https: linkLen,
                },
            };
        },
    },

    // Graceful empty/stub responses for Twitter 1.1 features not exposed in Xitter /api/v1
    {
        method: /^(GET|POST)$/,
        path: /^\/(i\/jot|scribe)/,
        handle: async () => ({ status: 200, body: "" }),
    },
    {
        method: /^(GET|POST)$/,
        path: /^\/1\.1\/collections\/.*\.json$/,
        handle: async () => ({ status: 404, body: "" }),
    },
    {
        method: "GET",
        path: /^\/1\.1\/(blocks\/ids|mutes\/users\/ids|friendships\/no_retweets\/ids)\.json$/,
        handle: async () => ({
            status: 200,
            body: { ids: [], next_cursor: 0, next_cursor_str: "0", previous_cursor: 0, previous_cursor_str: "0" },
        }),
    },
    {
        method: "GET",
        path: "/1.1/mutes/advanced_filters.json",
        handle: async () => ({ status: 200, body: { filters: [] } }),
    },
    {
        method: "GET",
        path: /^\/1\.1\/(saved_searches\/list|lists\/list|lists\/ownerships|lists\/subscriptions|lists\/memberships|lists\/statuses|favorites\/list|statuses\/bookmarks|activity\/by_friends|activity\/by_me|users\/contributees|users\/contributors|schedule\/status\/list|trends\/available|trends\/place|trends\/plus)\.json$/,
        handle: async () => ({ status: 200, body: [] }),
    },
    {
        method: "GET",
        path: /^\/1\.1\/dm\/(user_inbox|user_updates)\.json$/,
        handle: async () => ({
            status: 200,
            body: {
                inbox_initial_state: {
                    cursor: "0",
                    last_seen_event_id: "0",
                    trusted_last_seen_event_id: "0",
                    untrusted_last_seen_event_id: "0",
                    inbox_timelines: {
                        trusted: { status: "AT_END" },
                        untrusted: { status: "AT_END" },
                    },
                    entries: [],
                    users: {},
                    conversations: {},
                },
                user_events: {
                    cursor: "0",
                    last_seen_event_id: "0",
                    trusted_last_seen_event_id: "0",
                    untrusted_last_seen_event_id: "0",
                    entries: [],
                    users: {},
                    conversations: {},
                },
            },
        }),
    },
    {
        method: /^(GET|POST)$/,
        path: /^\/1\.1\/live_pipeline\//,
        handle: async () => ({ status: 200, body: {} }),
    },
    {
        method: "GET",
        path: "/1.1/translations/show.json",
        handle: async () => ({ status: 404, body: { errors: [{ code: 34, message: "Translation is not supported by the Xitter API." }] } }),
    },
];

function matchRoute(method, pathname) {
    const upperMethod = (method || "GET").toUpperCase();
    for (const route of apiRoutes) {
        const methodMatch = typeof route.method === "string"
            ? route.method.toUpperCase() === upperMethod
            : route.method.test(upperMethod);
        if (!methodMatch) continue;
        if (typeof route.path === "string") {
            if (route.path === pathname) return { route, match: [pathname] };
        } else if (route.path instanceof RegExp) {
            const m = route.path.exec(pathname);
            if (m) return { route, match: m };
        }
    }
    return null;
}

function shouldInterceptUnmatched(parsedUrl) {
    const host = parsedUrl.hostname.toLowerCase();
    const path = parsedUrl.pathname;
    if (
        host === "api.twitter.com" ||
        host === "api.x.com" ||
        host === "upload.twitter.com" ||
        host === "upload.x.com" ||
        host === "tweetdeck.twitter.com" ||
        host === "userstream.twitter.com" ||
        host === `api.${XITTER_HOST}` ||
        host === `upload.${XITTER_HOST}` ||
        host === "api.xitter.sackettalum.net" ||
        host === "upload.xitter.sackettalum.net" ||
        host === "api.xitter.space" ||
        host === "upload.xitter.space"
    ) {
        return true;
    }
    if (
        (host === XITTER_HOST || host === "xitter.sackettalum.net" || host === "xitter.space") &&
        (path.startsWith("/1.1/") || path.startsWith("/2/") || path.startsWith("/i/api/") || path.startsWith("/i/media/") || path === "/decider" || path === "/i/jot" || path === "/scribe")
    ) {
        return true;
    }
    return false;
}

// Intercept fetch for legacy TweetDeck endpoints like live_pipeline
window.fetch = function(input, init) {
    try {
        const urlStr = typeof input === "string" ? input : input?.url || "";
        const parsed = new URL(urlStr, location.href);
        if (
            parsed.pathname.startsWith("/1.1/live_pipeline/") ||
            parsed.hostname === `api.${XITTER_HOST}` ||
            parsed.hostname === "api.xitter.sackettalum.net" ||
            parsed.hostname === "api.xitter.space"
        ) {
            return Promise.resolve(new Response("{}", {
                status: 200,
                headers: { "content-type": "application/json" },
            }));
        }
    } catch (e) {}
    return nativeFetch(input, init);
};

// Wrap XMLHttpRequest to route all TweetDeck API calls through https://xitter.sackettalum.net/api/v1
const OriginalXHR = XMLHttpRequest;

function dispatchXhrEvent(proxy, state, type, isProgress = false) {
    const evt = isProgress
        ? new ProgressEvent(type, { lengthComputable: true, loaded: 1, total: 1 })
        : new Event(type);
    const propHandler = state.onHandlers[`on${type}`];
    if (typeof propHandler === "function") {
        try {
            propHandler.call(proxy, evt);
        } catch (e) {
            console.error(`XHR on${type} error:`, e);
        }
    }
    const list = state.listeners.get(type);
    if (list) {
        for (const fn of Array.from(list)) {
            try {
                if (typeof fn === "function") fn.call(proxy, evt);
                else if (fn && typeof fn.handleEvent === "function") fn.handleEvent(evt);
            } catch (e) {
                console.error(`XHR ${type} listener error:`, e);
            }
        }
    }
}

XMLHttpRequest = function XitterXMLHttpRequest() {
    const realXhr = new OriginalXHR();
    const state = {
        emulated: false,
        routeMatch: null,
        method: "GET",
        url: "",
        parsedUrl: null,
        reqHeaders: {},
        readyState: 0,
        status: 0,
        statusText: "",
        responseText: "",
        responseHeaders: {},
        responseType: "",
        timeout: 0,
        withCredentials: false,
        aborted: false,
        abortController: null,
        onHandlers: {},
        listeners: new Map(),
    };

    const proxy = new Proxy(realXhr, {
        get(target, prop) {
            if (prop === "open") {
                return function(method, url, async = true, username = null, password = null) {
                    state.method = (method || "GET").toUpperCase();
                    state.url = String(url);
                    state.reqHeaders = {};
                    state.aborted = false;
                    try {
                        state.parsedUrl = new URL(state.url, location.href);
                    } catch (e) {
                        state.parsedUrl = null;
                    }

                    if (state.parsedUrl) {
                        state.routeMatch = matchRoute(state.method, state.parsedUrl.pathname);
                        state.emulated = Boolean(state.routeMatch) || shouldInterceptUnmatched(state.parsedUrl);
                    } else {
                        state.routeMatch = null;
                        state.emulated = false;
                    }

                    if (state.emulated) {
                        state.readyState = 1;
                        dispatchXhrEvent(proxy, state, "readystatechange");
                        return;
                    }

                    return target.open(method, url, async, username, password);
                };
            }

            if (prop === "setRequestHeader") {
                return function(name, value) {
                    state.reqHeaders[String(name).toLowerCase()] = String(value);
                    if (state.emulated) return;
                    return target.setRequestHeader(name, value);
                };
            }

            if (prop === "addEventListener") {
                return function(type, listener, options) {
                    if (!state.listeners.has(type)) state.listeners.set(type, new Set());
                    state.listeners.get(type).add(listener);
                    return target.addEventListener(type, listener, options);
                };
            }

            if (prop === "removeEventListener") {
                return function(type, listener, options) {
                    state.listeners.get(type)?.delete(listener);
                    return target.removeEventListener(type, listener, options);
                };
            }

            if (prop === "abort") {
                return function() {
                    if (state.emulated) {
                        state.aborted = true;
                        state.abortController?.abort();
                        state.readyState = 0;
                        dispatchXhrEvent(proxy, state, "abort", true);
                        dispatchXhrEvent(proxy, state, "loadend", true);
                        return;
                    }
                    return target.abort();
                };
            }

            if (prop === "send") {
                return function(body = null) {
                    if (!state.emulated) {
                        return target.send(body);
                    }

                    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
                    state.abortController = controller;

                    let timeoutId = null;
                    if (state.timeout > 0 && controller) {
                        timeoutId = setTimeout(() => {
                            if (state.aborted) return;
                            state.aborted = true;
                            controller.abort();
                            state.readyState = 4;
                            state.status = 0;
                            dispatchXhrEvent(proxy, state, "timeout", true);
                            dispatchXhrEvent(proxy, state, "loadend", true);
                        }, state.timeout);
                    }

                    (async () => {
                        try {
                            let result;
                            if (state.routeMatch) {
                                result = await state.routeMatch.route.handle({
                                    method: state.method,
                                    url: state.parsedUrl,
                                    pathname: state.parsedUrl.pathname,
                                    searchParams: state.parsedUrl.searchParams,
                                    match: state.routeMatch.match,
                                    headers: state.reqHeaders,
                                    body,
                                    signal: controller?.signal,
                                });
                            } else {
                                console.warn(`[Xitter OTD] Unhandled legacy endpoint: ${state.method} ${state.parsedUrl?.pathname}`);
                                result = { status: 200, body: {} };
                            }

                            if (timeoutId) clearTimeout(timeoutId);
                            if (state.aborted) return;

                            state.status = result?.status ?? 200;
                            state.statusText = state.status >= 200 && state.status < 300 ? "OK" : String(state.status);
                            state.responseHeaders = {
                                "content-type": "application/json",
                                ...(result?.headers || {}),
                            };
                            const respBody = result?.body;
                            state.responseText = respBody === undefined || respBody === null
                                ? ""
                                : typeof respBody === "string"
                                    ? respBody
                                    : JSON.stringify(respBody);

                            state.readyState = 2;
                            dispatchXhrEvent(proxy, state, "readystatechange");
                            state.readyState = 3;
                            dispatchXhrEvent(proxy, state, "readystatechange");
                            state.readyState = 4;
                            dispatchXhrEvent(proxy, state, "readystatechange");
                            dispatchXhrEvent(proxy, state, "load", true);
                            dispatchXhrEvent(proxy, state, "loadend", true);
                        } catch (err) {
                            if (timeoutId) clearTimeout(timeoutId);
                            if (state.aborted) return;
                            console.error(`[Xitter OTD] API route error (${state.method} ${state.parsedUrl?.pathname}):`, err);
                            state.status = 500;
                            state.statusText = "Internal Error";
                            state.responseHeaders = { "content-type": "application/json" };
                            state.responseText = JSON.stringify({ errors: [{ code: 131, message: err?.message || "API error" }] });
                            state.readyState = 4;
                            dispatchXhrEvent(proxy, state, "readystatechange");
                            dispatchXhrEvent(proxy, state, "error", true);
                            dispatchXhrEvent(proxy, state, "loadend", true);
                        }
                    })();
                };
            }

            if (prop === "getResponseHeader") {
                return function(name) {
                    if (state.emulated) {
                        const key = String(name || "").toLowerCase();
                        return Object.prototype.hasOwnProperty.call(state.responseHeaders, key)
                            ? state.responseHeaders[key]
                            : null;
                    }
                    return target.getResponseHeader(name);
                };
            }

            if (prop === "getAllResponseHeaders") {
                return function() {
                    if (state.emulated) {
                        return Object.entries(state.responseHeaders)
                            .filter(([, v]) => v !== undefined && v !== null)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join("\r\n");
                    }
                    return target.getAllResponseHeaders();
                };
            }

            if (state.emulated) {
                if (prop === "readyState") return state.readyState;
                if (prop === "status") return state.status;
                if (prop === "statusText") return state.statusText;
                if (prop === "responseText") return state.responseText;
                if (prop === "response") {
                    if (state.responseType === "json") {
                        try {
                            return JSON.parse(state.responseText);
                        } catch (e) {
                            return null;
                        }
                    }
                    return state.responseText;
                }
                if (prop === "responseURL") return state.url;
                if (prop === "responseType") return state.responseType;
                if (prop === "timeout") return state.timeout;
                if (prop === "withCredentials") return state.withCredentials;
                if (typeof prop === "string" && prop.startsWith("on")) {
                    return state.onHandlers[prop] ?? null;
                }
            }

            const value = target[prop];
            if (typeof value === "function") {
                return value.bind(target);
            }
            return value;
        },
        set(target, prop, value) {
            if (prop === "responseType") {
                state.responseType = value;
                if (!state.emulated) target[prop] = value;
                return true;
            }
            if (prop === "timeout") {
                state.timeout = value;
                if (!state.emulated) target[prop] = value;
                return true;
            }
            if (prop === "withCredentials") {
                state.withCredentials = value;
                if (!state.emulated) target[prop] = value;
                return true;
            }
            if (typeof prop === "string" && prop.startsWith("on")) {
                state.onHandlers[prop] = value;
                target[prop] = value;
                return true;
            }
            if (prop in target) {
                target[prop] = value;
            }
            return true;
        },
    });

    return proxy;
};

XMLHttpRequest.UNSENT = 0;
XMLHttpRequest.OPENED = 1;
XMLHttpRequest.HEADERS_RECEIVED = 2;
XMLHttpRequest.LOADING = 3;
XMLHttpRequest.DONE = 4;

window.exportState = exportState;
window.importState = importState;
window.__XITTER_OTD__ = {
    XITTER_ORIGIN,
    XITTER_API,
    extractTextEntities,
    xitterUserToLegacy,
    xitterPostToLegacy,
    xitterNotificationsToActivities,
    refreshNotificationUnreadCount,
    markNotificationsRead,
    matchRoute,
    formatTwitterStyle,
};
})();
