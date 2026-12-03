// Security rule checks, run against the Firestore emulator in GitHub Actions before rules are published.
// If any of these fail, the rules are NOT deployed.
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, deleteDoc, writeBatch, collection, getDocs, query, where } from "firebase/firestore";

const OWNER = "owner-uid";
let env;
const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8")
  .replace("'OWNER_UID_NOT_SET'", "'" + OWNER + "'"); // test as if the owner is set

before(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-setrep", firestore: { rules, host: "127.0.0.1", port: 8080 } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const as = uid => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
async function seed(fn) { await env.withSecurityRulesDisabled(async c => fn(c.firestore())); }
async function profile(db, uid, name = uid) {
  await setDoc(doc(db, "users", uid), { name, username: uid, invite: null, createdAt: 1 });
  await setDoc(doc(db, "usernames", uid), { uid });
}
// The three writes that make a new member: invite used + profile + username, in one batch.
function join(db, uid, username, invite) {
  const b = writeBatch(db);
  if (invite) b.update(doc(db, "invites", invite), { usedBy: uid, usedAt: 2 });
  b.set(doc(db, "users", uid), { name: uid, username, invite: invite || null, createdAt: 2 });
  b.set(doc(db, "usernames", username), { uid });
  return b.commit();
}
async function makeFriends(db, a, b) {
  await setDoc(doc(db, "users", a, "friends", b), { since: 1 });
  await setDoc(doc(db, "users", b, "friends", a), { since: 1 });
}

test("signed-out visitors can't read anything", async () => {
  await seed(async db => { await profile(db, "alice"); await setDoc(doc(db, "users/alice/workouts/w1"), { d: 1 }); });
  await assertFails(getDoc(doc(anon(), "users/alice")));
  await assertFails(getDoc(doc(anon(), "users/alice/workouts/w1")));
});

test("owner can make a profile without an invite; others can't", async () => {
  await assertSucceeds(join(as(OWNER), OWNER, "shane", null));
  await assertFails(join(as("stranger"), "stranger", "stranger", null));
  await assertFails(join(as("stranger"), "stranger", "stranger2", "nope"));
});

test("only the owner can create invites", async () => {
  await seed(async db => { await profile(db, OWNER); await profile(db, "alice"); });
  await assertSucceeds(setDoc(doc(as(OWNER), "invites/INV1"), { usedBy: null, createdAt: 1 }));
  await assertFails(setDoc(doc(as("alice"), "invites/INV2"), { usedBy: null, createdAt: 1 }));
});

test("a new person joins with an unused invite, once", async () => {
  await seed(async db => { await setDoc(doc(db, "invites/INV1"), { usedBy: null, createdAt: 1 }); });
  await assertSucceeds(join(as("bob"), "bob", "bob_lifts", "INV1"));
  // Same invite can't be reused by someone else
  await assertFails(join(as("carl"), "carl", "carl", "INV1"));
});

test("profile without using the invite in the same step is refused", async () => {
  await seed(async db => { await setDoc(doc(db, "invites/INV1"), { usedBy: null, createdAt: 1 }); });
  const db = as("bob");
  const b = writeBatch(db);
  b.set(doc(db, "users/bob"), { name: "Bob", username: "bob", invite: "INV1", createdAt: 2 });
  b.set(doc(db, "usernames/bob"), { uid: "bob" });
  await assertFails(b.commit());
});

test("usernames: each one only once, must match your profile, sensible characters", async () => {
  await seed(async db => {
    await profile(db, "alice");
    for (const c of ["I1", "I2", "I3", "I4"]) await setDoc(doc(db, "invites", c), { usedBy: null, createdAt: 1 });
  });
  await assertFails(join(as("bob"), "bob", "alice", "I1"));          // taken
  await assertFails(join(as("bob"), "bob", "Bob Smith", "I2"));      // bad characters
  await assertFails(join(as("bob"), "bob", "ab", "I2"));             // too short
  // claiming a username that isn't the one on your profile
  const db = as("bob"); const b = writeBatch(db);
  b.update(doc(db, "invites/I3"), { usedBy: "bob", usedAt: 2 });
  b.set(doc(db, "users/bob"), { name: "Bob", username: "bob", invite: "I3", createdAt: 2 });
  b.set(doc(db, "usernames/bob"), { uid: "bob" });
  b.set(doc(db, "usernames/bobby"), { uid: "bob" });
  await assertFails(b.commit());
  await assertSucceeds(join(as("bob"), "bob", "bob.lifts", "I4"));
  await assertSucceeds(getDoc(doc(as("alice"), "usernames/bob.lifts")));
  await assertFails(getDocs(collection(as("alice"), "usernames")));    // no browsing
  await assertFails(getDoc(doc(anon(), "usernames/bob.lifts")));
});

test("friends can read each other's shared workouts; others can't", async () => {
  await seed(async db => {
    await profile(db, "alice"); await profile(db, "bob"); await profile(db, "eve");
    await makeFriends(db, "alice", "bob");
    await setDoc(doc(db, "users/alice/workouts/w1"), { d: 1 });
  });
  await assertSucceeds(getDoc(doc(as("bob"), "users/alice/workouts/w1")));
  await assertSucceeds(getDocs(collection(as("bob"), "users/alice/workouts")));
  await assertSucceeds(getDoc(doc(as("bob"), "users/alice")));
  await assertFails(getDoc(doc(as("eve"), "users/alice/workouts/w1")));
  await assertFails(getDocs(collection(as("eve"), "users/alice/workouts")));
});

test("only you can write your shared workouts", async () => {
  await seed(async db => { await profile(db, "alice"); await profile(db, "bob"); await makeFriends(db, "alice", "bob"); });
  await assertSucceeds(setDoc(doc(as("alice"), "users/alice/workouts/w1"), { d: 1 }));
  await assertFails(setDoc(doc(as("bob"), "users/alice/workouts/w2"), { d: 1 }));
});

test("backup is private, even from friends", async () => {
  await seed(async db => {
    await profile(db, "alice"); await profile(db, "bob"); await makeFriends(db, "alice", "bob");
    await setDoc(doc(db, "users/alice/backup/workouts/items/w1"), { d: 1 });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "users/alice/backup/workouts/items/w1")));
  await assertFails(getDoc(doc(as("bob"), "users/alice/backup/workouts/items/w1")));
  await assertFails(setDoc(doc(as("bob"), "users/alice/backup/workouts/items/w2"), { d: 1 }));
});

test("friend request -> accept makes both friend links; can't friend yourself in without a request", async () => {
  await seed(async db => { await profile(db, "alice"); await profile(db, "bob"); await profile(db, "eve"); });
  // eve can't just add herself to alice's friends
  await assertFails(setDoc(doc(as("eve"), "users/alice/friends/eve"), { since: 1 }));
  await assertFails(setDoc(doc(as("eve"), "users/eve/friends/alice"), { since: 1 }));
  // alice asks bob
  await assertSucceeds(setDoc(doc(as("alice"), "requests/alice_bob"), { from: "alice", to: "bob", fromName: "Alice", createdAt: 1 }));
  // can't forge a request from someone else
  await assertFails(setDoc(doc(as("eve"), "requests/bob_alice"), { from: "bob", to: "alice", fromName: "Bob", createdAt: 1 }));
  // bob sees it and accepts
  await assertSucceeds(getDocs(query(collection(as("bob"), "requests"), where("to", "==", "bob"))));
  const db = as("bob");
  const b = writeBatch(db);
  b.set(doc(db, "users/bob/friends/alice"), { since: 2 });
  b.set(doc(db, "users/alice/friends/bob"), { since: 2 });
  b.delete(doc(db, "requests/alice_bob"));
  await assertSucceeds(b.commit());
  // either side can unfriend
  await assertSucceeds(deleteDoc(doc(as("alice"), "users/bob/friends/alice")));
});

test("review list: anyone with a profile can add, only the owner can read", async () => {
  await seed(async db => { await profile(db, OWNER); await profile(db, "alice"); });
  await assertSucceeds(setDoc(doc(as("alice"), "suggestions/s1"), { name: "HS Row" }));
  await assertFails(getDoc(doc(as("alice"), "suggestions/s1")));
  await assertSucceeds(getDoc(doc(as(OWNER), "suggestions/s1")));
  await assertFails(setDoc(doc(as("nobody"), "suggestions/s2"), { name: "x" }));
});



test("owner can list unused invites; others can't", async () => {
  await seed(async db => { await profile(db, OWNER); await profile(db, "alice"); await setDoc(doc(db, "invites/INV1"), { usedBy: null, createdAt: 1 }); });
  await assertSucceeds(getDocs(query(collection(as(OWNER), "invites"), where("usedBy", "==", null))));
  await assertFails(getDocs(collection(as("alice"), "invites")));
});
