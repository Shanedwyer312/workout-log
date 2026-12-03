/* SetRep social: accounts, friends, cloud backup, feed, challenges.
   Kept out of index.html on purpose: if anything in here breaks or fails to load, the workout logger,
   history, coach and everything else keep working exactly as before.

   Firebase itself (vendor/firebase-<version>/firebase.js, ~180 KB zipped) is only downloaded the first time
   the Friends screen is opened.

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
  // Shane's account ID in each project (must match isOwner() in firestore.rules). Empty until he signs up.
  const OWNERS = { live: "", beta: "" };

  const channel = (typeof CHANNEL !== "undefined" && CHANNEL === "beta") ? "beta" : "live";
  const config = CONFIGS[channel];
  let loading = null;

  /* Loads Firebase and connects to this channel's project. Resolves to {fb, app, auth, db}. */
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

  /* ---------- talking to Firebase ----------
     Everything that touches the network goes through here (tests swap in a fake via window.__setrepSocialApi). */
  const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // invite codes: no 0/O, 1/I, easy to read out and type
  const randCode = n => { const a = new Uint32Array(n); crypto.getRandomValues(a); return [...a].map(x => CODE_CHARS[x % CODE_CHARS.length]).join(""); };
  const cleanCode = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  // Usernames: 3-20 of a-z, 0-9, _ and . (same check as firestore.rules). Stored lowercase, without the @.
  const cleanUser = s => String(s || "").trim().replace(/^@/, "").toLowerCase();
  const USER_OK = /^[a-z0-9_.]{3,20}$/;

  const realApi = {
    async watchAuth(cb) { const { fb, auth } = await ready(); return fb.onAuthStateChanged(auth, cb); },
    async signUp(email, pw, name) {
      const { fb, auth } = await ready();
      const cred = await fb.createUserWithEmailAndPassword(auth, email, pw);
      try { await fb.updateProfile(cred.user, { displayName: name }); } catch (e) { /* name is also saved in the profile */ }
      return cred.user;
    },
    async signIn(email, pw) { const { fb, auth } = await ready(); return (await fb.signInWithEmailAndPassword(auth, email, pw)).user; },
    async signOut() { const { fb, auth } = await ready(); await fb.signOut(auth); },
    async resetPassword(email) { const { fb, auth } = await ready(); await fb.sendPasswordResetEmail(auth, email); },
    async getProfile(uid) {
      const { fb, db } = await ready();
      const snap = await fb.getDoc(fb.doc(db, "users", uid));
      return snap.exists() ? snap.data() : null;
    },
    async usernameTaken(username) {
      const { fb, db } = await ready();
      return (await fb.getDoc(fb.doc(db, "usernames", username))).exists();
    },
    // Profile + username (+ marking the invite used) all in one step, so it either fully happens or not at all.
    async createProfile(uid, name, username, invite) {
      const { fb, db } = await ready();
      if (await this.usernameTaken(username)) throw Object.assign(new Error("taken"), { code: "username-taken" });
      const b = fb.writeBatch(db);
      if (invite) b.update(fb.doc(db, "invites", invite), { usedBy: uid, usedAt: fb.serverTimestamp() });
      b.set(fb.doc(db, "users", uid), { name, username, invite: invite || null, createdAt: fb.serverTimestamp() });
      b.set(fb.doc(db, "usernames", username), { uid });
      try { await b.commit(); return { name, username }; }
      catch (e) {
        if (e && (e.code === "permission-denied" || e.code === "not-found")) {
          if (await this.usernameTaken(username).catch(() => false)) throw Object.assign(new Error("taken"), { code: "username-taken" });
          if (invite) throw Object.assign(new Error("bad invite"), { code: "bad-invite" });
        }
        throw e;
      }
    },
    async listInvites() {
      const { fb, db } = await ready();
      const q = fb.query(fb.collection(db, "invites"), fb.where("usedBy", "==", null));
      return (await fb.getDocs(q)).docs.map(d => ({ code: d.id }));
    },
    async createInvite() {
      const { fb, db } = await ready();
      const code = randCode(8);
      await fb.setDoc(fb.doc(db, "invites", code), { usedBy: null, createdAt: fb.serverTimestamp() });
      return code;
    },
    async deleteInvite(code) { const { fb, db } = await ready(); await fb.deleteDoc(fb.doc(db, "invites", code)); }
  };
  const api = window.__setrepSocialApi || realApi;

  /* ---------- screen state ---------- */
  const st = { open: false, view: "loading", tab: "signin", user: null, profile: null, busy: false, err: "", note: "", invites: null, watching: false };
  const isOwner = () => !!(st.user && OWNERS[channel] && st.user.uid === OWNERS[channel]);
  const h = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function friendly(e) {
    const c = (e && e.code) || "";
    const m = {
      "auth/invalid-credential": "Email or password doesn't match.",
      "auth/wrong-password": "Email or password doesn't match.",
      "auth/user-not-found": "Email or password doesn't match.",
      "auth/invalid-email": "That email doesn't look right.",
      "auth/email-already-in-use": "There's already an account with that email. Try signing in.",
      "auth/weak-password": "Password needs at least 8 characters.",
      "auth/missing-password": "Enter a password.",
      "auth/too-many-requests": "Too many tries. Wait a few minutes and try again.",
      "auth/network-request-failed": "No connection. Check your signal and try again.",
      "unavailable": "No connection. Check your signal and try again.",
      "bad-invite": "That invite code isn't valid or was already used.",
      "username-taken": "That username is taken. Try another.",
      "bad-username": "Usernames are 3–20 letters, numbers, _ or . (no spaces).",
      "permission-denied": "That invite code isn't valid or was already used."
    };
    return m[c] || "Something went wrong. Try again.";
  }

  async function start() {
    st.view = "loading"; st.err = ""; paint();
    try {
      if (!st.watching) {
        await api.watchAuth(async user => {
          if (st.signingUp) { st.user = user; return; } // the sign-up form finishes setup itself
          st.user = user; st.profile = null; st.invites = null;
          if (!user) { st.view = "signin"; st.tab = "signin"; paint(); return; }
          st.view = "loading"; paint();
          await loadProfile();
        });
        st.watching = true;
      }
    } catch (e) {
      st.view = "offline"; paint();
    }
  }
  async function loadProfile() {
    try {
      st.profile = await api.getProfile(st.user.uid);
      st.view = st.profile ? "account" : "finish";
      if (st.profile && isOwner()) loadInvites();
    } catch (e) { st.view = "offline"; }
    paint();
  }
  async function loadInvites() {
    try { st.invites = await api.listInvites(); } catch (e) { st.invites = []; }
    paint();
  }

  /* ---------- drawing ---------- */
  const field = (id, label, type, extra = "") =>
    `<label>${label}<input id="${id}" type="${type}" ${extra}></label>`;

  function body() {
    const err = st.err ? `<div class="soc-err" role="alert">${h(st.err)}</div>` : "";
    const note = st.note ? `<div class="notice">${h(st.note)}</div>` : "";
    switch (st.view) {
      case "loading":
        return `<div class="card muted">Connecting…</div>`;
      case "offline":
        return `<div class="card stack"><div><b>Can't connect right now.</b></div>
          <div class="muted" style="font-size:14px">Friends needs a signal. Your workouts are safe on this phone and logging works as normal.</div>
          <button class="btn" data-s="retry">Try again</button></div>`;
      case "signin":
        return `${note}<div class="seg soc-seg" role="group" aria-label="Sign in or create account">
            <button data-s="tab" data-t="signin" class="${st.tab === "signin" ? "on" : ""}">Sign in</button>
            <button data-s="tab" data-t="signup" class="${st.tab === "signup" ? "on" : ""}">Create account</button></div>
          ${st.tab === "signin" ? `
          <form class="card stack" id="soc-signin">
            ${field("soc-email", "Email", "email", 'autocomplete="email" inputmode="email" required')}
            ${field("soc-pw", "Password", "password", 'autocomplete="current-password" required')}
            ${err}
            <button class="btn wide" type="submit" ${st.busy ? "disabled" : ""}>${st.busy ? "Signing in…" : "Sign in"}</button>
            <button class="txt" type="button" data-s="forgot">Forgot password?</button>
          </form>` : `
          <form class="card stack" id="soc-signup">
            <div class="muted" style="font-size:14px">You need an invite code from Shane. Nothing is shared until you turn sharing on.</div>
            ${field("soc-name", "Your name", "text", 'autocomplete="name" maxlength="40" required')}
            ${field("soc-user", "Username (friends add you with this)", "text", 'autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username" maxlength="21" placeholder="e.g. shane.lifts" required')}
            ${field("soc-email", "Email", "email", 'autocomplete="email" inputmode="email" required')}
            ${field("soc-pw", "Password (8+ characters)", "password", 'autocomplete="new-password" minlength="8" required')}
            ${field("soc-invite", "Invite code", "text", 'autocapitalize="characters" autocomplete="off" maxlength="12"')}
            ${err}
            <button class="btn wide" type="submit" ${st.busy ? "disabled" : ""}>${st.busy ? "Creating…" : "Create account"}</button>
          </form>`}
          <div class="muted" style="font-size:12px;text-align:center">Friends only ever see your name and the workout numbers you choose to share. Photos never leave this phone.</div>`;
      case "finish":
        return `<form class="card stack" id="soc-finish">
            <div><b>Almost done.</b></div>
            <div class="muted" style="font-size:14px">${isOwner() ? "You're the owner, so no invite code needed." : "Enter the invite code Shane sent you."}</div>
            ${field("soc-name", "Your name", "text", `maxlength="40" required value="${h(st.user.displayName || "")}"`)}
            ${field("soc-user", "Username (friends add you with this)", "text", 'autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="21" placeholder="e.g. shane.lifts" required')}
            ${isOwner() ? "" : field("soc-invite", "Invite code", "text", 'autocapitalize="characters" autocomplete="off" maxlength="12" required')}
            ${err}
            <button class="btn wide" type="submit" ${st.busy ? "disabled" : ""}>${st.busy ? "Saving…" : "Finish"}</button>
          </form>
          <div class="card stack" style="gap:6px"><div class="eyebrow">Account ID</div>
            <div class="num soc-id">${h(st.user.uid)}</div>
            <div class="muted" style="font-size:12px">Only needed if Claude asks for it (setting up the owner account).</div>
            <button class="btn quiet sm" data-s="copy" data-v="${h(st.user.uid)}">Copy ID</button></div>
          <button class="btn quiet" data-s="signout">Sign out</button>`;
      case "account": {
        const p = st.profile;
        return `${note}<div class="card stack">
            <div class="eyebrow">Signed in</div>
            <div style="font-size:20px;font-weight:700">${h(p.name)}</div>
            <div class="muted" style="font-size:14px">${h(st.user.email || "")}</div>
          </div>
          <div class="card stack" style="gap:8px">
            <div class="eyebrow">Your username</div>
            <div class="soc-user">@${h(p.username)}</div>
            <div class="muted" style="font-size:13px">Friends add you with this. Adding friends and the feed are coming next.</div>
          </div>
          ${isOwner() ? invitesCard() : ""}
          <div class="card stack" style="gap:6px"><div class="eyebrow">Account ID</div>
            <div class="num soc-id">${h(st.user.uid)}</div>
            <button class="btn quiet sm" data-s="copy" data-v="${h(st.user.uid)}">Copy ID</button></div>
          <button class="btn quiet" data-s="signout">Sign out</button>`;
      }
    }
    return "";
  }
  function invitesCard() {
    const list = st.invites;
    return `<div class="card stack" style="gap:10px">
      <div class="eyebrow">Invite codes (only you see this)</div>
      <div class="muted" style="font-size:13px">Each code works once. Text one to a friend along with the app link.</div>
      ${list == null ? `<div class="muted">Loading…</div>` : list.length ? list.map(i => `
        <div class="row soc-between"><span class="num soc-code" style="font-size:18px">${h(i.code)}</span>
          <span class="row" style="gap:6px"><button class="btn quiet sm" data-s="copy" data-v="${h(i.code)}">Copy</button>
          <button class="btn danger sm" data-s="delinvite" data-c="${h(i.code)}">Delete</button></span></div>`).join("")
        : `<div class="muted">No unused codes.</div>`}
      <button class="btn" data-s="newinvite" ${st.busy ? "disabled" : ""}>New invite code</button>
    </div>`;
  }

  function paint() {
    let root = document.getElementById("social-sheet");
    if (!root) { root = document.createElement("div"); root.id = "social-sheet"; document.body.appendChild(root); }
    if (!st.open) { root.innerHTML = ""; return; }
    // keep what's been typed if we redraw mid-form (passwords included, so a typo doesn't wipe them)
    const keep = {};
    root.querySelectorAll("input").forEach(i => { if (i.id) keep[i.id] = i.value; });
    root.innerHTML = `<div class="sheet top2" role="dialog" aria-label="Friends">
      <header class="sh-h"><button class="txt" data-s="close">Done</button><h2>Friends</h2><span style="width:48px"></span></header>
      <div class="sh-b"><div class="inner">${body()}</div></div></div>`;
    Object.keys(keep).forEach(id => { const i = document.getElementById(id); if (i && !i.value) i.value = keep[id]; });
  }

  function say(msg) { if (typeof toast === "function") toast(msg); }
  const val = id => (document.getElementById(id) || {}).value || "";

  /* ---------- actions ---------- */
  document.addEventListener("click", async ev => {
    const t = ev.target.closest("[data-s]"); if (!t) return;
    const a = t.dataset.s;
    if (a === "open") { st.open = true; st.err = ""; st.note = ""; if (!st.watching || st.view === "offline") start(); else paint(); return; }
    if (a === "close") { st.open = false; paint(); return; }
    if (a === "retry") { if (st.user) { st.view = "loading"; paint(); loadProfile(); } else start(); return; }
    if (a === "tab") { st.tab = t.dataset.t; st.err = ""; paint(); return; }
    if (a === "copy") {
      try { await navigator.clipboard.writeText(t.dataset.v); say("Copied"); } catch (e) { say(t.dataset.v); }
      return;
    }
    if (a === "forgot") {
      const email = val("soc-email").trim();
      if (!email) { st.err = "Type your email above, then tap Forgot password."; paint(); return; }
      try { await api.resetPassword(email); st.err = ""; st.note = "Check your email for a link to set a new password. Then come back here and sign in."; }
      catch (e) { st.err = friendly(e); }
      paint(); return;
    }
    if (a === "signout") { try { await api.signOut(); } catch (e) { say("Couldn't sign out. Try again."); } return; }
    if (a === "newinvite") {
      st.busy = true; paint();
      try { await api.createInvite(); await loadInvites(); say("Invite code made"); } catch (e) { say("Couldn't make a code. Try again."); }
      st.busy = false; paint(); return;
    }
    if (a === "delinvite") {
      try { await api.deleteInvite(t.dataset.c); await loadInvites(); } catch (e) { say("Couldn't delete. Try again."); }
      return;
    }
  });

  document.addEventListener("submit", async ev => {
    const f = ev.target; if (!f.id || !f.id.startsWith("soc-")) return;
    ev.preventDefault();
    if (st.busy) return;
    st.err = ""; st.note = "";
    if (f.id === "soc-signin") {
      st.busy = true; paint();
      try { await api.signIn(val("soc-email").trim(), val("soc-pw")); } // the sign-in watcher takes it from here
      catch (e) { st.err = friendly(e); }
      st.busy = false; paint(); return;
    }
    if (f.id === "soc-signup") {
      const name = val("soc-name").trim(), username = cleanUser(val("soc-user")), invite = cleanCode(val("soc-invite"));
      if (!name) { st.err = "Enter your name."; paint(); return; }
      if (!USER_OK.test(username)) { st.err = friendly({ code: "bad-username" }); paint(); return; }
      if (val("soc-pw").length < 8) { st.err = "Password needs at least 8 characters."; paint(); return; }
      st.busy = true; st.signingUp = true; paint();
      try {
        // The sign-in watcher will see the new account; finish setup here so the invite is used right away.
        const user = await api.signUp(val("soc-email").trim(), val("soc-pw"), name);
        st.user = user;
        const owner = OWNERS[channel] === user.uid;
        if (owner || invite) {
          try { st.profile = await api.createProfile(user.uid, name, username, owner ? null : invite); st.view = "account"; }
          catch (e) { st.view = "finish"; st.err = friendly(e); }
        } else { st.view = "finish"; }
      } catch (e) { st.err = friendly(e); }
      st.busy = false; st.signingUp = false; paint(); return;
    }
    if (f.id === "soc-finish") {
      const name = val("soc-name").trim(), username = cleanUser(val("soc-user")), invite = isOwner() ? null : cleanCode(val("soc-invite"));
      if (!name) { st.err = "Enter your name."; paint(); return; }
      if (!USER_OK.test(username)) { st.err = friendly({ code: "bad-username" }); paint(); return; }
      if (!isOwner() && !invite) { st.err = "Enter your invite code."; paint(); return; }
      st.busy = true; paint();
      try { st.profile = await api.createProfile(st.user.uid, name, username, invite); st.view = "account"; if (isOwner()) loadInvites(); }
      catch (e) { st.err = friendly(e); }
      st.busy = false; paint(); return;
    }
  }, true);

  /* ---------- the Friends button in the top bar ---------- */
  function addButton() {
    if (!config) return;
    const top = document.querySelector("header.top");
    const backup = top && top.querySelector('[data-act="backup"]');
    if (!top || !backup || top.querySelector('[data-s="open"]')) return;
    const wrap = document.createElement("div");
    wrap.className = "row"; wrap.style.gap = "8px"; wrap.style.flexWrap = "nowrap";
    const btn = document.createElement("button");
    btn.className = "btn quiet sm"; btn.dataset.s = "open"; btn.textContent = "Friends"; btn.setAttribute("aria-label", "Friends and account");
    backup.replaceWith(wrap); wrap.append(btn, backup);
    const css = document.createElement("style");
    css.textContent = `#social-sheet input{text-align:left;font-family:inherit;padding:11px 12px;font-size:16px}
      #social-sheet .soc-err{color:var(--warn);font-size:14px;font-weight:600}
      #social-sheet .soc-code{font-size:28px;font-weight:700;letter-spacing:.12em}
      #social-sheet .soc-user{font-size:24px;font-weight:700;color:var(--accent)}
      #social-sheet .soc-id{font-size:12px;word-break:break-all;color:var(--muted)}
      #social-sheet .soc-seg{display:grid;grid-template-columns:1fr 1fr}
      #social-sheet .soc-seg button{padding:10px 12px;font-size:14px;color:var(--fg)}
      #social-sheet .soc-seg button.on{color:var(--accent-fg)}
      #social-sheet .soc-between{justify-content:space-between;flex-wrap:nowrap}`;
    document.head.appendChild(css);
  }
  addButton();

  window.Social = { channel, version: FB_VER, configured: !!config, ready, _state: st };
})();
