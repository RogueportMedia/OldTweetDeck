# OldTweetDeck for Xitter

Returns old TweetDeck for [Sackett Alumni Xitter](https://xitter.sackettalum.net) and [xitter.space](https://xitter.space), powered by its `/api/v1` API.

Requires these commits from our tree to run:
- [32f2b9f4e92e5821d099772253083efc3fda0188](https://github.com/RogueportMedia/xitter/commit/32f2b9f4e92e5821d099772253083efc3fda0188)
- [e68fe50e3848101a3190be057fffa5649a9ad3b2](https://github.com/RogueportMedia/xitter/commit/e68fe50e3848101a3190be057fffa5649a9ad3b2)
- [b44383fd137cd20ee1128080c2a24d9202811a88](https://github.com/RogueportMedia/xitter/commit/b44383fd137cd20ee1128080c2a24d9202811a88)

## Installation

### Chromium (Chrome, Edge, Opera, Brave, etc.)

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select this repository folder
4. Sign in at `https://xitter.sackettalum.net` or `https://xitter.space`, then open `/i/tweetdeck` on that instance

### Firefox

1. Package or load the extension (e.g., via `npm run build` to generate `build/OldTweetDeckFirefox.zip`)
2. Open `about:debugging#/runtime/this-firefox` (or `about:addons` on Nightly / Developer Edition)
3. Load the extension and visit `https://xitter.sackettalum.net/i/tweetdeck` or `https://xitter.space/i/tweetdeck`

## Connecting to the Xitter API (OAuth 2 with PKCE)

OldTweetDeck authenticates against each instance's `/api/v1` API using OAuth 2 with PKCE (S256):

- `https://xitter.sackettalum.net/i/tweetdeck` — Client ID `2126429378685435904`
- `https://xitter.space/i/tweetdeck` — Client ID `2126438964024836096`

- On first visit to `/i/tweetdeck`, click **Sign in with Xitter** to authorize the `write` scope via `/oauth/authorize` and `/oauth/token`.
- Access tokens are stored per instance and expire after 30 days; OldTweetDeck will prompt you to reauthorize when needed.
- To reauthorize or sign out later, double-click the **Accounts** icon in the TweetDeck sidebar (or call `openXitterAuthModal()` in the console).

## Supported Xitter API Features

- Account verification & profile editing (`GET /me`, `PATCH /me`)
- Home timeline (`GET /timeline`)
- User profiles & user timelines (`GET /users/{screen_name}`, `GET /users/{screen_name}/posts`)
- Followers & following (`GET /users/{screen_name}/followers`, `/following`)
- Follow & unfollow (`POST`/`DELETE /users/{screen_name}/follow`)
- Post detail, replies/conversations, likes list, and quote-post hydration (`GET /posts/{id}`, `/replies`, `/likes`)
- Posting, replying, quoting, and deleting (`POST /posts`, `DELETE /posts/{id}`)
- Liking, reposting, and bookmarking (`POST`/`DELETE /posts/{id}/like|repost|bookmark`)
- Notifications & mentions columns, unread counts, and mark-all-read (`GET /notifications`, `GET /notifications/unread`, `POST /notifications/read`)
- Post search, user search, and typeahead (`GET /search/posts`, `GET /search/users`)
- Simple and chunked media uploads (`POST /media`, `POST /media/uploads`, `POST /media/{id}/segments/{n}`, `POST /media/{id}/finalize`, `GET /media/{id}`)

Original README is preserved below.
---

# OldTweetDeck

Returns old TweetDeck!  

> [!NOTE]
> Since Twitter made likes private, the Likes tab aren't loading anymore.  
> This can not be fixed since the API to retrieve the likes is gone. Same thing with Activity column.

> If you're interested in getting 2015-2018 Twitter back, you can also check out [OldTwitter](https://github.com/dimdenGD/OldTwitter) extension.

![Screenshot](https://lune.dimden.dev/9713d947d56.png)

### Other languages

[한국어 README](docs/README_KO.md)  
[日本語 README](docs/README_JA.md)

## Installation

Note: Do not delete the extension files (unzipped archive for Chromium, zip file for Firefox) after installation.

### Chromium (Chrome, Edge, Opera, Brave, Etc.)

1. Go to [Release page](https://github.com/dimdenGD/OldTweetDeck/releases) and download `OldTweetDeckChrome.zip`
2. Unzip the archive
3. Go to extentions page (`chrome://extensions`)
4. Enable developer mode (there should be switch somewhere on that page)
5. Press "Load unpacked" button
6. Select folder with unzipped archive
7. Go to https://x.com/i/tweetdeck and enjoy old TweetDeck

### Firefox

#### Nightly / Developer Edition

1. Go to [Release page](https://github.com/dimdenGD/OldTweetDeck/releases) and download `OldTweetDeckFirefox.zip`
2. Go to Firefox Configuration Editor (`about:config`)
3. Change the preference `xpinstall.signatures.required` to false
4. Go to addons page(`about:addons`)
5. Press "Install Add-on From File..." button
6. Select zip file you downloaded
7. Go to https://x.com/i/tweetdeck and enjoy old TweetDeck

#### Stable

**It's not recommended to use this extension on Stable version.**

1. Go to `about:debugging#/runtime/this-firefox`
2. Press "Load Temporary Add-on" and select zip file you downloaded
3. **Installing this way on Firefox will remove it after closing browser.**

### Safari

NOT SUPPORTED

## Updating

If TweetDeck's files were updated, you should receive updated files automatically without having to reinstall after refreshing tab (unless you set `localStorage.OTDalwaysUseLocalFiles = '1'`).  
If extension files were updated, you have to reinstall extension to get new update.

## Better TweetDeck

I've made a fork of BetterTD that works with this extension, you can find it [here](https://github.com/dimdenGD/BetterTweetDeck/releases).  
Install it the same way as this extension.

## FAQ

#### Extension stopped working.

Before opening an issue, try to reinstall extension.

#### There is a warning: Manifest version 2 is deprecated, and support will be removed in 2023.

Update to latest OldTweetDeck version.

#### 'Link another account you own' doesn't work.

See https://github.com/dimdenGD/OldTweetDeck/issues/259#issuecomment-2281786253 for a workaround.

#### Some column isn't loading for me.

You're getting rate limited. They'll comeback after some time.

#### Likes tab aren't loading for me.

This can not be fixed. Since Twitter made likes private, the API to retrieve likes is gone