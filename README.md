# MD++

A free Markdown editor for Windows, with a live preview. No account needed, and your files stay on your PC.

### [⬇ Download MD++](https://github.com/mrtndimitrov/md-plus-plus/releases/latest)

![MD++ with a document open: the Markdown at the left, the finished page at the right](docs/images/split.png)

## What it does

- **Write and see it at once:** the Markdown on one side, the finished page on the other, scrolling together.
- **Tables, code and formulas:** GitHub-style Markdown, coloured code and KaTeX formulas.
- **Export** to PDF, Word and HTML, and print.
- **Tabs,** find and replace (also with regular expressions), a dark theme, and your open files back at the next start.
- **Read aloud and summaries** (optional): these use an outside service, with your own key or sign-in. Everything else works without one.

![Find marks every match in the editor and in the preview](docs/images/find.png)

![The dark theme](docs/images/dark.png)

## Install

You need Windows 10 or 11, 64-bit. On the [download page](https://github.com/mrtndimitrov/md-plus-plus/releases/latest), under **Assets**, pick one:

- **Setup**: installs MD++ for you only, so no admin rights are needed. It asks whether MD++ should open `.md` files.
- **portable**: one file that runs without installing.

**Windows may say "Windows protected your PC".** MD++ isn't code-signed, so Windows doesn't know who made it. If you downloaded it from this page, click **More info**, then **Run anyway**. The release notes list each file's SHA-256 if you want to check your download.

**Updates:** MD++ says in its status bar when a new version is out. Download it and install it over the old one; your settings stay. You can turn this off under **Help > Check Automatically**.

## Privacy

MD++ works on your PC and doesn't upload your documents. There are two exceptions, only when you use them: **Read aloud** and **Summarize** send the document's text to the service you chose in their settings. Once a day MD++ also asks GitHub whether there is a new version, without sending anything about you or your documents. Pictures that a document links from the web are loaded from there. Your keys are stored encrypted on your PC.

## Problems and ideas

Tell us under [Issues](https://github.com/mrtndimitrov/md-plus-plus/issues). Issues are public, so please don't attach private documents.

## More

- [The full guide](docs/guide.md): every feature, the settings, and how to run and build it from the source. The source also has an unfinished Android version.
- The source is free to use and change under the [ISC licence](LICENSE).
