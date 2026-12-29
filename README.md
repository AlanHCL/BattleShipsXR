# BattleShipsXR

Battleships in WebXR: across a real table, across the internet, or against the
computer.

- `server/`: Rust (Axum). Enforces the rules, keeps enemy ships secret, relays
  head and hand positions, and serves the web page.
- `web/`: Three.js WebXR client. Also playable with a mouse in a normal browser.

## Run it on your computer

Needs [Rust](https://rustup.rs) and Node 22 or newer.

```sh
cd web && npm install && npm run build
cd ../server && cargo run --release
```

Open <http://localhost:8080> in two tabs: create a game in one, join with the
code in the other.

While editing the client, run `cargo run` in `server/` and `npm run dev` in
`web/`, then open the address Vite prints.

## Put it online for free (Render)

WebXR only works over HTTPS (or `localhost`), so headsets need a hosted copy.

1. Sign up at <https://render.com> with your GitHub account.
2. Choose **New > Blueprint** and pick this repository (and the branch you want).
3. Apply. Render builds the `Dockerfile` and gives you an `https://...onrender.com` address.

The free service sleeps after 15 minutes with no traffic and takes about a
minute to wake. Games live in memory, so a sleep or restart ends them.

## Play

1. Both players open the address in their headset browser.
2. One creates a game (**same room** or **remote player**); the other types the code.
   On your own, press **Play the computer** instead.
3. Press **Enter passthrough** or **Enter floating sea**.

| Action | Controller | Hands | Mouse |
| --- | --- | --- | --- |
| Place / fire / press | trigger | pinch | click |
| Rotate ship | grip, or **Rotate ship** button | **Rotate ship** button | **R** |

### Moving the table and changing view

Inside XR, press **Menu**, carved into the table's edge, to show buttons that move the table
**farther**, **closer**, **up** or **down**, switch between **passthrough** and the **sea**, mute the sound and
**leave XR**. You can also hold the trigger (or pinch) on **Hold to move**, carved beside it, to drag
the table, or use a thumbstick (forward/back for distance, left/right to turn).
Your distance and height are remembered.

The sea view has islands, gulls and a sailing ship that circles your deck.

The menu buttons are symbols; point at one to see its name. Chevrons pointing up
or down move the table away or closer, arrows raise and lower it, the target
recentres, the eye or waves switch view, the note mutes, and the door leaves XR.

### Lining up two headsets in the same room

Headsets don't share a coordinate system through WebXR, so you align by hand:

1. Put two marks, **A** and **B**, at least 30 cm apart on a real table.
2. One player stands on the A side, the other (who joined) on the B side.
   The player who created the game takes A.
3. In passthrough, each player presses **Align room**, touches **A** and pulls the
   trigger, then does the same at **B**. Both use the same A and the same B.

## Without a headset

Phones open in a flat 2D view: tap a square to place a ship or fire. On a
computer, press **Flat 2D board** for the same view, or play in 3D with the
mouse. Flat and headset players can play each other.

## Tests

```sh
cd server && cargo test
cd web && npm test
```

## Not built yet

- Voice chat for remote players (use a phone or party call for now).
- Taking over an abandoned seat: if a player presses **Leave**, start a new game.

Passthrough needs a headset or phone browser that supports `immersive-ar`, such
as Meta Quest Browser. Apple Vision Pro's Safari offers the VR mode only.
