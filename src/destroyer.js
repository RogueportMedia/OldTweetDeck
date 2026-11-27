// Step 1: prevent Xitter's pinned web client from thinking it still needs to boot
window.__SCRIPTS_LOADED__ = Object.freeze({
    main: true,
    vendor: true,
    runtime: false
});

// Step 2: continuously prevent Xitter's webpack runtime from taking over /i/tweetdeck
let _destroyerInt = setInterval(() => {
    delete window.webpackChunk_twitter_responsive_web;
    window.__SCRIPTS_LOADED__ = Object.freeze({
        main: true,
        vendor: true,
        runtime: false
    });
    const failureEl = document.getElementById("ScriptLoadFailure");
    if (failureEl) {
        failureEl.remove();
    }
});

// Step 3: prevent vendor/main chunks from pushing into webpackChunk
let _originalPush = Array.prototype.push;
Array.prototype.push = function() {
    try {
        if (arguments[0]?.[0]?.[0] === "vendor" || arguments[0]?.[0]?.[0] === "main") {
            throw "OldTweetDeck blocked Xitter web client chunk";
        }
    } catch (e) {
        Array.prototype.push = _originalPush;
    } finally {
        return _originalPush.apply(this, arguments);
    }
};

// Step 4: prevent failedScript redirect check
let _originalTest = RegExp.prototype.test;
RegExp.prototype.test = function() {
    try {
        if (this.toString() === "/[?&]failedScript=/") {
            RegExp.prototype.test = _originalTest;
            throw "blocked failedScript check";
        }
    } catch (e) {
        RegExp.prototype.test = _originalTest;
    } finally {
        return _originalTest.apply(this, arguments);
    }
};

// Step 5: self destruct hooks once TweetDeck has taken over
setTimeout(() => {
    clearInterval(_destroyerInt);
    Array.prototype.push = _originalPush;
    RegExp.prototype.test = _originalTest;
}, 5000);
