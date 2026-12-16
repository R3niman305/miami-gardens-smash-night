// Data layer. Two backends with the same interface:
//  - Firebase (Firestore + Auth): live across every device.
//  - Demo: localStorage in this browser; tabs of the same browser stay in sync.

const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';
export const DEFAULT_STATE = { regOpen: true, seeds: null, results: {}, current: null, startedAt: null };

export async function createStore(config) {
  return config.firebase ? firebaseStore(config) : demoStore(config);
}

function emitter() {
  const subs = new Set();
  return { on(cb) { subs.add(cb); return () => subs.delete(cb); }, emit(v) { for (const cb of subs) cb(v); } };
}

async function firebaseStore(config) {
  const [{ initializeApp }, fs, au] = await Promise.all([
    import(FB + 'firebase-app.js'),
    import(FB + 'firebase-firestore.js'),
    import(FB + 'firebase-auth.js'),
  ]);
  const app = initializeApp(config.firebase);
  const db = fs.getFirestore(app);
  const auth = au.getAuth(app);
  const stateRef = fs.doc(db, 'event', 'state');
  let user = null, stateExists = false;
  const isAdmin = u => !!u && !u.isAnonymous && u.emailVerified && (u.email || '').toLowerCase() === config.adminEmail.toLowerCase();

  const players = emitter(), state = emitter(), contacts = emitter(), authE = emitter(), conn = emitter();
  let last = { players: null, state: null, contacts: null, conn: 'connecting' };

  fs.onSnapshot(fs.collection(db, 'players'), { includeMetadataChanges: true }, snap => {
    last.players = snap.docs.map(d => {
      const x = d.data({ serverTimestamps: 'estimate' });
      return { id: d.id, tag: x.tag, main: x.main || '', paid: !!x.paid, checkedIn: !!x.checkedIn, createdAt: x.createdAt?.toMillis?.() ?? Date.now() };
    });
    players.emit(last.players);
    last.conn = snap.metadata.fromCache ? 'offline' : 'live';
    conn.emit(last.conn);
  }, () => { last.conn = 'offline'; conn.emit('offline'); });

  fs.onSnapshot(stateRef, snap => {
    stateExists = snap.exists();
    last.state = { ...DEFAULT_STATE, ...(snap.exists() ? snap.data() : {}) };
    state.emit(last.state);
  });

  let unsubContacts = null;
  au.onAuthStateChanged(auth, u => {
    user = u;
    const a = isAdmin(u);
    if (a && !unsubContacts) {
      unsubContacts = fs.onSnapshot(fs.collection(db, 'contacts'), snap => {
        last.contacts = Object.fromEntries(snap.docs.map(d => [d.id, d.data().contact || '']));
        contacts.emit(last.contacts);
      });
    }
    if (!a && unsubContacts) { unsubContacts(); unsubContacts = null; last.contacts = null; contacts.emit(null); }
    last.auth = { uid: u?.uid || null, isAdmin: a, email: u?.isAnonymous ? null : u?.email || null, signedIn: !!u && !u.isAnonymous };
    authE.emit(last.auth);
  });

  const sub = (e, key) => cb => { if (last[key] != null) cb(last[key]); return e.on(cb); };
  const clean = s => String(s || '').trim();

  return {
    mode: 'firebase',
    onPlayers: sub(players, 'players'),
    onState: sub(state, 'state'),
    onContacts: sub(contacts, 'contacts'),
    onConn: cb => { cb(last.conn); return conn.on(cb); },
    onAuth: cb => { if (last.auth) cb(last.auth); return authE.on(cb); },
    myId: () => user?.uid || null,
    async register({ tag, main, contact }) {
      if (!user) user = (await au.signInAnonymously(auth)).user;
      const id = user.uid;
      await fs.setDoc(fs.doc(db, 'players', id), { tag: clean(tag), main: clean(main), createdAt: fs.serverTimestamp(), paid: false, checkedIn: false });
      if (clean(contact)) await fs.setDoc(fs.doc(db, 'contacts', id), { contact: clean(contact) });
      return id;
    },
    async updateMe({ tag, main }) {
      await fs.updateDoc(fs.doc(db, 'players', user.uid), { tag: clean(tag), main: clean(main) });
    },
    async withdraw() {
      const id = user.uid;
      await fs.deleteDoc(fs.doc(db, 'contacts', id)).catch(() => {});
      await fs.deleteDoc(fs.doc(db, 'players', id));
    },
    async signInAdmin() { await au.signInWithPopup(auth, new au.GoogleAuthProvider()); },
    async signOut() { await au.signOut(auth); },
    async addPlayer({ tag, main, contact }) {
      const ref = fs.doc(fs.collection(db, 'players'));
      await fs.setDoc(ref, { tag: clean(tag), main: clean(main), createdAt: fs.serverTimestamp(), paid: false, checkedIn: false });
      if (clean(contact)) await fs.setDoc(fs.doc(db, 'contacts', ref.id), { contact: clean(contact) });
      return ref.id;
    },
    async setPlayer(id, patch) { await fs.updateDoc(fs.doc(db, 'players', id), patch); },
    async removePlayer(id) {
      await fs.deleteDoc(fs.doc(db, 'contacts', id)).catch(() => {});
      await fs.deleteDoc(fs.doc(db, 'players', id));
    },
    async setState(patch) {
      if (stateExists) await fs.updateDoc(stateRef, patch);
      else await fs.setDoc(stateRef, { ...DEFAULT_STATE, ...patch });
    },
  };
}

function demoStore() {
  const KEY = 'mgsn-demo-v1', ME = 'mgsn-demo-me';
  const ls = (() => { try { localStorage.setItem('mgsn-t', '1'); return localStorage; } catch { return null; } })();
  let mem = { players: {}, contacts: {}, state: { ...DEFAULT_STATE } };
  const read = () => { try { return JSON.parse(ls?.getItem(KEY)) || mem; } catch { return mem; } };
  const players = emitter(), state = emitter(), contacts = emitter(), authE = emitter();
  let data = read();
  const bc = 'BroadcastChannel' in self ? new BroadcastChannel('mgsn-demo') : null;
  const fire = () => {
    data = read();
    data.state = { ...DEFAULT_STATE, ...data.state };
    players.emit(Object.entries(data.players).map(([id, p]) => ({ id, ...p })));
    state.emit(data.state);
    contacts.emit({ ...data.contacts });
  };
  const write = fn => {
    data = read();
    fn(data);
    mem = data;
    try { ls?.setItem(KEY, JSON.stringify(data)); } catch {}
    bc?.postMessage('x');
    fire();
  };
  bc && (bc.onmessage = fire);
  addEventListener('storage', e => { if (e.key === KEY) fire(); });
  const meId = () => ls?.getItem(ME) || null;
  const newId = () => 'd' + Math.random().toString(36).slice(2, 10);
  const clean = s => String(s || '').trim();
  const sub = (e, get) => cb => { cb(get()); return e.on(cb); };
  data.state = { ...DEFAULT_STATE, ...data.state };

  return {
    mode: 'demo',
    onPlayers: sub(players, () => Object.entries(read().players).map(([id, p]) => ({ id, ...p }))),
    onState: sub(state, () => ({ ...DEFAULT_STATE, ...read().state })),
    onContacts: sub(contacts, () => ({ ...read().contacts })),
    onConn: cb => cb('demo'),
    onAuth: cb => { cb({ uid: meId(), isAdmin: true, email: null, signedIn: false }); authE.on(cb); },
    myId: meId,
    async register({ tag, main, contact }) {
      let id = meId();
      if (!id) { id = newId(); ls?.setItem(ME, id); }
      write(d => {
        d.players[id] = { tag: clean(tag), main: clean(main), createdAt: Date.now(), paid: false, checkedIn: false };
        if (clean(contact)) d.contacts[id] = clean(contact);
      });
      authE.emit({ uid: id, isAdmin: true, email: null, signedIn: false });
      return id;
    },
    async updateMe({ tag, main }) {
      const id = meId();
      write(d => { Object.assign(d.players[id], { tag: clean(tag), main: clean(main) }); });
    },
    async withdraw() { const id = meId(); write(d => { delete d.players[id]; delete d.contacts[id]; }); },
    async signInAdmin() {},
    async signOut() {},
    async addPlayer({ tag, main, contact }) {
      const id = newId();
      write(d => {
        d.players[id] = { tag: clean(tag), main: clean(main), createdAt: Date.now(), paid: false, checkedIn: false };
        if (clean(contact)) d.contacts[id] = clean(contact);
      });
      return id;
    },
    async setPlayer(id, patch) { write(d => { if (d.players[id]) Object.assign(d.players[id], patch); }); },
    async removePlayer(id) { write(d => { delete d.players[id]; delete d.contacts[id]; }); },
    async setState(patch) { write(d => { d.state = { ...DEFAULT_STATE, ...d.state, ...patch }; }); },
    async resetDemo() { write(d => { d.players = {}; d.contacts = {}; d.state = { ...DEFAULT_STATE }; }); },
  };
}
