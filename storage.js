/* Saves Seatwatch data in this browser (localStorage) and handles CSV downloads.
   It offers the same small interface the page uses for its database. */
(() => {
  const KEY = 'seatwatch', listeners = [];
  let docs = {};
  try { docs = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { docs = {}; }
  const snap = (id, value) => ({ id, exists: value !== undefined, data: () => value, metadata: { fromCache: false } });
  const list = name => {
    const found = Object.keys(docs).filter(k => k.startsWith(name + '/')).map(k => snap(k.slice(name.length + 1), docs[k]));
    return { docs: found, size: found.length, metadata: { fromCache: false } };
  };
  const listen = send => { listeners.push(send); setTimeout(send, 0); };
  async function commit(path, value) {
    const next = { ...docs };
    if (value === undefined) delete next[path]; else next[path] = JSON.parse(JSON.stringify(value));
    localStorage.setItem(KEY, JSON.stringify(next));   // throws if storage is full or blocked
    docs = next;
    listeners.forEach(send => send());
  }
  const db = {
    doc: path => ({
      set: value => commit(path, value),
      delete: () => commit(path),
      onSnapshot: fn => listen(() => fn(snap(path.split('/').pop(), docs[path]))),
    }),
    collection: name => { const q = { limit: () => q, onSnapshot: fn => listen(() => fn(list(name))) }; return q; },
  };
  const downloads = {
    async save({ filename, data }) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }));
      a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
  };
  window.claude = { use: async name => ({ db, downloads })[name] || null };
})();
