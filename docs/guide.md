# MD++

MD++ is a Markdown editor with a live preview. It has two apps built from the same page:

- **Windows (desktop):** tabs, split editor and preview, formulas, highlighted code, export to PDF, Word and HTML, printing, reading aloud, and summaries written by ChatGPT, Claude or your own vLLM server.
- **Android:** the same editor and preview for phones and tablets. It opens files from phone storage, Google Drive and any other storage app, and reads aloud. Export and printing aren't in this first version.

Contents:

1. [Desktop: run and build](#1-desktop-run-and-build)
2. [Using MD++](#2-using-md)
3. [Read aloud](#3-read-aloud)
4. [Summaries](#4-summaries)
5. [Android: set up, build and install](#5-android-set-up-build-and-install)
6. [Read aloud on Android](#6-read-aloud-on-android)
7. [iOS](#7-ios)
8. [Project layout](#8-project-layout)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. Desktop: run and build

### What you need

- Windows 10 or 11, 64-bit.
- [Node.js](https://nodejs.org/) 22 or newer (24.3.0 was used here).

Install the packages once, in the project folder:

```powershell
cd md-plus-plus
npm install
```

### Run from the source

```powershell
npm start                     # an empty document
npm start -- notes.md         # with one or more files open
```

Only one MD++ window runs at a time. A file opened while it's running opens as a new tab in that window.

### Build the Windows app

```powershell
npm run dist
```

It takes a minute or two. The first build also downloads Anthropic's `ant` for the Claude sign-in (see [The Claude sign-in](#the-claude-sign-in)), so it needs the internet. The results are in `dist\`:

| File | What it is |
|---|---|
| `MD++ Setup 1.6.0.exe` | The installer. It installs for the current Windows user only, so no admin rights are needed. You can pick the folder, and whether MD++ opens `.md` and `.markdown` files (see below). It adds Start menu and desktop shortcuts. |
| `MD++ 1.6.0 portable.exe` | One file that runs without installing, for example from a USB stick. |
| `win-unpacked\MD++.exe` | The app unpacked, for a quick try. |

The builds aren't code-signed. The first time, Windows may say **"Windows protected your PC"**: click **More info**, then **Run anyway**.

To build a new version, raise `"version"` in `package.json` first. The file names follow it.

**ant in the build:** `scripts\fetch-ant.mjs` puts a pinned release of `ant` (now 2.16.0) in `vendor\ant`, after checking its SHA-256, and the build copies it to `resources\ant` in the app. To move to a newer one, put its version and the SHA-256 of its `ant_<version>_windows_amd64.zip` from `https://github.com/anthropics/anthropic-cli/releases` at the top of that script. `npm run ant` fetches it without building, for trying the sign-in with `npm start`.

### Opening `.md` files with MD++

After the folder, the installer shows a **File types** page with one checkbox: **Open .md and .markdown files with MD++**.

- **Ticked** (the default): double-clicking a Markdown file opens it in MD++. If another app was picked for these files before, MD++ takes over, and on uninstall the earlier app's registration comes back.
- **Unticked:** the app that opens these files now stays. MD++ is still listed under **Open with**.
- **Other Markdown apps installed:** Windows doesn't let an installer choose the default app on its own. When Windows would still ask which app to use, the installer offers to open **Settings > Apps > Default apps** at MD++, where it's one click.
- **The next install** starts with the last choice. Updates keep it.
- **Silent installs:** add `--open-markdown=0` (or `=1`) to override the saved choice, for example `"MD++ Setup 1.6.0.exe" /S --open-markdown=0`.

The page is defined in `build\installer.nsh`, which electron-builder picks up by itself.

### The icon

The icon is drawn by `scripts/icon/draw.html`. After changing that file, rebuild the icons with:

```powershell
npm run icon        # writes build\icon.ico, build\icon.png and build\icon-sheet.png (a preview)
```

### Updates

MD++ asks GitHub at most once a day whether there is a newer release, and says so at the right of the status bar. **Get it** opens the download page; **Skip** hides that version for good. Nothing is downloaded or installed by itself, and the request says nothing about you or your documents. Install a new version over the old one: the settings stay.

**Help > Check for Updates…** asks right away, and **Help > Check Automatically** turns the daily check off. The choice is kept in `update.json` in the settings folder. The code is `src\update.js`, tested by `npm test`.

### Where the settings are kept

- **Folder:** `%APPDATA%\MD++`. It holds the layout, the reading speed, `read-aloud.json`, `summary.json` (Summary Settings), `summaries.json` (each document's last summary and instructions), `chatgpt-account.json` (the ChatGPT sign-in for summaries), and `session.json` (the files open last time, and Recently Closed).
- **Keys:** Read aloud and summary keys, and the ChatGPT sign-in, are encrypted for the current Windows user. If you copy the settings to another user or PC, enter the keys and sign in there again.
- **Older settings:** on its first start, MD++ copies the settings of the earlier "Markdown" app from `%APPDATA%\Markdown`, keys included. That old folder isn't changed.

---

## 2. Using MD++

### Files and tabs

- Open files with the toolbar, **File > Open…**, by dragging them onto the window, or with **Open with > MD++** in Explorer.
- Each file opens in its own tab. A dot on a tab means it has unsaved changes.
- **Next start:** MD++ opens the files that were open when you closed it, in the same order, with the same tab in front. A file opened from Explorer opens after them. A file that can't be opened again (moved, deleted, or on a drive that isn't there yet) is skipped: the status bar says so, and the file waits in Recently Closed.
- **File > Recently Closed** lists the last 10 files whose tabs you closed, the last one first. Choose one to open it again. **Reopen Closed Tab** (Ctrl+Shift+T) opens the last one. A file that can't be opened any more drops off the list. **Clear List** empties it.
- When the tabs don't all fit, arrows appear at both ends of the tab strip. Each click shows the next tab that way; an arrow is dimmed when there are no more tabs on its side. The mouse wheel over the tabs scrolls them too.
- **Right-click a tab** for **Close**, **Close Others**, **Close Tabs to the Left**, **Close Tabs to the Right**, **Close All Saved** (the tabs without unsaved changes) and **Close All**. An item that wouldn't close anything is greyed out. If the tab in front closes, the tab you right-clicked comes to the front (if it stays open). MD++ asks once about all the unsaved tabs among those closing, and **Cancel** closes none of them.
- **Unsaved changes are never closed away without asking:** closing a tab (×, middle click, Ctrl+W, the tab's menu), closing all tabs, closing the window and quitting all ask **Save**, **Don't Save** or **Cancel**. So does Windows shutting down or signing out: Windows then offers to shut down anyway.
- **Files changed by another program:** MD++ checks the open files every second. When one has changed, it asks whether to reload it. It asks when you're back in the MD++ window, never on top of another program.
  - No unsaved changes in that tab: **Reload** is the default.
  - Unsaved changes: **Keep My Changes** is the default. Choosing **Reload** anyway shows **Undo** in the status bar for a few seconds, to bring your changes back.
  - Keeping your version marks the tab unsaved. Saving it then replaces the file on disk.
  - Your own saves, and a file only touched without changing its text, don't ask anything.
- **Files deleted or moved by another program:** the tab is marked unsaved, and the status bar says the file is no longer on disk. Save it to write it back, or close it (MD++ asks first).
- The status bar shows where the file is, its length and its line endings (LF or CRLF). MD++ keeps each file's line endings as they were.

### Layout

- **Editor**, **Split** and **Preview** are at the top right (Ctrl+1, Ctrl+2, Ctrl+3).
- In Split, drag the bar between the panes to resize them. Double-click the bar to make them equal again.
- In Split, scrolling either pane scrolls the other to the same place.
- Double-click a word in the preview to put the cursor there in the editor. From Preview only, this switches to Split first (to Editor in a window too narrow for both).
- **Right-click menu** (also the Menu key or Shift+F10):
  - In the preview: **Edit Here** puts the editor's cursor on the Markdown of the place you clicked. From Preview only, it switches to Split first. Also **Read from Here**, **Copy**, **Select All** (the preview only), and on a link **Open Link** and **Copy Link Address**.
  - In the editor: **Undo**, **Redo**, **Cut**, **Copy**, **Paste**, **Select All** and **Read from Here** (from the cursor; a right-click moves the cursor where you click).
  - In both: **Summarize Selection** when text is selected, otherwise **Summarize Document** (desktop only; see [Summaries](#4-summaries)).
  - In the summary panel: **Read from Here**, **Read Selection Aloud**, **Copy** and **Select All**.
  - On a tab: closing it and others (see [Files and tabs](#files-and-tabs)).
  - On Android, long-press keeps the phone's own menu.
- **Zoom:** the magnifiers at the top right make the document bigger or smaller, in the editor and the preview, from 50% to 200%. The toolbar, tabs and status bar stay the same size. Click the percentage to go back to 100%. Ctrl+Plus, Ctrl+Minus, Ctrl+0 and Ctrl+wheel do the same. MD++ remembers the zoom.
- **Dark theme:** the moon button at the top right makes MD++ dark, the sun button light again. At first MD++ looks like Windows: light or dark as Windows is set. Going back to the look Windows has makes MD++ follow Windows again, also when Windows changes. **View › Theme** sets it outright: **Same as Windows**, **Light** or **Dark**. MD++ remembers the choice. The whole window changes, title bar and menus too. Printing and exports always come out light.
- In a narrow window the toolbar stays one row. The tabs get narrower first. Then the zoom and theme buttons are left out, and in a narrower window still Save As, Read Aloud Settings, Summarize, Close Tab and Close All Tabs. All of these are in the menu bar too.

### Find and replace

- **Ctrl+F** (or **Edit › Find…**) opens a bar at the top right of the document. Type what to look for: every match is marked, in the editor and in the preview, and the count says which one you're on ("3 of 12"). Text selected in the editor or the preview becomes the search.
- **Enter** or **F3** goes to the next match, **Shift+Enter** or **Shift+F3** to the previous one; at the end it starts again from the top. F3 also works with the bar closed, with the last search.
- **Aa** matches upper and lower case exactly, **ab** finds whole words only, and **`.*`** treats the search as a regular expression (JavaScript's, `^` and `$` at each line). MD++ remembers these three.
- **What it looks through:** in Editor and Split, the Markdown, from the cursor on. In Preview only, the text the preview shows, from the top of what's on screen: a word only in a link's address isn't found there.
- **Esc** closes the bar. The match you were on stays selected, so you can type over it or copy it.
- **Ctrl+R** (or **Edit › Replace…**, or the arrow at the bar's left) adds a **Replace** field. **Replace** (or Enter in that field) replaces the match you're on and goes to the next. **Replace All** (or Ctrl+Alt+Enter) replaces every match at once, and the bar says how many. Ctrl+Z undoes either in one step. Replacing changes the Markdown, so from Preview only MD++ switches to Split first.
- With a regular expression, the replacement can use `$1`, `$<name>` and `$&` for what the expression captured, and `\n` and `\t` for a new line and a tab.
- A regular expression that changes the document's very last line break (`\n$`, or `^` on the empty line after it) takes two Ctrl+Z to undo.

### What the preview shows

- **Markdown as GitHub writes it:** tables, task lists, strikethrough and links typed as plain addresses.
- **Code blocks** coloured by their language, as in ` ```python `.
- **Formulas** (KaTeX):
  - `$x^2$` for a formula inside a line;
  - `$$ … $$` or a ` ```math ` block for one on its own line;
  - `\$` for a plain dollar sign.
- **Images** with paths relative to the Markdown file (on the desktop).

### Export and print (desktop only)

**Export** (on the toolbar at the left, before the printer, or **File > Export**) makes a **PDF**, a **Word (.docx)** or an **HTML** file of the active tab. They all share one style: the PDF has the title and page numbers on each page, and the HTML file carries its images and formulas inside it. **Print** (Ctrl+P) prints the preview.

### Keyboard shortcuts

| Keys | Does |
|---|---|
| Ctrl+N / Ctrl+O | New / Open |
| Ctrl+S / Ctrl+Shift+S | Save / Save as |
| Ctrl+W / Ctrl+Shift+W | Close tab / Close all tabs |
| Ctrl+Shift+T | Reopen the last closed tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab (also Ctrl+PageDown / Ctrl+PageUp) |
| Ctrl+1 / Ctrl+2 / Ctrl+3 | Editor only / Split / Preview only |
| Ctrl+B / Ctrl+I / Ctrl+E / Ctrl+K | Bold / Italic / Inline code / Link |
| Ctrl+F / Ctrl+R | Find / Replace (see [Find and replace](#find-and-replace)) |
| F3 / Shift+F3 | Next / previous match (Enter / Shift+Enter in the Find field) |
| Esc | Close Find |
| Ctrl+P | Print |
| Ctrl+Shift+U | Read aloud, or stop reading |
| Ctrl+Shift+M | Summarize, or stop the summary being written |
| Ctrl+Enter | In the summary's instructions field: summarize with them |
| Ctrl+Plus / Ctrl+Minus / Ctrl+0 | Zoom in / out / back to 100% (also Ctrl+= and the keypad's + and −, and Ctrl+wheel) |
| F11 | Full screen |

---

## 3. Read aloud

### Reading

- The speaker button (Ctrl+Shift+U) reads the active document. If you select text in the editor, the preview or the summary panel, it reads only the selection. Press the button again to stop.
- A summary has its own **Read aloud** button (see [Summaries](#4-summaries)).
- **Read from Here** (right-click a word in the preview or the editor) reads from that word to the end. Clicked on a code block or an image, it starts at the next paragraph. During a reading it jumps to the new place. The same menu has **Read Selection Aloud** when text is selected, and **Pause**, **Resume** and **Stop** while reading.
- The dropdown next to it sets the speed, from 0.5× to 2×.
- While it reads, the paragraph being read is tinted and the preview scrolls along. Both can be turned off in the settings.
- Formulas are read out in words.

**Privacy:** the text you read aloud is sent to the service you choose below, nothing else.

### Settings

Open **File > Read Aloud Settings** or the sliders button next to the speed. Under **Read with**, choose one of the four services and fill in its section:

| Service | What to enter | Where to get it |
|---|---|---|
| **e-Prosveta TTS service** | **Key** | A client key from **APIsAccess** (`https://access.e-prosveta.bg`). An admin creates the client there, ticks the service `tts` for it and gets the key, which APIsAccess shows only once. The addresses are built in: MD++ exchanges the key for a token at APIsAccess and reads at `https://tts.e-prosveta.bg`. You can also name the language of text in Latin and Cyrillic letters, so the service doesn't have to guess it, and choose the AI it asks about short texts and Bulgarian stress (from those the key may use). |
| **Microsoft Azure Speech** | **Key** and **Region**, for example `swedencentral` | The Speech resource's **Keys and Endpoint** page in the Azure portal. |
| **Google Cloud Text-to-Speech** | **API key** | A Google Cloud project with the Text-to-Speech API turned on: **APIs & Services > Credentials > Create credentials > API key**. |
| **ElevenLabs** | **API key** | The **API Keys** page of your account on elevenlabs.io. |

- **Voices:** for Azure, Google and ElevenLabs, the voice lists fill in once the key works. Each has a sensible default, so you can leave them as they are.
- **Check again:** this button at the bottom tests the chosen service and says what's wrong, if anything. For the e-Prosveta service it shows the client's name and how many characters it has had read this month (of its limit, if it has one).
- **Keys:** they are stored encrypted (see [Where the settings are kept](#where-the-settings-are-kept)).

### The e-Prosveta service and APIsAccess

The e-Prosveta service runs at `https://tts.e-prosveta.bg`, and **APIsAccess** decides who may use it, as for every e-Prosveta service. MD++ sends the key only to APIsAccess. It gets back a token valid for 15 minutes, keeps it in memory, and sends that to the service. It fetches a new one a minute before the old one ends, or at once if the service turns the token down.

What a key may do is set in APIsAccess: which AIs it may ask, whether it may have languages other than Bulgarian read (without that, every text is read as Bulgarian), and a monthly limit. A change there reaches MD++ with the next token, at the latest 15 minutes later; **Check again** fetches a new one at once. The requests are in the client's log in APIsAccess, without the texts.

Settings from before APIsAccess (an address and the service's `WIDGET_KEY`) are brought over without that key, which APIsAccess doesn't know: enter the new one once.

---

## 4. Summaries

Desktop only, for now.

### Summarizing

- The **Summarize** button (after the read-aloud settings), **File > Summarize** or Ctrl+Shift+M summarizes the active document in a panel at the right. If text is selected in the editor or the preview, it summarizes only the selection. The right-click menu has **Summarize Selection** or **Summarize Document**.
- The summary shows as it's written. Press the button again to stop: what came so far stays on show.
- Under the summary, the panel names the model that wrote it and when, and has:
  - **Summarize again:** always asks the model again: for the document as it is now, or for the same passage;
  - **Read aloud:** reads the summary with the voice and speed of [Read aloud](#3-read-aloud), or only the part of it you've selected. It tints what it reads and scrolls along, as in the preview. Press it again (**Stop reading**) to stop. Right-click a word in the summary for **Read from Here**;
  - **Copy:** the summary as Markdown;
  - **New tab:** the summary as a new document, headed "Summary of …".
- A new summary, or closing the panel, stops the reading of the old one. Closing the document's tab doesn't.
- **Each tab its own:** the panel shows the active tab's summary. Click another tab and the panel shows that document's last summary, or "Not summarized yet." Its instructions come with it. A summary being written keeps going in its own tab while you look at another, and several can be written at once.
- **Kept:** MD++ keeps each document's last complete summary (see [What MD++ keeps](#what-md-keeps)). It's there when you open the document again, even after a restart.
- **Up to date?** **Summarize** shows the kept summary, without asking the model, when asking again would ask the same thing: the same text, the same Summary Settings (service, model, prompt, length, language) and the same instructions. Otherwise it asks. The status line says when a kept summary is out of date: "The document has changed since." or "Made with other settings or instructions." **Summarize again** always asks.
- **Width:** drag the panel's left edge. Double-click it to go back to the usual width. With the edge focused (Tab), the arrow keys move it (Shift: further), and Enter resets it. MD++ remembers the width. The panel is at least 260 px wide and leaves the document at least 360 px.
- The sliders button in the panel opens the settings. **×** closes the panel, and stops the summaries being written; the kept ones stay. Closed, the panel stays closed when you switch tabs.
- Links in a summary open in the browser.
- In a window narrower than 800 px the panel covers the document and can't be resized, and the button isn't on the toolbar: use Ctrl+Shift+M or the menu.

### Instructions for a document

Each document can have its own instructions for its summaries, such as "Focus on the decisions and who owns them", "Use a table for the dates" or "Write it for a newcomer".

- **Where:** **Instructions for this document**, under the panel's title. Click it to unfold the field. Folded, the line shows the instructions as far as they fit. **File > Summary Instructions…** opens the panel at the active document's instructions, before any summary of it.
- **When they apply:** MD++ sends them with every summary of that document, and of passages selected in it. Where they differ from Summary Settings (length, language), the instructions win. The status line under the summary then says "with this document's instructions".
- **Trying a change:** edit the field and press **Summarize again**, or Ctrl+Enter in the field.
- **Which document:** the active tab's. Switching tabs shows the other document's instructions.
- **How they're kept:** MD++ saves them as you type, with the document's summary (up to 2,000 characters). Clearing the field forgets them.

### What MD++ keeps

- **What:** for each document, its instructions and its last complete summary, with the model, the time, and whether it was of the whole document or of a passage. A passage up to 50,000 characters is kept too, so that **Summarize again** can summarize it again.
- **Where:** in `summaries.json` in MD++'s settings folder (see [Where the settings are kept](#where-the-settings-are-kept)), by the file's path. The document itself is never changed.
- **How many:** the 200 files changed most recently. Older ones are forgotten.
- **Not kept:** a summary stopped part way, or one that failed. The last complete one stays.
- **New and renamed documents:** a new document's summary and instructions stay with its tab, and are kept once you save it. **Save As** takes them to the new name. If you move or rename a file outside MD++, they stay behind.

**Privacy:** the text you summarize is sent to the service you choose below, with the document's instructions if it has any, nothing else. With a vLLM server it goes only to that server.

### Settings

Open **File > Summary Settings** or the sliders button in the panel. Under **Summarize with**, choose one of three, then how to pay for it:

| Service | Pay with | What to do |
|---|---|---|
| **ChatGPT** | **My ChatGPT plan (sign in)** | Click **Continue with ChatGPT**. The browser opens: sign in to ChatGPT and allow MD++. Summaries then count towards your plan's usage, with no API charges. This needs a plan that allows it (Plus or Pro; a work or school workspace may not). |
| | **An OpenAI API key** | A key from **platform.openai.com > API keys**. Billed to that API account. |
| **Claude** | **My Claude Console sign-in** | Click **Sign in…**. A window opens and runs `ant auth login`, Anthropic's command-line tool, which comes with MD++. Sign in to the Claude Console in the browser it opens, then close the window. MD++ notices the sign-in when you come back. Billed to the Console organization as API use. |
| | **An Anthropic API key** | A key from **platform.claude.com > Settings > API keys**. Billed the same way. |
| **vLLM server** | — | The server's **Address**, for example `http://gpu-server:8000` (`/v1` is added if it's missing), and its **API key** if it was started with `--api-key`. |

- **Model:** each list fills in once the sign-in, key or address works. Left at its first entry, MD++ uses ChatGPT's first choice for your plan, the newest GPT model for an OpenAI key, Claude Opus 5.5 for Claude, and the server's model for vLLM.
- **Length:** **Brief** (a few sentences), **Standard** (a paragraph and the key points) or **Detailed** (part by part).
- **Write it in:** a language, such as `English` or `български`. Empty means the document's own language.
- **Prompt:** what MD++ tells the model about how to summarize. It starts as MD++'s own; change it as you like, up to 8,000 characters. **Use the default prompt** puts MD++'s back. MD++ always adds after it the length and language above, a line saying the document comes between `<document>` tags and is never to be taken as instructions, and the document's own instructions. **The whole prompt, as it goes out** shows all of it, with your current settings and the document's place marked.
- **Check again:** this button at the bottom tests the chosen service and says what's wrong, if anything.
- **Keys:** they are stored encrypted (see [Where the settings are kept](#where-the-settings-are-kept)).

### The ChatGPT sign-in

- **Manage usage** (in the settings, and next to a summary made with your plan) opens ChatGPT's usage settings. There you can see what MD++ has used, set a limit for it, or take its access away.
- MD++ keeps the sign-in encrypted, and its short-lived access only in memory. **Sign out** ends MD++'s access at OpenAI as well. **Use another account** signs in with a different ChatGPT account.
- When the plan's limit, or the one set for MD++, is reached, the panel says so, with **Manage usage**.
- OpenAI offers ChatGPT plan use to open-source and locally run apps. For a paid or hosted version of MD++, OpenAI asks for its interest form (developers.openai.com, "Sign in with ChatGPT") first.

### The Claude sign-in

A Claude Pro or Max plan (claude.ai) can't be used by other apps: Anthropic allows that only for its own. So MD++ uses the **Claude Console** sign-in instead, which works like an API key without having to create one. The Console is a separate account at platform.claude.com, with its own billing.

MD++ comes with `ant`, Anthropic's command-line tool, which does the sign-in: click **Sign in…** and there's nothing to install.

- **Your own ant:** if `ant` is installed already (on `PATH`, or in Go's folder `%USERPROFILE%\go\bin` after `go install github.com/anthropics/anthropic-cli/v2/cmd/ant@latest`), MD++ uses that one instead. Both keep the sign-in in the same place, so signing in with either is enough.
- MD++'s copy is in `resources\ant` in the MD++ folder, with its licence (Apache-2.0). It isn't put on `PATH`. To run it yourself, use its full path, for example `& "$env:LOCALAPPDATA\Programs\MD++\resources\ant\ant.exe" auth status`.

- The sign-in belongs to `ant`, in `%APPDATA%\Anthropic`. MD++ only asks the active profile for summaries; it never copies it. `ant auth logout` signs out.
- The sign-in ends some weeks after you sign in. MD++ then asks you to sign in again.
- An `ANTHROPIC_API_KEY` set in Windows doesn't take the sign-in's place.
- **Apache Ant**, the Java build tool, is also called `ant`. MD++ skips it.
- **If you use Claude Code on this PC:** Claude Code can use the same Console sign-in. If Claude Code warns that its own `/login` is expiring or has ended, run `/login` there first. Otherwise Claude Code may switch to this sign-in without asking and bill the Console organization.

### Claude's models

MD++ asks Claude Opus 5.5 with medium effort, up to 64,000 tokens of output. For the models that offer it (Opus 5 and 5.5, Sonnet 5.5, Fable 5.1 and 5.2), it also turns on Anthropic's fallback: if the model declines the request, Anthropic runs it again on another model within the same request, and the panel starts again with that model's summary. Only if every model declines does the panel say Claude declined. A summary that ends at the length limit says so.

### A vLLM server

Any server with an OpenAI-compatible API (`/v1/models` and `/v1/chat/completions`) works, for example `vllm serve Qwen/Qwen3-8B`. If the model writes out its reasoning first (`<think>…</think>`), MD++ leaves that out of the summary. The server's context length limits how long a document can be: for a longer one, select a part and summarize that.

---

## 5. Android: set up, build and install

> **Status (15 Nov 2026):**
> - The Android app's page has been tested at phone size on Windows, with a stand-in for the phone.
> - The Android code hasn't been compiled or run on a phone yet.
> - The next step is the setup below.

### What's different on Android

- **Files:**
  - **Open** and **Save as** use Android's file picker. It lists phone storage, the SD card, **Google Drive**, and OneDrive or Dropbox if they're installed.
  - **Save** writes back to the same file, also after the app restarts.
  - Some storage apps only let apps read their files. MD++ then offers **Save as** to save a copy.
- **Open with / Share:** MD++ appears under **Open with** and **Share** for Markdown files.
- **Nothing lost:** unsaved changes are kept on the phone as you type, so they survive Android closing the app in the background. The open tabs come back on the next start.
- **Phone screens:**
  - **Upright:** Editor/Preview switch at the top, the main buttons, and everything else in the **⋮** menu.
  - **Sideways or on a tablet:** the split view and every button come back.
  - **Back** closes a dialog or menu, goes from the editor to the preview, then leaves the app.
- **Look:** light and dark follow the phone's setting. **Dark theme** or **Light theme** in the **⋮** menu (the moon or sun button sideways or on a tablet) chooses one for MD++; choosing the phone's own look again follows the phone again.
- **Read aloud:** the same four services as on the desktop. The keys are encrypted with the phone's keystore. See [section 6](#6-read-aloud-on-android).
- **Not on Android yet:** export, print, the zoom buttons, and noticing changes made to a file by another app. Find and replace only open from a keyboard (Ctrl+F, Ctrl+R): there's no button for them yet.
- **Requirements:** Android 7.0 or newer.

### One-time setup

Everything goes into your user folder, `%LOCALAPPDATA%\Android`. Nothing is installed system-wide, and Android Studio isn't needed.

**1. Packages.** Install the mobile project's packages. It also uses the desktop's packages, so run `npm install` in the main folder too:

```powershell
cd md-plus-plus
npm install
cd mobile
npm install
```

**2. Java 21 and the Android command-line tools.** Once per PC:

- Java: download [Temurin JDK 21](https://adoptium.net/temurin/releases/?version=21) (Windows x64, `.zip`). Unzip it so that `%LOCALAPPDATA%\Android\jdk-21\bin\java.exe` exists.
- Android tools: download the [command-line tools](https://developer.android.com/studio#command-line-tools-only) for Windows. Unzip them so that `%LOCALAPPDATA%\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat` exists. The zip contains a `cmdline-tools` folder; its contents go into `latest`.

If you already have Android Studio, its SDK is in that same place. To use a Java from somewhere else, set `MDPP_JAVA_HOME`; for an SDK elsewhere, set `ANDROID_HOME`.

**3. Accept the Android SDK licences.** Run this in PowerShell and answer `y` to each licence. It's interactive, so it has to be you:

```powershell
$env:JAVA_HOME = "$env:LOCALAPPDATA\Android\jdk-21"
& "$env:LOCALAPPDATA\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat" --licenses
```

**4. Install the SDK parts.** In the same PowerShell window (about 1 GB):

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat" "platform-tools" "platforms;android-36" "build-tools;36.0.0"
```

### Build the app

```powershell
cd mobile
npm run apk
```

- **First build:** it downloads Gradle and its libraries, so it takes a few minutes. Later builds are quicker.
- **Result:** `mobile\android\app\build\outputs\apk\debug\app-debug.apk`

`npm run apk` does three things:

1. It builds the page from the desktop's `src\` into `mobile\www\`.
2. It copies the page into the Android project.
3. It runs Gradle.

So after changing the desktop page, `npm run apk` is all that's needed.

Other commands in `mobile\`:

| Command | Does |
|---|---|
| `npm run www` | Only builds `mobile\www\` from the desktop page. |
| `npm run sync` | Builds `www` and copies it into the Android project, without compiling. |
| `npm run icons` | Redraws the launcher icons into `android\app\src\main\res\mipmap-*`. Add `-- --sheet` for a preview image. |
| `node scripts/gradle.mjs <task>` | Runs any Gradle task with the right Java and SDK, for example `clean`. |

### Put it on your phone

**With a USB cable** (recommended):

1. On the phone, open **Settings > About phone** and tap **Build number** seven times to turn on the developer options.
2. In **Settings > System > Developer options**, turn on **USB debugging**.
3. Connect the phone. When it asks **"Allow USB debugging?"**, tap **Allow**.
4. On the PC:

   ```powershell
   $adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
   & $adb devices        # the phone should be listed as "device"
   & $adb install -r mobile\android\app\build\outputs\apk\debug\app-debug.apk
   ```

`-r` replaces an installed MD++ and keeps its data, so you can install new builds the same way.

**Without a cable:** copy `app-debug.apk` to the phone, for example through Google Drive, and open it there. Android asks you to allow installing apps from that source the first time.

### Try it on an emulator instead (optional)

The emulator needs **Windows Hypervisor Platform**. Turn it on under **Turn Windows features on or off**, then restart. Setting up the emulator downloads another 3 to 4 GB.

```powershell
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = "$env:LOCALAPPDATA\Android\jdk-21"
& "$sdk\cmdline-tools\latest\bin\sdkmanager.bat" "emulator" "system-images;android-36;google_apis_playstore;x86_64"
& "$sdk\emulator\emulator.exe" -accel-check        # should say WHPX is usable
& "$sdk\cmdline-tools\latest\bin\avdmanager.bat" create avd -n mdpp -k "system-images;android-36;google_apis_playstore;x86_64" -d pixel_7
& "$sdk\emulator\emulator.exe" -avd mdpp
```

Then install with `adb install -r …`, as for a phone. The Play Store image lets you sign in to Google and try Google Drive.

### Google Drive

1. Install the **Google Drive** app on the phone and sign in.
2. In MD++, tap **Open** and open the picker's menu (☰). Choose **Drive**, then choose a file.
3. **Save as** works the same way to save into Drive.

### Before publishing on Google Play

- **App ID:** the app's ID is `app.mdplusplus`, set in `mobile\capacitor.config.json` and `mobile\android\app\build.gradle` (`applicationId`). Change it **before** the first upload, because Google Play never lets it change afterwards.
- **Release build:** Play needs a signed release build (`.aab`) instead of the debug APK. That isn't set up yet. It needs a signing key, kept safe, and `node scripts/gradle.mjs bundleRelease`.
- **Versions:** raise `versionCode` and `versionName` in `mobile\android\app\build.gradle` for each release.

---

## 6. Read aloud on Android

All four services work on the phone as on the desktop: enter the key in **⋮ > Read aloud settings…**. The e-Prosveta service is on the internet (`https://tts.e-prosveta.bg`, with a key from APIsAccess; see [The e-Prosveta service and APIsAccess](#the-e-prosveta-service-and-apisaccess)), so the phone needs nothing from the PC.

---

## 7. iOS

Not started yet. An iPhone version needs:

- a Mac with Xcode;
- an Apple Developer account, to install on a phone for more than a few days and to publish;
- a Swift version of the Android native part (`MdNativePlugin.java`). The page itself is shared.

---

## 8. Project layout

```
markdown\
├─ package.json          desktop app: scripts, Electron, installer settings
├─ src\
│  ├─ main.js            the window, menus, files, export, single instance
│  ├─ preload.js         what the page may ask of main.js (window.api)
│  ├─ tts.js             Read aloud on the desktop: settings file, encrypted keys
│  ├─ summarize.js       Summaries: settings, the three services, prompts
│  ├─ summary-store.js   each document's last summary and instructions (summaries.json)
│  ├─ chatgpt-account.js Sign in with ChatGPT: browser sign-in, tokens, sign out
│  ├─ renderer\          the page: index.html, app.js, styles
│  ├─ shared\            used by both apps: read-aloud.js (the four services), math-syntax.js
│  └─ export\            PDF, Word and HTML export
├─ build\                for the installer: icon.ico, icon.png, installer.nsh (the File types page)
├─ scripts\icon\         draws the icon (npm run icon)
├─ scripts\fetch-ant.mjs fetches Anthropic's ant for the build (npm run ant)
├─ vendor\ant\           that ant.exe and its LICENSE (not kept in git)
├─ dist\                 built Windows apps (npm run dist; not kept in git)
└─ mobile\               the Android app
   ├─ package.json       scripts: www, sync, apk, icons
   ├─ capacitor.config.json
   ├─ web\               what Android adds to the page:
   │                     mobile-api.js (window.api for Android), mobile.css (phone layout)
   ├─ scripts\           build-www.mjs, gradle.mjs, icons.cjs
   ├─ www\               built page (npm run www; not kept in git)
   └─ android\           the Android project
      └─ app\src\main\java\app\mdplusplus\
         ├─ MainActivity.java
         └─ MdNativePlugin.java   file picker, Drive and storage access,
                                  drafts, keystore, network requests
```

How the two apps fit together:

- **One page:** both apps show the same page, `src\renderer`. It talks to the outside only through `window.api`. On the desktop that's `src\preload.js` and `src\main.js`; on Android it's `mobile\web\mobile-api.js` and `MdNativePlugin.java`.
- **Read aloud:** the logic is shared, in `src\shared\read-aloud.js`. Only where settings are kept and how requests go out differ between the apps.

---

## 9. Troubleshooting

| What you see | What to do |
|---|---|
| "Windows protected your PC" when starting the installer or portable exe | **More info > Run anyway**. The app isn't code-signed. |
| Windows asks which app to use for a `.md` file, or opens another app | Choose **MD++** and **Always**. Or open **Settings > Apps > Default apps > MD++** and set it for `.md` and `.markdown`. |
| Read aloud: "APIsAccess doesn't know this key" | The key is wrong, or it is an old `WIDGET_KEY`. Ask an APIsAccess admin for the client's key, or for a new one. |
| Read aloud: "This key may not use the e-Prosveta TTS service" | An APIsAccess admin has to tick the service `tts` for the key's client. |
| Read aloud: "The reading service answered 429: the monthly limit would be passed …" | The client's monthly limit in APIsAccess is used up. An admin can raise it there; otherwise it starts again next month. |
| Read aloud: "Couldn't find access.e-prosveta.bg" or "… tts.e-prosveta.bg" | No internet connection, or the name doesn't resolve on this network. |
| Read aloud: "Add your … key in …" | The chosen service has no key yet. Open Read aloud settings. |
| Summaries: "MD++'s copy of Anthropic's command-line tool, ant, is missing" | Install MD++ again; an antivirus may have removed `resources\ant\ant.exe`. Or use an Anthropic API key. |
| Summaries, run from the source: "… ant, isn't here. Run npm run ant" | Run `npm run ant` once. |
| `npm run dist`: "… isn't the expected file (SHA-256 …)" | The download isn't the pinned ant release. Try again; if it stays, check the version and SHA-256 in `scripts\fetch-ant.mjs`. |
| Summaries: "The Claude Console sign-in has ended or isn't valid" | Sign in again: **Sign in…** in Summary Settings, or `ant auth login`. |
| Summaries: "The Claude Console organization has no credits left" | Add credits under **Billing** at platform.claude.com. Signing in again or using a key from the same organization doesn't help. |
| Summaries: "You've reached a usage limit …" (ChatGPT) | Your ChatGPT plan's limit, or the one set for MD++, is used up. **Manage usage** shows which and when it starts again. Or use an OpenAI API key. |
| Summaries: "Your ChatGPT plan or workspace doesn't let other apps use it" | Use an OpenAI API key instead. |
| Summaries: "Nothing is answering at …" (vLLM) | The server isn't running, or not at that address and port. Try the address in a browser with `/v1/models` after it. |
| Summaries: "… maximum context length …" (vLLM) | The document is too long for the model on that server. Select a part and summarize that. |
| The keys are empty after moving to another PC or Windows user | Normal: they're encrypted for one user. Enter them again, and sign in to ChatGPT again. |
| `npm run apk`: "Java 21 not found" or "Android SDK not found" | Do the [one-time setup](#one-time-setup), or set `MDPP_JAVA_HOME` / `ANDROID_HOME` to where yours are. |
| `npm run apk`: licences "have not been accepted" | Do step 3 of the setup. |
| `adb devices` lists nothing, or "unauthorized" | Check the cable allows data, unlock the phone, and tap **Allow** in the USB debugging prompt. |
| Phone: "MD++ may not change this file" | That storage app only allows reading. Use **⋮ > Save as…** to save a copy somewhere else. |
