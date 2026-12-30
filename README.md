# Vinyl Deck — interactive 3D record player for Spotify

[Open Vinyl Deck](https://web-aayush-s-projectss.vercel.app/) and choose **Try it without Spotify** to explore the player without an account.

I built seven turntables with React, TypeScript and Three.js. Browse albums by cover or spine, pull a record out of its sleeve and drag the needle to seek. The 3D controls work with a mouse or a finger.

![Turning the record, moving the needle and choosing an album from the shelf](docs/images/moving.webp)

## Using it

Everything on the turntable can be used with the mouse or a finger.

| To do this | Use this |
| --- | --- |
| Play or pause | The start key, or the space bar. You can also put the arm back on its rest. |
| Jump in the song | Take the needle and put it down somewhere else |
| Go back or forward a little | Turn the record by hand, one turn is five seconds |
| Change the volume | The slider or knob on the turntable, or the speaker button |
| Look around | Drag the background, zoom with the wheel or two fingers |
| Go back to the normal view | The Centre button at the top |

You hear the needle, the crackle and the turning. Next and previous wind the record to its new place. The lamp, the arm lift and the speed keys work too, and some turntables have keys for previous, next and shuffle and a knob for wear.

![Close-ups of the level meters, the keys and display, the inlaid front and the circuit board](docs/images/details.webp)

## The shelf

Your saved albums and playlists and your liked songs stand on a shelf. The sleeves show the real covers, and each spine takes its colour from the cover. Longer records have thicker spines. Choose one to see its songs.

![Light grey turntable next to an open album with its songs](docs/images/sleeve.webp)

## Turntables, vinyl and wear

There are seven turntables and eight kinds of vinyl, in light and dark. The page can also pick another turntable for every song.

| Walnut and brass | Clear acrylic |
| --- | --- |
| ![Walnut turntable with a black record](docs/images/player.webp) | ![Clear turntable with a visible motor and circuit board](docs/images/clear.webp) |

![Rosewood and brass turntable with the settings open](docs/images/look.webp)

Records wear a little with every play. There are four grades, from new to deep scratches, and you can also choose one yourself.

![The same record new, used and with deep scratches](docs/images/wear.webp)

<img src="docs/images/phone.webp" width="300" alt="The app on a phone">

## With and without Spotify

The demo has twelve invented records. Its music is made in the browser, no recordings are used.

With your own account you need Spotify Premium. The page uses Spotify's Web Playback SDK and becomes a player of its own. In a browser without copy protection (Widevine) that is not possible. Then the page works as a remote control: it looks for a phone or computer where Spotify is open and starts as soon as it finds one.

Spotify does not allow other speeds. With your own account the 45 and 78 keys change how fast the platter turns, in the demo they also change the music.

## How it works

The turntables are modelled in Blender with Python scripts ([models](models)) and drawn with three.js. The groove reflections come from a normal map of one radius and an anisotropic material, so the light bands stay in place while the record turns.

The arm uses real pivot geometry. The angle for a groove follows from the law of cosines with the distance from pivot to spindle and the length of the arm, so the needle really stands on the part of the record that is playing.

All requests to Spotify go through one function in `apps/web/src/api.ts`. In the demo, `demo.ts` answers them instead. The rest of the app does not know the difference, which also makes it easy to test.

`speaker.ts` loads the Web Playback SDK and turns the page into a Spotify device. Spotify asks for three more permissions for this: streaming, email and account details. The app does not store or show the last two.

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

1. Create an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and choose Web API and Web Playback SDK.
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

---

[Aayush Motwani](https://github.com/aayushmotwani-dev) · [Engineering portfolio](https://aayushmotwani.vercel.app/)
