(() => {
    if (window.top !== window) return;

    const TWEETDECK_PATH = "/i/tweetdeck";
    const BUTTON_ATTR = "data-otd-nav-button";
    const WRAPPER_ATTR = "data-otd-nav-wrapper";
    const PILL_ATTR = "data-otd-nav-pill";
    const STYLE_ID = "otd-xitter-nav-styles";
    const LABEL_TEXT = "OldTweetDeck";
    const SVG_NS = "http://www.w3.org/2000/svg";

    // Classic TweetDeck speech-bubble outline with bird silhouette (derived from images/tweetdeck.svg)
    const BUBBLE_PATH =
        "M5 2h14a3 3 0 0 1 3 3v10.5a3 3 0 0 1-3 3h-4.2L12 21.5l-2.8-3H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z";
    const BIRD_PATH =
        "M9.6 18.6c6.3 0 9.8-5.2 9.8-9.8v-.4c.7-.5 1.3-1.1 1.7-1.8-.6.3-1.3.5-2 .5.7-.4 1.3-1.1 1.5-1.9-.6.4-1.4.7-2.2.8-.6-.6-1.5-1-2.5-1-1.9 0-3.4 1.5-3.4 3.4 0 .3 0 .5.1.8C9.7 9 7.2 7.7 5.5 5.6c-.3.5-.5 1.1-.5 1.7 0 1.2.6 2.2 1.5 2.9-.5 0-1.1-.2-1.5-.5 0 1.7 1.2 3.1 2.8 3.4-.3.1-.6.1-.9.1-.2 0-.4 0-.6-.1.4 1.4 1.7 2.4 3.2 2.4-1.2.9-2.7 1.5-4.3 1.5h-.8c1.4 1 3.2 1.6 5.2 1.6z";

    const PREFERRED_TESTIDS = new Set([
        "AppTabBar_Explore_Link",
        "AppTabBar_Profile_Link",
        "AppTabBar_DirectMessage_Link",
        "AppTabBar_Notifications_Link",
        "AppTabBar_Home_Link",
    ]);

    function isTweetDeckPage() {
        return location.pathname === TWEETDECK_PATH || location.pathname === `${TWEETDECK_PATH}/`;
    }

    if (isTweetDeckPage()) return;

    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
a[${BUTTON_ATTR}="true"] {
    text-decoration: none;
    cursor: pointer;
}
a[${BUTTON_ATTR}="true"] [${PILL_ATTR}="true"],
a[${BUTTON_ATTR}="true"][data-otd-nav-surface="self"] {
    transition: background-color 0.2s ease;
}
a[${BUTTON_ATTR}="true"]:hover [${PILL_ATTR}="true"],
a[${BUTTON_ATTR}="true"]:focus-visible [${PILL_ATTR}="true"],
a[${BUTTON_ATTR}="true"][data-otd-nav-surface="self"]:hover,
a[${BUTTON_ATTR}="true"][data-otd-nav-surface="self"]:focus-visible {
    background-color: var(--otd-nav-hover-bg, rgba(128, 128, 128, 0.15));
}
a[${BUTTON_ATTR}="true"]:focus-visible {
    outline: none;
}
a[${BUTTON_ATTR}="true"]:focus-visible [${PILL_ATTR}="true"],
a[${BUTTON_ATTR}="true"][data-otd-nav-surface="self"]:focus-visible {
    box-shadow: inset 0 0 0 2px #1d9bf0;
}
`;
        (document.head || document.documentElement).appendChild(style);
    }

    function isElementVisible(el) {
        if (!el || !el.isConnected) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function findDirectChildContaining(parent, descendant) {
        if (!parent || !descendant) return null;
        let node = descendant;
        while (node && node.parentElement !== parent) {
            node = node.parentElement;
        }
        return node && node.parentElement === parent ? node : null;
    }

    function isLinkActive(link) {
        if (!link) return false;
        if (link.getAttribute("aria-current")) return true;
        const href = link.getAttribute("href") || "";
        if (!href) return false;
        try {
            const parsed = new URL(href, location.origin);
            return parsed.pathname === location.pathname;
        } catch (e) {
            return false;
        }
    }

    function findLabelTextNodes(root) {
        const nodes = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                if (!node.nodeValue || !node.nodeValue.trim()) {
                    return NodeFilter.FILTER_REJECT;
                }
                if (node.parentElement && node.parentElement.closest("svg")) {
                    return NodeFilter.FILTER_REJECT;
                }
                return NodeFilter.FILTER_ACCEPT;
            },
        });
        let current;
        while ((current = walker.nextNode())) {
            nodes.push(current);
        }
        return nodes;
    }

    function extractComputedColor(el) {
        if (!el) return "";
        try {
            const cs = getComputedStyle(el);
            if (el.tagName && el.tagName.toLowerCase() === "svg") {
                if (cs.fill && cs.fill !== "none" && cs.fill.startsWith("rgb")) {
                    return cs.fill;
                }
            }
            if (cs.color && cs.color.startsWith("rgb")) {
                return cs.color;
            }
        } catch (e) {}
        return "";
    }

    function colorToHoverBg(rgbColor) {
        const match = String(rgbColor || "").match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (match) {
            return `rgba(${match[1]}, ${match[2]}, ${match[3]}, 0.1)`;
        }
        return "rgba(128, 128, 128, 0.15)";
    }

    function scoreTemplateLink(link) {
        const svg = link.querySelector("svg");
        if (!svg || !isElementVisible(link)) return -1;

        let score = 0;
        if (!isLinkActive(link)) score += 100;

        const iconWrapper = svg.parentElement;
        if (iconWrapper && iconWrapper !== link && iconWrapper.children.length === 1) {
            score += 30;
        }

        const textNodes = findLabelTextNodes(link);
        if (textNodes.length > 0) score += 20;

        const href = link.getAttribute("href") || "";
        const testId = link.getAttribute("data-testid") || "";
        if (href === "/i/bookmarks" || href === "/explore") {
            score += 15;
        } else if (PREFERRED_TESTIDS.has(testId)) {
            score += 10;
        }

        return score;
    }

    function pickTemplateLink(container) {
        const links = container.querySelectorAll(`a[href]:not([${BUTTON_ATTR}="true"])`);
        let best = null;
        let bestScore = -1;
        for (const link of links) {
            const score = scoreTemplateLink(link);
            if (score > bestScore) {
                bestScore = score;
                best = link;
            }
        }
        return best;
    }

    function createTweetDeckSvg(templateSvg, iconColor) {
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        if (templateSvg) {
            const cls = templateSvg.getAttribute("class");
            if (cls) svg.setAttribute("class", cls);
            const style = templateSvg.getAttribute("style");
            if (style) svg.setAttribute("style", style);
        } else {
            svg.setAttribute("width", "26");
            svg.setAttribute("height", "26");
            svg.style.display = "block";
        }
        if (iconColor) {
            svg.style.color = iconColor;
        }

        const bubble = document.createElementNS(SVG_NS, "path");
        bubble.setAttribute("d", BUBBLE_PATH);
        bubble.setAttribute("fill", "none");
        bubble.setAttribute("stroke", "currentColor");
        bubble.setAttribute("stroke-width", "1.85");
        bubble.setAttribute("stroke-linejoin", "round");
        bubble.style.fill = "none";
        bubble.style.stroke = "currentColor";

        const birdGroup = document.createElementNS(SVG_NS, "g");
        birdGroup.setAttribute("transform", "translate(3.33 2.28) scale(0.68)");

        const bird = document.createElementNS(SVG_NS, "path");
        bird.setAttribute("d", BIRD_PATH);
        bird.setAttribute("fill", "currentColor");
        bird.style.fill = "currentColor";
        bird.style.stroke = "none";

        birdGroup.appendChild(bird);
        svg.appendChild(bubble);
        svg.appendChild(birdGroup);
        return svg;
    }

    function attachNavigationHandlers(link) {
        link.addEventListener("click", e => {
            e.stopPropagation();
            if (
                e.defaultPrevented ||
                e.button !== 0 ||
                e.metaKey ||
                e.ctrlKey ||
                e.shiftKey ||
                e.altKey
            ) {
                return;
            }
            e.preventDefault();
            e.stopImmediatePropagation();
            window.location.assign(TWEETDECK_PATH);
        });
        link.addEventListener("auxclick", e => {
            e.stopPropagation();
        });
    }

    function buildButtonFromTemplate(template, cloneRoot, kind, signature, visualInfo) {
        const clonedRoot = cloneRoot.cloneNode(true);
        const link = clonedRoot.tagName === "A" ? clonedRoot : clonedRoot.querySelector("a");
        if (!link) return null;

        if (clonedRoot !== link) {
            clonedRoot.setAttribute(WRAPPER_ATTR, "true");
            clonedRoot.dataset.otdSignature = signature;
        }

        link.setAttribute(BUTTON_ATTR, "true");
        link.setAttribute("data-testid", "AppTabBar_OldTweetDeck_Link");
        link.setAttribute("href", TWEETDECK_PATH);
        link.setAttribute("aria-label", LABEL_TEXT);
        link.setAttribute("title", LABEL_TEXT);
        link.removeAttribute("aria-current");
        link.dataset.otdSignature = signature;
        link.style.setProperty("--otd-nav-hover-bg", visualInfo.hoverBg);

        // Identify the hover pill container inside the link.
        const firstChildDiv = link.querySelector(":scope > div");
        if (kind === "drawer" || !firstChildDiv) {
            link.setAttribute("data-otd-nav-surface", "self");
        } else {
            firstChildDiv.setAttribute(PILL_ATTR, "true");
        }

        // Replace icon SVG and clear any unread badge siblings inside the icon wrapper.
        const clonedSvg = link.querySelector("svg");
        if (clonedSvg) {
            const iconWrapper = clonedSvg.parentElement;
            const replacementSvg = createTweetDeckSvg(visualInfo.templateSvg, visualInfo.iconColor);
            clonedSvg.replaceWith(replacementSvg);

            if (iconWrapper && iconWrapper !== link && iconWrapper !== firstChildDiv) {
                for (const sibling of Array.from(iconWrapper.children)) {
                    if (sibling !== replacementSvg) {
                        sibling.remove();
                    }
                }
            }
        }

        // Update visible text label if the template link had one (wide sidebar / drawer).
        const textNodes = findLabelTextNodes(link);
        if (textNodes.length > 0) {
            textNodes[0].nodeValue = LABEL_TEXT;
            for (let i = 1; i < textNodes.length; i++) {
                textNodes[i].nodeValue = "";
            }
            if (visualInfo.templateTextIsBold) {
                let el = textNodes[0].parentElement;
                while (el && el !== link) {
                    el.style.fontWeight = "400";
                    el = el.parentElement;
                }
            }
        }

        attachNavigationHandlers(link);
        return clonedRoot;
    }

    function syncContainer(container, kind) {
        const template = pickTemplateLink(container);
        if (!template) return;

        const directChild = findDirectChildContaining(container, template);
        let cloneRoot = template;
        let insertParent = template.parentElement || container;
        if (
            directChild &&
            directChild !== template &&
            directChild.querySelectorAll('a, [role="button"]').length === 1
        ) {
            cloneRoot = directChild;
            insertParent = container;
        }

        let anchor = null;
        if (kind === "sidebar") {
            const moreMenu = container.querySelector('[data-testid="AppTabBar_More_Menu"]');
            if (moreMenu) {
                anchor = findDirectChildContaining(insertParent, moreMenu);
            }
        } else if (kind === "drawer") {
            const settingsLink = container.querySelector('a[href="/settings"], a[href="/settings/account"]');
            if (settingsLink) {
                anchor = findDirectChildContaining(insertParent, settingsLink);
            }
        }

        const templatePill = template.querySelector(":scope > div");
        const templateSvg = template.querySelector("svg");
        const templateTextNodes = findLabelTextNodes(template);
        const templateTextParent = templateTextNodes.length > 0 ? templateTextNodes[0].parentElement : null;
        const iconColor =
            extractComputedColor(templateSvg) ||
            extractComputedColor(templateTextParent) ||
            extractComputedColor(template);
        const hoverBg = colorToHoverBg(iconColor);

        let templateTextIsBold = false;
        if (templateTextParent) {
            try {
                const fw = parseInt(getComputedStyle(templateTextParent).fontWeight, 10);
                templateTextIsBold = !Number.isNaN(fw) && fw >= 600;
            } catch (e) {}
        }

        const signature = [
            kind,
            template.className || "",
            templatePill ? templatePill.className || "" : "",
            templateTextParent ? "1" : "0",
            templateTextParent ? templateTextParent.className || "" : "",
            templateSvg ? templateSvg.getAttribute("class") || "" : "",
            iconColor,
            templateTextIsBold ? "b" : "n",
        ].join("|");

        const existingNodes = Array.from(
            insertParent.querySelectorAll(`:scope > [${WRAPPER_ATTR}="true"], :scope > a[${BUTTON_ATTR}="true"]`)
        );
        const existing = existingNodes[0] || null;
        for (let i = 1; i < existingNodes.length; i++) {
            existingNodes[i].remove();
        }

        const inExpectedPosition = existing
            ? anchor
                ? existing.nextElementSibling === anchor
                : existing === insertParent.lastElementChild
            : false;

        if (existing && existing.dataset.otdSignature === signature && inExpectedPosition) {
            return;
        }

        ensureStyles();
        const built = buildButtonFromTemplate(template, cloneRoot, kind, signature, {
            templateSvg,
            iconColor,
            hoverBg,
            templateTextIsBold,
        });
        if (!built) return;

        if (existing) {
            if (inExpectedPosition) {
                existing.replaceWith(built);
                return;
            }
            existing.remove();
        }

        insertParent.insertBefore(built, anchor);
    }

    function findTargets() {
        const targets = [];

        const bannerNav = document.querySelector('header[role="banner"] nav[role="navigation"]');
        if (bannerNav && isElementVisible(bannerNav)) {
            targets.push({ container: bannerNav, kind: "sidebar" });
        } else {
            const fallbackNav =
                document.querySelector('[data-testid="BottomBar"] nav[role="navigation"]') ||
                document.querySelector('nav[aria-label="Primary"]');
            if (fallbackNav && isElementVisible(fallbackNav)) {
                targets.push({ container: fallbackNav, kind: "sidebar" });
            }
        }

        const drawer = document.querySelector('[data-testid="Drawer"]');
        if (drawer && isElementVisible(drawer)) {
            const drawerLink =
                drawer.querySelector('a[href="/i/bookmarks"]') ||
                drawer.querySelector('a[href="/settings"]') ||
                drawer.querySelector('a[role="link"] svg')?.closest("a");
            if (drawerLink && drawerLink.parentElement) {
                const drawerContainer =
                    drawerLink.closest('nav[role="navigation"]') || drawerLink.parentElement;
                if (!targets.some(t => t.container === drawerContainer)) {
                    targets.push({ container: drawerContainer, kind: "drawer" });
                }
            }
        }

        return targets;
    }

    function removeAllButtons() {
        document.querySelectorAll(`[${WRAPPER_ATTR}="true"], a[${BUTTON_ATTR}="true"]`).forEach(el => el.remove());
    }

    function syncAll() {
        if (isTweetDeckPage()) {
            removeAllButtons();
            return;
        }
        const targets = findTargets();
        for (const target of targets) {
            syncContainer(target.container, target.kind);
        }
    }

    let syncScheduled = false;
    function scheduleSync() {
        if (syncScheduled) return;
        syncScheduled = true;
        requestAnimationFrame(() => {
            syncScheduled = false;
            syncAll();
        });
    }

    function isOwnNode(node) {
        if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
        return (
            node.id === STYLE_ID ||
            node.hasAttribute(BUTTON_ATTR) ||
            node.hasAttribute(WRAPPER_ATTR)
        );
    }

    function start() {
        syncAll();

        const observer = new MutationObserver(mutations => {
            for (const m of mutations) {
                if (m.type !== "childList") continue;
                let hasForeignChange = false;
                for (const n of m.addedNodes) {
                    if (!isOwnNode(n)) {
                        hasForeignChange = true;
                        break;
                    }
                }
                if (!hasForeignChange) {
                    for (const n of m.removedNodes) {
                        if (!isOwnNode(n)) {
                            hasForeignChange = true;
                            break;
                        }
                    }
                }
                if (hasForeignChange) {
                    scheduleSync();
                    return;
                }
            }
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
        });

        const themeObserver = new MutationObserver(() => {
            scheduleSync();
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["style", "class"],
        });
        if (document.body) {
            themeObserver.observe(document.body, {
                attributes: true,
                attributeFilter: ["style", "class"],
            });
        }

        window.addEventListener("resize", scheduleSync, { passive: true });
        window.addEventListener("popstate", scheduleSync);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
        start();
    }
})();
