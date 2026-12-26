# NeoCraft changelog

Each release lists user-facing changes, fixes, and related internal work, newest first.

## [0.5.1](docs/v0.5.1.md)

- Guests can try Neo, trip planning, and Baiyi Town without saving activity. Reloading clears guest progress. Sign in to keep records or interact with other members.
- The home page footer is the only privacy policy entry point. Registration, sign-in, and the first message to Neo no longer require an agreement prompt.
- New image uploads become WebP. Large images shrink proportionally. GIF, APNG, and animated WebP uploads retain motion, including profile pictures.
- Desktop users can drag the wider Neo sidebar, resize it with the keyboard, or double-click the divider to reset it. Neutral surfaces and sans-serif type keep green accents visible.
- Post cards now use tighter spacing, borderless 3 px corners, and author avatars in a responsive masonry layout.
- Opening a post starts the detail request immediately and previews the card. Discover stays mounted behind the reader, preserving the search, feed, and scroll position on return.
- The Neo refactor separates transcript rendering and history, Java routing and usage accounting, and Python model calls, reply parsing, and offline simulation.
