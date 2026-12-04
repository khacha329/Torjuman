# Building the tester baseline

For the owner. The tester baseline is a clean install that the owner sends to
each tester with the whole-tablet transfer. It replaces the parked starter
pack (DECISIONS, "Tester bundle: the starter pack parked"), and the tester
guide, `docs/TESTER_GUIDE.md`, is written around it.

## Before you start

- **Use the version the testers will install.** The transfer refuses a
  database of a different schema version, so build the baseline on the live
  app after the release is deployed. Build it again after any release that
  changes `DB_VERSION`.
- **Use a new Chrome profile** (Chrome → profile icon → Add) on the PC
  (Chrome on Android has no profiles), and open the live app there:
  **https://khacha329.github.io/Torjuman/**.
  It must have an IndexedDB of its own, holding nothing of yours.

## Fill it

1. **First screen.** Tap **Skip for now**. Enter no key of yours.
2. **Tester books.** The catalog opens by itself next, with the recommended
   books already ticked. Untick the three that are not tester books:
   al-Arbaʿūn with Ibn Rajab's additions (147927), Usd al-Ghāba (1110) and
   Taqrīb at-Tahdhīb (8609). Then, under **Tester books**, tap **Select the
   tester books**: the button at the bottom must read **Import 7 selected**
   (239, 11257, 11252, 12836, 9260, 21812 and al-Miṣbāḥ, 12145). Tap it,
   wait until every book is complete, then tap **Go to the library** to
   leave the catalog; Settings is reachable from there.
3. **Resources.** Add only what the repository's record lets you give away
   (plan, Design 2.6; `docs/RESOURCES.md`):

   | Resource | In the baseline? |
   | --- | --- |
   | `matching-ayah` | Not needed: every install seeds it on its first online start |
   | at-Tafsīr al-Muyassar, QUL topics, any other QUL tafsīr | **No**, until you have read each one's QUL page and confirmed its terms (Q9) |
   | Mawdūdī's sūrah introductions (`surah-info-en`) | **Never**: in copyright |
   | sunnah.com's dump (the six books, Riyāḍ, the Forty) | **No**, until sunnah.com answers (Q8) |
   | hadith-json files (scraped from sunnah.com) | **No**: personal use only |

   **What that costs.** With no ḥadīth collection, a tester sees no ḥadīth
   marked mid-text. Numbered ḥadīth in the Forty's sharḥ and in 9260 are
   still marked, and verses are marked everywhere. The tester guide tells
   testers that you will say which case they are in, so tell them.
4. **Glossary.** Add the terms in **Settings → Translation → Glossary**.
5. **Gemini.** Nothing to create: the profile every install starts with runs
   on Gemini. Check that **Settings → Translation → Translation** shows
   **Gemini** chosen.

## Keep out

- **No cards, marks or quick translations.** Don't translate anything or mark
  anything in this profile. Opening a book to check it is fine.
- **No personal key.** Under **Settings → Translation → API keys**, either
  leave every field empty or enter only a key made for testers.
  **Include my API keys** puts whatever is there into the transfer as plain
  text, and the tester's tablet keeps it.

## Send it, once per tester

1. Go to **Settings → Data → Move to another tablet**. **Include my API keys
   is ticked by default: untick it** unless you entered a tester key. Ticked,
   the tester's confirm screen says **Your API keys** even when there is none,
   and the guide sends them past making their own. Then tap **Create the
   transfer file**.
2. Tap **Send through the proxy**. A code of four groups of four appears.
3. Send that code to one tester privately. **One code serves one tester.** It
   is deleted from the proxy once that tablet has restored, and after an hour
   in any case. For the next tester, tap **Send through the proxy** again for
   a new code.
4. Tell the tester whether the setup includes a key (the guide's step 3
   depends on what you say, not on the confirm screen) and whether it
   includes ḥadīth collections.

## Check it once yourself

Before the first tester, receive one code in a second new Chrome profile, as
the guide says. The confirm screen lists the books, the glossary, and **No API
keys** (with the box unticked). After the restore:

- the Library holds the six reading books, and al-Miṣbāḥ is under
  **Settings → Library → Reference works**;
- Settings holds the glossary and the profile;
- there are no cards, and no key unless you meant one;
- a verse is tappable in every book but al-Miṣbāḥ.
