# Testing Ḥāshiya

Ḥāshiya is a personal study app for reading classical Arabic books. You can tap
the Qurʾān verses and ḥadīth in a book, and an AI model translates any passage
you select. It is one person's tool in testing, so some things will break: that
is what you are here to find. Thank you.

You need an Android tablet (a phone works too) and Chrome. There is no
account: your books, translations and key are kept on your device. What goes
out is what a lookup needs: a passage you translate goes to the translation
service under your key, a phrase you look up in **Sources** to turath.io and
Shamela, a ḥadīth you open to dorar.net for its grading, and a verse you tap
to quran.com for its English (the verse's number, not your text).

## 1. Install it

1. In **Chrome**, open **https://khacha329.github.io/Torjuman/**.
2. Open Chrome's menu (⋮) and tap **Install app**. On some phones it is
   **Add to Home screen**.
3. From now on, open Ḥāshiya from its icon, not from a Chrome tab.

DuckDuckGo can open the app too, but install it from Chrome. DuckDuckGo
cannot save larger files to Downloads, which matters later only if you are
asked to send a file.

## 2. Receive the setup

The owner sends you a **code** privately: four groups of four letters and
numbers. It brings the books, glossary and translation settings in one step.

1. On the app's first screen, scroll to the bottom and tap **Moving from
   another tablet? Bring everything across instead**.
2. Under **Sent through the proxy? Enter the code**, type the code and tap
   **Fetch it**.
3. The app lists what the setup holds (the books, the glossary, and
   **Your API keys** or **No API keys**) and says it will replace everything
   on this tablet. Tap **Replace this tablet**. A fresh install has nothing on
   it to lose.
4. Keep the app open until it finishes. It restarts on its own, with the books
   in the Library.

A code is meant for **one** tablet, and lasts only **an hour** after it was
sent. If the app says *No transfer with that code*, check the code, or ask for
a new one.

## 3. Your Gemini key, if the setup had none

Translation uses Google's Gemini, and needs a key. The owner tells you whether
the setup includes one. If it does not, or if translating says there is no
key, make your own:

1. Open **https://aistudio.google.com/apikey** and sign in with a Google
   account. It is free and asks for no payment details. Read Google's terms
   for the free tier there; this guide does not repeat them.
2. Create a key and copy it.
3. In the app, open **Settings → Translation → API keys**, paste it into the
   **Gemini** field, and tap **Save**. (The **Get a key →** link beside that
   field opens the same Google page.)

The key is stored on your tablet only. **Never send it to anyone, the owner
included.** No report ever needs it.

## 4. What to try

Use the tablet in both orientations, landscape and portrait.

- **Reading.** Open a book from the Library. Scroll, jump with the contents
  and the search, and leave and come back to see that the app remembers where
  you were.
- **Verses.** Tap a marked Qurʾān verse. A sheet opens with the verse and its
  English.
- **Ḥadīth.** Tap a numbered ḥadīth in **Sharḥ al-Arbaʿīn an-Nawawiyya**
  (شرح الأربعين النووية) or **Sharḥ Riyāḍ aṣ-Ṣāliḥīn** (شرح رياض الصالحين).
  Ḥadīth quoted inside the commentary's own text are marked too, but only
  if your setup came with ḥadīth collections; the owner will tell you
  whether it did.
- **Translating a paragraph in Reading mode.** In the reader's top bar,
  switch from **Study** to **Reading**, then tap a paragraph: its translation
  opens under it. Switch back to **Study** to select text.
- **Translating a selection.** In **Study**, select a passage. A column of
  icon buttons appears at the left edge of the screen; the first, highlighted
  one is **Translate**. Tap it, and a card with the translation appears. Press
  and hold any icon to see its name.
- **Sources.** Select a word or phrase and tap **Sources** in the same column
  (*what the books say about this phrase*).
- **The dictionary.** Double-tap a word in any book: its entry in
  **al-Miṣbāḥ al-Munīr** opens. The dictionary is not in the Library; it is
  listed under **Settings → Library → Reference works**.

## 5. How to report

Send each problem to the owner privately, with:

1. What you did, what you expected, and what happened instead.
2. The app version (**Settings → About**) and the browser: Chrome or
   DuckDuckGo.
3. A screenshot.

**For a problem selecting text**, the app can record what it saw:

1. Open **Settings → About** and turn on **Experimental features**.
2. Do the selection again until the problem shows.
3. In **Settings → About → Selection log**, tap **Copy selection report** and
   paste it into your message.

The report holds no key, but it does hold a few words of the book, so send it
privately and never post it publicly.
