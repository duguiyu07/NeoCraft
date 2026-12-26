# NeoCraft changelog

Each release lists user-facing changes, fixes, and related internal work, newest first.

## 0.5.2

- Neo displays the full conversation as a scrollable list of bubbles on desktop and mobile. The Polaroid recommendations appear only in empty new chats and fade as soon as the first message is sent.
- Reopening Neo continues the most recent conversation through exactly five minutes after the last message. After that, it opens a blank chat. An open chat stays in place until you choose another conversation or start a new one.
- Travel mode works in the current chat. Turn it on yourself or accept Neo’s suggestion to look up flights, trains, hotels, or weather. Individual lookups and preference questions do not create briefs.
- Generated briefs are saved automatically for members in My Neo. Successful edits update the original. Cancelling, failing, or deleting the conversation leaves the saved brief intact. Guests keep results only in the current page.
- Flyway V26 marks existing travel drafts and completed itineraries with saved content. The shared brief store supports other content types and preserves existing IDs and map links.

## 0.5.1

- Guests can try Neo, trip planning, and Baiyi Town without saving activity. Reloading clears guest progress. Sign in to keep records or interact with other members.
- The home page footer is the only privacy policy entry point. Registration, sign-in, and the first message to Neo no longer require an agreement prompt.
- New image uploads become WebP. Large images shrink proportionally. GIF, APNG, and animated WebP uploads retain motion, including profile pictures.
- Desktop users can drag the wider Neo sidebar, resize it with the keyboard, or double-click the divider to reset it. Neutral surfaces and sans-serif type keep green accents visible.
- Post cards now use tighter spacing, borderless 3 px corners, and author avatars in a responsive masonry layout.
- Opening a post starts the detail request immediately and previews the card. Discover stays mounted behind the reader, preserving the search, feed, and scroll position on return.
- The Neo refactor separates transcript rendering and history, Java routing and usage accounting, and Python model calls, reply parsing, and offline simulation.

## 0.5.0

- Guests gained access to public posts, the globe, search, community works, and Neo chat with public references and travel planning. Member history and guest activity stay separate.
- Added a configurable guest allowance of 20,000 tokens per day by default, resetting at midnight in Beijing. Administrators can disable guest model calls independently.
- Added the installable NewCraft web app with the Neo icon. It requires a network connection.
- Separated the [official test dataset](test/content-data/) from production startup. An empty database initializes regional metadata. The optional [test overlay](infra/compose.test.yml) imports 118 public articles and 176 media files.
- Added cultural profiles, permissions, and collaboration storage in migrations V19–V24, followed by the guest quota setting in V25.
