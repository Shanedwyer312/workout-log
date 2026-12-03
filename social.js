/* SetRep social: accounts, friends, cloud backup, feed, challenges.
   Kept out of index.html on purpose: if anything in here breaks or fails to load, the workout logger,
   history, coach and everything else keep working exactly as before.

   Nothing here runs until the app asks for it (Social.ready()), and the Firebase code itself
   (vendor/firebase-<version>/firebase.js, ~180 KB zipped) is only downloaded then.

   Two Firebase projects: "live" for the real app, "beta" for the test copy at .../workout-log/beta/.
   CHANNEL comes from index.html. These config values are public by design (they only say which project
   to talk to); what people can read or write is enforced by firestore.rules on Google's side. */
(function () {
  "use strict";

  const FB_VER = "13.4.0";
  const CONFIGS = {
    live: {
      apiKey: "AIzaSyDI5ijkMNolgErcj8c4M1Hv7aSr2EBqM3o",
      authDomain: "setrep-a6760.firebaseapp.com",
      projectId: "setrep-a6760",
      storageBucket: "setrep-a6760.firebasestorage.app",
      messagingSenderId: "246082776552",
      appId: "1:246082776552:web:7a6a2535aafdc813b9885d"
    },
    beta: {
      apiKey: "AIzaSyBpBNKVANvkNhSBRYvsSEYvv8khu801PmE",
      authDomain: "setrep-beta.firebaseapp.com",
      projectId: "setrep-beta",
      storageBucket: "setrep-beta.firebasestorage.app",
      messagingSenderId: "292883266569",
      appId: "1:292883266569:web:acc6e2e6ea5135eec4ccd8"
    }
  };

  const channel = (typeof CHANNEL !== "undefined" && CHANNEL === "beta") ? "beta" : "live";
  const config = CONFIGS[channel];
  let loading = null;

  /* Loads Firebase and connects to this channel's project. Resolves to {fb, app, auth, db}.
     Rejects (without breaking anything else) if there's no config yet, no signal, or the file won't load. */
  function ready() {
    if (!config) return Promise.reject(new Error("social: no Firebase project set up for " + channel));
    if (!loading) {
      const url = new URL("vendor/firebase-" + FB_VER + "/firebase.js", document.baseURI).href;
      loading = import(url).then(fb => {
        const app = fb.initializeApp(config);
        // Keep the sign-in in IndexedDB so iPhone Home Screen apps stay signed in.
        const auth = fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence] });
        const db = fb.getFirestore(app);
        return { fb, app, auth, db };
      }).catch(e => { loading = null; throw e; });
    }
    return loading;
  }

  window.Social = {
    channel,
    version: FB_VER,
    configured: !!config,
    ready
  };
})();
