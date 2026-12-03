# Firebase bundle

SetRep loads Firebase from its own copy in `vendor/firebase-<version>/firebase.js` (not Google's CDN), so the
version is pinned and the app still loads with no signal. `entry.js` lists the pieces SetRep uses.

Rebuild (done by the AI assistant, never on Shane's PC):

    npm i firebase esbuild
    npx esbuild entry.js --bundle --format=esm --minify --target=es2020,safari15 \
      --outfile=../../vendor/firebase-<version>/firebase.js

Use a new folder name for a new version (the service worker caches vendor/ files forever), then update
`FB_VER` in `social.js`.
