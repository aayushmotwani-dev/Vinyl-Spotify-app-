# Retro Vinyl Spotify Player

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/Node.js-20.19+-green.svg)](https://nodejs.org/)

![Retro Turntable](docs/images/retro-turntable.png)

A Spotify web player that turns your albums and playlists into a vinyl collection. Pick a record from the crate, put it on the turntable and it plays. Built with React, TypeScript and Vite, with the login running in Vercel functions.

### Gallery
<p align="center">
  <img src="docs/images/clear-tech-turntable.png" width="48%" alt="Clear acrylic turntable" />
  <img src="docs/images/config-menu.png" width="48%" alt="Settings menu for turntable style and wear" />
</p>

## Features
- 💽 **Interactive Vinyl Crates:** Browse your Saved Albums, Playlists, and Liked Songs as physical vinyl records in a "crate-digger" style interface.
- 🎨 **Dynamic Vinyl Sleeves & Spines:** The longer the album or playlist, the thicker its spine.
- ✨ **Animations:** The platter turns, the tonearm moves and records slide out of their sleeves, all with CSS.
- 🖌️ **Multiple Turntable Styles & Wear Grades:** Choose a turntable style (Retro Wood, Clear Acrylic, Technics and more) and how worn it looks.
- ⚡ **Performance:** Memoized React components, progress updates through `requestAnimationFrame` and WebP images.
- 📱 **Responsive Layout:** Works on desktop and phones, with a bottom sheet on small screens.

---

## Getting Started

### Prerequisites
1. **Node.js** 20.19 or newer
2. **npm**, **yarn**, or **pnpm**
3. A **Spotify Premium Account** 
   > **Note**: The Spotify Web Playback SDK strictly requires a Premium account to stream full tracks. If a free user logs in, they will be able to browse their crates, but playback will fail or prompt an error.

### 1. Create a Spotify Developer App
To run this application, you need to create your own Spotify Developer App to get a Client ID.
1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and log in.
2. Click **Create app**.
3. Fill in the App name and description.
4. For the **Redirect URIs**, add the following:
   - `http://127.0.0.1:5173/callback` (for local development; Spotify does not accept `localhost`)
   - `https://your-vercel-domain.vercel.app/callback` (if you are deploying to Vercel)
5. Under "Which API/SDKs are you planning to use?", check **Web API** and **Web Playback SDK**.
6. Save and go to your app settings to find your **Client ID**. (You do NOT need a Client Secret because this app uses modern PKCE authentication).

### 2. Project Setup
Clone this repository and install dependencies:

```bash
git clone https://github.com/aayushmotwani-dev/Vinyl-Spotify-app-.git
cd Vinyl-Spotify-app-
npm install
```

### 3. Environment Variables
Create a new file named `.env.local` in the `apps/web` folder (you can also copy the included `apps/web/.env.example`). 

Add your Spotify Client ID to the file like this:

```env
VITE_SPOTIFY_CLIENT_ID=your_spotify_client_id_here
```

*(Note: We use `.env.local` instead of a regular `.env` file because it is included in the `.gitignore`. This ensures that if you decide to push your own version of this code to GitHub later, your personal Spotify credentials will remain completely safe and hidden from the public!)*

### 4. Run the Development Server
Start the Vite development server:

```bash
npm run dev
```
Open your browser and navigate to `http://127.0.0.1:5173`.

> **Login needs the Vercel CLI:** `npm run dev` only starts the frontend. The Spotify login also needs the functions in `apps/web/api`, which run with `vercel dev`. See [apps/web/README.md](apps/web/README.md).

> **Network Note:** Depending on your network router, you may need to whitelist your local IP address in the Spotify Developer Dashboard if you want to access the app from your phone on the same WiFi network.

---

## Deployment (Vercel)

This project is configured to be easily deployed on Vercel. The authentication flow uses Vercel Serverless Functions located in the `apps/web/api/` directory to securely refresh your Spotify token.

1. **Install the Vercel CLI:** `npm i -g vercel`
2. **Link the project:** Run `vercel` from the root directory, and set the project's **Root Directory** to `apps/web` in Vercel Settings (otherwise the serverless functions in `apps/web/api` will not deploy and `/callback` returns 404). When prompted to set up and deploy the project, answer **Yes**.
3. **Configure Environment Variables:** Before finishing the deployment, make sure to add your `VITE_SPOTIFY_CLIENT_ID` in your Vercel Project Settings online (Settings > Environment Variables).
4. **Update Spotify Dashboard:** Copy your new Vercel production URL (e.g., `https://your-app.vercel.app/callback`) and add it to the **Redirect URIs** section in your Spotify Developer Dashboard.
5. **Deploy:** Run `vercel --prod` to deploy your app to production!

---

## Roadmap & Known Issues
- **Touch gestures:** Moving the platter and tonearm by touch still needs work on phones.
- **More turntables:** I would like to add more styles.

---

## Technology Stack
- **Frontend:** React 18, TypeScript, Vite
- **Styling:** Vanilla CSS with custom design tokens, modern pseudo-selectors, and hardware-accelerated transforms
- **Backend/Auth:** Vercel Serverless Functions (Node.js) for PKCE token exchange and refreshing
- **APIs:** Spotify Web API & Spotify Web Playback SDK

## License
MIT License
