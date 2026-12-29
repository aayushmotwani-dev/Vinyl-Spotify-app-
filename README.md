# Vinyl Deck

A 3D record player for Spotify. Your albums and playlists stand on a shelf. Take one, put it on, and move the needle or turn the record by hand.

Try it: https://web-aayush-s-projectss.vercel.app (choose "Try it without Spotify" if you have no account)

![Walnut turntable with a black record and a shelf of albums below](docs/images/player.webp)

![Light grey turntable next to an open album with its songs](docs/images/sleeve.webp)

![Rosewood and brass turntable with the settings open](docs/images/look.webp)

![Clear acrylic turntable with a visible motor](docs/images/clear.webp)

<img src="docs/images/phone.webp" width="300" alt="The app on a phone">

## What it does

- Plays your saved albums, playlists and liked songs. Longer records have thicker spines.
- The needle follows the song. Drag the arm to jump, put it back on its rest to pause.
- Turn the record by hand to go back or forward, one turn is five seconds
- Seven turntables, eight kinds of vinyl and four grades of wear. Records wear a little with every play.
- Drag the background to look around, double-click it to go back
- A demo with twelve invented records. The music is made in the browser, no recordings are used.

The music itself plays in your Spotify app. This page is a remote control that looks like a turntable, so Spotify has to be open on your computer or phone. Starting, stopping and seeking needs Spotify Premium.

## How it works

The turntables are modelled in Blender with Python scripts ([models](models)) and drawn with three.js. The groove reflections come from a normal map of one radius and an anisotropic material, so the light bands stay in place while the record turns.

The arm uses real pivot geometry. The angle for a groove follows from the law of cosines with the distance from pivot to spindle and the length of the arm, so the needle really stands on the part of the record that is playing.

All requests to Spotify go through one function in `apps/web/src/api.ts`. In the demo, `demo.ts` answers them instead. The rest of the app does not know the difference, which also makes it easy to test.

The login uses PKCE. Two small Vercel functions exchange and refresh the token and keep the refresh token in an HttpOnly cookie.

## Run it yourself

You need Node.js 22.18 or newer.

```bash
git clone https://github.com/aayushmotwani-dev/Vinyl-Spotify-app-.git
cd Vinyl-Spotify-app-
npm install
npm run dev
```

Open http://127.0.0.1:5173. The demo works right away.

```bash
npm test
npm run lint
npm run build
```

### With your own Spotify account

1. Create an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and choose Web API.
2. Add `http://127.0.0.1:3000/callback` as a redirect URI. Spotify does not accept `localhost`.
3. Copy `apps/web/.env.example` to `apps/web/.env.local` and enter your client ID. A client secret is not needed.
4. Start it with `vercel dev` and open http://127.0.0.1:3000. The login needs the functions in `apps/web/api`, which `npm run dev` does not start. The details are in [apps/web/README.md](apps/web/README.md).

### Deploy to Vercel

Set the root directory of the project to `apps/web`, otherwise the login functions are missing. Add `VITE_SPOTIFY_CLIENT_ID` as an environment variable, and `https://your-domain/callback` as a redirect URI in the Spotify dashboard.

## Known limits

- The shelf shows the first 50 albums and playlists, and the first 50 songs of each
- Spotify does not share the songs of some playlists. They can still be played.
- The turntable needs WebGL 2. Without it, the app shows a picture and the buttons still work.
- Tested in Chrome at ten screen sizes. Not yet tested on a real phone, in Safari or in Firefox.

## License

MIT
