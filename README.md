# Subdeck

A personal web app that sorts your YouTube subscriptions into categories, lists everything those channels publish, filters by type (Videos, Shorts, Live) and length (Short under 4 min, Medium 4–35 min, Long over 35 min), and saves videos to your own YouTube playlists. Nothing plays inside the app.

- Works on desktop and phone (add it to your home screen).
- Your categories are stored in private playlists on your own YouTube account named **“Subdeck data 1 (do not delete)”**, so they are the same on every device. Don't delete them.
- No server and no database: the app talks straight from your browser to YouTube.

Try it with sample data first: open the site with `?demo` on the end of the address.

---

## Setup (about 20 minutes, once)

You need: a Google account (the one you use for YouTube) and a free GitHub account.

### 1. Turn on the YouTube API

1. Go to <https://console.cloud.google.com/> and sign in.
2. At the top, open the project menu, choose **New project**, name it `Subdeck`, and create it. Make sure it is selected.
3. Open **APIs & Services → Library**, search for **YouTube Data API v3**, open it and press **Enable**.

### 2. Set up sign-in and get your Client ID

1. Open **APIs & Services → OAuth consent screen** (it may be called **Google Auth Platform**). Press **Get started**.
   - App name: `Subdeck`. Support email: your email.
   - Audience: **External**.
   - Contact email: your email. Agree and **Create**.
2. Under **Audience**, leave publishing status as **Testing**. Under **Test users**, press **Add users** and add your own Gmail address. Only test users can sign in, so this keeps the app to you alone.
3. Under **Clients** (or **Credentials → Create credentials → OAuth client ID**):
   - Application type: **Web application**. Name: `Subdeck`.
   - **Authorised JavaScript origins**: `https://YOUR-GITHUB-USERNAME.github.io`
   - **Authorised redirect URIs**: `https://YOUR-GITHUB-USERNAME.github.io/subdeck/` (include the slash at the end; use your repository's name if it is not `subdeck`)
   - Press **Create** and copy the **Client ID** (it ends in `.apps.googleusercontent.com`).
4. Open `config.js` in this repository and paste the Client ID between the quotes:
   ```js
   window.SUBDECK_CONFIG = {
     clientId: '1234567890-abc123.apps.googleusercontent.com',
   };
   ```
   The Client ID is not a secret; it only tells Google which app is asking.

### 3. Put the site online with GitHub Pages

1. In the repository on GitHub, open **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and **Save**.
3. After a minute the address appears at the top of that page: `https://YOUR-GITHUB-USERNAME.github.io/subdeck/`.

### 4. First sign-in

1. Open the address and press **Sign in with Google**.
2. Google shows **“Google hasn't verified this app”**. That is expected for a personal app: press **Continue** (it is your own app).
3. Allow access to your YouTube account.
4. The app reads your subscriptions and suggests a category for each channel. Accept the suggestions or tap categories to change them. A channel can be in several categories.

### 5. Add it to your phone

- **iPhone (Safari):** open the address, tap **Share → Add to Home Screen**.
- **Android (Chrome):** open the address, tap **⋮ → Add to Home screen** (or **Install app**).

---

## Using it

- **Categories:** pick one on the left (on a phone, tap the category name at the top). **Add category** creates a new one with a name and a symbol; the pencil next to a category renames it, changes its symbol or deletes it.
- **Sort channels:** opens the list of channels. *Unsorted* shows channels with no category yet, with suggestions you can accept one by one or all at once.
- **Filters:** Type (All, Videos, Shorts, Live) and Length (Short under 4 min, Medium 4–35 min, Long over 35 min).
- **History:** the last 3 months load first. **Load previous 3 months** at the bottom of a list goes further back for that category, 3 months at a time.
- **Saving:** tick videos, tick one or more playlists, press **Save**. Videos already in a playlist are skipped and you're told how many. **New playlist** creates a private playlist.
- **Sync now:** checks for new subscriptions and new uploads. The app also checks automatically when opened (at most every 15 minutes).

## Good to know

- **Daily allowance:** YouTube gives each app 10,000 free API units a day (resets at midnight Pacific Time). Loading videos is cheap (about 3 units per channel). **Adding a video to a playlist costs 50 units**, so you can save about 190 videos a day. Changing categories also costs 50 units per save, so changes are batched into one save a few seconds after you stop editing.
- **Watch Later can't be used.** YouTube does not let apps add to Watch Later, so it does not appear in the list. Use a normal playlist instead.
- **How Shorts are recognised:** each channel has a hidden list of its Shorts on YouTube; the app reads it. Live streams and premieres show as **Live**.
- **Sign-in lasts about an hour.** When it ends, a bar at the top asks you to sign in again (one tap). This is how Google handles apps in personal Testing mode.
- **Removing access:** at any time, go to <https://myaccount.google.com/connections> and remove Subdeck.

## Security

- Turn on 2-Step Verification (authenticator app or passkey) for both your **Google** and **GitHub** accounts.
- The app only asks for YouTube access. It never sees your password; Google handles sign-in.
- Your sign-in token is kept only for the browser session and is cleared when you sign out.
- The page blocks scripts from anywhere except itself (Content Security Policy).

## Running it on your computer (optional)

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000/?demo> for the demo. To sign in locally, also add `http://localhost:8000` as an authorised JavaScript origin and `http://localhost:8000/` as a redirect URI in step 2.

## Files

| File | What it does |
|---|---|
| `index.html`, `styles.css` | The page and its look |
| `config.js` | Your Google Client ID |
| `js/app.js` | Screens, filters, loading and saving |
| `js/api.js` | Sign-in and YouTube API calls |
| `js/sync.js` | Stores categories in private playlists |
| `js/data.js` | Category symbols, default categories, suggestions, length bands |
| `js/demo.js` | Sample data for `?demo` |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home-screen app support |
