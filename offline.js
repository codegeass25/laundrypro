const storeDB = new Promise((resolve, reject) => {
  const r = indexedDB.open('laundrypro-v1', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'key' })
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(Error('Local transaction storage unavailable'))
})
async function localOp(method, ...args) {
  const db = await storeDB
  return new Promise((resolve, reject) => {
    const tx = db.transaction('queue', 'readwrite'),
      r = tx.objectStore('queue')[method](...args)
    tx.oncomplete = () => resolve(r.result)
    tx.onabort = () => reject(Error('Device storage unavailable. Check saved orders before retrying.'))
  })
}
const pending = async () => {
  const uid = session?.uid
  if (!uid) return []
  const entries = await localOp('getAll')
  if (uid.includes(':')) {
    const owner = uid.split(':')[0]
    for (const item of entries) {
      if (
        item.uid?.split(':')[0] === owner &&
        Number(item.uid.split(':')[1] || 0) < Number(uid.split(':')[1]) &&
        session?.uid === uid
      )
        await localOp('delete', item.key)
    }
  }
  return entries.filter((x) => x.uid === uid).sort((a, b) => a.time - b.time)
}
async function vaultKey() {
  return crypto.subtle.importKey(
    'raw',
    Uint8Array.from(atob(session.queueKey), (s) => s.charCodeAt(0)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
}
async function stage(path, body, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const bytes = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(key) },
    await vaultKey(),
    new TextEncoder().encode(JSON.stringify({ path, body })),
  )
  const item = { uid: session.uid, key, time: Date.now(), iv, bytes }
  await localOp('put', item)
  return item
}
async function decrypt(item) {
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: item.iv, additionalData: new TextEncoder().encode(item.key) },
    await vaultKey(),
    item.bytes,
  )
  return JSON.parse(new TextDecoder().decode(raw))
}
let syncing = false
async function sync() {
  if (!session || syncing || !navigator.onLine) return
  syncing = true
  try {
    for (const x of await pending()) {
      if (x.uid !== session?.uid) break
      if (x.error) continue
      const { path, body } = await decrypt(x)
      try {
        const result = await api(path, body, x.key)
        await localOp('delete', x.key)
        toast(
          'Confirmed · order L-' +
            String(result.id).padStart(6, '0') +
            (result.change ? ' · Change ' + php(result.change) : ''),
        )
      } catch (e) {
        if (e.status && e.status < 500 && e.status !== 401 && e.status !== 429) {
          x.error = e.message
          await localOp('put', x)
          continue
        }
        break
      }
    }
  } finally {
    syncing = false
    connection()
  }
}
