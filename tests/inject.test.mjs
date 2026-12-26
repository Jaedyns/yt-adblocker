import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../src/inject.js", import.meta.url), "utf8");

class FakeResponse {
  constructor(body) {
    this.body = body;
  }
  async json() {
    return JSON.parse(this.body);
  }
}

function load(stripSetting = "on") {
  const messages = [];
  const context = {
    document: { documentElement: { dataset: { ytabStrip: stripSetting } } },
    postMessage: (msg) => messages.push(msg),
    Response: FakeResponse,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, messages, parse: (s) => vm.runInContext(`JSON.parse(${JSON.stringify(s)})`, context) };
}

const playerResponse = {
  videoDetails: { videoId: "abc" },
  adPlacements: [{}],
  playerAds: [{}],
  adSlots: [{}],
};

test("JSON.parse removes ad fields and keeps the rest", () => {
  const { parse, messages } = load();
  const out = parse(JSON.stringify(playerResponse));
  assert.equal(out.videoDetails.videoId, "abc");
  assert.equal(out.adPlacements, undefined);
  assert.equal(out.playerAds, undefined);
  assert.equal(out.adSlots, undefined);
  assert.equal(messages.length, 1);
});

test("strips ads nested under playerResponse", () => {
  const { parse } = load();
  const out = parse(JSON.stringify({ playerResponse }));
  assert.equal(out.playerResponse.adPlacements, undefined);
  assert.equal(out.playerResponse.videoDetails.videoId, "abc");
});

test("strips ads from array responses", () => {
  const { parse } = load();
  const out = parse(JSON.stringify([{ page: "watch" }, { playerResponse }]));
  assert.equal(out[1].playerResponse.adPlacements, undefined);
  assert.equal(out[1].playerResponse.videoDetails.videoId, "abc");
  assert.equal(out[0].page, "watch");
});

test("strips ads from prefetched player data", () => {
  const { parse } = load();
  const endpoint = { watchEndpoint: { videoId: "abc", unserializedPrefetchData: { playerResponse } } };
  const { watchEndpoint } = parse(JSON.stringify({ endpoint })).endpoint;
  const prefetched = watchEndpoint.unserializedPrefetchData.playerResponse;
  assert.equal(prefetched.adPlacements, undefined);
  assert.equal(prefetched.playerAds, undefined);
  assert.equal(prefetched.adSlots, undefined);
  assert.equal(prefetched.videoDetails.videoId, "abc");
  assert.equal(watchEndpoint.videoId, "abc");
});

test("ytInitialPlayerResponse is stripped when YouTube assigns it", () => {
  const { context } = load();
  context.ytInitialPlayerResponse = structuredClone(playerResponse);
  assert.equal(context.ytInitialPlayerResponse.adPlacements, undefined);
});

test("does nothing when the setting is off", () => {
  const { parse, messages } = load("off");
  const out = parse(JSON.stringify(playerResponse));
  assert.ok(out.adPlacements);
  assert.equal(messages.length, 0);
});

test("leaves non-object JSON alone", () => {
  const { parse } = load();
  assert.equal(parse("42"), 42);
  assert.equal(parse('"hi"'), "hi");
  assert.equal(parse("null"), null);
});

test("Response.json strips ad fields from fetched player data", async () => {
  const { context } = load();
  const out = await new context.Response(JSON.stringify(playerResponse)).json();
  assert.equal(out.adPlacements, undefined);
  assert.equal(out.videoDetails.videoId, "abc");
});

test("posts no message when there is nothing to strip", () => {
  const { parse, messages } = load();
  parse(JSON.stringify({ videoDetails: { videoId: "abc" } }));
  assert.equal(messages.length, 0);
});
