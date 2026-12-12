# Store words, ads, videos and posts: the age rating rules (SPEC-148 parts F and G)

Written 12 Dec 2026 from SPEC-148 (Nicola's answers of 11 Dec 2026). Nothing here is built: these are the rules for
every later store text, ad, video, post or email about the game. There are no paid ads now.

The game's ratings belong to the **Google Play app** (IARC certificate 07cd46c2-3d03-8afa-8250-3fd78c285eb6, Live Rating
Notice of 11 Dec 2026). The one place they are typed is the owner admin card "Age ratings" (Website, store and emails).
Sources: IARC Advertising and Marketing Guidelines
(https://web.iarcservices.com/Content/Guidelines/IARC_Advertising_and_Marketing_Guidelines.pdf), the IARC Live Rating
Notice terms (docs/licences/IARC-rating-icons-terms.txt), ESRB's app ad guidelines, Google Play's metadata policy.

## Who we speak to (part F)
- Store text and ads say "kids, teens and their families", with no age numbers, and speak to grown-ups.
- Never aim an ad, post or email at children, or at people younger than the rating where the ad runs. At least 65% of
  the expected audience must be at or above the rating age. Email only to grown-ups who signed up.
- Paid ads must suit a general audience. Ads must match the game and its rating, and never make fun of or boast about
  the rating (no "Rated 6+!").

## Showing the rating in an ad (part F)
- Every ad shows the rating of the region it runs in: the official icon if it is readable; on small ads (phone in-app
  ads, banners under 175,000 pixels) as text, for example "ESRB: E10+" or "PEGI 7".
- A video shows one board only, never several boards in one video:
  - a slate before the video, with the icon at least half the video's height, for at least 2 seconds; or
  - the icon in the lower left or right corner, at least 15% of the video's height, from the first frame, for at least
    2 seconds (videos up to 15 seconds) or 4 seconds (longer videos).
- The Google Play listing video and screenshots carry no rating icon: Google Play shows each country its own rating.
- The icons are the official files only (www/ratings/, docs/ASSETS.md), unchanged: never redrawn, recoloured, made
  transparent or angled; never larger than the Play badge; never on anything physical; never on the Apple app page or
  in the App Store (Apple uses its own rating, EPIC-16); never as decoration.

## When a rating changes (part G)
1. The same day a new Live Rating Notice arrives, the owner updates the "Age ratings" card (rating, descriptors, the
   rated date) and saves: the website, the parents page, the help answer and the game's grown-up line follow.
2. A new rating needs its official icon file: until it is added (a new hand-off with the file and its SHA-256), the
   website shows that rating as words only.
3. Any paid ad or posted video that shows the old rating is changed or taken down.
4. The weekly check compares the card with Play Console (App content, Content ratings) and fills "Checked against Play
   Console on".
