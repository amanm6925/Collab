const { Firestore } = require("@google-cloud/firestore");

// init using service account credentials
const db = new Firestore({
  keyFilename: "/home/aman/keys/fb-sa.json", // path to your JSON key
});

// test write
async function run() {
  const ref = db.collection("test").doc("hello");
  await ref.set({ msg: "Hello Firestore", ts: Date.now() });
  console.log("✅ Wrote doc");

  const snap = await ref.get();
  console.log("📄 Read doc:", snap.data());
}
run();
