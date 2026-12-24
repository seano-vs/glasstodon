# glasstodon

A Mastodon home timeline for [Even Realities G2](https://www.evenrealities.com/) glasses, built on
[Even Hub](https://hub.evenrealities.com/docs). It needs Even App 2.2.10 or later.

| On the glasses or ring | Result |
|---|---|
| Swipe down | Next post; loads older posts at the end |
| Swipe up | Previous post; refreshes from the first post |
| Press | Shows a post behind a content warning, otherwise skips to the next post |
| Tap, then long press | Menu: Favourite on/off, Boost on/off, Refresh |
| Double press | Exit |

Sign in once on the phone page. The token is stored by the Even app on your phone. It can read
posts, favourite and post or boost (Mastodon has no narrower permission for boosting).

## Develop

```sh
npm install
npm test
npm run dev        # then, in another terminal:
npm run simulate   # or `npx evenhub qr --url http://<your LAN IP>:5173` for real glasses
```

`npm run pack` builds `glasstodon.ehpk` to upload to Even Hub.

## Use another server

The Even app blocks every origin not listed in `app.json`, so the server is fixed when the app is
built. Change `https://masto.nyc` under `permissions` and repack.
