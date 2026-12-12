# Wox Chrome extension

Search open tabs in [Wox](https://github.com/Wox-launcher/Wox) and switch to them with Enter.

1. Install the [official extension](https://chromewebstore.google.com/detail/wox/bjbkdpjdnagiongdfemjhepkkglnailh) and a desktop Wox release with native browser integration.
2. In Wox’s Browser plugin settings, enable **Connect browser extensions**.
3. Type `browser` followed by a tab title or URL in Wox.

The background extension connects through Native Messaging and automatically retries when Wox starts later or restarts. Open the popup to check its status or retry immediately.

## Local build

With Node.js 22.15 or later, run `npm ci`, `npm test`, and `npm run build`. In `chrome://extensions`, enable Developer mode and load the `dist` directory as an unpacked extension.
