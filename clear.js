// clear.js
const { Firestore } = require("@google-cloud/firestore");

const db = new Firestore({
  keyFilename: "/home/aman/keys/fb-sa.json",
});

async function deleteCollection(collectionPath, batchSize = 50) {
  const collectionRef = db.collection(collectionPath);
  const query = collectionRef.limit(batchSize);

  return new Promise((resolve, reject) => {
    deleteQueryBatch(db, query, resolve).catch(reject);
  });
}

async function deleteQueryBatch(db, query, resolve) {
  const snapshot = await query.get();

  if (snapshot.size === 0) {
    resolve();
    return;
  }

  const batch = db.batch();
  snapshot.docs.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();

  process.nextTick(() => {
    deleteQueryBatch(db, query, resolve);
  });
}

async function clearAll() {
  console.log("⚠️ Deleting all rooms, highlights, and comments...");

  const rooms = await db.collection("rooms").get();
  for (const roomDoc of rooms.docs) {
    console.log(`Deleting room: ${roomDoc.id}`);

    // delete highlights
    await deleteCollection(`rooms/${roomDoc.id}/highlights`);
    // delete comments
    await deleteCollection(`rooms/${roomDoc.id}/comments`);

    // delete the room doc itself
    await roomDoc.ref.delete();
  }

  console.log("✅ Database cleared.");
}

clearAll().catch(console.error);
