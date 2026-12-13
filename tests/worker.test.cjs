const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = fs.readFileSync(require.resolve("../extension/worker.js"), "utf8");

function lookup(response) {
  let listener;
  let url;
  vm.runInNewContext(source, {
    crypto, TextEncoder, AbortSignal,
    chrome: { runtime: { onMessage: { addListener(fn) { listener = fn; } } } },
    fetch: async request => {
      url = request;
      return response;
    }
  });
  return new Promise(resolve => {
    listener({ type: "lookup", id: "9OytssOUI0o" }, {}, result => {
      resolve({ url, result: structuredClone(result) });
    });
  });
}

test("only returns valid sponsor skips for the requested video, merging overlaps", async () => {
  const skip = (start, end) => ({ category: "sponsor", actionType: "skip", segment: [start, end] });
  const { url, result } = await lookup(Response.json([
    { videoID: "1Rp_Guoe5c4", segments: [skip(0, 60)] },
    { videoID: "9OytssOUI0o", segments: [
      skip(20, 25), skip(10, 23), skip(0, 5), skip(-1, 1), skip(30, 29),
      { ...skip(30, 40), category: "selfpromo" },
      { ...skip(40, 50), actionType: "mute" }
    ] }
  ]));
  assert.equal(url, "https://sponsor.ajay.app/api/skipSegments/abcd?category=sponsor");
  assert.deepEqual(result, [{start: 0, end: 5}, {start: 10, end: 25}]);
});

test("distinguishes missing reports from a service failure", async () => {
  assert.deepEqual((await lookup(new Response(null, {status: 404}))).result, []);
  assert.equal((await lookup(new Response(null, {status: 503}))).result, null);
});
