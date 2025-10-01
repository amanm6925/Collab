const { Firestore } = require("@google-cloud/firestore");
const db = new Firestore({
  keyFilename: "/home/aman/keys/fb-sa.json"
});

async function run() {
  const rooms = await db.collection("rooms").get();
  for (const doc of rooms.docs) {
    console.log("Room:", doc.id, doc.data().canonicalUrl);

    const highlights = await doc.ref.collection("highlights").get();
    console.log("  Highlights:", highlights.docs.map(d => d.data().text));

    const comments = await doc.ref.collection("comments").get();
    console.log("  Comments:", comments.docs.map(d => d.data().text));
  }
}
run();
