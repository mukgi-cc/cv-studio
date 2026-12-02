# CV Studio

Edit a LaTeX resume or CV in your browser. Upload a `.tex` file (or load the sample), change your details in simple form fields, watch the preview update live, then save it as a PDF or download the edited `.tex`.

Everything runs in the browser: nothing is uploaded to a server, and there is nothing to install.

## Use it

Open the live site: **https://mukgi-cc.github.io/cv-studio/** (once it's published; see [Deploy](#deploy))

1. Click **Upload .tex**, or **Load sample** to try it out.
2. Edit your details on the **Fields** tab, or edit the raw LaTeX on the **LaTeX** tab.
3. Click **Print / Save as PDF** and choose "Save as PDF", or **Save .tex** to keep the source.

## Run it locally

It's a plain static site (HTML, CSS and JavaScript, no build step).

- **VS Code:** install the Live Server extension, open this folder, and click **Go Live** in the status bar.
- **Any other static server** works too, for example `npx serve .` or `python -m http.server`, then open the address it prints.

## Deploy

The site is published with GitHub Pages straight from the `main` branch:

1. On GitHub, open the repository's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Choose branch **main** and folder **/ (root)**, then **Save**.

After a minute or two the site is live at `https://<username>.github.io/<repository>/`, and every push to `main` updates it. Because it's static, it can also be hosted on Netlify, Vercel or Cloudflare Pages with no build command.

## Files

| File | What it does |
|---|---|
| `index.html` | The page layout |
| `styles.css` | Styling |
| `viewer.js` | Turns LaTeX into the live preview |
| `fields.js` | Finds editable pieces (name, sections, entries, bullets, skills) and builds the form |
| `assets/` | Icon and images |
